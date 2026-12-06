import { describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import { CELO_REACTOR, type FirmQuote, type Levels } from "@tendr/textile";
import { TOKENS } from "@tendr/chain";
import { openDb } from "./db";
import { Converter, expectedBuy, RULES, sessionAllowsConversion, type ConvertDeps } from "./convert";

const W = "0xee74ba886b522bc62415476b9a9b3363c925ef9a" as Address;
const C1 = "0x103fe41ce2f630dccd1703a2e8b9d0878db9bf78";
const NOW = Math.floor(Date.now() / 1000);
const U = TOKENS.USDT, N = TOKENS.cNGN;
// 1 USD₮ = 1460 cNGN; minimum sells as on 6 Dec (V25).
const LV: Record<string, Levels> = {
  [`${U}${N}`]: { minSell: 1_000_000n, maxSell: 10n ** 12n, levels: [{ sell: 1_000_000n, buy: 1_460_000_000n }] },
  [`${N}${U}`]: { minSell: 1_461_126_000n, maxSell: 10n ** 15n, levels: [{ sell: 1_461_126_000n, buy: 998_765n }] },
};

function setup(o: { reactor?: boolean; usdt?: bigint; cngn?: bigint; allowU?: bigint; allowN?: bigint; worse?: bigint; key?: string | null; swapFails?: string } = {}) {
  const db = openDb(":memory:");
  const calls = [{ to: C1, signature: "pay(uint256,address,uint256,bytes32)" }, ...(o.reactor === false ? [] : [{ to: CELO_REACTOR }])];
  db.prepare("INSERT INTO sessions (wallet, key_address, serialized, expiry, revoked, warned) VALUES (?,?,?,?,0,0)")
    .run(W, "0x1", JSON.stringify({ walletAddress: W, permissions: { calls, spend: [] } }), Math.floor(Date.now() / 1000) + 86400);
  const bal: Record<string, bigint> = { [U]: o.usdt ?? 5_000_000n, [N]: o.cngn ?? 0n };
  const allow: Record<string, bigint> = { [U]: o.allowU ?? 10_000_000n, [N]: o.allowN ?? 10n ** 13n };
  const log = { quotes: [] as { sell: Address; amount: bigint }[], swaps: 0, alerts: [] as string[] };
  let pending: FirmQuote | null = null; let pendingSell: Address = U;
  const deps: ConvertDeps = {
    db, apiKey: o.key === null ? undefined : (o.key ?? "tx_live_test"),
    balance: async (t) => bal[t], allowance: async (t) => allow[t],
    levels: async (s, b) => LV[`${s}${b}`],
    quote: async (s, b, amount, taker) => {
      expect(taker).toBe(W); log.quotes.push({ sell: s, amount });
      const fair = expectedBuy(LV[`${s}${b}`], amount);
      pendingSell = s;
      return pending = { rfqId: "r", claimToken: "c", sellAmount: amount, buyAmount: fair - (fair * (o.worse ?? 0n)) / 10_000n, feeAmount: 0n, takerPays: amount,
        expiresAt: Date.now() + 60_000, reactor: CELO_REACTOR, approval: { to: s, data: "0x", value: "0", chainId: 42220 }, swap: { to: CELO_REACTOR, data: "0xabcd", value: "0", chainId: 42220 } };
    },
    swap: async (_w, tx) => {
      expect(tx.to).toBe(CELO_REACTOR);
      if (o.swapFails) return { ok: false, code: o.swapFails, message: "relay said no" };
      log.swaps++; const q = pending!; const buy = pendingSell === U ? N : U;
      bal[pendingSell] -= q.sellAmount; bal[buy] += q.buyAmount; allow[pendingSell] -= q.sellAmount;
      return { ok: true, txHash: `0x${"ab".repeat(32)}` as Hex };
    },
    submit: async () => 200,
    alert: async (_o, _k, _r, t) => { log.alerts.push(t); },
    sleep: async () => {},
  };
  return { c: new Converter(deps), db, bal, allow, log };
}

describe("automatic conversion: top-up before a payment (D54)", () => {
  it("does nothing when the wallet already holds enough cNGN", async () => {
    const t = setup({ cngn: 2_000_000_000n });
    expect(await t.c.topUp(W, W, N, 1_500_000_000n, "x")).toEqual({ ok: true });
    expect(t.log.quotes).toHaveLength(0);
  });
  it("buys just the shortfall plus the margin, never below Textile's minimum", async () => {
    const t = setup({ cngn: 500_000_000n });
    const r = await t.c.topUp(W, W, N, 3_500_000_000n, "to pay Garage");
    expect(r.ok).toBe(true);
    // short 3000 cNGN at 1460/USD₮ = 2.054795 USD₮, +1.5% = 2.085617
    expect(t.log.quotes[0]).toEqual({ sell: U, amount: 2_085_617n });
    expect(t.bal[N]).toBeGreaterThanOrEqual(3_500_000_000n);
    expect(t.log.alerts[0]).toMatch(/Converted 2\.09 USD₮ to 3,045\.00 cNGN on Textile to pay Garage/);
  });
  it("rounds a tiny shortfall up to the 1 USD₮ minimum", async () => {
    const t = setup({ cngn: 0n });
    await t.c.topUp(W, W, N, 100_000_000n, "x");
    expect(t.log.quotes[0].amount).toBe(1_000_000n);
  });
  it("stops when the wallet lacks USD₮", async () => {
    const t = setup({ usdt: 500_000n });
    const r = await t.c.topUp(W, W, N, 3_000_000_000n, "x");
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/not enough USD₮/) }); expect(t.log.swaps).toBe(0);
  });
  it("stops at the owner's onchain conversion limit", async () => {
    const t = setup({ allowU: 1_000_000n });
    const r = await t.c.topUp(W, W, N, 3_000_000_000n, "x");
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/conversion limit is too low/) }); expect(t.log.quotes).toHaveLength(0);
  });
  it("refuses a firm quote much worse than Textile's own level", async () => {
    const t = setup({ worse: RULES.maxSlippageBps + 1n });
    const r = await t.c.topUp(W, W, N, 3_000_000_000n, "x");
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/price moved/) }); expect(t.log.swaps).toBe(0);
  });
  it("accepts a quote inside the slippage bound", async () => {
    const t = setup({ worse: 100n });
    expect((await t.c.topUp(W, W, N, 3_000_000_000n, "x")).ok).toBe(true);
  });
  it("leaves things alone when the owner has not turned conversion on, or the server has no key", async () => {
    for (const t of [setup({ reactor: false }), setup({ key: null })]) {
      expect(await t.c.topUp(W, W, N, 3_000_000_000n, "x")).toEqual({ ok: true }); expect(t.log.quotes).toHaveLength(0);
    }
  });
  it("only converts for cNGN payments", async () => {
    const t = setup(); expect(await t.c.topUp(W, W, U, 3_000_000n, "x")).toEqual({ ok: true }); expect(t.log.quotes).toHaveLength(0);
  });
  it("reports a relay failure in plain words", async () => {
    const t = setup({ swapFails: "spend_limit_exceeded" });
    expect(await t.c.topUp(W, W, N, 3_000_000_000n, "x")).toMatchObject({ ok: false, reason: expect.stringMatching(/daily limit is used up/) });
  });
  it("two payments at once never both convert for the same shortfall", async () => {
    const t = setup({ cngn: 0n });
    await Promise.all([1, 2].map(() => t.c.serial(W, async () => {
      await t.c.topUp(W, W, N, 1_000_000_000n, "x"); t.bal[N] -= 1_000_000_000n; // pay
    })));
    // first buys 1 USD₮ (1460 cNGN), pays 1000; second sees 460, buys 1 USD₮ more: two trades, no third
    expect(t.log.swaps).toBe(2); expect(t.bal[N]).toBe(920_000_000n);
  });
});

