// C5 mandate engine: deterministic checks before the agent signs anything. No LLM, no network.
// Mirrors C1 onchain rules so requests are blocked with a clear reason before they cost a relay fee.
import { recoverTypedDataAddress, type Address, type Hex } from "viem";

export type Mode = "project" | "vehicle" | "shop";
export type PeriodKind = "day" | "week";
export type RequestState = "Requested" | "Blocked" | "PendingApproval" | "Approved" | "Paid" | "Failed";
export type StageState = "Open" | "Claimed" | "Confirmed" | "Released" | "Held" | "Revoked" | "Expired";

export interface Mandate {
  id: string; mode: Mode; owner: Address; wallet: Address; operator: Address; token: Address;
  c1MandateId: bigint; payees: Map<string, string>; // lowercased address -> label
  perPaymentCap: bigint; periodCap: bigint; period: PeriodKind; approvalThreshold: bigint;
  expiry: number; // unix seconds
  sessionExpiry: number; sessionRevoked: boolean;
  requireInvoice?: boolean; // vehicle repairs and supplier payments: an invoice number and amount must come with the request
}
export interface PaymentRequest {
  requestId: Hex; mandateId: string; payee: Address; amount: bigint; requestedBy: Address;
  state: RequestState; reason?: string; txHash?: Hex; at: number;
  invoice?: { number: string; amount: bigint };
}
export interface Project {
  id: string; wallet: Address; c1ProjectId: bigint; contractor: Address; verifier: Address;
  stages: { amount: bigint; state: StageState; txHash?: Hex }[]; expiry: number; held: boolean; revoked: boolean;
}
export interface AuditEvent { at: number; kind: string; ref: string; detail: string; txHash?: Hex }

export const C1_ERRORS: Record<string, string> = {
  "0x3e762764": "OverPerPaymentCap", "0x4a706fdc": "OverPeriodCap", "0xa0a30653": "PayeeNotAllowed",
};

const PERIOD_SECONDS: Record<PeriodKind, number> = { day: 86400, week: 7 * 86400 };

/** In-memory store; Phase 3 swaps this for SQLite (C8) behind the same shape. */
export class Engine {
  mandates = new Map<string, Mandate>();
  requests = new Map<string, PaymentRequest>();
  projects = new Map<string, Project>();
  audit: AuditEvent[] = [];
  constructor(readonly c1: Address, readonly chainId = 42220, readonly now = () => Math.floor(Date.now() / 1000)) {}

  private log(kind: string, ref: string, detail: string, txHash?: Hex) {
    this.audit.push({ at: this.now(), kind, ref, detail, txHash });
  }

  /** Spent in the current fixed period (aligned to mandate creation is C1's rule; engine is stricter: rolling window). */
  spentInPeriod(m: Mandate): bigint {
    const from = this.now() - PERIOD_SECONDS[m.period];
    let s = 0n;
    for (const r of this.requests.values())
      if (r.mandateId === m.id && (r.state === "Paid" || r.state === "Approved") && r.at > from) s += r.amount;
    return s;
  }

  /** Median of earlier paid amounts to this payee (needs at least 3), or null. */
  usualAmount(payee: Address): bigint | null {
    const xs = [...this.requests.values()].filter((o) => o.state === "Paid" && o.payee.toLowerCase() === payee.toLowerCase()).map((o) => o.amount).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return xs.length >= 3 ? xs[Math.floor(xs.length / 2)] : null;
  }

  /** Runs every rule. Returns the new request; never pays twice for one requestId. */
  request(p: { requestId: Hex; mandateId: string; payee: Address; amount: bigint; requestedBy: Address; invoice?: { number: string; amount: bigint } }): PaymentRequest {
    const existing = this.requests.get(p.requestId);
    if (existing) return existing; // idempotent replay
    const m = this.mandates.get(p.mandateId);
    const r: PaymentRequest = { ...p, state: "Requested", at: this.now() };
    this.requests.set(p.requestId, r);
    this.log("Requested", p.requestId, `${p.amount} to ${p.payee}`);
    const block = (reason: string) => { r.state = "Blocked"; r.reason = reason; this.log("Blocked", p.requestId, reason); return r; };
    if (!m) return block("unknown mandate");
    // The owner may also request (standing orders such as automatic restocking are owner-signed).
    if (![m.operator.toLowerCase(), m.owner.toLowerCase()].includes(p.requestedBy.toLowerCase())) return block("not the operator");
    if (this.now() >= m.expiry) return block("mandate expired");
    if (m.sessionRevoked) return block("agent key revoked");
    if (this.now() >= m.sessionExpiry) return block("agent key expired");
    if (!m.payees.has(p.payee.toLowerCase())) return block("payee not on the approved list");
    if (p.amount <= 0n) return block("amount must be above zero");
    const inv = p.invoice ? { number: normInvoice(p.invoice.number), amount: p.invoice.amount } : undefined;
    if (inv) r.invoice = inv;
    if (m.requireInvoice && !inv?.number) return block("invoice required: add the invoice number and amount");
    if (inv && inv.amount !== p.amount) return block("amount does not match the invoice");
    if (inv) for (const o of this.requests.values())
      if (o !== r && o.invoice?.number === inv.number && o.payee.toLowerCase() === p.payee.toLowerCase() && ["Paid", "Approved", "PendingApproval"].includes(o.state))
        return block(`duplicate invoice: ${inv.number} from this payee was already ${o.state === "Paid" ? "paid" : "submitted"}`);
    if (p.amount > m.perPaymentCap) return block("over the per-payment cap");
    if (this.spentInPeriod(m) + p.amount > m.periodCap) return block(`over the ${m.period}ly cap`);
    if (p.amount > m.approvalThreshold) { r.state = "PendingApproval"; this.log("PendingApproval", p.requestId, "above approval threshold"); return r; }
    const usual = this.usualAmount(p.payee);
    if (usual !== null && p.amount > usual * 2n) { r.state = "PendingApproval"; r.reason = "unusual amount: more than twice what this payee is usually paid"; this.log("PendingApproval", p.requestId, r.reason); return r; }
    r.state = "Approved"; this.log("Approved", p.requestId, "inside all limits");
    return r;
  }

