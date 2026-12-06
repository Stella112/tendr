// Automatic conversion (D54). Deterministic rules, no model:
//  - top-up: right before the agent pays or releases a stage, if the owner's wallet holds less cNGN than the payment
//    plus the money it must keep (reserves, unreleased stages), the agent sells just enough USD₮ for cNGN on Textile;
//  - sweep: cNGN above what the owner must keep is sold back to USD₮ (at most once every 6 hours per wallet).
// Hard limits are onchain: the owner's ERC-20 allowance to the Textile reactor caps what can ever be converted,
// the agent session may call only C1 and the reactor, and the reactor only fills Textile-signed quotes at market.
// Every quote is checked (checkQuote) and compared with Textile's own price levels before the agent signs.
import { erc20Abi, type Address, type Hex } from "viem";
import { CELO_REACTOR, checkQuote, fetchLevels, requestQuote, submitTx, type FirmQuote, type Levels } from "@tendr/textile";
import { TOKENS } from "@tendr/chain";
import type { ExecOutcome } from "@tendr/altana";
import type { Db } from "./db";

export const RULES = {
  /** Buy this much extra cNGN on a top-up so a small price move between levels and the firm quote still covers the payment. */
  topupMarginBps: 150n,
  /** Refuse a firm quote more than this much worse than Textile's own indicative level. */
  maxSlippageBps: 200n,
  sweepEverySec: 6 * 3600,
};

export type ConvertDeps = {
  db: Db;
  apiKey?: string;
  balance: (token: Address, wallet: Address) => Promise<bigint>;
  allowance: (token: Address, wallet: Address) => Promise<bigint>;
  levels: (sell: Address, buy: Address) => Promise<Levels>;
  quote: (sell: Address, buy: Address, amount: bigint, taker: Address) => Promise<FirmQuote>;
  swap: (wallet: Address, tx: { to: Address; data: Hex }) => Promise<ExecOutcome>;
  submit: (rfqId: string, claimToken: string, tx: Hex) => Promise<unknown>;
  alert: (owner: string, kind: string, ref: string, text: string, tx?: string) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
};

export type ConvertResult = { ok: true; converted?: { sold: bigint; bought: bigint; tx: Hex } } | { ok: false; reason: string };

const fmt6 = (v: bigint) => { const s = (Number(v) / 1e6).toFixed(2); return s.replace(/\B(?=(\d{3})+(?!\d))/g, ","); };
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

/** Does the agent session registered for this wallet allow calls to the Textile reactor? */
export function sessionAllowsConversion(db: Db, wallet: string, now = Math.floor(Date.now() / 1000)) {
  const r = db.prepare("SELECT serialized, revoked, expiry FROM sessions WHERE wallet = ?").get(wallet.toLowerCase()) as any;
  if (!r || r.revoked || Number(r.expiry) <= now) return false;
  const calls = (JSON.parse(r.serialized)?.permissions?.calls ?? []) as { to?: string }[];
  return calls.some((c) => c.to?.toLowerCase() === CELO_REACTOR.toLowerCase());
}

/** cNGN a firm quote should buy at least, judged from the indicative levels (best level that covers the size). */
export function expectedBuy(l: Levels, sell: bigint) {
  const lv = l.levels.find((x) => x.sell >= sell) ?? l.levels[l.levels.length - 1];
  return (sell * lv.buy) / lv.sell;
}

export class Converter {
  private locks = new Map<string, Promise<unknown>>();
  private lastSweep = new Map<string, number>();
  constructor(private d: ConvertDeps) {}

  get enabled() { return !!this.d.apiKey; }

  /** Runs f alone for this wallet: no two conversions or payments race for the same balance. */
  serial<T>(wallet: string, f: () => Promise<T>): Promise<T> {
    const k = wallet.toLowerCase();
    const next = (this.locks.get(k) ?? Promise.resolve()).catch(() => {}).then(f);
    this.locks.set(k, next);
    return next;
  }

  private async trade(owner: string, wallet: Address, sell: Address, buy: Address, amount: bigint, minBuy: bigint, l: Levels, why: string): Promise<ConvertResult> {
    let q: FirmQuote;
    try { q = await this.d.quote(sell, buy, amount, wallet); checkQuote(q, amount); }
    catch (e) { return { ok: false, reason: `Textile quote failed: ${(e as Error).message.slice(0, 160)}` }; }
    const fair = expectedBuy(l, amount);
    if (q.buyAmount * 10_000n < fair * (10_000n - RULES.maxSlippageBps)) return { ok: false, reason: `Textile's price moved more than ${Number(RULES.maxSlippageBps) / 100}% from its own level; nothing was converted` };
    if (q.buyAmount < minBuy) return { ok: false, reason: "the quote would not buy enough to cover the payment; nothing was converted" };
    const out = await this.d.swap(wallet, { to: q.swap.to, data: q.swap.data });
    if (!out.ok) return { ok: false, reason: out.code === "spend_limit_exceeded" ? "the agent key's daily limit is used up (dollars converted and fees both count; it resets at 1 AM WAT)" : `conversion did not go through: ${out.message.slice(0, 160)}` };
    await this.d.submit(q.rfqId, q.claimToken, out.txHash).catch(() => {});
    const [sSym, bSym] = sell === TOKENS.USDT ? ["USD₮", "cNGN"] : ["cNGN", "USD₮"];
    await this.d.alert(owner, "Converted", out.txHash, `Converted ${fmt6(amount)} ${sSym} to ${fmt6(q.buyAmount)} ${bSym} on Textile ${why}.`, out.txHash);
    return { ok: true, converted: { sold: amount, bought: q.buyAmount, tx: out.txHash } };
  }

