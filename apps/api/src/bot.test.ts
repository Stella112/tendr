import { describe, expect, it } from "vitest";
import { openDb } from "./db";
import { handleCommand, type OwnerActions } from "./bot";

const OWNER = "0x00000000000000000000000000000000000000aa";
function setup() {
  const db = openDb(":memory:");
  const calls: string[] = [];
  const act: OwnerActions = {
    approve: async (o, p) => { calls.push(`approve:${o}:${p}`); if (p === "0xbad") throw new Error("no single pending request matches"); return { state: "Paid" }; },
    setHold: async (o, id, h) => { calls.push(`hold:${o}:${id}:${h}`); return { ok: true }; },
  };
  db.prepare("INSERT INTO users (wallet, link_code, link_code_expires) VALUES (?,?,?)").run(OWNER, "abcd1234", 2000);
  return { db, act, calls };
}

describe("telegram commands", () => {
  it("refuses owner commands before linking", async () => {
    const { db, act, calls } = setup();
    expect(await handleCommand(db, act, "1", "/hold p1", 1000)).toMatch(/not linked/);
    expect(calls).toEqual([]);
  });
  it("rejects a wrong or expired code", async () => {
    const { db, act } = setup();
    expect(await handleCommand(db, act, "1", "/start nope", 1000)).toMatch(/wrong or expired/);
    expect(await handleCommand(db, act, "1", "/start abcd1234", 3000)).toMatch(/wrong or expired/);
  });
  it("links once with a valid code, and the code cannot be reused", async () => {
    const { db, act } = setup();
    expect(await handleCommand(db, act, "1", "/start abcd1234", 1000)).toMatch(/Linked to wallet 0x0000…00aa/);
    expect(await handleCommand(db, act, "2", "/start abcd1234", 1000)).toMatch(/wrong or expired/);
  });
  it("hold, resume and approve act as the linked owner", async () => {
    const { db, act, calls } = setup();
    await handleCommand(db, act, "1", "/start abcd1234", 1000);
    expect(await handleCommand(db, act, "1", "/hold p1")).toMatch(/on hold/);
    expect(await handleCommand(db, act, "1", "/resume p1")).toMatch(/resumed/);
    expect(await handleCommand(db, act, "1", "/approve 0x12345678")).toBe("Approved and paid.");
    expect(await handleCommand(db, act, "1", "/approve 0xbad")).toMatch(/Could not do that: no single pending/);
    expect(calls).toEqual([`hold:${OWNER}:p1:true`, `hold:${OWNER}:p1:false`, `approve:${OWNER}:0x12345678`, `approve:${OWNER}:0xbad`]);
  });
  it("another chat cannot act for the owner", async () => {
    const { db, act, calls } = setup();
    await handleCommand(db, act, "1", "/start abcd1234", 1000);
    expect(await handleCommand(db, act, "999", "/approve 0x12345678")).toMatch(/not linked/);
    expect(calls).toEqual([]);
  });
  it("status lists projects, waiting approvals and the agent key", async () => {
    const { db, act } = setup();
    await handleCommand(db, act, "1", "/start abcd1234", 1000);
    db.prepare("INSERT INTO projects (id, owner, wallet, c1_id, name, contractor, verifier, token, expiry) VALUES ('p1',?,?,'1','House','0x1','0x2','0x3',9)").run(OWNER, OWNER);
    db.prepare("INSERT INTO stages (project_id, idx, amount, state) VALUES ('p1',0,'5000000','Released'),('p1',1,'7500000','Open')").run();
    const s = await handleCommand(db, act, "1", "/status");
    expect(s).toContain("stage 1 5 cNGN Released; stage 2 7.5 cNGN Open");
    expect(s).toContain("Agent key: not granted.");
  });
  it("report lists money in and out for the linked owner", async () => {
    const { db, act } = setup();
    await handleCommand(db, act, "1", "/start abcd1234", 1000);
    db.prepare("INSERT INTO paylinks (id, owner, label, token, created_at) VALUES ('pl', ?, 'Daily keke', '0xf6829d7393dae24509eb1e52ee8e572e2e271a4f', 0)").run(OWNER);
    db.prepare("INSERT INTO receipts (id, paylink_id, tx_hash, payer, amount, token, block_time) VALUES ('r', 'pl', '0x9', '0x1111111111111111111111111111111111111111', '9500000000', '0xf6829d7393dae24509eb1e52ee8e572e2e271a4f', ?)").run(Math.floor(Date.now() / 1000) - 5);
    const r = await handleCommand(db, act, "1", "/report day");
    expect(r).toContain("Today: 1 payment(s)");
    expect(r).toContain("cNGN: in 9500, out 0, net 9500");
    expect(r).toContain("- Daily keke: in 9500, out 0 cNGN");
  });
});