  ownerApprove(requestId: Hex, by: Address): PaymentRequest {
    const r = this.requests.get(requestId);
    if (!r) throw new Error("unknown request");
    const m = this.mandates.get(r.mandateId)!;
    if (by.toLowerCase() !== m.owner.toLowerCase()) throw new Error("only the owner can approve");
    if (r.state !== "PendingApproval") throw new Error(`cannot approve a ${r.state} request`);
    if (this.spentInPeriod(m) + r.amount > m.periodCap) { r.state = "Blocked"; r.reason = "over the period cap"; this.log("Blocked", requestId, r.reason); return r; }
    r.state = "Approved"; this.log("Approved", requestId, "owner approved");
    return r;
  }

  /** Called with the relay outcome. Decodes C1 revert selectors into reasons. */
  settle(requestId: Hex, outcome: { ok: true; txHash: Hex } | { ok: false; message: string; code?: string }) {
    const r = this.requests.get(requestId);
    if (!r || r.state !== "Approved") throw new Error("only an approved request can settle");
    if (outcome.ok) { r.state = "Paid"; r.txHash = outcome.txHash; this.log("Paid", requestId, `${r.amount} to ${r.payee}`, outcome.txHash); }
    else {
      const sel = outcome.message.match(/0x[0-9a-f]{8}/i)?.[0]?.toLowerCase();
      r.state = "Failed";
      r.reason = outcome.code === "spend_limit_exceeded"
        ? "the agent key's daily limit for network fees is used up (resets at 1 AM WAT); nothing was paid"
        : (sel && C1_ERRORS[sel]) || outcome.message.slice(0, 200);
      this.log("Failed", requestId, r.reason);
    }
    return r;
  }

  // ---- M1 ----
  claimStage(projectId: string, index: number, by: Address) {
    const p = this.mustProject(projectId);
    if (by.toLowerCase() !== p.contractor.toLowerCase()) throw new Error("only the contractor can claim");
    const s = this.nextOpen(p, index);
    s.state = "Claimed"; this.log("StageClaimed", `${projectId}:${index}`, `${s.amount}`);
  }

  /** Verifier's EIP-712 signature, same domain and struct as C1 (`tendr`, v1). */
  async confirmStage(projectId: string, index: number, signature: Hex) {
    const p = this.mustProject(projectId);
    const s = p.stages[index];
    if (!s || s.state !== "Claimed") throw new Error("stage is not claimed");
    const signer = await recoverTypedDataAddress({
      domain: { name: "tendr", version: "1", chainId: this.chainId, verifyingContract: this.c1 },
      types: STAGE_TYPES, primaryType: "StageConfirmation",
      message: { projectId: p.c1ProjectId, stageIndex: BigInt(index), contractor: p.contractor, amount: s.amount },
      signature,
    });
    if (signer.toLowerCase() !== p.verifier.toLowerCase()) {
      this.log("Blocked", `${projectId}:${index}`, "invalid verifier signature");
      throw new Error("invalid verifier signature");
    }
    s.state = "Confirmed"; this.log("StageConfirmed", `${projectId}:${index}`, "verifier signed");
  }

  /** What the agent may send: only the next confirmed stage, only to the registered contractor. */
  releasable(projectId: string, index: number) {
    const p = this.mustProject(projectId);
    if (p.revoked) throw new Error("project revoked");
    if (p.held) throw new Error("project on hold");
    if (this.now() >= p.expiry) throw new Error("project expired");
    const first = p.stages.findIndex((s) => s.state !== "Released");
    if (first !== index) throw new Error("not the next stage");
    const s = p.stages[index];
    if (s.state !== "Confirmed") throw new Error("stage not confirmed by the verifier");
    return { to: p.contractor, amount: s.amount };
  }

  markReleased(projectId: string, index: number, txHash: Hex) {
    const s = this.mustProject(projectId).stages[index];
    s.state = "Released"; s.txHash = txHash; this.log("StageReleased", `${projectId}:${index}`, `${s.amount}`, txHash);
  }

  private mustProject(id: string) { const p = this.projects.get(id); if (!p) throw new Error("unknown project"); return p; }
  private nextOpen(p: Project, index: number) {
    const first = p.stages.findIndex((s) => s.state === "Open");
    if (first !== index) throw new Error("not the next open stage");
    return p.stages[index];
  }
}

export const STAGE_TYPES = {
  StageConfirmation: [
    { name: "projectId", type: "uint256" }, { name: "stageIndex", type: "uint256" },
    { name: "contractor", type: "address" }, { name: "amount", type: "uint256" },
  ],
} as const;

/** Invoice numbers compare without case, spaces or punctuation: "INV-0042" = "inv 0042". */
export function normInvoice(s: string) { return String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 40); }
