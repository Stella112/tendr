// Guardian reminders and calendar (D51). Fixed rules only: dates are read from the owner's words by the patterns below,
// shown back for confirmation, stored in SQLite and sent by the minute tick. A reminder never pays, signs or changes
// a limit: it only sends a message. Times are West Africa Time (UTC+1, no daylight saving).
import type { Db } from "./db";

export const TZ_OFFSET = 3600; // WAT
export const TZ_NAME = "WAT";
export type Every = { unit: "day" | "week" | "month"; n: number; weekday?: number; monthDay?: number; hour: number; minute: number };
export type When = { due: number; every: Every | null; matched: string[] };

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const DAY_RE = "(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday|sday)?";
const MON_RE = "(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*";
const dayIdx = (s: string) => DAYS.findIndex((d) => d.startsWith(s.slice(0, 3)));
const monIdx = (s: string) => MONTHS.findIndex((m) => m.startsWith(s.slice(0, 3)));
const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : NUM[s] ?? NaN);

/** Wall-clock parts in WAT for a unix time. */
export function wat(t: number) {
  const d = new Date((t + TZ_OFFSET) * 1000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours(), min: d.getUTCMinutes() };
}
/** Unix time of a WAT wall-clock moment. Day overflow rolls into the next month (Date.UTC does that). */
export const at = (y: number, m: number, d: number, h: number, min: number) => Date.UTC(y, m, d, h, min) / 1000 - TZ_OFFSET;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const monthDayAt = (y: number, m: number, day: number, h: number, min: number) => { const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12; return at(yy, mm, Math.min(day, daysIn(yy, mm)), h, min); };