describe("automatic conversion: sweep left-over cNGN to USD₮ (D54)", () => {
  it("sells only what is above the money it must keep", async () => {
    const t = setup({ cngn: 5_000_000_000n });
    const r = await t.c.sweep(W, W, 2_000_000_000n, NOW);
    expect(r.ok).toBe(true); expect(t.log.quotes[0]).toEqual({ sell: N, amount: 3_000_000_000n });
    expect(t.bal[N]).toBe(2_000_000_000n);
    expect(t.log.alerts[0]).toMatch(/Converted 3,000\.00 cNGN to .* USD₮ on Textile \(left over/);
  });
  it("skips a leftover below Textile's minimum", async () => {
    const t = setup({ cngn: 2_000_000_000n });
    expect(await t.c.sweep(W, W, 1_000_000_000n, NOW)).toMatchObject({ ok: true, skipped: expect.stringMatching(/below Textile's minimum/) });
    expect(t.log.quotes).toHaveLength(0);
  });
  it("never sells more than the owner's cNGN conversion limit", async () => {
    const t = setup({ cngn: 9_000_000_000n, allowN: 2_000_000_000n });
    await t.c.sweep(W, W, 0n, NOW);
    expect(t.log.quotes[0].amount).toBe(2_000_000_000n);
  });
  it("runs at most once every 6 hours per wallet", async () => {
    const t = setup({ cngn: 9_000_000_000n });
    await t.c.sweep(W, W, 0n, NOW); t.bal[N] = 9_000_000_000n;
    expect(await t.c.sweep(W, W, 0n, NOW + 3600)).toMatchObject({ skipped: "swept recently" });
    expect((await t.c.sweep(W, W, 0n, NOW + RULES.sweepEverySec + 1)).ok).toBe(true);
    expect(t.log.swaps).toBe(2);
  });
  it("needs the agent key to include conversion", async () => {
    const t = setup({ reactor: false, cngn: 9_000_000_000n });
    expect(await t.c.sweep(W, W, 0n, NOW)).toMatchObject({ skipped: "conversion off" });
  });
});

describe("sessionAllowsConversion", () => {
  it("is false for a revoked or expired session", () => {
    const t = setup();
    expect(sessionAllowsConversion(t.db, W)).toBe(true);
    expect(sessionAllowsConversion(t.db, W, Math.floor(Date.now() / 1000) + 2 * 86400)).toBe(false);
    t.db.prepare("UPDATE sessions SET revoked = 1").run();
    expect(sessionAllowsConversion(t.db, W)).toBe(false);
  });
});
