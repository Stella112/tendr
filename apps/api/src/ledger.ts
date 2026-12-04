// Simple ledger: money in (pay-link receipts confirmed onchain) and money out (agent payments and stage releases).
// Only activity that went through tendr is counted. Not formal accounting.
import type { Db } from "./db";

export type Entry = { at: number; dir: "in" | "out"; amount: bigint; token: string; unit: string; what: string; tx: string | null };
export type Report = { from: number; to: number; byToken: Record<string, { in: bigint; out: bigint; net: bigint }>;
  byUnit: { unit: string; token: string; in: bigint; out: bigint; net: bigint }[]; entries: Entry[] };

export function ledgerEntries(db: Db, owner: string): Entry[] {
  const out: Entry[] = [];
  for (const r of db.prepare("SELECT r.amount, r.token, r.block_time, r.tx_hash, r.payer, p.label, (SELECT asset FROM agreements a WHERE a.paylink_id = p.id) AS asset FROM receipts r JOIN paylinks p ON p.id = r.paylink_id WHERE p.owner = ?").all(owner) as any[])
    out.push({ at: r.block_time, dir: "in", amount: BigInt(r.amount), token: r.token, unit: r.asset ?? r.label, what: `payment from ${r.payer.slice(0, 6)}…${r.payer.slice(-4)}`, tx: r.tx_hash });
  for (const r of db.prepare("SELECT q.amount, q.at, q.tx_hash, q.payee, m.token, m.label, (SELECT label FROM payees y WHERE y.mandate_id = m.id AND y.address = q.payee) AS pl FROM requests q JOIN mandates m ON m.id = q.mandate_id WHERE m.owner = ? AND q.state = 'Paid'").all(owner) as any[])
    out.push({ at: r.at, dir: "out", amount: BigInt(r.amount), token: r.token, unit: r.label, what: `paid ${r.pl ?? r.payee}`, tx: r.tx_hash });
  for (const r of db.prepare("SELECT s.amount, s.idx, s.tx_hash, p.token, p.name, (SELECT e.at FROM events e WHERE e.kind = 'Released' AND e.ref = p.id || ':' || s.idx) AS at FROM stages s JOIN projects p ON p.id = s.project_id WHERE p.owner = ? AND s.state = 'Released'").all(owner) as any[])
    out.push({ at: r.at ?? 0, dir: "out", amount: BigInt(r.amount), token: r.token, unit: r.name, what: `stage ${r.idx + 1} released to contractor`, tx: r.tx_hash });
  return out.sort((a, b) => b.at - a.at);
}

export function summarise(entries: Entry[], from: number, to: number): Report {
  const inRange = entries.filter((e) => e.at >= from && e.at < to);
  const byToken: Report["byToken"] = {}; const units = new Map<string, { unit: string; token: string; in: bigint; out: bigint; net: bigint }>();
  for (const e of inRange) {
    const t = (byToken[e.token] ??= { in: 0n, out: 0n, net: 0n });
    const u = units.get(`${e.unit}|${e.token}`) ?? { unit: e.unit, token: e.token, in: 0n, out: 0n, net: 0n };
    if (e.dir === "in") { t.in += e.amount; u.in += e.amount; } else { t.out += e.amount; u.out += e.amount; }
    t.net = t.in - t.out; u.net = u.in - u.out; units.set(`${e.unit}|${e.token}`, u);
  }
  return { from, to, byToken, byUnit: [...units.values()].sort((a, b) => (b.net > a.net ? 1 : b.net < a.net ? -1 : 0)), entries: inRange };
}

export function periodStart(period: "day" | "week" | "month", now: number) {
  const d = new Date(now * 1000);
  if (period === "day") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000;
  if (period === "week") { const day = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day) / 1000; }
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
}

const f6 = (v: bigint) => { const neg = v < 0n; const a = neg ? -v : v; const s = `${a / 1_000_000n}.${(a % 1_000_000n).toString().padStart(6, "0")}`.replace(/\.?0+$/, ""); return (neg ? "-" : "") + s; };
export function reportText(r: Report, title: string, sym: (t: string) => string) {
  const lines = [`${title}: ${r.entries.length} payment(s) through tendr.`];
  for (const [t, v] of Object.entries(r.byToken)) lines.push(`${sym(t)}: in ${f6(v.in)}, out ${f6(v.out)}, net ${f6(v.net)}`);
  for (const u of r.byUnit.slice(0, 8)) lines.push(`- ${u.unit}: in ${f6(u.in)}, out ${f6(u.out)} ${sym(u.token)}`);
  lines.push("Only payments that went through tendr are counted.");
  return lines.join("\n");
}
