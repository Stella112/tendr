// Asset agreements (hire-purchase, rent-to-own, rental): terms both sides confirm, paid through a pay link.
// Progress is computed only from payments confirmed onchain. Financial progress only: it never transfers legal ownership.
export type Agreement = {
  kind: "hire-purchase" | "rent-to-own" | "rental";
  total: bigint | null;        // null for open-ended rental
  instalment: bigint;
  periodSeconds: number;       // 86400 or 604800
  start: number;               // unix seconds, first instalment due at start + period
  graceInstalments: number;    // arrears up to this many instalments = grace, not overdue
  breakPeriods: number;        // approved breaks: periods not counted as due
};
export type Progress = {
  paid: bigint; expectedSoFar: bigint; arrears: bigint; outstanding: bigint | null; percent: number | null;
  periodsDue: number; periodsTotal: number | null; status: "Completed" | "OnTrack" | "Grace" | "Overdue" | "NotStarted";
  lastPaymentPartial: boolean;
};

export function progress(a: Agreement, payments: { amount: bigint; at: number }[], now: number): Progress {
  const paid = payments.reduce((s, p) => s + p.amount, 0n);
  const periodsTotal = a.total === null ? null : Number((a.total + a.instalment - 1n) / a.instalment);
  const elapsed = Math.max(0, Math.floor((now - a.start) / a.periodSeconds) - a.breakPeriods);
  const periodsDue = periodsTotal === null ? elapsed : Math.min(elapsed, periodsTotal);
  let expectedSoFar = BigInt(periodsDue) * a.instalment;
  if (a.total !== null && expectedSoFar > a.total) expectedSoFar = a.total;
  const arrears = expectedSoFar > paid ? expectedSoFar - paid : 0n;
  const outstanding = a.total === null ? null : (a.total > paid ? a.total - paid : 0n);
  const percent = a.total === null ? null : Math.min(100, Number((paid * 10000n) / a.total) / 100);
  const last = [...payments].sort((x, y) => y.at - x.at)[0];
  let status: Progress["status"];
  if (a.total !== null && paid >= a.total) status = "Completed";
  else if (periodsDue === 0) status = "NotStarted";
  else if (arrears === 0n) status = "OnTrack";
  else if (arrears <= BigInt(a.graceInstalments) * a.instalment) status = "Grace";
  else status = "Overdue";
  return { paid, expectedSoFar, arrears, outstanding, percent, periodsDue, periodsTotal, status, lastPaymentPartial: !!last && last.amount < a.instalment };
}

/** The exact terms both parties sign. Any change to the terms changes this text, so an old confirmation no longer matches. */
export function termsText(t: { id: string; kind: string; asset: string; owner: string; operator: string; token: string; total: string | null; instalment: string; every: string; start: number; graceInstalments: number; maintenance: string }) {
  return `tendr agreement ${t.id}: ${t.kind} of "${t.asset}". Owner ${t.owner.toLowerCase()}, operator ${t.operator.toLowerCase()}. ` +
    `${t.total ? `Total ${t.total}` : "Open-ended"}; instalment ${t.instalment} every ${t.every}, starting ${new Date(t.start * 1000).toISOString().slice(0, 10)}; up to ${t.graceInstalments} missed instalments allowed before it is overdue; paid in ${t.token}. ` +
    `Maintenance: ${t.maintenance}. Completing payments does not by itself transfer legal ownership.`;
}
