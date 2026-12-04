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

import { draftFromText, spokenAmount, spokenInvoice } from "./drafts";
describe("voice drafts", () => {
  it("reads amounts the way phones transcribe them", () => {
    expect(spokenAmount("pay 15,000 naira")).toBe(15_000_000_000n);
    expect(spokenAmount("15k")).toBe(15_000_000_000n);
    expect(spokenAmount("1.5 million")).toBe(1_500_000_000_000n);
    expect(spokenAmount("no amount")).toBeNull();
  });
  it("reads invoice numbers", () => {
    expect(spokenInvoice("for invoice INV-42")).toBe("INV-42");
    expect(spokenInvoice("invoice number 0042")).toBe("0042");
    expect(spokenInvoice("receipt no 7781")).toBe("7781");
  });
  it("builds a draft, naming one payee only", () => {
    const d = draftFromText("Pay Mama Bisi garage 15,000 naira for invoice INV 42", payees);
    expect(d).toMatchObject({ payee: "0xa", amount: "15000000000", invoiceNumber: "INV-42", notes: [] });
    expect(draftFromText("pay Dangote 5000", payees).payee).toBeNull(); // two Dangote payees: ambiguous
    expect(draftFromText("pay Dangote Cement 5000 dollars", payees).notes).toHaveLength(1);
  });
});
