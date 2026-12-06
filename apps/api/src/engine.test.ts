import { beforeEach, describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { Engine, STAGE_TYPES, type Mandate } from "./engine";

const C1 = "0xe31234bc6e9d78b40cf8a57315ba918a042d46d9" as const;
const owner = "0x00000000000000000000000000000000000000a1" as const;
const operator = "0x00000000000000000000000000000000000000b2" as const;
const garage = "0x00000000000000000000000000000000000000c3" as const;
const stranger = "0x00000000000000000000000000000000000000d4" as const;
const verifier = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const impostor = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");
const contractor = "0x00000000000000000000000000000000000000e5" as const;
const rid = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as const;

let t = 1_000_000;
let e: Engine;
const mandate = (over: Partial<Mandate> = {}): Mandate => ({
  id: "m1", mode: "vehicle", owner, wallet: owner, operator, token: "0x00000000000000000000000000000000000000f6",
  c1MandateId: 1n, payees: new Map([[garage, "Garage"]]), perPaymentCap: 100n, periodCap: 250n, period: "week",
  approvalThreshold: 80n, expiry: t + 10 * 86400, sessionExpiry: t + 2 * 86400, sessionRevoked: false, ...over,
});

beforeEach(() => { t = 1_000_000; e = new Engine(C1, 42220, () => t); e.mandates.set("m1", mandate()); });
const req = (n: number, amount: bigint, payee: `0x${string}` = garage, by: `0x${string}` = operator) =>
  e.request({ requestId: rid(n), mandateId: "m1", payee, amount, requestedBy: by });

describe("payment rules", () => {
  it("approves inside every limit", () => expect(req(1, 50n).state).toBe("Approved"));
  it("blocks a payee not on the list (wrong recipient)", () => expect(req(1, 10n, stranger)).toMatchObject({ state: "Blocked", reason: "payee not on the approved list" }));
  it("blocks over the per-payment cap", () => expect(req(1, 101n).reason).toBe("over the per-payment cap"));
  it("blocks over the period cap", () => {
    for (const [i, a] of [[1, 80n], [2, 80n], [3, 80n]] as const) e.settle(req(i, a).requestId, { ok: true, txHash: rid(90 + i) });
    expect(req(4, 20n).reason).toBe("over the weekly cap");
  });
  it("frees the cap after the period passes", () => {
    for (const i of [1, 2, 3]) e.settle(req(i, 80n).requestId, { ok: true, txHash: rid(90 + i) });
    t += 7 * 86400 + 1;
    expect(e.mandates.get("m1")!.sessionExpiry = t + 100).toBeTruthy();
    expect(req(4, 80n).state).toBe("Approved");
  });
  it("blocks when the agent key has expired", () => { t += 2 * 86400; expect(req(1, 10n).reason).toBe("agent key expired"); });
  it("blocks when the agent key is revoked", () => { e.mandates.get("m1")!.sessionRevoked = true; expect(req(1, 10n).reason).toBe("agent key revoked"); });
  it("blocks a request from someone other than the operator", () => expect(req(1, 10n, garage, stranger).reason).toBe("not the operator"));
  it("sends amounts above the threshold to the owner", () => {
    expect(req(1, 90n).state).toBe("PendingApproval");
    expect(() => e.ownerApprove(rid(1), operator)).toThrow(/only the owner/);
    expect(e.ownerApprove(rid(1), owner).state).toBe("Approved");
  });
  it("replaying a request never pays twice", () => {
    const a = req(1, 50n); e.settle(a.requestId, { ok: true, txHash: rid(99) });
    const b = req(1, 50n);
    expect(b).toBe(a); expect(b.state).toBe("Paid");
    expect(() => e.settle(rid(1), { ok: true, txHash: rid(98) })).toThrow();
  });
  it("decodes C1 reverts from the relay", () => {
    const a = req(1, 50n);
    expect(e.settle(a.requestId, { ok: false, message: "0xa0a30653. Try again" }).reason).toBe("PayeeNotAllowed");
  });
  it("says plainly when the session's daily fee allowance is used up", () => {
    const a = req(1, 50n);
    const r = e.settle(a.requestId, { ok: false, code: "spend_limit_exceeded", message: "ExceededSpendLimit 0x9054c912" });
    expect(r.state).toBe("Failed"); expect(r.reason).toMatch(/daily limit for network fees.*nothing was paid/);
  });
  it("audits every transition", () => { req(1, 50n); req(2, 500n); expect(e.audit.map((x) => x.kind)).toEqual(["Requested", "Approved", "Requested", "Blocked"]); });
});

describe("M1 stages", () => {
  beforeEach(() => {
    e.projects.set("p1", { id: "p1", wallet: owner, c1ProjectId: 1n, contractor, verifier: verifier.address,
      stages: [{ amount: 100n, state: "Open" }, { amount: 200n, state: "Open" }], expiry: t + 30 * 86400, held: false, revoked: false });
  });
  const sign = (acct: typeof verifier, index: number, amount: bigint) => acct.signTypedData({
    domain: { name: "tendr", version: "1", chainId: 42220, verifyingContract: C1 }, types: STAGE_TYPES, primaryType: "StageConfirmation",
    message: { projectId: 1n, stageIndex: BigInt(index), contractor, amount } });

  it("releases stage 1 only after claim and verifier signature, to the contractor", async () => {
    expect(() => e.releasable("p1", 0)).toThrow(/not confirmed/);
    e.claimStage("p1", 0, contractor);
    await e.confirmStage("p1", 0, await sign(verifier, 0, 100n));
    expect(e.releasable("p1", 0)).toEqual({ to: contractor, amount: 100n });
  });
  it("rejects the wrong signer", async () => {
    e.claimStage("p1", 0, contractor);
    await expect(e.confirmStage("p1", 0, await sign(impostor, 0, 100n))).rejects.toThrow(/invalid verifier/);
  });
  it("rejects a signature over a different amount", async () => {
    e.claimStage("p1", 0, contractor);
    await expect(e.confirmStage("p1", 0, await sign(verifier, 0, 999n))).rejects.toThrow(/invalid verifier/);
  });
  it("only the contractor can claim, and only the next stage", () => {
    expect(() => e.claimStage("p1", 0, stranger)).toThrow(/only the contractor/);
    expect(() => e.claimStage("p1", 1, contractor)).toThrow(/next open/);
  });
  it("double release is refused", async () => {
    e.claimStage("p1", 0, contractor);
    await e.confirmStage("p1", 0, await sign(verifier, 0, 100n));
    e.markReleased("p1", 0, rid(5));
    expect(() => e.releasable("p1", 0)).toThrow(/not the next stage/);
  });
  it("hold, revoke and expiry stop releases", async () => {
    e.claimStage("p1", 0, contractor);
    await e.confirmStage("p1", 0, await sign(verifier, 0, 100n));
    const p = e.projects.get("p1")!;
    p.held = true; expect(() => e.releasable("p1", 0)).toThrow(/hold/); p.held = false;
    t = p.expiry; expect(() => e.releasable("p1", 0)).toThrow(/expired/); t = 1_000_000;
    p.revoked = true; expect(() => e.releasable("p1", 0)).toThrow(/revoked/);
  });
});

describe("unusual amounts", () => {
  it("more than twice the usual paid amount to a payee waits for the owner", async () => {
    const { Engine } = await import("./engine");
    const e = new Engine("0x0000000000000000000000000000000000000c01", 42220, () => 1000);
    const P = "0x00000000000000000000000000000000000000aa" as const; const O = "0x00000000000000000000000000000000000000bb" as const;
    e.mandates.set("m", { id: "m", mode: "shop", owner: O, wallet: O, operator: O, token: O, c1MandateId: 1n, payees: new Map([[P, "Supplier"]]),
      perPaymentCap: 1000n, periodCap: 100000n, period: "week", approvalThreshold: 1000n, expiry: 9e9, sessionExpiry: 9e9, sessionRevoked: false });
    for (const [i, a] of [100n, 110n, 90n].entries()) { const r = e.request({ requestId: `0x${i}` as any, mandateId: "m", payee: P, amount: a, requestedBy: O }); r.state = "Paid"; }
    expect(e.usualAmount(P)).toBe(100n);
    expect(e.request({ requestId: "0x10", mandateId: "m", payee: P, amount: 200n, requestedBy: O }).state).toBe("Approved");
    expect(e.request({ requestId: "0x11", mandateId: "m", payee: P, amount: 201n, requestedBy: O })).toMatchObject({ state: "PendingApproval", reason: "unusual amount: more than twice what this payee is usually paid" });
  });
});