  /** Make sure the wallet holds `need` cNGN, buying the shortfall with USD₮ if the owner turned conversion on. */
  async topUp(owner: string, wallet: Address, token: string, need: bigint, why: string): Promise<ConvertResult> {
    if (!this.enabled || token.toLowerCase() !== TOKENS.cNGN.toLowerCase()) return { ok: true };
    const have = await this.d.balance(TOKENS.cNGN, wallet);
    if (have >= need) return { ok: true };
    if (!sessionAllowsConversion(this.d.db, wallet)) return { ok: true }; // conversion off: the usual balance checks decide
    const short = need - have;
    let l: Levels; try { l = await this.d.levels(TOKENS.USDT, TOKENS.cNGN); } catch (e) { return { ok: false, reason: (e as Error).message }; }
    const first = l.levels[0];
    let sell = ceilDiv(short * first.sell * (10_000n + RULES.topupMarginBps), first.buy * 10_000n);
    if (sell < l.minSell) sell = l.minSell;
    const [usdt, allowed] = [await this.d.balance(TOKENS.USDT, wallet), await this.d.allowance(TOKENS.USDT, wallet)];
    if (usdt < sell) return { ok: false, reason: `not enough USD₮ to convert: needs about ${fmt6(sell)} USD₮, the wallet has ${fmt6(usdt)}` };
    if (allowed < sell) return { ok: false, reason: `your conversion limit is too low: ${fmt6(allowed)} USD₮ left, about ${fmt6(sell)} needed. Raise it in Wallet` };
    const r = await this.trade(owner, wallet, TOKENS.USDT, TOKENS.cNGN, sell, short, l, why);
    if (!r.ok) return r;
    for (let i = 0; i < 6; i++) { // the relay confirmed the swap; wait for the RPC to show the new balance
      if ((await this.d.balance(TOKENS.cNGN, wallet)) >= need) return r;
      await (this.d.sleep ?? ((ms) => new Promise((s) => setTimeout(s, ms))))(2_000);
    }
    return r;
  }

  /** Sell cNGN above what the owner must keep back to USD₮. */
  async sweep(owner: string, wallet: Address, keep: bigint, now = Math.floor(Date.now() / 1000)): Promise<ConvertResult & { skipped?: string }> {
    if (!this.enabled) return { ok: true, skipped: "no Textile key" };
    if (!sessionAllowsConversion(this.d.db, wallet, now)) return { ok: true, skipped: "conversion off" };
    if ((this.lastSweep.get(wallet.toLowerCase()) ?? 0) > now - RULES.sweepEverySec) return { ok: true, skipped: "swept recently" };
    this.lastSweep.set(wallet.toLowerCase(), now);
    const have = await this.d.balance(TOKENS.cNGN, wallet);
    if (have <= keep) return { ok: true, skipped: "nothing left over" };
    let l: Levels; try { l = await this.d.levels(TOKENS.cNGN, TOKENS.USDT); } catch (e) { return { ok: false, reason: (e as Error).message }; }
    const allowed = await this.d.allowance(TOKENS.cNGN, wallet);
    const sell = [have - keep, allowed, l.maxSell].reduce((a, b) => (a < b ? a : b));
    if (sell < l.minSell) return { ok: true, skipped: `left over ${fmt6(have - keep)} cNGN is below Textile's minimum or the conversion limit` };
    return this.trade(owner, wallet, TOKENS.cNGN, TOKENS.USDT, sell, 1n, l, `(left over beyond what your projects and reserves need)`);
  }
}

/** The real dependencies, against Celo mainnet and Textile. */
export function liveDeps(p: { db: Db; pc: any; apiKey?: string; swap: ConvertDeps["swap"]; alert: ConvertDeps["alert"] }): ConvertDeps {
  return {
    db: p.db, apiKey: p.apiKey, swap: p.swap, alert: p.alert,
    balance: async (token, wallet) => BigInt(await p.pc.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [wallet] })),
    allowance: async (token, wallet) => BigInt(await p.pc.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [wallet, CELO_REACTOR] })),
    levels: (sell, buy) => fetchLevels({ chainId: 42220, sellToken: sell, buyToken: buy, apiKey: p.apiKey }),
    quote: (sell, buy, amount, taker) => requestQuote({ chainId: 42220, sellToken: sell, buyToken: buy, sellAmount: amount, taker, apiKey: p.apiKey, maxTakerPays: amount }),
    submit: (rfqId, claim, tx) => submitTx(rfqId, claim, tx),
  };
}
