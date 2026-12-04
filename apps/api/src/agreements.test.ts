import { describe, expect, it } from "vitest";
import { progress, termsText, type Agreement } from "./agreements";

const D = 86400; const N = 1_000_000n; // 6 decimals
const hp: Agreement = { kind: "hire-purchase", total: 3_800_000n * N, instalment: 9_500n * N, periodSeconds: D, start: 0, graceInstalments: 2, breakPeriods: 0 };
const pays = (n: number, amt = 9_500n * N) => Array.from({ length: n }, (_, i) => ({ amount: amt, at: (i + 1) * D }));

describe("agreement progress", () => {
  it("matches the 41-of-400 example: 389,500 paid, 3,410,500 outstanding, 10.25%", () => {
    const p = progress(hp, pays(41), 41 * D + 10);
    expect(p.paid).toBe(389_500n * N); expect(p.outstanding).toBe(3_410_500n * N); expect(p.percent).toBe(10.25);
    expect(p.periodsTotal).toBe(400); expect(p.status).toBe("OnTrack");
  });
  it("not started before the first period ends", () => { expect(progress(hp, [], D - 1).status).toBe("NotStarted"); });
  it("grace for up to 2 missed instalments, overdue at 3", () => {
    expect(progress(hp, pays(8), 10 * D).status).toBe("Grace");
    const o = progress(hp, pays(7), 10 * D); expect(o.status).toBe("Overdue"); expect(o.arrears).toBe(3n * 9_500n * N);
  });
  it("approved breaks are not counted as due", () => {
    expect(progress({ ...hp, breakPeriods: 3 }, pays(7), 10 * D).status).toBe("OnTrack");
  });
  it("flags a partial last payment", () => {
    const p = progress(hp, [...pays(2), { amount: 5_000n * N, at: 3 * D }], 3 * D + 1);
    expect(p.lastPaymentPartial).toBe(true); expect(p.arrears).toBe(4_500n * N); expect(p.status).toBe("Grace");
  });
  it("completes at the total and never expects more than the total", () => {
    const small: Agreement = { ...hp, total: 20_000n * N };
    const p = progress(small, pays(3), 50 * D);
    expect(p.periodsTotal).toBe(3); expect(p.expectedSoFar).toBe(20_000n * N); expect(p.status).toBe("Completed"); expect(p.outstanding).toBe(0n);
  });
  it("open-ended rental has no total, tracks arrears only", () => {
    const p = progress({ ...hp, kind: "rental", total: null }, pays(2), 5 * D);
    expect(p.outstanding).toBeNull(); expect(p.percent).toBeNull(); expect(p.status).toBe("Overdue");
  });
  it("terms text changes when any term changes", () => {
    const t = { id: "a", kind: "hire-purchase", asset: "Keke 003", owner: "0xA", operator: "0xB", token: "0xC", total: "1", instalment: "1", every: "day", start: 1, graceInstalments: 2, maintenance: "operator" };
    expect(termsText(t)).not.toBe(termsText({ ...t, instalment: "2" }));
    expect(termsText(t)).toContain("does not by itself transfer legal ownership");
  });
});
