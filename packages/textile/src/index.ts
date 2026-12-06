// Textile FX keyless RFQ wrapper. Every field is from fx-docs.textilecredit.com/api/v2 (see docs/VERIFIED.md V8).
import { randomBytes } from "node:crypto";
import type { Address, Hex } from "viem";

export const TEXTILE_API = "https://api.textilecredit.com/v2";
export const CELO_REACTOR = "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3" as const;
export const MIN_SELL_USDT = 1_000_000n; // 1.00 USDT, /v2/rfq/levels minSellAmount (V8)

export type TxReq = { to: Address; data: Hex; value: string; chainId: number };
export type FirmQuote = {
  rfqId: string;
  claimToken: string;
  sellAmount: bigint;
  buyAmount: bigint;
  feeAmount: bigint;
  takerPays: bigint;
  expiresAt: number; // ms
  reactor: Address;
  approval: TxReq;
  swap: TxReq;
};

export type TypedDataSigner = (args: {
  domain: { name: string; version: string; chainId: number };
  types: { TakerControl: { name: string; type: string }[] };
  primaryType: "TakerControl";
  message: { taker: Address; chainId: bigint; nonce: Hex; issuedAt: bigint };
}) => Promise<Hex>;

export async function takerProof(taker: Address, chainId: number, sign: TypedDataSigner, now = Date.now()) {
  const nonce = `0x${randomBytes(32).toString("hex")}` as Hex;
  const signature = await sign({
    domain: { name: "Textile Taker Control", version: "1", chainId },
    types: { TakerControl: [
      { name: "taker", type: "address" }, { name: "chainId", type: "uint256" },
      { name: "nonce", type: "bytes32" }, { name: "issuedAt", type: "uint256" },
    ] },
    primaryType: "TakerControl",
    message: { taker, chainId: BigInt(chainId), nonce, issuedAt: BigInt(now) },
  });
  return { nonce, issuedAt: now, signature };
}

export class TextileError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown) { super(message); }
}

type Fetch = typeof fetch;

/** Firm quote, sell exact USDT for cNGN (or any listed pair). Throws on no_quote or HTTP error. */
export async function requestQuote(p: {
  chainId: number; sellToken: Address; buyToken: Address; sellAmount: bigint; taker: Address;
  /** Keyless: the taker signs a TakerControl proof. With a partner key (trades:write) no proof is sent (V25). */
  sign?: TypedDataSigner; apiKey?: string; fetchImpl?: Fetch; maxTakerPays: bigint;
}): Promise<FirmQuote> {
  if (p.sellAmount < MIN_SELL_USDT) throw new Error(`sellAmount below Textile minimum ${MIN_SELL_USDT}`);
  if (!p.apiKey && !p.sign) throw new Error("a Textile quote needs an API key or the taker's signature");
  const f = p.fetchImpl ?? fetch;
  const proof = p.apiKey ? undefined : await takerProof(p.taker, p.chainId, p.sign!);
  // includeAttribution stays off: our own ERC-8021 tag (added by the Altana client) is the only one.
  const res = await f(`${TEXTILE_API}/rfq/request`, {
    method: "POST",
    headers: p.apiKey ? { "content-type": "application/json", authorization: `Bearer ${p.apiKey}` } : { "content-type": "application/json" },
    signal: AbortSignal.timeout(75_000),
    body: JSON.stringify({
      chainId: p.chainId, sellToken: p.sellToken, buyToken: p.buyToken,
      sellAmount: p.sellAmount.toString(), taker: p.taker, ...(proof ? { takerProof: proof } : {}),
    }),
  });
  const body = (await res.json().catch(() => null)) as any;
  if (!res.ok) throw new TextileError(`Textile HTTP ${res.status}: ${body?.error?.code ?? "unknown"} ${body?.error?.details?.reason ?? ""}`.trim(), res.status, body);
  const d = body?.data;
  if (d?.status !== "quoted") throw new TextileError(`Textile no quote: ${d?.reason ?? d?.status ?? "unknown"}`, res.status, body);
  const q = d.quote;
  const out: FirmQuote = {
    rfqId: d.rfqId, claimToken: d.claimToken,
    sellAmount: BigInt(q.sellAmount), buyAmount: BigInt(q.buyAmount), feeAmount: BigInt(q.feeAmount),
    takerPays: BigInt(q.takerPays), expiresAt: Date.parse(q.expiresAt), reactor: q.reactor,
    approval: d.transactions.approval, swap: d.transactions.swap,
  };
  checkQuote(out, p.maxTakerPays);
  return out;
}

/** Deterministic safety checks before anything is signed. */
export function checkQuote(q: FirmQuote, maxTakerPays: bigint, now = Date.now()) {
  if (q.takerPays > maxTakerPays) throw new Error(`takerPays ${q.takerPays} above allowed ${maxTakerPays}`);
  if (q.reactor.toLowerCase() !== CELO_REACTOR.toLowerCase()) throw new Error(`unexpected reactor ${q.reactor}`);
  if (q.swap.to.toLowerCase() !== q.reactor.toLowerCase()) throw new Error("swap.to is not the reactor");
  if (BigInt(q.swap.value ?? "0") !== 0n) throw new Error("swap carries native value");
  if (!Number.isFinite(q.expiresAt)) throw new Error("quote expiry unreadable");
  if (now > q.expiresAt - 3_000) throw new Error("quote expired; request a new one");
  if (q.buyAmount <= 0n) throw new Error("quote buys nothing");
}

/** Optional: tell Textile the hash. Settlement is reconciled from chain, so failure here is non-fatal. */
export async function submitTx(rfqId: string, claimToken: string, txHash: Hex, fetchImpl: Fetch = fetch) {
  const r = await fetchImpl(`${TEXTILE_API}/rfq/${rfqId}/submit`, {
    method: "POST", headers: { "content-type": "application/json", "X-Rfq-Claim": claimToken },
    body: JSON.stringify({ txHash }),
  });
  return r.status;
}

export type Levels = { minSell: bigint; maxSell: bigint; levels: { sell: bigint; buy: bigint }[] };

/** Indicative price levels for one pair (GET /v2/rfq/levels, V22). Used to size a trade and to sanity-check a firm quote. */
export async function fetchLevels(p: { chainId: number; sellToken: Address; buyToken: Address; apiKey?: string; fetchImpl?: Fetch }): Promise<Levels> {
  const f = p.fetchImpl ?? fetch;
  const res = await f(`${TEXTILE_API}/rfq/levels?chainId=${p.chainId}&sellToken=${p.sellToken}&buyToken=${p.buyToken}`, {
    headers: p.apiKey ? { authorization: `Bearer ${p.apiKey}` } : {}, signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => null)) as any;
  if (!res.ok) throw new TextileError(`Textile levels HTTP ${res.status}`, res.status, body);
  const pair = (body?.data?.pairs ?? []).find((x: any) => x.sellToken?.toLowerCase() === p.sellToken.toLowerCase() && x.buyToken?.toLowerCase() === p.buyToken.toLowerCase());
  if (!pair?.levels?.length) throw new TextileError("Textile has no price for this pair right now", res.status, body);
  return { minSell: BigInt(pair.minSellAmount), maxSell: BigInt(pair.maxSellAmount),
    levels: pair.levels.map((l: any) => ({ sell: BigInt(l.sellAmount), buy: BigInt(l.buyAmount) })) };
}
