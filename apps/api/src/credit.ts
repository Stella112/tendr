// Credit sales and refunds. Deterministic rules; no money moves here.
// Credit: staff record a sale on credit; the customer repays through the credit's own pay link (confirmed onchain).
// Refund: only against a payment tendr confirmed, at most the original amount, once, back to the original payer; the owner always approves and pays it.
export type CreditPolicy = { totalCap: bigint; perCustomerCap: bigint };
export type OpenCredit = { customer: string; amount: bigint; repaid: bigint };

export function normCustomer(s: string) { return String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 60); }

/** "Approved" inside both limits; "PendingApproval" above either; "Blocked" for bad input. */
export function checkCredit(policy: CreditPolicy | null, open: OpenCredit[], customer: string, amount: bigint): { state: "Approved" | "PendingApproval" | "Blocked"; reason?: string } {
  if (!normCustomer(customer)) return { state: "Blocked", reason: "customer name is required" };
  if (amount <= 0n) return { state: "Blocked", reason: "amount must be above zero" };
  if (!policy) return { state: "PendingApproval", reason: "no credit limits set: the owner approves every credit sale" };
  const outstanding = (xs: OpenCredit[]) => xs.reduce((s, c) => s + (c.amount > c.repaid ? c.amount - c.repaid : 0n), 0n);
  const total = outstanding(open); const mine = outstanding(open.filter((c) => normCustomer(c.customer) === normCustomer(customer)));
  if (mine + amount > policy.perCustomerCap) return { state: "PendingApproval", reason: "over this customer's credit limit" };
  if (total + amount > policy.totalCap) return { state: "PendingApproval", reason: "over the shop's total credit limit" };
  return { state: "Approved" };
}

export function checkRefund(receipt: { amount: bigint } | null, alreadyRefunded: bigint, amount: bigint): { ok: true } | { ok: false; reason: string } {
  if (!receipt) return { ok: false, reason: "refunds are only for payments tendr confirmed" };
  if (amount <= 0n) return { ok: false, reason: "amount must be above zero" };
  if (alreadyRefunded + amount > receipt.amount) return { ok: false, reason: "refund would be more than the original payment" };
  return { ok: true };
}
