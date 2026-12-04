import { describe, expect, it } from "vitest";
import { buildDraft, matchPayee, toUnits } from "./drafts";

const payees = [{ address: "0xa", label: "Mama Bisi Garage" }, { address: "0xb", label: "Dangote Cement" }, { address: "0xc", label: "Dangote Sugar" }];
describe("invoice drafts", () => {
  it("parses only clean amounts", () => {
    expect(toUnits("12,500.5")).toBe(12_500_500_000n);
    expect(toUnits("₦500")).toBeNull(); expect(toUnits("1.2345678")).toBeNull(); expect(toUnits(null)).toBeNull();
  });
  it("matches exactly one approved payee or none", () => {
    expect(matchPayee("Mama Bisi Garage Ltd", payees)?.address).toBe("0xa");
    expect(matchPayee("Dangote", payees)).toBeNull(); // ambiguous
    expect(matchPayee("Unknown Motors", payees)).toBeNull();
  });
  it("flags anything the operator must fix", () => {
    const d = buildDraft({ payee_name: "Unknown", invoice_number: null, total: "abc", currency: "USD", line_items: [] }, payees);
    expect(d.payee).toBeNull(); expect(d.amount).toBeNull(); expect(d.notes).toHaveLength(3);
  });
});
