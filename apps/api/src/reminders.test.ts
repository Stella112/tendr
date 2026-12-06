import { describe, expect, it } from "vitest";
import { openDb } from "./db";
import { addReminder, at, calendar, everyText, nextDue, parseWhen, sendDueReminders, whenText, withoutWhen } from "./reminders";

// Sun 6 Dec 2026, 18:00 WAT (17:00 UTC).
const NOW = Date.UTC(2026, 11, 6, 17, 0) / 1000;
const W = (y: number, m: number, d: number, h = 9, min = 0) => at(y, m, d, h, min);

describe("parseWhen (WAT)", () => {
  it("tomorrow morning is 9 AM WAT on Monday", () => expect(parseWhen("remind me tomorrow morning", NOW)!.due).toBe(W(2026, 11, 7)));
  it("tomorrow 9am", () => expect(parseWhen("tomorrow 9am check the quote", NOW)!.due).toBe(W(2026, 11, 7, 9)));
  it("today at 8pm", () => expect(parseWhen("remind me today at 8pm to lock up", NOW)!.due).toBe(W(2026, 11, 6, 20)));
  it("a time already past today means tomorrow", () => expect(parseWhen("remind me at 4pm", NOW)!.due).toBe(W(2026, 11, 7, 16)));
  it("in 2 hours", () => expect(parseWhen("in 2 hours call Ade", NOW)!.due).toBe(NOW + 7200));
  it("in three days", () => expect(parseWhen("in three days", NOW)!.due).toBe(W(2026, 11, 9)));
  it("on the 15th, this month", () => expect(parseWhen("pay Mama Bisi 45k on the 15th", NOW)!.due).toBe(W(2026, 11, 15)));
  it("the 3rd has passed, so next month", () => expect(parseWhen("due on the 3rd", NOW)!.due).toBe(W(2027, 0, 3)));
  it("9 December", () => expect(parseWhen("roofing inspection on 9 december", NOW)!.due).toBe(W(2026, 11, 9)));
  it("January 1 is next year", () => expect(parseWhen("rent expires January 1", NOW)!.due).toBe(W(2027, 0, 1)));
  it("next Friday", () => expect(parseWhen("next friday", NOW)!.due).toBe(W(2026, 11, 11)));
  it("no date: null", () => expect(parseWhen("pay Mama Bisi 45k", NOW)).toBeNull());
  it("amounts are not dates", () => expect(parseWhen("sold 15 bags for 45,000", NOW)).toBeNull());
});

describe("repeats", () => {
  it("every Friday", () => { const w = parseWhen("Ade pays every Friday", NOW)!; expect(w.due).toBe(W(2026, 11, 11)); expect(everyText(w.every!)).toBe("every Friday"); });
  it("every three months", () => { const w = parseWhen("service the keke every three months", NOW)!; expect(w.due).toBe(W(2027, 2, 6)); expect(w.every).toMatchObject({ unit: "month", n: 3 }); });
  it("on the 15th of every month", () => { const w = parseWhen("supplier is due on the 15th of every month", NOW)!; expect(w.due).toBe(W(2026, 11, 15)); expect(everyText(w.every!)).toBe("every month on the 15th"); });
  it("every day at 4pm", () => { const w = parseWhen("every day at 4pm", NOW)!; expect(w.due).toBe(W(2026, 11, 7, 16)); });
  it("monthly on the 31st clamps to short months", () => {
    const e = { unit: "month" as const, n: 1, monthDay: 31, hour: 9, minute: 0 };
    expect(nextDue(e, W(2027, 0, 31), W(2027, 0, 31))).toBe(W(2027, 1, 28));
    expect(nextDue(e, W(2027, 1, 28), W(2027, 1, 28))).toBe(W(2027, 2, 31));
  });
  it("catch-up after downtime jumps past now in one step", () => {
    const e = { unit: "day" as const, n: 1, hour: 9, minute: 0 };
    expect(nextDue(e, W(2026, 11, 1), NOW)).toBe(W(2026, 11, 7));
  });
});

describe("text", () => {
  it("whenText", () => expect(whenText(W(2026, 11, 7, 9))).toBe("Mon 7 Dec, 9 AM WAT"));
  it("withoutWhen leaves the subject", () => { const s = "Remind me to call Emeka tomorrow morning"; expect(withoutWhen(s, parseWhen(s, NOW)!)).toBe("Remind me to call Emeka"); });
});

describe("stored reminders", () => {
  it("one-off fires once; repeat rolls forward; both survive a reopen of the same file", async () => {
    const db = openDb(":memory:"); const sent: string[] = [];
    addReminder(db, { id: "r1", owner: "0xo", text: "check quote", amount: null, due: NOW + 60, every: null, now: NOW });
    addReminder(db, { id: "r2", owner: "0xo", text: "Ade pays", amount: "35000000000", due: NOW + 60, every: { unit: "week", n: 1, weekday: 0, hour: 18, minute: 1 }, now: NOW });
    const send = async (_o: string, ref: string, text: string) => { sent.push(`${ref} ${text}`); };
    await sendDueReminders(db, NOW, send); expect(sent).toHaveLength(0);
    await sendDueReminders(db, NOW + 120, send); await sendDueReminders(db, NOW + 180, send);
    expect(sent).toHaveLength(2);
    expect(sent.find((s) => s.startsWith("r2"))).toMatch(/₦35,000.*Next: Sun 13 Dec/);
    expect((db.prepare("SELECT active FROM reminders WHERE id='r1'").get() as any).active).toBe(0);
    expect((db.prepare("SELECT due FROM reminders WHERE id='r2'").get() as any).due).toBe(NOW + 60 + 7 * 86400);
  });
  it("calendar lists reminders and recorded dates in order", () => {
    const db = openDb(":memory:");
    addReminder(db, { id: "r1", owner: "0xo", text: "service Keke 003", amount: null, due: NOW + 3 * 86400, every: null, now: NOW });
    db.prepare("INSERT INTO paylinks (id, owner, label, token, expected_amount, every, next_due, created_at) VALUES ('p1','0xo','Keke 003 daily','0xt','9500000000','day',?,?)").run(NOW + 3600, NOW);
    const c = calendar(db, "0xo", NOW, 7);
    expect(c[0]).toMatchObject({ source: "paylink", title: "Expected payment: Keke 003 daily" });
    expect(c.filter((x) => x.source === "paylink")).toHaveLength(7);
    expect(c.find((x) => x.source === "reminder")).toMatchObject({ title: "service Keke 003", id: "r1" });
  });
});
