// Shop stock: entries, sales, counts, restock thresholds, supplier prices, and takings reconciliation.
// Pure functions; quantities are whole units, money is 6-decimal token units. Not formal accounting.
export type Item = { id: string; name: string; unit: string; restock_at: number; sell_price: string | null };
export type Move = { item_id: string; kind: "in" | "sale" | "count"; qty: number; unit_cost: string | null; supplier: string | null; price: string | null; at: number };

/** Stock on hand: "in" adds, "sale" subtracts, "count" stores the signed correction found at a count. */
export const onHand = (moves: Move[], itemId: string) =>
  moves.filter((m) => m.item_id === itemId).reduce((s, m) => s + (m.kind === "sale" ? -m.qty : m.qty), 0);

/** Last price paid per supplier for an item, cheapest first. */
export function supplierPrices(moves: Move[], itemId: string) {
  const last = new Map<string, { supplier: string; unitCost: bigint; at: number }>();
  for (const m of moves) if (m.item_id === itemId && m.kind === "in" && m.unit_cost && m.supplier) {
    const k = m.supplier.trim().toLowerCase(); const prev = last.get(k);
    if (!prev || m.at >= prev.at) last.set(k, { supplier: m.supplier.trim(), unitCost: BigInt(m.unit_cost), at: m.at });
  }
  return [...last.values()].sort((a, b) => (a.unitCost < b.unitCost ? -1 : a.unitCost > b.unitCost ? 1 : 0));
}

/** Recorded sales value in [from, to) against takings confirmed onchain in the same window. */
export function reconcile(moves: Move[], takings: bigint, from: number, to: number) {
  const sales = moves.filter((m) => m.kind === "sale" && m.at >= from && m.at < to).reduce((s, m) => s + BigInt(m.price ?? "0") * BigInt(m.qty), 0n);
  return { recordedSales: sales, takings, difference: takings - sales };
}
