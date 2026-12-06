import { afterEach, describe, expect, it, vi } from "vitest";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";

const USDT = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e";
const CNGN = "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f";
// confirmPayment is mocked: the "chain" holds one USD₮ transfer to the owner and no cNGN transfer.
vi.mock("./paylinks", async (orig) => ({ ...(await orig<any>()),
  confirmPayment: async (_pc: any, p: any) => p.token.toLowerCase() === USDT.toLowerCase()
    ? { ok: true, payer: "0x00000000000000000000000000000000000000aa", amount: 7_000n, blockTime: 1_800_000_000, tagged: true, tag: "celo_a31db52de193" }
    : { ok: false, reason: "no payment to the owner's wallet in this transaction" } }));
const { buildServer } = await import("./server");
const { openDb } = await import("./db");
const { authMessage } = await import("./auth");

const owner = privateKeyToAccount(generatePrivateKey());
const operator = privateKeyToAccount(generatePrivateKey());
async function signed(acct: typeof owner, action: string, body: unknown, ts = Math.floor(Date.now() / 1000)) {
  return { signer: acct.address, ts, body, signature: await acct.signMessage({ message: authMessage(action, body, ts) }) };
}
function setup() {
  const db = openDb(":memory:");
  const fakeAgent: any = { sessionAddress: () => "0x0000000000000000000000000000000000000001", sessionPublicKey: () => "0x04" };
  return { db, ...buildServer({ db, c1: "0x103fe41ce2f630dccd1703a2e8b9d0878db9bf78", code: "celo_a31db52de193", master: `0x${"11".repeat(32)}`, pc: {} as any, agent: fakeAgent }) };
}
const levels = (sell: string, buy: string) => vi.fn(async () => new Response(JSON.stringify({ data: { pairs: [{ sellToken: USDT, buyToken: CNGN, minSellAmount: "1000000", maxSellAmount: "500000000", levels: [{ sellAmount: sell, buyAmount: buy }] }] } }), { status: 200 }));
afterEach(() => vi.unstubAllGlobals());

describe("D58: naira pay links can be paid in USD₮", () => {
  it("prices a cNGN amount in USD₮ at Textile's level, rounded up, and accepts the USD₮ payment", async () => {
    const { app, db } = setup();
    const p = await app.inject({ method: "POST", url: "/api/paylinks", payload: await signed(owner, "create-paylink", { label: "Keke daily", token: CNGN }) });
    const id = p.json().id;
    expect((await app.inject({ url: `/api/paylinks/${id}` })).json()).toMatchObject({ usdAlt: true, usdToken: USDT });
    vi.stubGlobal("fetch", levels("1000000", "1460000000")); // 1 USD₮ -> 1,460 cNGN
    const q = (await app.inject({ url: `/api/paylinks/${id}/usd?amount=10000000` })).json(); // 10 cNGN
    expect(q.usdt).toBe("6850"); // 10/1460 = 0.0068493 USD₮, rounded up to 6,850 atomic
    expect(q.ngnPerUsd).toBe(1460);
    const r = await app.inject({ method: "POST", url: `/api/paylinks/${id}/paid`, payload: { txHash: `0x${"ef".repeat(32)}` } });
    expect(r.statusCode).toBe(200);
    const rec = (await app.inject({ url: `/api/receipts/${r.json().receiptId}` })).json();
    expect(rec).toMatchObject({ symbol: "USDT", amount: "7000" });
    const ev = db.prepare("SELECT detail FROM events WHERE kind = 'PaymentReceived'").get() as any;
    expect(ev?.detail ?? "").toMatch(/paid in dollars/);
  });
  it("says so plainly when Textile's rate is unavailable", async () => {
    const { app } = setup();
    const id = (await app.inject({ method: "POST", url: "/api/paylinks", payload: await signed(owner, "create-paylink", { label: "x", token: CNGN }) })).json().id;
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const q = await app.inject({ url: `/api/paylinks/${id}/usd?amount=10000000` });
    expect(q.statusCode).toBe(503);
  });
  it("keeps agreement links in their own token: no dollar option and a USD₮ transfer is refused", async () => {
    const { app } = setup();
    const c = await app.inject({ method: "POST", url: "/api/agreements", payload: await signed(owner, "create-agreement", { kind: "rental", asset: "Keke 003", operator: operator.address, instalment: "9500000000", every: "day" }) });
    expect(c.statusCode).toBe(200);
    const id = c.json().paylinkId ?? c.json().paylink?.id ?? c.json().agreement?.paylink_id;
    expect(id).toBeTruthy();
    expect((await app.inject({ url: `/api/paylinks/${id}` })).json().usdAlt).toBe(false);
    expect((await app.inject({ url: `/api/paylinks/${id}/usd?amount=10000000` })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/api/paylinks/${id}/paid`, payload: { txHash: `0x${"ef".repeat(32)}` } })).statusCode).toBe(409);
  });
});
