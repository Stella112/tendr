import { describe, expect, it } from "vitest";
import { checkReserves, surplus } from "./reserves";

const R = [{ name: "restocking", amount: 150n, mandateId: "m_shop" }, { name: "operating", amount: 35n, mandateId: null }, { name: "emergency", amount: 15n, mandateId: null }];
describe("reserves", () => {
  it("matches the 250,000 example: 50,000 surplus", () => { expect(surplus(250n, R, 0n)).toBe(50n); });
  it("a payment not tied to a reserve can only use the surplus", () => {
    expect(checkReserves(250n, 50n, R, 0n, "m_vehicle")).toEqual({ ok: true });
    expect(checkReserves(250n, 51n, R, 0n, "m_vehicle")).toEqual({ ok: false, reason: "would dip into protected money (restocking, operating, emergency)" });
  });
  it("the supplier mandate may spend the restocking reserve, but not the others", () => {
    expect(checkReserves(250n, 200n, R, 0n, "m_shop")).toEqual({ ok: true });
    expect(checkReserves(250n, 201n, R, 0n, "m_shop").ok).toBe(false);
  });
  it("unreleased project stages are protected from other spending", () => {
    expect(checkReserves(250n, 1n, [], 250n, "m_vehicle")).toEqual({ ok: false, reason: "would dip into protected money (project stage money)" });
    expect(surplus(100n, R, 0n)).toBe(0n);
  });
});
