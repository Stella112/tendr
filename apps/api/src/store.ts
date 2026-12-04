// Rebuilds the deterministic engine from SQLite for each request and writes changes back.
import type { Address, Hex } from "viem";
import type { Db } from "./db";
import { Engine, type Mandate, type PaymentRequest, type Project } from "./engine";

export function loadEngine(db: Db, c1: Address, sessionFor: (wallet: string) => { expiry: number; revoked: boolean } | null) {
  const e = new Engine(c1);
  for (const m of db.prepare("SELECT * FROM mandates").all() as any[]) {
    const s = sessionFor(m.wallet);
    const payees = new Map<string, string>();
    for (const p of db.prepare("SELECT address, label FROM payees WHERE mandate_id = ?").all(m.id) as any[]) payees.set(p.address, p.label);
    const md: Mandate = { id: m.id, mode: m.mode, owner: m.owner, wallet: m.wallet, operator: m.operator, token: m.token, c1MandateId: BigInt(m.c1_id),
      payees, perPaymentCap: BigInt(m.per_payment_cap), periodCap: BigInt(m.period_cap), period: m.period, approvalThreshold: BigInt(m.approval_threshold),
      expiry: m.expiry, sessionExpiry: s?.expiry ?? 0, sessionRevoked: s?.revoked ?? true, requireInvoice: !!m.require_invoice };
    e.mandates.set(m.id, md);
  }
  for (const r of db.prepare("SELECT * FROM requests").all() as any[]) {
    const pr: PaymentRequest = { requestId: r.request_id, mandateId: r.mandate_id, payee: r.payee, amount: BigInt(r.amount), requestedBy: r.requested_by,
      state: r.state, reason: r.reason ?? undefined, txHash: r.tx_hash ?? undefined, at: r.at,
      invoice: r.invoice_number ? { number: r.invoice_number, amount: BigInt(r.invoice_amount) } : undefined };
    e.requests.set(pr.requestId, pr);
  }
  for (const p of db.prepare("SELECT * FROM projects").all() as any[]) {
    const stages = (db.prepare("SELECT * FROM stages WHERE project_id = ? ORDER BY idx").all(p.id) as any[])
      .map((s) => ({ amount: BigInt(s.amount), state: s.state, txHash: s.tx_hash ?? undefined }));
    const pj: Project = { id: p.id, wallet: p.wallet, c1ProjectId: BigInt(p.c1_id), contractor: p.contractor, verifier: p.verifier, stages,
      expiry: p.expiry, held: !!p.held, revoked: !!p.revoked };
    e.projects.set(p.id, pj);
  }
  return e;
}

export function saveRequest(db: Db, r: PaymentRequest) {
  db.prepare(`INSERT INTO requests (request_id, mandate_id, payee, amount, requested_by, state, reason, tx_hash, at, invoice_number, invoice_amount) VALUES (?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(request_id) DO UPDATE SET state=excluded.state, reason=excluded.reason, tx_hash=excluded.tx_hash`)
    .run(r.requestId, r.mandateId, r.payee.toLowerCase(), r.amount.toString(), r.requestedBy.toLowerCase(), r.state, r.reason ?? null, r.txHash ?? null, r.at, r.invoice?.number ?? null, r.invoice?.amount.toString() ?? null);
}

export function saveStage(db: Db, projectId: string, idx: number, state: string, extra: { signature?: Hex; txHash?: Hex } = {}) {
  db.prepare("UPDATE stages SET state = ?, signature = COALESCE(?, signature), tx_hash = COALESCE(?, tx_hash) WHERE project_id = ? AND idx = ?")
    .run(state, extra.signature ?? null, extra.txHash ?? null, projectId, idx);
}
