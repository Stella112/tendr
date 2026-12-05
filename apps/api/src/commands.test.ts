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
    expect(p("pay Mama Bisi Stores").reason).toMatch(/No amount/);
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
});