function timeOfDay(t: string, matched: string[]): { h: number; min: number } | null {
  const ap = t.match(/\b(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/);
  if (ap) { matched.push(ap[0]); let h = Number(ap[1]) % 12; if (ap[3] === "pm") h += 12; return { h, min: Number(ap[2] ?? 0) }; }
  const hm = t.match(/\bat\s+(\d{1,2})[:.](\d{2})\b/);
  if (hm && Number(hm[1]) < 24) { matched.push(hm[0]); return { h: Number(hm[1]), min: Number(hm[2]) }; }
  const w = t.match(/\b(morning|noon|midday|afternoon|evening|tonight)\b/);
  if (w) { matched.push(w[0]); return { h: { morning: 9, noon: 12, midday: 12, afternoon: 14, evening: 18, tonight: 20 }[w[1]]!, min: 0 }; }
  return null;
}

/** Read when from the owner's words, relative to `now`. Null when no date or repeat is said. */
export function parseWhen(text: string, now: number): When | null {
  const t = ` ${text.toLowerCase().replace(/[,]/g, " ").replace(/\s+/g, " ")} `;
  const matched: string[] = [];
  const tod = timeOfDay(t, matched); const hh = tod?.h ?? 9, mm = tod?.min ?? 0;
  const n0 = wat(now);
  const today = (h = hh, m = mm) => at(n0.y, n0.m, n0.d, h, m);
  const nextWeekday = (wd: number, strictlyAfterToday = false) => {
    let add = (wd - n0.wd + 7) % 7; if (add === 0 && (strictlyAfterToday || today() <= now)) add = 7;
    return at(n0.y, n0.m, n0.d + add, hh, mm);
  };
  const nextMonthDay = (day: number) => { const c = monthDayAt(n0.y, n0.m, day, hh, mm); return c > now ? c : monthDayAt(n0.y, n0.m + 1, day, hh, mm); };
  const ord = "(\\d{1,2})(?:st|nd|rd|th)";
  let m: RegExpMatchArray | null;

  // Repeats.
  const ev = (every: Every, due: number): When => ({ due, every, matched });
  if ((m = t.match(new RegExp(`\\bevery\\s+${DAY_RE}\\b`)))) { matched.push(m[0]); const wd = dayIdx(m[1]); return ev({ unit: "week", n: 1, weekday: wd, hour: hh, minute: mm }, nextWeekday(wd)); }
  if ((m = t.match(new RegExp(`\\b(?:every|each)\\s+(?:month\\s+on\\s+the\\s+)?${ord}\\b|\\bon\\s+the\\s+${ord}\\s+(?:of\\s+)?(?:every|each)\\s+month\\b|\\b(?:every|each)\\s+month\\s+on\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b`)))) {
    matched.push(m[0]); const day = Number(m[1] ?? m[2] ?? m[3]);
    if (day >= 1 && day <= 31) return ev({ unit: "month", n: 1, monthDay: day, hour: hh, minute: mm }, nextMonthDay(day));
  }
  if ((m = t.match(/\bevery\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(day|week|month)s?\b/))) {
    matched.push(m[0]); const n = num(m[1]); const unit = m[2] as Every["unit"];
    if (n >= 1) {
      const due = unit === "month" ? monthDayAt(n0.y, n0.m + n, n0.d, hh, mm) : today() + n * (unit === "week" ? 7 : 1) * 86400;
      return ev({ unit, n, ...(unit === "month" ? { monthDay: n0.d } : {}), hour: hh, minute: mm }, due);
    }
  }
  if ((m = t.match(/\b(?:every|each)\s+(day|morning|evening|night)\b|\bdaily\b/))) { matched.push(m[0]); return ev({ unit: "day", n: 1, hour: hh, minute: mm }, today() > now ? today() : today() + 86400); }
  if ((m = t.match(/\b(?:every|each)\s+week\b|\bweekly\b/))) { matched.push(m[0]); return ev({ unit: "week", n: 1, weekday: n0.wd, hour: hh, minute: mm }, nextWeekday(n0.wd, true)); }
  if ((m = t.match(/\b(?:every|each)\s+month\b|\bmonthly\b/))) { matched.push(m[0]); return ev({ unit: "month", n: 1, monthDay: n0.d, hour: hh, minute: mm }, monthDayAt(n0.y, n0.m + 1, n0.d, hh, mm)); }

  // One-off.
  const one = (due: number): When => ({ due, every: null, matched });
  if ((m = t.match(/\bin\s+(\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(minute|min|hour|hr|day|week|month)s?\b/))) {
    matched.push(m[0]); const n = num(m[1]); const u = m[2];
    if (u.startsWith("min")) return one(now + n * 60);
    if (u.startsWith("h")) return one(now + n * 3600);
    if (u === "month") return one(monthDayAt(n0.y, n0.m + n, n0.d, hh, mm));
    return one(today() + n * (u === "week" ? 7 : 1) * 86400);
  }
  if ((m = t.match(/\bday after tomorrow\b/))) { matched.push(m[0]); return one(today() + 2 * 86400); }
  if ((m = t.match(/\btomorrow\b|\btmr\b|\btmrw\b|\btomoro\b|\btomorrow\b/))) { matched.push(m[0]); return one(today() + 86400); }
  if ((m = t.match(/\b(today|tonight|this (?:morning|afternoon|evening))\b/))) { matched.push(m[0]); const d = today(m[1] === "tonight" && !tod ? 20 : hh); return one(d > now ? d : now + 60); }
  if ((m = t.match(/\bnext\s+week\b/))) { matched.push(m[0]); return one(nextWeekday(1, true)); }
  if ((m = t.match(/\bnext\s+month\b/))) { matched.push(m[0]); return one(monthDayAt(n0.y, n0.m + 1, 1, hh, mm)); }
  // Dates: "15 december", "december 15", "the 15th", "on 15/12".
  const year = (mo: number, d: number) => { const c = at(n0.y, mo, d, hh, mm); return c > now ? c : at(n0.y + 1, mo, d, hh, mm); };
  if ((m = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON_RE}\\b`)))) { matched.push(m[0]); const d = Number(m[1]), mo = monIdx(m[2]); if (d >= 1 && d <= daysIn(n0.y, mo)) return one(year(mo, d)); }
  if ((m = t.match(new RegExp(`\\b${MON_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`)))) { matched.push(m[0]); const d = Number(m[2]), mo = monIdx(m[1]); if (d >= 1 && d <= daysIn(n0.y, mo)) return one(year(mo, d)); }
  if ((m = t.match(/\bon\s+(\d{1,2})\/(\d{1,2})\b/))) { matched.push(m[0]); const d = Number(m[1]), mo = Number(m[2]) - 1; if (mo >= 0 && mo < 12 && d >= 1 && d <= daysIn(n0.y, mo)) return one(year(mo, d)); }
  if ((m = t.match(new RegExp(`\\b(?:on\\s+)?the\\s+${ord}\\b|\\bon\\s+${ord}\\b|\\b(?:on\\s+)?the\\s+(\\d{1,2})\\b(?!\\s*(?:k|thousand|million|naira|days?|weeks?|months?|bags?|pcs))`)))) {
    matched.push(m[0]); const d = Number(m[1] ?? m[2] ?? m[3]); if (d >= 1 && d <= 31) return one(nextMonthDay(d));
  }
  if ((m = t.match(new RegExp(`\\b(?:on\\s+|next\\s+|this\\s+|by\\s+)?${DAY_RE}\\b`)))) { matched.push(m[0]); return one(nextWeekday(dayIdx(m[1]), /^next/.test(m[0].trim()))); }
  if (tod) { const d = today(); return one(d > now ? d : d + 86400); }
  return null;
}

/** The first occurrence of a repeat strictly after `after`. */
export function nextDue(e: Every, prev: number, after: number): number {
  let due = prev;
  for (let i = 0; i < 2000 && due <= after; i++) {
    if (e.unit === "month") { const p = wat(due); due = monthDayAt(p.y, p.m + e.n, e.monthDay ?? p.d, e.hour, e.minute); }
    else due += e.n * (e.unit === "week" ? 7 : 1) * 86400;
  }
  return due;
}

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function whenText(t: number) {
  const p = wat(t); const h12 = p.h % 12 || 12;
  return `${SHORT_DAYS[p.wd]} ${p.d} ${SHORT_MONTHS[p.m]}, ${h12}${p.min ? `:${String(p.min).padStart(2, "0")}` : ""} ${p.h < 12 ? "AM" : "PM"} ${TZ_NAME}`;
}
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
export function everyText(e: Every) {
  if (e.unit === "day") return e.n === 1 ? "every day" : `every ${e.n} days`;
  if (e.unit === "week") return e.n === 1 && e.weekday !== undefined ? `every ${DAYS[e.weekday][0].toUpperCase()}${DAYS[e.weekday].slice(1)}` : `every ${e.n === 1 ? "week" : `${e.n} weeks`}`;
  return e.n === 1 ? `every month on the ${ordinal(e.monthDay ?? 1)}` : `every ${e.n} months`;
}

/** Remove the date and time words from a sentence, to see what is left to remember. */
export function withoutWhen(text: string, w: When) {
  let s = ` ${text.replace(/[,]/g, " ").replace(/\s+/g, " ")} `;
  for (const m of w.matched) s = s.replace(new RegExp(m.trim().replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"), "i"), " ");
  return s.replace(/\b(on|at|by|in|from|starting)\s*$/i, "").replace(/\s+/g, " ").trim();
}

// ---- Stored reminders and the calendar ----
export type Reminder = { id: string; owner: string; text: string; amount: string | null; due: number; every: string | null; created_at: number; active: number; source: string };

export function addReminder(db: Db, r: { id: string; owner: string; text: string; amount: string | null; due: number; every: Every | null; now: number }) {
  db.prepare("INSERT INTO reminders (id, owner, text, amount, due, every, created_at, active, source) VALUES (?,?,?,?,?,?,?,1,'owner')")
    .run(r.id, r.owner, r.text, r.amount, r.due, r.every ? JSON.stringify(r.every) : null, r.now);
}

/** Send every due reminder once: a one-off is switched off, a repeat moves to its next date (after `now`, so a server
 *  that was down sends one catch-up message, not a burst). The row is updated before the message goes out. */
export async function sendDueReminders(db: Db, now: number, send: (owner: string, ref: string, text: string) => Promise<void>) {
  for (const r of db.prepare("SELECT * FROM reminders WHERE active = 1 AND due <= ?").all(now) as Reminder[]) {
    const e: Every | null = r.every ? JSON.parse(r.every) : null;
    const res = e ? db.prepare("UPDATE reminders SET due = ? WHERE id = ? AND due = ?").run(nextDue(e, r.due, now), r.id, r.due)
      : db.prepare("UPDATE reminders SET active = 0 WHERE id = ? AND active = 1").run(r.id);
    if (Number(res.changes) !== 1) continue; // another tick already took it
    await send(r.owner, `${r.id}:${r.due}`, `Reminder: ${r.text}${r.amount ? ` (₦${(Number(BigInt(r.amount)) / 1e6).toLocaleString("en-NG")})` : ""}.${e ? ` Next: ${whenText(nextDue(e, r.due, now))}.` : ""}`);
  }
}

export type CalItem = { at: number; title: string; amount: string | null; source: "reminder" | "paylink" | "agreement" | "credit" | "project" | "key"; id?: string; repeat?: string };

/** Everything with a date in the next `days` days, from the owner's records. Reminders are what the owner told Guardian;
 *  the rest comes from pay links, agreements, credit sales, projects and the agent key as recorded. */
export function calendar(db: Db, owner: string, now: number, days = 30): CalItem[] {
  const end = now + days * 86400; const out: CalItem[] = [];
  for (const r of db.prepare("SELECT * FROM reminders WHERE owner = ? AND active = 1 AND due <= ?").all(owner, end) as Reminder[]) {
    const e: Every | null = r.every ? JSON.parse(r.every) : null;
    let d = r.due;
    for (let i = 0; i < 31 && d <= end; i++) { out.push({ at: d, title: r.text, amount: r.amount, source: "reminder", id: r.id, repeat: e ? everyText(e) : undefined }); if (!e) break; d = nextDue(e, d, d); }
  }
  for (const l of db.prepare("SELECT id, label, expected_amount, next_due, every FROM paylinks WHERE owner = ? AND next_due IS NOT NULL AND next_due <= ?").all(owner, end) as any[]) {
    let d = l.next_due; const step = l.every === "day" ? 86400 : l.every === "week" ? 7 * 86400 : 0;
    for (let i = 0; i < 31 && d <= end; i++) { if (d >= now - 86400) out.push({ at: d, title: `Expected payment: ${l.label}`, amount: l.expected_amount, source: "paylink", id: l.id }); if (!step) break; d += step; }
  }
  for (const a of db.prepare("SELECT id, asset, instalment, every, start FROM agreements WHERE owner = ? AND confirmed_at IS NOT NULL").all(owner) as any[]) {
    const step = a.every === "day" ? 86400 : 7 * 86400; let d = a.start <= now ? a.start + Math.ceil((now - a.start) / step) * step : a.start;
    for (let i = 0; i < 31 && d <= end; i++, d += step) out.push({ at: d, title: `Instalment due: ${a.asset}`, amount: a.instalment, source: "agreement", id: a.id });
  }
  for (const c of db.prepare("SELECT id, customer, amount, due FROM credits WHERE owner = ? AND state = 'Approved' AND due BETWEEN ? AND ?").all(owner, now - 86400, end) as any[])
    out.push({ at: c.due, title: `Credit due: ${c.customer}`, amount: c.amount, source: "credit", id: c.id });
  for (const p of db.prepare("SELECT id, name, expiry FROM projects WHERE owner = ? AND revoked = 0 AND expiry BETWEEN ? AND ?").all(owner, now, end) as any[])
    out.push({ at: p.expiry, title: `Project deadline: ${p.name}`, amount: null, source: "project", id: p.id });
  for (const s of db.prepare("SELECT expiry FROM sessions WHERE wallet = ? AND revoked = 0 AND expiry BETWEEN ? AND ?").all(owner, now, end) as any[])
    out.push({ at: s.expiry, title: "Agent key expires: grant a new one to keep payments running", amount: null, source: "key" });
  return out.sort((a, b) => a.at - b.at).slice(0, 100);
}
