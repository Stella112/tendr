import { describe, expect, it } from "vitest";
import { parseCommand } from "./commands";

const ctx = {
  payees: [
    { mandateId: "m1", mandateLabel: "Shop suppliers", address: "0xaaa", label: "Mama Bisi Stores" },
    { mandateId: "m1", mandateLabel: "Shop suppliers", address: "0xbbb", label: "Ade Foods Ltd" },
    { mandateId: "m2", mandateLabel: "Keke repairs", address: "0xccc", label: "Ade Garage" },
  ],
  items: [{ id: "i1", name: "Rice", unit: "bags", sellPrice: "4500000000" }, { id: "i2", name: "Groundnut oil", unit: "bottles", sellPrice: null }],
};
const p = (t: string) => parseCommand(t, ctx) as any;

describe("Guardian commands", () => {
  it("pays one approved payee with amount and invoice", () => {
    const c = p("Pay Mama Bisi Stores 2,000 for invoice INV-12");
    expect(c).toMatchObject({ kind: "pay", mandateId: "m1", payee: "0xaaa", amount: "2000000000", invoiceNumber: "INV-12" });
  });
  it("picks the more specific of two matching names, refuses a true tie", () => {
    expect(p("pay Ade Garage 5k")).toMatchObject({ kind: "pay", payee: "0xccc", amount: "5000000000" });
    expect(p("pay Ade 500").kind).toBe("unclear");
  });
  it("refuses unknown payees, missing amounts and dollars", () => {
    expect(p("pay Tunde 500").reason).toMatch(/No approved payee/);
    expect(p("pay Mama Bisi Stores")).toMatchObject({ kind: "unclear", followUp: true, reason: "How much should I pay Mama Bisi Stores?" });
    expect(p("pay Mama Bisi Stores 20 dollars").reason).toMatch(/naira/);
  });
  it("records a sale from a total or a unit price, or the item's set price", () => {
    expect(p("sold 3 bags of rice for 13,500")).toMatchObject({ kind: "sale", itemId: "i1", qty: 3, unitPrice: "4500000000" });
    expect(p("sold 2 groundnut oil at 1,800 each")).toMatchObject({ kind: "sale", itemId: "i2", qty: 2, unitPrice: "1800000000" });
    expect(p("sold 1 rice")).toMatchObject({ kind: "sale", qty: 1, unitPrice: "4500000000" });
    expect(p("sold 2 groundnut oil").kind).toBe("unclear");
  });
  it("records stock in with supplier and price", () => {
    expect(p("received 10 bags of rice from Ade Foods at 4,000 each")).toMatchObject({ kind: "stockIn", qty: 10, unitCost: "4000000000", supplier: "Ade Foods" });
  });
  it("answers stock and money questions", () => {
    expect(p("how many rice left")).toEqual({ kind: "stock", itemId: "i1" });
    expect(p("how much went out this week")).toEqual({ kind: "report", period: "week" });
    expect(p("money in today")).toEqual({ kind: "report", period: "day" });
    expect(p("tell me a joke").kind).toBe("unclear");
  });
  it("sets up a shop by talking", () => {
    const A = "0x" + "a".repeat(40), B = "0x" + "B".repeat(40), C = "0x" + "c1".repeat(20);
    const c = p(`set up shop: staff ${A}, supplier Mama Bisi ${B}, Ade Foods ${C}, 5,000 per payment, 20k a week`);
    expect(c).toMatchObject({ kind: "setup", mode: "shop", operator: A, perPayment: "5000000000", periodCap: "20000000000", period: "week",
      payees: [{ address: B, label: "Mama Bisi" }, { address: C, label: "Ade Foods" }] });
    expect(p(`set up repairs for my keke: driver ${A}, garage Iya Oja Motors ${B}, 10,000 per payment, 15,000 a week`)).toMatchObject({ kind: "setup", mode: "vehicle", payees: [{ label: "Iya Oja Motors" }] });
    expect(p(`set up shop: supplier Mama Bisi ${B}, 5,000 per payment, 20,000 a week`).reason).toMatch(/who will make the payments/);
    expect(p(`set up shop: staff ${A}, supplier Mama Bisi ${B}, 5,000 per payment`).reason).toMatch(/both limits/);
  });
  it("approves a supplier on the right wallet, adds stock items", () => {
    const B = "0x" + "b".repeat(40);
    const withM = (t: string, ms: any[]) => parseCommand(t, { ...ctx, mandates: ms }) as any;
    expect(withM(`add supplier Ade Foods ${B}`, [{ id: "m1", label: "Shop suppliers", mode: "shop" }])).toMatchObject({ kind: "addPayee", mandateId: "m1", label: "Ade Foods", address: B });
    const two = [{ id: "m1", label: "Shop suppliers", mode: "shop" }, { id: "m2", label: "Repairs", mode: "vehicle" }];
    expect(withM(`add garage Iya Oja ${B}`, two)).toMatchObject({ kind: "addPayee", mandateId: "m2" });
    expect(withM(`add supplier Ade ${B}`, [])).toMatchObject({ kind: "unclear" });
    expect(p("add item rice, bags, sell at 4,500, restock at 5")).toMatchObject({ kind: "addItem", name: "rice", unit: "bags", sellPrice: "4500000000", restockAt: 5 });
  });
});

