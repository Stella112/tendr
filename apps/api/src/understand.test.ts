import { describe, expect, it } from "vitest";
import { toSentence, type Intent } from "./understand";

const base: Intent = { intent: "unknown", payee: null, amount: null, invoice: null, item: null, qty: null, unit_price: null, total_price: null, unit: null, restock_at: null,
  supplier: null, period: null, mode: null, operator: null, payees: [], per_payment: null, period_cap: null, name: null, address: null, wallet_name: null };
const A = "0x" + "a".repeat(40);

describe("free wording -> plain sentence", () => {
  it("turns a reading into a sentence the rules understand", () => {
    expect(toSentence({ ...base, intent: "pay", payee: "Mama Bisi Stores", amount: "15000", invoice: "12" }, "abeg send mama bisi 15k, na for invoice 12")).toBe("pay Mama Bisi Stores 15000 for invoice 12");
    expect(toSentence({ ...base, intent: "sale", item: "rice", qty: "3", total_price: "13500" }, "3 rice don go, 13500")).toBe("sold 3 rice for 13500");
    expect(toSentence({ ...base, intent: "report", period: "day" }, "wetin I spend today")).toBe("how much money today");
  });
  it("refuses wallet addresses the owner did not write, and readings with no amount", () => {
    expect(toSentence({ ...base, intent: "add_payee", name: "Ade", address: A }, "add Ade as supplier")).toBeNull();
    expect(toSentence({ ...base, intent: "add_payee", name: "Ade", address: A }, `add Ade ${A} as supplier`)).toBe(`add supplier Ade ${A}`);
    expect(toSentence({ ...base, intent: "pay", payee: "Ade", amount: "plenty" }, "pay ade plenty")).toBeNull();
    expect(toSentence({ ...base, intent: "unknown" }, "hello")).toBeNull();
  });
});
