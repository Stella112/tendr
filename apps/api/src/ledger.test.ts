import { describe, expect, it } from "vitest";
import { openDb } from "./db";
import { ledgerEntries, periodStart, summarise } from "./ledger";

const O = "0xowner"; const T = "0xcngn"; const N = 1_000_000n;
function seed() {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO paylinks (id, owner, label, token, created_at) VALUES ('pl1', ?, 'Keke 003 hire-purchase', ?, 0)").run(O, T);
  db.prepare("INSERT INTO agreements (id, owner, operator, paylink_id, kind, asset, token, instalment, every, start, grace, maintenance, terms_hash, created_at) VALUES ('a1', ?, '0xop', 'pl1', 'hire-purchase', 'Keke 003', ?, '1', 'day', 0, 2, 'owner', '0x', 0)").run(O, T);
  db.prepare("INSERT INTO receipts (id, paylink_id, tx_hash, payer, amount, token, block_time) VALUES ('r1','pl1','0x1','0x1111111111111111111111111111111111111111',?,?,100), ('r2','pl1','0x2','0x1111111111111111111111111111111111111111',?,?,200)").run(String(9500n * N), T, String(9500n * N), T);
  db.prepare("INSERT INTO mandates (id, owner, wallet, operator, mode, token, c1_id, per_payment_cap, period_cap, period, approval_threshold, expiry, label) VALUES ('m1', ?, ?, '0xop', 'vehicle', ?, '1', '1', '1', 'week', '1', 9, 'Keke 003')").run(O, O, T);
  db.prepare("INSERT INTO payees (mandate_id, address, label) VALUES ('m1', '0xg', 'Mama Bisi Garage')").run();
  db.prepare("INSERT INTO requests (request_id, mandate_id, payee, amount, requested_by, state, tx_hash, at) VALUES ('q1','m1','0xg',?, '0xop', 'Paid', '0x3', 150), ('q2','m1','0xg','5', '0xop', 'Blocked', NULL, 160)").run(String(18000n * N));
  return db;
}

describe("ledger", () => {
  it("counts receipts in, paid requests out, ignores blocked ones, and groups by asset", () => {
    const e = ledgerEntries(seed(), O);
    expect(e.map((x) => `${x.dir}:${x.amount / N}`)).toEqual(["in:9500", "out:18000", "in:9500"]);
    const r = summarise(e, 0, 1000);
    expect(r.byToken[T]).toEqual({ in: 19000n * N, out: 18000n * N, net: 1000n * N });
    expect(r.byUnit).toEqual([{ unit: "Keke 003", token: T, in: 19000n * N, out: 18000n * N, net: 1000n * N }]);
    expect(e.find((x) => x.dir === "out")!.what).toBe("paid Mama Bisi Garage");
  });
  it("filters by period", () => {
    const r = summarise(ledgerEntries(seed(), O), 120, 1000);
    expect(r.byToken[T]).toEqual({ in: 9500n * N, out: 18000n * N, net: -8500n * N });
  });
  it("period starts: UTC day, Monday week, month", () => {
    const t = Date.UTC(2026, 11, 4, 15) / 1000; // Fri 4 Dec 2026
    expect(periodStart("day", t)).toBe(Date.UTC(2026, 11, 4) / 1000);
    expect(periodStart("week", t)).toBe(Date.UTC(2026, 10, 30) / 1000);
    expect(periodStart("month", t)).toBe(Date.UTC(2026, 11, 1) / 1000);
  });
});
