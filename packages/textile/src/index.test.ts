import { describe, expect, it } from "vitest";
import { checkQuote, CELO_REACTOR, fetchLevels, requestQuote, type FirmQuote } from "./index";

const base = (): FirmQuote => ({
  rfqId: "rfq_x", claimToken: "rfqc_x", sellAmount: 1_000_000n, buyAmount: 1_447_000_000n, feeAmount: 199n,
  takerPays: 1_000_000n, expiresAt: Date.now() + 50_000, reactor: CELO_REACTOR,
  approval: { to: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", data: "0x095ea7b3", value: "0", chainId: 42220 },
  swap: { to: CELO_REACTOR, data: "0x1234", value: "0", chainId: 42220 },
});
const sign = async () => "0x" as const;

describe("checkQuote", () => {
  it("accepts a sane quote", () => expect(() => checkQuote(base(), 1_000_000n)).not.toThrow());
  it("rejects takerPays above the allowed amount", () => expect(() => checkQuote({ ...base(), takerPays: 1_000_001n }, 1_000_000n)).toThrow(/above/));
  it("rejects an unknown reactor", () => expect(() => checkQuote({ ...base(), reactor: "0x0000000000000000000000000000000000000001" }, 1_000_000n)).toThrow(/reactor/));
  it("rejects swap.to not equal to the reactor", () => expect(() => checkQuote({ ...base(), swap: { ...base().swap, to: "0x0000000000000000000000000000000000000002" } }, 1_000_000n)).toThrow(/swap.to/));
  it("rejects an expired quote", () => expect(() => checkQuote({ ...base(), expiresAt: Date.now() - 1 }, 1_000_000n)).toThrow(/expired/));
  it("rejects an unreadable expiry (the Phase 0 NaN bug)", () => expect(() => checkQuote({ ...base(), expiresAt: NaN }, 1_000_000n)).toThrow(/unreadable/));
});

describe("requestQuote", () => {
  const args = { chainId: 42220, sellToken: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", buyToken: "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f", taker: "0xeE74ba886b522bC62415476B9A9B3363C925ef9A", sign, maxTakerPays: 1_000_000n } as const;
  it("refuses below the 1.00 USDT minimum without calling the API", async () => {
    let called = false;
    await expect(requestQuote({ ...args, sellAmount: 999_999n, fetchImpl: (async () => { called = true; return new Response(); }) as never })).rejects.toThrow(/minimum/);
    expect(called).toBe(false);
  });
  it("surfaces no_quote as an error", async () => {
    const f = (async () => new Response(JSON.stringify({ data: { status: "no_quote", reason: "no_makers_online" } }), { status: 200 })) as never;
    await expect(requestQuote({ ...args, sellAmount: 1_000_000n, fetchImpl: f })).rejects.toThrow(/no_makers_online/);
  });
  it("surfaces proof errors", async () => {
    const f = (async () => new Response(JSON.stringify({ error: { code: "unauthorized", details: { reason: "proof_of_control_stale" } } }), { status: 401 })) as never;
    await expect(requestQuote({ ...args, sellAmount: 1_000_000n, fetchImpl: f })).rejects.toThrow(/401.*proof_of_control_stale/);
  });
  it("with an API key sends a Bearer header and no takerProof", async () => {
    let seen: any;
    const f = (async (_u: string, init: any) => { seen = init; return new Response(JSON.stringify({ data: { status: "no_quote", reason: "x" } }), { status: 200 }); }) as never;
    await expect(requestQuote({ ...args, sign: undefined, apiKey: "tx_live_test", sellAmount: 1_000_000n, fetchImpl: f })).rejects.toThrow();
    expect(seen.headers.authorization).toBe("Bearer tx_live_test");
    expect(JSON.parse(seen.body).takerProof).toBeUndefined();
  });
  it("refuses with neither a key nor a signer", async () => {
    await expect(requestQuote({ ...args, sign: undefined, sellAmount: 1_000_000n })).rejects.toThrow(/API key or the taker/);
  });
  it("parses an ISO expiresAt into ms", async () => {
    const exp = new Date(Date.now() + 40_000).toISOString();
    const f = (async () => new Response(JSON.stringify({ data: { status: "quoted", rfqId: "r", claimToken: "c",
      quote: { sellAmount: "1000000", buyAmount: "1447000000", feeAmount: "199", takerPays: "1000000", expiresAt: exp, reactor: CELO_REACTOR },
      transactions: { approval: base().approval, swap: base().swap } } }), { status: 200 })) as never;
    const q = await requestQuote({ ...args, sellAmount: 1_000_000n, fetchImpl: f });
    expect(q.expiresAt).toBe(Date.parse(exp));
  });
});

describe("fetchLevels", () => {
  it("reads the minimum and levels for the pair", async () => {
    const f = (async () => new Response(JSON.stringify({ data: { pairs: [{ sellToken: "0xf6829d7393dae24509eb1e52ee8e572e2e271a4f", buyToken: "0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e",
      minSellAmount: "1461126000", maxSellAmount: "9", levels: [{ sellAmount: "1461126000", buyAmount: "998765" }] }] } }), { status: 200 })) as never;
    const l = await fetchLevels({ chainId: 42220, sellToken: "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f", buyToken: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", fetchImpl: f });
    expect(l.minSell).toBe(1461126000n); expect(l.levels[0].buy).toBe(998765n);
  });
});
