import { describe, expect, it } from "vitest";
import { onHand, reconcile, supplierPrices, type Move } from "./inventory";

const mv = (p: Partial<Move>): Move => ({ item_id: "i1", kind: "in", qty: 0, unit_cost: null, supplier: null, price: null, at: 0, ...p });
describe("inventory", () => {
  const moves = [mv({ qty: 20, unit_cost: "500000000", supplier: "Ade Wholesale", at: 1 }), mv({ qty: 10, unit_cost: "450000000", supplier: "Bola Stores", at: 2 }),
    mv({ qty: 10, unit_cost: "520000000", supplier: "ade wholesale", at: 3 }), mv({ kind: "sale", qty: 7, price: "700000000", at: 4 }), mv({ kind: "count", qty: -2, at: 5 })];
  it("stock on hand includes sales and count corrections", () => expect(onHand(moves, "i1")).toBe(31));
  it("keeps each supplier's latest price, cheapest first", () => {
    expect(supplierPrices(moves, "i1").map((p) => [p.supplier, p.unitCost])).toEqual([["Bola Stores", 450_000_000n], ["ade wholesale", 520_000_000n]]);
  });
  it("compares recorded sales with takings", () => {
    expect(reconcile(moves, 4_000_000_000n, 0, 10)).toEqual({ recordedSales: 4_900_000_000n, takings: 4_000_000_000n, difference: -900_000_000n });
    expect(reconcile(moves, 0n, 5, 10).recordedSales).toBe(0n);
  });
});