describe("Guardian commands: Diaspora, Hire, money questions, Pidgin, follow-ups", () => {
  const C = "0x" + "c".repeat(40), V = "0x" + "d".repeat(40);
  const full = { ...ctx, projects: [{ id: "p_1", name: "Mum's house" }, { id: "p_2", name: "Shop roof" }], agreements: [{ id: "a1", asset: "Keke 003" }] };
  const q = (t: string, c: any = full) => parseCommand(t, c) as any;
  it("creates a project with fixed contractor, verifier and 2 to 4 stages", () => {
    const r = q(`create project Mum's house: contractor ${C}, verifier ${V}, stages foundation 2.4m, walls 3,000,000, roof 3.6m`);
    expect(r).toMatchObject({ kind: "project", name: "Mum's house", contractor: C, verifier: V, amounts: ["2400000000000", "3000000000000", "3600000000000"], days: 90 });
    expect(r.summary).toMatch(/total ₦9,000,000/);
    expect(q(`create project X: contractor ${C}, verifier ${V}, stages 1m for 30 days`)).toMatchObject({ kind: "unclear", followUp: true });
    expect(q(`create project X: contractor ${C}, stages 1m, 2m`)).toMatchObject({ kind: "unclear", followUp: true });
    expect(q(`create project X: contractor ${C}, verifier ${C}, stages 1m, 2m`).reason).toMatch(/two different people/);
    expect(q(`create project X: contractor ${C}, verifier ${V}, stages 1m, 2m, 120 days`)).toMatchObject({ amounts: ["1000000000000", "2000000000000"], days: 120 });
  });
  it("project status, hold and resume by name", () => {
    expect(q("how far Mum's house")).toEqual({ kind: "projectStatus", projectId: "p_1" });
    expect(q("how far with the project")).toEqual({ kind: "projectStatus", projectId: null });
    expect(q("hold shop roof")).toMatchObject({ kind: "hold", projectId: "p_2", held: true });
    expect(q("resume Mum's house")).toMatchObject({ kind: "hold", projectId: "p_1", held: false });
    expect(q("hold it").reason).toMatch(/Which project/);
    expect(q("hold it", { ...ctx, projects: [{ id: "p_1", name: "Mum's house" }] })).toMatchObject({ kind: "hold", projectId: "p_1" });
  });
  it("hire: pay-in links, who owes, agreement progress", () => {
    expect(q("daily pay-in for Keke 003, 9,500")).toMatchObject({ kind: "paylink", label: "Keke 003", every: "day", amount: "9500000000" });
    expect(q("create weekly pay link for Bus 1")).toMatchObject({ kind: "paylink", label: "Bus 1", every: "week", amount: null });
    expect(q("who owes me")).toEqual({ kind: "owing" });
    expect(q("how far Keke 003")).toEqual({ kind: "agreementStatus", agreementId: "a1" });
    expect(q("pay Mama Bisi Stores 2000 in cash").kind).toBe("pay");
  });
  it("money questions: surplus and dollar conversion", () => {
    expect(q("how much can I withdraw")).toEqual({ kind: "surplus" });
    expect(q("convert 50 dollars to naira")).toEqual({ kind: "fund", usdt: "50000000" });
  });
  it("reads common Pidgin", () => {
    expect(q("abeg pay Mama Bisi Stores 15k for invoice 12")).toMatchObject({ kind: "pay", amount: "15000000000", invoiceNumber: "12" });
    expect(q("send money give Ade Foods 2000")).toMatchObject({ kind: "pay", payeeLabel: "Ade Foods Ltd" });
    expect(q("who never pay today")).toEqual({ kind: "owing" });
    expect(q("wetin I spend this week")).toMatchObject({ kind: "report", period: "week" });
    expect(q("I don sell 3 bags of rice for 13,500")).toMatchObject({ kind: "sale", qty: 3 });
    expect(q("how e dey for Mum's house")).toEqual({ kind: "projectStatus", projectId: "p_1" });
  });
});
