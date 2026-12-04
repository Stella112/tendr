// Protecting operating money: named reserves the agent may not spend into, unless the reserve is assigned to that mandate.
// Unreleased project stages are reserved for their project. Surplus = balance - all reserves - unreleased stages.
export type Reserve = { name: string; amount: bigint; mandateId: string | null };

export function reservedFor(reserves: Reserve[], unreleasedStages: bigint, payingMandateId: string | null) {
  // What must stay in the wallet after this payment: every reserve not assigned to the paying mandate, plus stage money.
  return reserves.filter((r) => !payingMandateId || r.mandateId !== payingMandateId).reduce((s, r) => s + r.amount, 0n) + unreleasedStages;
}

export function checkReserves(balance: bigint, amount: bigint, reserves: Reserve[], unreleasedStages: bigint, payingMandateId: string | null): { ok: true } | { ok: false; reason: string } {
  const keep = reservedFor(reserves, unreleasedStages, payingMandateId);
  if (balance - amount >= keep) return { ok: true };
  const touched = reserves.filter((r) => !payingMandateId || r.mandateId !== payingMandateId).map((r) => r.name);
  if (unreleasedStages > 0n) touched.push("project stage money");
  return { ok: false, reason: `would dip into protected money (${touched.join(", ")})` };
}

export function surplus(balance: bigint, reserves: Reserve[], unreleasedStages: bigint) {
  const keep = reservedFor(reserves, unreleasedStages, null);
  return balance > keep ? balance - keep : 0n;
}
