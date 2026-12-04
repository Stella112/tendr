import { describe, expect, it } from "vitest";
import { checkCredit, checkRefund } from "./credit";

const P = { totalCap: 100n, perCustomerCap: 40n };
describe("credit sales", () => {
  it("inside both limits is approved", () => { expect(checkCredit(P, [], "Mama Nkechi", 40n).state).toBe("Approved"); });
  it("per-customer limit counts only unpaid balance, names compared loosely", () => {
    const open = [{ customer: "mama  nkechi", amount: 30n, repaid: 10n }];
    expect(checkCredit(P, open, "Mama Nkechi", 20n).state).toBe("Approved");
    expect(checkCredit(P, open, "Mama Nkechi", 21n)).toEqual({ state: "PendingApproval", reason: "over this customer's credit limit" });
  });
  it("total limit across customers", () => {
    const open = [{ customer: "a", amount: 40n, repaid: 0n }, { customer: "b", amount: 40n, repaid: 0n }];
    expect(checkCredit(P, open, "c", 21n)).toEqual({ state: "PendingApproval", reason: "over the shop's total credit limit" });
  });
  it("no policy means the owner approves each one; bad input is blocked", () => {
    expect(checkCredit(null, [], "a", 1n).state).toBe("PendingApproval");
    expect(checkCredit(P, [], " ", 1n).state).toBe("Blocked");
    expect(checkCredit(P, [], "a", 0n).state).toBe("Blocked");
  });
});
describe("refunds", () => {
  it("only against a confirmed payment, never above the original, counting earlier refunds", () => {
    expect(checkRefund(null, 0n, 1n)).toMatchObject({ ok: false });
    expect(checkRefund({ amount: 100n }, 0n, 100n)).toEqual({ ok: true });
    expect(checkRefund({ amount: 100n }, 60n, 41n)).toEqual({ ok: false, reason: "refund would be more than the original payment" });
  });
});
