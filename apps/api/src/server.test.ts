import { describe, expect, it } from "vitest";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { buildServer, tick } from "./server";
import { openDb } from "./db";
import { authMessage } from "./auth";

const C1 = "0x103fe41ce2f630dccd1703a2e8b9d0878db9bf78" as const;
const owner = privateKeyToAccount(generatePrivateKey());
const operator = privateKeyToAccount(generatePrivateKey());
const garage = "0x207E55dD33425f49EDcF15BF39f9336dc59dD446";

function setup(payOk = true, reader: any = null, understander: any = null, dbIn?: ReturnType<typeof openDb>, converter?: any) {
  const db = dbIn ?? openDb(":memory:");
  const calls: string[] = [];
  const fakeAgent: any = { sessionAddress: () => "0x0000000000000000000000000000000000000001", sessionPublicKey: () => "0x04",
    pay: async () => { calls.push("pay"); return payOk ? { ok: true, txHash: `0x${"ab".repeat(32)}` } : { ok: false, code: "unknown", message: "0xa0a30653. Try again" }; },
    release: async () => ({ ok: true, txHash: `0x${"cd".repeat(32)}` }) };
  const fakePc: any = { readContract: async ({ functionName }: any) => functionName === "balanceOf" ? 250_000_000n : functionName === "mandates"
    ? [owner.address, "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f", 150_000_000n, 250_000_000n, 604800n, 9_999_999_999n, 0n, 0n, false, false] : true };
  const s = buildServer({ db, c1: C1, code: "celo_a31db52de193", master: `0x${"11".repeat(32)}`, pc: fakePc, agent: fakeAgent, reader, understander, converter });
  db.prepare("INSERT OR IGNORE INTO sessions (wallet, key_address, serialized, expiry) VALUES (?,?,?,?)").run(owner.address.toLowerCase(), "0x01", "{}", 9_999_999_999);
  return { ...s, calls };
}
async function signed(acct: typeof owner, action: string, body: unknown, ts = Math.floor(Date.now() / 1000)) {
  return { signer: acct.address, ts, body, signature: await acct.signMessage({ message: authMessage(action, body, ts) }) };
}

