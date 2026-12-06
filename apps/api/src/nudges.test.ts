import { describe, expect, it } from "vitest";
import { greeting, nudges, payeeFor, type NudgeInput } from "./nudges";

const N = 1_000_000n; const now = 1_800_000_000;
const base: NudgeInput = { now, base: "https://gettendr.xyz", session: { expiry: now + 7 * 86400, revoked: false }, needsAgent: true,
  items: [], payees: [{ label: "Mama Bisi Stores" }, { label: "Ade Foods" }], pending: [], paylinks: [], agreements: [], credits: [], projects: [], shortfall: null };

describe("proactive Guardian", () => {
  it("says nothing when all is well", () => { expect(nudges(base)).toEqual([]); });

  it("low stock: last supplier and price, and a ready payment only when that supplier is approved", () => {
    const n = nudges({ ...base, items: [{ id: "i1", name: "Rice", unit: "bags", restockAt: 5, onHand: 3, standingPayee: null, last: { supplier: "Mama Bisi", unitCost: 4200n * N, qty: 10 } }] });
    expect(n[0].text).toMatch(/Rice is low: 3 bags left.*Mama Bisi supplied your last 10 bags at ₦4,200 each \(₦42,000\)/);
    expect(n[0].actions[0]).toMatchObject({ label: "Prepare restock payment", fill: "pay Mama Bisi Stores 42000 for invoice RESTOCK-RICE" });
    const unknown = nudges({ ...base, items: [{ id: "i1", name: "Rice", unit: "bags", restockAt: 5, onHand: 3, standingPayee: null, last: { supplier: "Market woman", unitCost: 4000n * N, qty: 10 } }] });
    expect(unknown[0].actions[0].label).toBe("Record stock in");
    const standing = nudges({ ...base, items: [{ id: "i1", name: "Rice", unit: "bags", restockAt: 5, onHand: 5, standingPayee: "Ade Foods", last: null }] });
    expect(standing[0].text).toMatch(/automatic order to Ade Foods/); expect(standing[0].actions).toEqual([]);
    expect(nudges({ ...base, items: [{ id: "i1", name: "Rice", unit: "bags", restockAt: 5, onHand: 6, standingPayee: null, last: null }] })).toEqual([]);
  });

  it("hire: late pay-ins, overdue agreements and unsigned agreements, each with a link to share", () => {
    const n = nudges({ ...base,
      paylinks: [{ id: "pl1", label: "Keke 003", every: "day", nextDue: now - 2 * 86400, expected: 9500n * N, symbol: "cNGN" }, { id: "ag1pl", label: "x", every: "day", nextDue: now - 86400, expected: null, symbol: "cNGN" }],
      agreements: [{ id: "a1", asset: "Keke 004", confirmed: true, status: "Overdue", arrears: 19000n * N, symbol: "cNGN", paylinkId: "ag1pl" }, { id: "a2", asset: "Bus 1", confirmed: false, status: "NotStarted", arrears: 0n, symbol: "cNGN", paylinkId: "z" }] });
    expect(n.map((x) => x.text)).toEqual([
      "Keke 004 is ₦19,000 behind.",
      "Bus 1: the operator has not signed the agreement yet. Payments are tracked once they sign.",
      "\"Keke 003\": the daily pay-in of ₦9,500 is late by 2 days."]);
    expect(n[0].actions[0].share).toContain("https://gettendr.xyz/#/pay/ag1pl");
    expect(n[2].actions[0].share).toContain("https://gettendr.xyz/#/pay/pl1");
  });

  it("diaspora: a claimed stage goes to the verifier; a confirmed stage on hold offers resume", () => {
    const n = nudges({ ...base, projects: [{ id: "p1", name: "Mum's house", held: true, stages: [{ idx: 0, amount: 300n * N, state: "Released" }, { idx: 1, amount: 400n * N, state: "Confirmed" }] },
      { id: "p2", name: "Shop roof", held: false, stages: [{ idx: 0, amount: 100n * N, state: "Claimed" }] }] });
    expect(n[0]).toMatchObject({ mode: "diaspora", text: expect.stringMatching(/verifier confirmed stage 2 \(₦400\), but releases are on hold/), actions: [{ fill: "resume Mum's house" }] });
    expect(n[1].actions[0].share).toContain("/#/verify/p2");
  });

  it("agent key off or expiring, money waiting for approval, protected money short, overdue credit", () => {
    expect(nudges({ ...base, session: null })[0].id).toBe("key-off");
    expect(nudges({ ...base, session: null, needsAgent: false })).toEqual([]);
    expect(nudges({ ...base, session: { expiry: now + 3600, revoked: false } })[0].text).toMatch(/expires in 1 hour./);
    const n = nudges({ ...base, pending: [{ id: "r1", payeeLabel: "Ade Foods", amount: 35000n * N, symbol: "cNGN", reason: "above your approval limit" }], shortfall: 5000n * N,
      credits: [{ id: "c1", customer: "Chidi", outstanding: 3000n * N, due: now - 3 * 86400, settled: false, state: "Approved", symbol: "cNGN", paylinkId: "cr1" }, { id: "c2", customer: "Ngozi", outstanding: 0n, due: now - 86400, settled: true, state: "Approved", symbol: "cNGN", paylinkId: "cr2" }] });
    expect(n.map((x) => x.text)).toEqual([
      "Waiting for you: ₦35,000 to Ade Foods. Above your approval limit.",
      "Your protected money is ₦5,000 more than your naira balance. I will block payments that dip into it until you add money or lower a reserve.",
      "Chidi owes ₦3,000 on credit, due 3 days ago."]);
  });

  it("matches a free-text supplier to one approved payee, or none", () => {
    expect(payeeFor("Mama Bisi", base.payees)).toBe("Mama Bisi Stores");
    expect(payeeFor("ade foods ltd", base.payees)).toBe("Ade Foods");
    expect(payeeFor("Tunde", base.payees)).toBeNull();
  });

  it("greets with today's takings and what the agent did on its own", () => {
    expect(greeting({ inCount: 12, inAmount: 250000n * N, paid: 2, released: 1, restock: 0, blocked: 1 }))
      .toBe("12 payments came in today (₦250,000). In the last 24 hours I made 2 payments and released 1 project stage inside your rules. I blocked 1 request that broke your rules.");
    expect(greeting({ inCount: 0, inAmount: 0n, paid: 0, released: 0, restock: 0, blocked: 0 })).toBe("No payments have come in through tendr today.");
  });
});