describe("api", () => {
  it("rejects an unsigned or wrongly signed write", async () => {
    const { app } = setup();
    const bad = { ...(await signed(owner, "create-paylink", { label: "x" })), signer: operator.address };
    expect((await app.inject({ method: "POST", url: "/api/paylinks", payload: bad })).statusCode).toBe(401);
  });
  it("rejects a replayed signature", async () => {
    const { app } = setup();
    const p = await signed(owner, "create-paylink", { label: "Daily" });
    expect((await app.inject({ method: "POST", url: "/api/paylinks", payload: p })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/api/paylinks", payload: p })).statusCode).toBe(409);
  });
  it("registers a mandate from onchain config, pays an approved garage, blocks an unknown one", async () => {
    const { app, calls, db } = setup();
    const reg = await app.inject({ method: "POST", url: "/api/mandates", payload: await signed(owner, "register-mandate", { requireInvoice: false, c1Id: "1", operator: operator.address, mode: "vehicle", label: "Toyota repairs", approvalThreshold: "120000000", payees: [{ address: garage, label: "Mama Bisi Garage" }] }) });
    expect(reg.json()).toEqual({ id: "m_1" });
    const ok = await app.inject({ method: "POST", url: "/api/requests", payload: await signed(operator, "request-payment", { mandateId: "m_1", payee: garage, amount: "100000000", nonce: "a" }) });
    expect(ok.json().state).toBe("Paid");
    const bad = await app.inject({ method: "POST", url: "/api/requests", payload: await signed(operator, "request-payment", { mandateId: "m_1", payee: "0x49D9F8925Fd486DD020E22dd7EeEb955EFf06B51", amount: "1000000", nonce: "b" }) });
    expect(bad.json()).toMatchObject({ state: "Blocked", reason: "payee not on the approved list" });
    expect(calls).toEqual(["pay"]);
    const kinds = (db.prepare("SELECT kind FROM events").all() as any[]).map((e) => e.kind);
    expect(kinds).toEqual(["Paid", "Blocked"]);
  });
  it("automatic conversion (D54): tops up before paying; a failed conversion blocks and pays nothing", async () => {
    const asks: any[] = []; let fail = true;
    const conv = { enabled: true, serial: (_w: string, f: () => Promise<unknown>) => f(),
      topUp: async (...a: any[]) => { asks.push(a); return fail ? { ok: false, reason: "not enough USD₮ to convert: needs about 1.00 USD₮, the wallet has 0.20" } : { ok: true }; } };
    const { app, calls } = setup(true, null, null, undefined, conv);
    await app.inject({ method: "POST", url: "/api/mandates", payload: await signed(owner, "register-mandate", { requireInvoice: false, c1Id: "1", operator: operator.address, mode: "vehicle", label: "Toyota repairs", approvalThreshold: "120000000", payees: [{ address: garage, label: "Mama Bisi Garage" }] }) });
    const r1 = await app.inject({ method: "POST", url: "/api/requests", payload: await signed(operator, "request-payment", { mandateId: "m_1", payee: garage, amount: "100000000", nonce: "a" }) });
    expect(r1.json()).toMatchObject({ state: "Blocked", reason: expect.stringMatching(/^automatic conversion failed: not enough USD₮/) });
    expect(calls).toEqual([]);
    expect(asks[0]).toEqual([owner.address.toLowerCase(), owner.address.toLowerCase(), "0xf6829d7393dae24509eb1e52ee8e572e2e271a4f", 100_000_000n, "to pay Mama Bisi Garage"]);
    fail = false;
    const r2 = await app.inject({ method: "POST", url: "/api/requests", payload: await signed(operator, "request-payment", { mandateId: "m_1", payee: garage, amount: "100000000", nonce: "b" }) });
    expect(r2.json().state).toBe("Paid"); expect(calls).toEqual(["pay"]);
  });
  it("refuses a mandate owned by another wallet", async () => {
    const { app } = setup();
    const r = await app.inject({ method: "POST", url: "/api/mandates", payload: await signed(operator, "register-mandate", { requireInvoice: false, c1Id: "1", operator: operator.address, mode: "vehicle", payees: [] }) });
    expect(r.statusCode).toBe(403);
  });
  it("above threshold waits for the owner, then pays on approval", async () => {
    const { app } = setup();
    await app.inject({ method: "POST", url: "/api/mandates", payload: await signed(owner, "register-mandate", { requireInvoice: false, c1Id: "1", operator: operator.address, mode: "shop", approvalThreshold: "80000000", payees: [{ address: garage, label: "Supplier" }] }) });
    const r = await app.inject({ method: "POST", url: "/api/requests", payload: await signed(operator, "request-payment", { mandateId: "m_1", payee: garage, amount: "90000000", nonce: "c" }) });
    expect(r.json().state).toBe("PendingApproval");
    const no = await app.inject({ method: "POST", url: `/api/requests/${r.json().requestId.slice(0, 10)}/approve`, payload: await signed(operator, "approve", {}) });
    expect(no.statusCode).toBe(403);
    const yes = await app.inject({ method: "POST", url: `/api/requests/${r.json().requestId.slice(0, 10)}/approve`, payload: await signed(owner, "approve", {}) });
    expect(yes.json().state).toBe("Paid");
  });
  it("missed expected payment raises one alert per due date", async () => {
    const { app, db } = setup();
    await app.inject({ method: "POST", url: "/api/paylinks", payload: await signed(owner, "create-paylink", { label: "Keke daily", expectedAmount: "5000000", every: "day" }) });
    const later = Math.floor(Date.now() / 1000) + 2 * 86400;
    await tick(db, later); await tick(db, later);
    expect((db.prepare("SELECT COUNT(*) n FROM events WHERE kind = 'MissedPayment'").get() as any).n).toBe(1);
  });
  it("agreements: owner creates, only the operator confirms the exact terms, only the owner approves breaks", async () => {
    const { app, db } = setup();
    const c = await app.inject({ method: "POST", url: "/api/agreements", payload: await signed(owner, "create-agreement", { kind: "hire-purchase", asset: "Keke 003", operator: operator.address, total: "3800000000000", instalment: "9500000000", every: "day", grace: 2, maintenance: "shared" }) });
    expect(c.statusCode).toBe(200);
    const { id, paylinkId } = c.json();
    const v = (await app.inject({ method: "GET", url: `/api/agreements/${id}` })).json();
    expect(v).toMatchObject({ confirmed: false, paylink_id: paylinkId, progress: { status: "NotStarted", paid: "0", outstanding: "3800000000000", periodsTotal: 400 } });
    expect(v.terms).toContain("Completing payments does not by itself transfer legal ownership");
    const pl = (await app.inject({ method: "GET", url: `/api/paylinks/${paylinkId}` })).json();
    expect(pl).toMatchObject({ expected_amount: "9500000000", every: "day" });
    // owner cannot confirm for the operator
    expect((await app.inject({ method: "POST", url: `/api/agreements/${id}/confirm`, payload: await signed(owner, "confirm-agreement", { termsHash: v.terms_hash }) })).statusCode).toBe(403);
    // operator signing other terms is refused
    expect((await app.inject({ method: "POST", url: `/api/agreements/${id}/confirm`, payload: await signed(operator, "confirm-agreement", { termsHash: `0x${"00".repeat(32)}` }) })).statusCode).toBe(409);
    const ok = await app.inject({ method: "POST", url: `/api/agreements/${id}/confirm`, payload: await signed(operator, "confirm-agreement", { termsHash: v.terms_hash }) });
    expect(ok.json().confirmed).toBe(true);
    expect((await app.inject({ method: "POST", url: `/api/agreements/${id}/break`, payload: await signed(operator, "agreement-break", { periods: 3 }) })).statusCode).toBe(403);
    const b = await app.inject({ method: "POST", url: `/api/agreements/${id}/break`, payload: await signed(owner, "agreement-break", { periods: 3 }) });
    expect(b.json().breaks).toBe(3);
    const kinds = (db.prepare("SELECT kind FROM events").all() as any[]).map((e) => e.kind);
    expect(kinds).toEqual(["AgreementCreated", "AgreementConfirmed", "AgreementBreak"]);
  });
  it("agreements: rejects bad terms", async () => {
    const { app } = setup();
    const bad = async (body: any) => app.inject({ method: "POST", url: "/api/agreements", payload: await signed(owner, "create-agreement", body) });
    expect((await bad({ kind: "loan", operator: operator.address, instalment: "1", total: "2", every: "day" })).statusCode).toBe(400);
    expect((await bad({ kind: "hire-purchase", operator: operator.address, instalment: "5", total: "2", every: "day" })).statusCode).toBe(400);
    expect((await bad({ kind: "hire-purchase", operator: owner.address, instalment: "1", total: "2", every: "day" })).statusCode).toBe(400);
    expect((await bad({ kind: "rental", operator: operator.address, instalment: "1", every: "month" })).statusCode).toBe(400);
  });
  it("daily report goes once per day to a linked owner, only with activity", async () => {
    const { db } = setup();
    const w = owner.address.toLowerCase(); const sent: string[] = [];
    const { setSender } = await import("./notify"); setSender(async (_c, text) => { sent.push(text); });
    db.prepare("INSERT INTO users (wallet, telegram_chat_id) VALUES (?, '42')").run(w);
    const day = Date.UTC(2026, 11, 5) / 1000;
    db.prepare("INSERT INTO paylinks (id, owner, label, token, created_at) VALUES ('pl', ?, 'Shop takings', '0xf6829d7393dae24509eb1e52ee8e572e2e271a4f', 0)").run(w);
    db.prepare("INSERT INTO receipts (id, paylink_id, tx_hash, payer, amount, token, block_time) VALUES ('r', 'pl', '0x9', '0x1111111111111111111111111111111111111111', '2500000', '0xf6829d7393dae24509eb1e52ee8e572e2e271a4f', ?)").run(day - 3600);
    await tick(db, day + 60); await tick(db, day + 120);
    setSender(null);
    expect(sent.filter((x) => x.startsWith("Yesterday"))).toHaveLength(1);
    expect(sent[0]).toContain("cNGN: in 2.5, out 0, net 2.5");
  });
  it("invoices: required by default, must match the amount, duplicates blocked", async () => {
    const { app, calls } = setup();
    await app.inject({ method: "POST", url: "/api/mandates", payload: await signed(owner, "register-mandate", { c1Id: "1", operator: operator.address, mode: "vehicle", label: "Keke repairs", approvalThreshold: "150000000", payees: [{ address: garage, label: "Mama Bisi Garage" }] }) });
    const req = async (body: any, nonce: string) => (await app.inject({ method: "POST", url: "/api/requests", payload: await signed(operator, "request-payment", { mandateId: "m_1", payee: garage, nonce, ...body }) })).json();
    expect(await req({ amount: "18000000" }, "1")).toMatchObject({ state: "Blocked", reason: "invoice required: add the invoice number and amount" });
    expect(await req({ amount: "18000000", invoiceNumber: "INV-42", invoiceAmount: "17000000" }, "2")).toMatchObject({ state: "Blocked", reason: "amount does not match the invoice" });
    expect(await req({ amount: "18000000", invoiceNumber: "INV-42", invoiceAmount: "18000000" }, "3")).toMatchObject({ state: "Paid" });
    expect(await req({ amount: "18000000", invoiceNumber: "inv 42", invoiceAmount: "18000000" }, "4")).toMatchObject({ state: "Blocked", reason: "duplicate invoice: INV42 from this payee was already paid" });
    expect(calls).toEqual(["pay"]);
  });
  it("credit sales: only named staff record them; over a limit waits for the owner; owner decides", async () => {
    const { app, db } = setup();
    const post = async (url: string, who: typeof owner, action: string, body: any) => app.inject({ method: "POST", url, payload: await signed(who, action, body) });
    const W = owner.address;
    expect((await post("/api/credits", operator, "record-credit", { owner: W, customer: "Mama Nkechi", amount: "5000000" })).statusCode).toBe(403);
    expect((await post("/api/credit-policy", owner, "credit-policy", { staff: operator.address, totalCap: "10000000", perCustomerCap: "6000000" })).statusCode).toBe(200);
    const a = (await post("/api/credits", operator, "record-credit", { owner: W, customer: "Mama Nkechi", amount: "5000000", dueDays: 7 })).json();
    expect(a).toMatchObject({ state: "Approved", outstanding: "5000000", settled: false });
    const pl = (await app.inject({ method: "GET", url: `/api/paylinks/${a.paylink_id}` })).json();
    expect(pl).toMatchObject({ label: "Credit: Mama Nkechi", expected_amount: "5000000" });
    const b = (await post("/api/credits", operator, "record-credit", { owner: W, customer: "mama nkechi", amount: "2000000" })).json();
    expect(b).toMatchObject({ state: "PendingApproval", reason: "over this customer's credit limit" });
    expect((await post(`/api/credits/${b.id}/decide`, operator, "decide-credit", { approve: true })).statusCode).toBe(403);
    expect((await post(`/api/credits/${b.id}/decide`, owner, "decide-credit", { approve: false })).json().state).toBe("Rejected");
    // repayment through the credit's pay link reduces the balance
    db.prepare("INSERT INTO receipts (id, paylink_id, tx_hash, payer, amount, token, block_time) VALUES ('rp', ?, '0x77', '0x1111111111111111111111111111111111111111', '5000000', ?, 1)").run(a.paylink_id, a.token);
    expect((await app.inject({ method: "GET", url: `/api/credits/${a.id}` })).json()).toMatchObject({ outstanding: "0", settled: true });
  });
  it("refunds: only against a confirmed payment, not above it, only owner or staff, owner rejects", async () => {
    const { app, db } = setup();
    const post = async (url: string, who: typeof owner, action: string, body: any) => app.inject({ method: "POST", url, payload: await signed(who, action, body) });
    const W = owner.address.toLowerCase(); const T = "0xf6829d7393dae24509eb1e52ee8e572e2e271a4f";
    db.prepare("INSERT INTO paylinks (id, owner, label, token, created_at) VALUES ('pl', ?, 'Takings', ?, 0)").run(W, T);
    db.prepare("INSERT INTO receipts (id, paylink_id, tx_hash, payer, amount, token, block_time) VALUES ('rc', 'pl', '0x88', '0x2222222222222222222222222222222222222222', '3000000', ?, 1)").run(T);
    expect((await post("/api/refunds", operator, "request-refund", { receiptId: "rc", amount: "1000000", reason: "wrong size" })).statusCode).toBe(403);
    expect((await post("/api/refunds", owner, "request-refund", { receiptId: "nope", amount: "1", reason: "x" })).json().error).toBe("refunds are only for payments tendr confirmed");
    expect((await post("/api/refunds", owner, "request-refund", { receiptId: "rc", amount: "3000001", reason: "x" })).json().error).toBe("refund would be more than the original payment");
    const f = (await post("/api/refunds", owner, "request-refund", { receiptId: "rc", amount: "2000000", reason: "returned item" })).json();
    expect(f.state).toBe("PendingApproval");
    expect((await post("/api/refunds", owner, "request-refund", { receiptId: "rc", amount: "1000001", reason: "again" })).json().error).toBe("refund would be more than the original payment");
    expect((await post(`/api/refunds/${f.id}/reject`, operator, "reject-refund", {})).statusCode).toBe(403);
    expect((await post(`/api/refunds/${f.id}/reject`, owner, "reject-refund", {})).json().state).toBe("Rejected");
  });
  it("reserves: a payment that would dip into protected money is blocked before the agent pays", async () => {
    const { app, calls } = setup();
    const post = async (url: string, who: typeof owner, action: string, body: any) => app.inject({ method: "POST", url, payload: await signed(who, action, body) });
    await post("/api/mandates", owner, "register-mandate", { requireInvoice: false, c1Id: "1", operator: operator.address, mode: "vehicle", approvalThreshold: "150000000", payees: [{ address: garage, label: "Garage" }] });
    // wallet holds 250 cNGN (fake chain); 200 protected for other uses leaves a 50 surplus
    expect((await post("/api/reserves", owner, "set-reserves", { token: "cNGN", reserves: [{ name: "restocking", amount: "150000000" }, { name: "emergency", amount: "50000000" }] })).statusCode).toBe(200);
    const over = (await post("/api/requests", operator, "request-payment", { mandateId: "m_1", payee: garage, amount: "60000000", nonce: "r1" })).json();
    expect(over).toMatchObject({ state: "Blocked", reason: "would dip into protected money (restocking, emergency)" });
    const ok = (await post("/api/requests", operator, "request-payment", { mandateId: "m_1", payee: garage, amount: "50000000", nonce: "r2" })).json();
    expect(ok.state).toBe("Paid");
    expect(calls).toEqual(["pay"]);
    const a = (await app.inject({ method: "GET", url: `/api/owner/${owner.address}/allocation` })).json();
    expect(a[0]).toMatchObject({ symbol: "cNGN", balance: "250000000", surplus: "50000000" });
  });
  it("drafts a request from an invoice photo: operator only, photo must match the signature, payment still goes through the engine", async () => {
    const { createHash } = await import("node:crypto");
    let calls = 0;
    const reader = async () => { calls++; return { payee_name: "MAMA BISI GARAGE LTD", invoice_number: "INV-77", total: "1,250.50", currency: "NGN", line_items: [] }; };
    const { app } = setup(true, reader);
    await app.inject({ method: "POST", url: "/api/mandates", payload: await signed(owner, "register-mandate", { requireInvoice: false, c1Id: "1", operator: operator.address, mode: "vehicle", payees: [{ address: garage, label: "Mama Bisi Garage" }] }) });
    const image = Buffer.from("fake-jpeg").toString("base64"); const imageHash = createHash("sha256").update(image).digest("hex");
    let n = 0;
    const send = async (acct: typeof owner, img = image) => app.inject({ method: "POST", url: "/api/mandates/m_1/draft-from-photo", payload: { ...(await signed(acct, "draft-from-photo", { mandateId: "m_1", imageHash }, Math.floor(Date.now() / 1000) - n++)), image: img, mediaType: "image/jpeg" } });
    expect((await send(owner)).statusCode).toBe(403);
    expect((await send(operator, Buffer.from("other").toString("base64"))).statusCode).toBe(400);
    const d = (await send(operator)).json();
    expect(d).toMatchObject({ payee: garage.toLowerCase(), amount: "1250500000", invoiceNumber: "INV-77", notes: [] });
    expect(calls).toBe(1);
    const off = setup();
    expect((await off.app.inject({ method: "GET", url: "/api/features" })).json()).toEqual({ invoicePhoto: false, freeWording: false, model: null });
  });
  it("stock: owner adds an item, staff record stock and sales, restock and count alerts fire, sales compared with takings", async () => {
    const { app, db } = setup();
    let t = Math.floor(Date.now() / 1000); const sg = (a: typeof owner, act: string, b: unknown) => signed(a, act, b, t--);
    await app.inject({ method: "POST", url: "/api/mandates", payload: await sg(owner, "register-mandate", { requireInvoice: false, c1Id: "1", operator: operator.address, mode: "shop", payees: [] }) });
    const { id } = (await app.inject({ method: "POST", url: "/api/items", payload: await sg(owner, "create-item", { name: "Rice 50kg", unit: "bags", restockAt: 3, sellPrice: "60000000" }) })).json();
    const move = async (a: typeof owner, b: any) => app.inject({ method: "POST", url: "/api/stock", payload: await sg(a, "stock-move", { itemId: id, ...b }) });
    expect((await move(privateKeyToAccount(generatePrivateKey()), { kind: "in", qty: 5, unitCost: "50000000", supplier: "Ade" })).statusCode).toBe(403);
    expect((await move(operator, { kind: "in", qty: 5, unitCost: "50000000", supplier: "Ade" })).json().onHand).toBe(5);
    expect((await move(operator, { kind: "sale", qty: 9 })).statusCode).toBe(400);
    expect((await move(operator, { kind: "sale", qty: 1, price: "0" })).statusCode).toBe(400);
    expect((await move(operator, { kind: "sale", qty: 2 })).json().onHand).toBe(3);
    expect((await move(operator, { kind: "count", qty: 2 })).json().onHand).toBe(2);
    const kinds = (db.prepare("SELECT kind FROM events").all() as any[]).map((e) => e.kind);
    expect(kinds.filter((k) => k === "Restock")).toHaveLength(1);
    expect(kinds).toContain("StockCountDiffers");
    const v = (await app.inject({ method: "GET", url: `/api/owner/${owner.address}/stock` })).json();
    expect(v.items[0]).toMatchObject({ onHand: 2, low: true, suppliers: [{ supplier: "Ade", unitCost: "50000000" }] });
    expect(v).toMatchObject({ recordedSales: "120000000", takings: "0", difference: "-120000000" });
    // the staff page says who may record: the shop operator yes, a stranger no
    const ask = async (who: string) => (await app.inject({ method: "GET", url: `/api/owner/${owner.address}/stock?who=${who}` })).json().staff;
    expect(await ask(operator.address)).toBe(true);
    expect(await ask(privateKeyToAccount(generatePrivateKey()).address)).toBe(false);
  });
  it("automatic restock order: owner's standing order is paid through the engine when stock hits the level, once per dip", async () => {
    const { app, calls, db } = setup();
    let t = Math.floor(Date.now() / 1000); const sg = (a: typeof owner, act: string, b: unknown) => signed(a, act, b, t--);
    await app.inject({ method: "POST", url: "/api/mandates", payload: await sg(owner, "register-mandate", { c1Id: "1", operator: operator.address, mode: "shop", approvalThreshold: "120000000", payees: [{ address: garage, label: "Ade Wholesale" }] }) });
    const { id } = (await app.inject({ method: "POST", url: "/api/items", payload: await sg(owner, "create-item", { name: "Rice", unit: "bags", restockAt: 2, sellPrice: "60000000" }) })).json();
    expect((await app.inject({ method: "POST", url: `/api/items/${id}/auto-order`, payload: await sg(owner, "item-auto-order", { mandateId: "m_1", payee: "0x000000000000000000000000000000000000dEaD", qty: 2, unitCost: "50000000" }) })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: `/api/items/${id}/auto-order`, payload: await sg(operator, "item-auto-order", { mandateId: "m_1", payee: garage, qty: 2, unitCost: "50000000" }) })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/api/items/${id}/auto-order`, payload: await sg(owner, "item-auto-order", { mandateId: "m_1", payee: garage, qty: 2, unitCost: "50000000" }) })).json().orderTotal).toBe("100000000");
    const move = async (b: any) => (await app.inject({ method: "POST", url: "/api/stock", payload: await sg(operator, "stock-move", { itemId: id, ...b }) })).json();
    await move({ kind: "in", qty: 5, unitCost: "50000000", supplier: "Ade Wholesale" });
    expect((await move({ kind: "sale", qty: 2 })).order).toBeUndefined();
    const hit = await move({ kind: "sale", qty: 1 });
    expect(hit.order).toMatchObject({ state: "Paid" });
    expect(calls).toEqual(["pay"]);
    expect((await move({ kind: "sale", qty: 1 })).order).toBeUndefined(); // once per dip
    const q = db.prepare("SELECT invoice_number, amount FROM requests").get() as any;
    expect(q).toMatchObject({ amount: "100000000" });
    expect(q.invoice_number).toMatch(/^POIT/);
  });
  it("drafts a request from a voice note's text: operator only", async () => {
    const { app } = setup();
    let t = Math.floor(Date.now() / 1000); const sg = (a: typeof owner, act: string, b: unknown) => signed(a, act, b, t--);
    await app.inject({ method: "POST", url: "/api/mandates", payload: await sg(owner, "register-mandate", { c1Id: "1", operator: operator.address, mode: "vehicle", payees: [{ address: garage, label: "Mama Bisi Garage" }] }) });
    const body = { mandateId: "m_1", text: "pay mama bisi garage 12k for invoice 88" };
    expect((await app.inject({ method: "POST", url: "/api/mandates/m_1/draft-from-text", payload: await sg(owner, "draft-from-text", body) })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/api/mandates/m_1/draft-from-text", payload: await sg(operator, "draft-from-text", body) })).json())
      .toMatchObject({ payee: garage.toLowerCase(), amount: "12000000000", invoiceNumber: "88" });
  });
  it("guardian: reads plain instructions, shows money moves first, runs them through the engine on confirm", async () => {
    const { app, calls } = setup();
    let t = Math.floor(Date.now() / 1000); const sg = (a: typeof owner, act: string, b: unknown) => signed(a, act, b, t--);
    await app.inject({ method: "POST", url: "/api/mandates", payload: await sg(owner, "register-mandate", { requireInvoice: false, c1Id: "1", operator: operator.address, mode: "shop", label: "Shop suppliers", approvalThreshold: "120000000", payees: [{ address: garage, label: "Mama Bisi Stores" }] }) });
    await app.inject({ method: "POST", url: "/api/items", payload: await sg(owner, "create-item", { name: "Rice", unit: "bags", restockAt: 0, sellPrice: "60000000" }) });
    const say = async (a: typeof owner, text: string, extra: any = {}) => (await app.inject({ method: "POST", url: "/api/guardian", payload: await sg(a, "guardian", { text, ...extra }) })).json();
    const preview = await say(owner, "pay Mama Bisi Stores 100");
    expect(preview).toMatchObject({ kind: "pay", needsConfirm: true });
    expect(calls).toEqual([]);
    expect(await say(owner, "pay Mama Bisi Stores 100", { confirm: true, nonce: "guardian-1" })).toMatchObject({ kind: "pay", reply: "Paid." });
    expect(calls).toEqual(["pay"]);
    expect((await say(owner, "pay Mama Bisi Stores 130", { confirm: true, nonce: "guardian-2" })).reply).toMatch(/approval/i);
    expect((await say(owner, "pay Tunde 100", { confirm: true, nonce: "guardian-3" })).kind).toBe("unclear");
    expect((await say(operator, "pay Mama Bisi Stores 100", { confirm: true, nonce: "guardian-4" })).kind).toBe("unclear");
    expect(calls).toEqual(["pay"]);
    expect((await say(owner, "received 10 bags of rice from Ade at 50 each", { confirm: true })).reply).toMatch(/Rice: 10 in stock/);
    expect((await say(owner, "sold 2 bags of rice for 120", { confirm: true })).reply).toMatch(/Rice: 8 in stock/);
    expect((await say(owner, "how many rice left")).reply).toBe("Rice: 8 bags");
    expect((await say(owner, "how much went out this week")).reply).toMatch(/out 100/);
  });
  it("guardian free wording: the model's reading becomes a plain sentence the rules check, shown before anything happens", async () => {
    const understander = async () => ({ intent: "pay", payee: "Mama Bisi Stores", amount: "100", invoice: null, item: null, qty: null, unit_price: null, total_price: null, unit: null, restock_at: null,
      supplier: null, period: null, mode: null, operator: null, payees: [], per_payment: null, period_cap: null, name: null, address: null, wallet_name: null });
    const { app, calls } = setup(true, null, understander);
    let t = Math.floor(Date.now() / 1000); const sg = (a: typeof owner, act: string, b: unknown) => signed(a, act, b, t--);
    await app.inject({ method: "POST", url: "/api/mandates", payload: await sg(owner, "register-mandate", { requireInvoice: false, c1Id: "1", operator: operator.address, mode: "shop", label: "Shop suppliers", approvalThreshold: "120000000", payees: [{ address: garage, label: "Mama Bisi Stores" }] }) });
    const r = (await app.inject({ method: "POST", url: "/api/guardian", payload: await sg(owner, "guardian", { text: "abeg settle mama bisi one hundred" }) })).json();
    expect(r).toMatchObject({ kind: "pay", needsConfirm: true, understood: "pay Mama Bisi Stores 100" });
    expect(r.reply).toMatch(/^I read that as/);
    expect(calls).toEqual([]);
    expect((await app.inject({ method: "GET", url: "/api/features" })).json()).toMatchObject({ freeWording: true });
  });
  it("guardian setup: onchain steps go back to the owner's wallet; payees are recorded only if C1 approved them", async () => {
    const { app, db } = setup();
    let t = Math.floor(Date.now() / 1000); const sg = (a: typeof owner, act: string, b: unknown) => signed(a, act, b, t--);
    const A = operator.address, B = "0x" + "b".repeat(40);
    const r = (await app.inject({ method: "POST", url: "/api/guardian", payload: await sg(owner, "guardian", { text: `set up shop: staff ${A}, supplier Mama Bisi ${B}, 5,000 per payment, 20,000 a week`, confirm: true }) })).json();
    expect(r).toMatchObject({ kind: "setup", onchain: true, action: { operator: A, payees: [{ address: B, label: "Mama Bisi" }] } });
    await app.inject({ method: "POST", url: "/api/mandates", payload: await sg(owner, "register-mandate", { requireInvoice: false, c1Id: "1", operator: A, mode: "shop", label: "Shop suppliers", payees: [] }) });
    expect((await app.inject({ method: "POST", url: "/api/mandates/m_1/payees", payload: await sg(owner, "add-payee", { address: B, label: "Ade" }) })).json()).toEqual({ ok: true });
    expect((await app.inject({ method: "POST", url: "/api/mandates/m_1/payees", payload: await sg(operator, "add-payee", { address: B, label: "Ade" }) })).statusCode).toBe(404);
    expect((db.prepare("SELECT label FROM payees WHERE mandate_id = 'm_1'").all() as any[]).map((x) => x.label)).toEqual(["Ade"]);
  });
  it("guardian across modes: proactive messages from real state, projects, hold, pay-in links, who owes, withdrawable money, follow-ups", async () => {
    const { app, db } = setup();
    let t = Math.floor(Date.now() / 1000); const sg = (a: typeof owner, act: string, b: unknown) => signed(a, act, b, t--);
    const w = owner.address.toLowerCase(); const now = Math.floor(Date.now() / 1000);
    await app.inject({ method: "POST", url: "/api/mandates", payload: await sg(owner, "register-mandate", { requireInvoice: false, c1Id: "1", operator: operator.address, mode: "shop", label: "Shop suppliers", approvalThreshold: "120000000", payees: [{ address: garage, label: "Mama Bisi Stores" }] }) });
    db.prepare("INSERT INTO projects (id, owner, wallet, c1_id, name, contractor, verifier, token, expiry, held, revoked) VALUES ('p_7',?,?,'7',?,?,?,?,?,0,0)")
      .run(w, w, "Mum's house", "0x" + "c".repeat(40), "0x" + "d".repeat(40), "0xf6829d7393dae24509eb1e52ee8e572e2e271a4f", now + 86400 * 90);
    db.prepare("INSERT INTO stages (project_id, idx, amount, state) VALUES ('p_7', 0, '30000000', 'Released'), ('p_7', 1, '40000000', 'Claimed')").run();
    db.prepare("INSERT INTO paylinks (id, owner, label, token, expected_amount, every, next_due, created_at) VALUES ('pl_k3', ?, 'Keke 003', ?, '9500000000', 'day', ?, ?)")
      .run(w, "0xf6829d7393dae24509eb1e52ee8e572e2e271a4f", now - 2 * 86400, now - 9 * 86400);
    await app.inject({ method: "POST", url: "/api/items", payload: await sg(owner, "create-item", { name: "Rice", unit: "bags", restockAt: 5, sellPrice: "60000000" }) });
    const say = async (text: string, extra: any = {}) => (await app.inject({ method: "POST", url: "/api/guardian", payload: await sg(owner, "guardian", { text, ...extra }) })).json();
    expect((await say("received 6 bags of rice from Mama Bisi at 42 each", { confirm: true })).reply).toMatch(/Rice: 6 in stock/);
    expect((await say("sold 2 bags of rice for 120", { confirm: true })).reply).toMatch(/Rice: 4 in stock/);

    // Proactive: built from state, no question asked.
    const g = (await app.inject({ method: "GET", url: `/api/owner/${owner.address}/guardian` })).json();
    expect(g.greeting).toMatch(/No payments have come in through tendr today/);
    const byId = (p: string) => g.nudges.find((n: any) => n.id.startsWith(p));
    expect(byId("low-").actions[0]).toMatchObject({ label: "Prepare restock payment", fill: "pay Mama Bisi Stores 252 for invoice RESTOCK-RICE" });
    expect(byId("claimed-p_7-1").text).toMatch(/stage 2 \(₦40\) is done/);
    expect(byId("late-pl_k3").text).toMatch(/"Keke 003": the daily pay-in of ₦9,500 is late by 2 days/);

    // Diaspora by chat.
    expect((await say("how far Mum's house")).reply).toMatch(/stage 1 ₦30 paid; stage 2 ₦40 contractor says done.*Paid ₦30 of ₦70; ₦40 still protected/);
    expect(await say("hold Mum's house")).toMatchObject({ kind: "hold", needsConfirm: true });
    expect((db.prepare("SELECT held FROM projects WHERE id = 'p_7'").get() as any).held).toBe(0);
    expect((await say("hold Mum's house", { confirm: true })).reply).toMatch(/on hold/);
    expect((db.prepare("SELECT held FROM projects WHERE id = 'p_7'").get() as any).held).toBe(1);
    const C = "0x" + "e".repeat(40), V = "0x" + "f".repeat(40);
    expect(await say(`create project Shop roof: contractor ${C}, verifier ${V}, stages 100, 200`)).toMatchObject({ kind: "project", onchain: true, action: { contractor: C, amounts: ["100000000", "200000000"] } });
    expect((await say(`create project Shop roof: contractor ${owner.address}, verifier ${V}, stages 100, 200`)).reply).toMatch(/can't be your own wallet/);

    // Hire by chat.
    expect((await say("who never pay today")).reply).toMatch(/Keke 003.*late by 2 days/);
    const pl = await say("daily pay-in for Bus 1, 12,000", { confirm: true });
    expect(pl.reply).toMatch(/Share this link: .*#\/pay\//);
    expect(db.prepare("SELECT label, every, expected_amount FROM paylinks WHERE label = 'Bus 1'").get()).toEqual({ label: "Bus 1", every: "day", expected_amount: "12000000000" });

    // Money: what is free to use (balance 250, unreleased stage 40 protected).
    expect((await say("how much can I withdraw")).reply).toMatch(/Naira balance ₦250\. Unreleased project stages ₦40\. Free to use or convert to dollars: ₦210\./);
    expect(await say("convert 50 dollars to naira")).toMatchObject({ kind: "fund", href: "#/fund" });

    // Follow-up: a missing amount is asked for, and the answer completes the instruction.
    const ask = await say("pay Mama Bisi Stores");
    expect(ask).toMatchObject({ kind: "unclear", reply: "How much should I pay Mama Bisi Stores?", followUp: "pay Mama Bisi Stores" });
    expect(await say("100", { pending: ask.followUp })).toMatchObject({ kind: "pay", needsConfirm: true, understood: "pay Mama Bisi Stores 100" });
  });
  it("guardian memory (D51): reminders by chat survive a restart and fire once; calendar; last payment; price jump warning", async () => {
    const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
    const file = join(tmpdir(), `tendr-mem-${process.pid}-${Date.now()}.sqlite`);
    const { app, db } = setup(true, null, null, openDb(file));
    let t = Math.floor(Date.now() / 1000); const sg = (a: typeof owner, act: string, b: unknown) => signed(a, act, b, t--);
    const say = async (text: string, extra: any = {}) => (await app.inject({ method: "POST", url: "/api/guardian", payload: await sg(owner, "guardian", { text, ...extra }) })).json();
    await app.inject({ method: "POST", url: "/api/mandates", payload: await sg(owner, "register-mandate", { requireInvoice: false, c1Id: "1", operator: operator.address, mode: "vehicle", label: "Repairs", approvalThreshold: "120000000", payees: [{ address: garage, label: "Emeka Motors" }] }) });
    const m = db.prepare("SELECT id FROM mandates").get() as any;
    db.prepare("INSERT INTO requests (request_id, mandate_id, payee, amount, requested_by, state, tx_hash, at) VALUES ('0x01', ?, ?, '18000000000', ?, 'Paid', ?, ?)")
      .run(m.id, garage.toLowerCase(), operator.address.toLowerCase(), "0x" + "12".repeat(32), t - 12 * 86400);

    // Memory from confirmed payments.
    expect((await say("how much did I pay Emeka Motors last time")).reply).toMatch(/Last: ₦18,000 to Emeka Motors on .*celoscan\.io\/tx\/0x1212.*confirmed onchain/s);
    const jump = await say("pay Emeka Motors 28000");
    expect(jump).toMatchObject({ kind: "pay", needsConfirm: true, priceJump: { percent: 55.5 } });
    expect(jump.reply).toMatch(/last time you paid Emeka Motors ₦18,000 .* This is ₦10,000 more \(\+55\.5%\)/);
    expect((await say("pay Emeka Motors 18500")).priceJump).toBeUndefined();
    expect((await say("pay Emeka Motors 28000 next week")).reply).toMatch(/can't schedule a payment for later/);

    // "Remind me tomorrow morning" takes its subject from the previous message; nothing is saved before confirm.
    const history = [{ who: "you", text: "Emeka is asking 28k for the tyre now" }, { who: "guardian", text: "…" }];
    const pre = await say("remind me tomorrow morning", { history });
    expect(pre).toMatchObject({ kind: "remind", needsConfirm: true, understood: "remind me tomorrow morning: Emeka is asking 28k for the tyre now" });
    expect(pre.reply).toMatch(/9 AM WAT: "Emeka is asking 28k for the tyre now"/);
    expect(db.prepare("SELECT COUNT(*) n FROM reminders").get()).toEqual({ n: 0 });
    await say(pre.understood, { confirm: true }); // what the chat sends on "Do it"
    expect((await say("Ade pays every Friday 35k", { confirm: true })).reply).toMatch(/then every Friday/);
    expect((await say("remind me")).reply).toMatch(/When should I remind you/);
    expect((await say("who owes today")).kind).toBe("owing");

    const cal = (await app.inject({ method: "GET", url: `/api/owner/${owner.address}/calendar` })).json();
    expect(cal.tz).toBe("WAT");
    expect(cal.items.filter((i: any) => i.source === "reminder").map((i: any) => i.title)).toEqual(expect.arrayContaining(["Emeka is asking 28k for the tyre now", "Ade pays 35k"]));
    expect((await say("what's coming up")).reply).toMatch(/Next 14 days \(WAT\):\n• .*Emeka is asking/);

    // Restart: a new server on the same file. The one-off fires once; the repeat moves to next week and fires once.
    const s2 = setup(true, null, null, openDb(file)); const sent: string[] = [];
    const { setSender } = await import("./notify"); setSender(async (_c, text) => { sent.push(text); });
    s2.db.prepare("INSERT OR REPLACE INTO users (wallet, telegram_chat_id) VALUES (?, '42')").run(owner.address.toLowerCase());
    const far = Math.floor(Date.now() / 1000) + 8 * 86400;
    await tick(s2.db, far); await tick(s2.db, far + 60);
    setSender(null);
    expect(sent.filter((x) => /^Reminder: Emeka is asking/.test(x))).toHaveLength(1);
    expect(sent.filter((x) => /^Reminder: Ade pays 35k \(₦35,000\)\. Next: Fri/.test(x))).toHaveLength(1);
    expect((s2.db.prepare("SELECT COUNT(*) n FROM events WHERE kind = 'Reminder'").get() as any).n).toBe(2);

    // Delete from the calendar: only the owner, only once.
    const id = (s2.db.prepare("SELECT id FROM reminders WHERE active = 1").get() as any).id;
    expect((await s2.app.inject({ method: "POST", url: `/api/reminders/${id}/delete`, payload: await sg(operator, "delete-reminder", {}) })).statusCode).toBe(404);
    expect((await s2.app.inject({ method: "POST", url: `/api/reminders/${id}/delete`, payload: await sg(owner, "delete-reminder", {}) })).statusCode).toBe(200);
    expect(s2.db.prepare("SELECT COUNT(*) n FROM reminders WHERE active = 1").get()).toEqual({ n: 0 });
  });
  it("guardian free wording in Pidgin for Hire: the model's reading is re-read by the rules and previewed; nothing is created before confirm", async () => {
    const understander = async () => ({ intent: "paylink", label: "Keke 003", amount: "9500", every: "day", payees: [] });
    const { app, db } = setup(true, null, understander);
    let t = Math.floor(Date.now() / 1000); const sg = (a: typeof owner, act: string, b: unknown) => signed(a, act, b, t--);
    const r = (await app.inject({ method: "POST", url: "/api/guardian", payload: await sg(owner, "guardian", { text: "give me link make Keke 003 driver dey pay 9500 every day" }) })).json();
    expect(r).toMatchObject({ kind: "paylink", needsConfirm: true, understood: "create daily pay link for Keke 003, 9500" });
    expect(db.prepare("SELECT COUNT(*) n FROM paylinks").get()).toEqual({ n: 0 });
  });
});
