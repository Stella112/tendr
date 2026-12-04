import "dotenv/config";
import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import fstatic from "@fastify/static";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { publicKeyToAddress } from "viem/accounts";
import { getAddress, isAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { publicClient, TOKENS } from "@tendr/chain";
import { openDb, type Db } from "./db";
import { checkAuth, HttpError } from "./auth";
import { alert, celoscan } from "./notify";
import { loadEngine, saveRequest, saveStage } from "./store";
import { Agent, C1_ABI } from "./agent";
import { confirmPayment, nextDue } from "./paylinks";
import { STAGE_TYPES } from "./engine";

const fmt = (v: bigint | string) => { const n = BigInt(v); return `${n / 1_000_000n}.${(n % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "") || "0"}`.replace(/\.0$/, ""); };
const sym = (t: string) => t.toLowerCase() === TOKENS.cNGN.toLowerCase() ? "cNGN" : t.toLowerCase() === TOKENS.USDT.toLowerCase() ? "USDT" : "tokens";
const lc = (a: string) => a.toLowerCase();
const addr = (v: unknown, name: string): Address => { if (typeof v !== "string" || !isAddress(v)) throw new HttpError(400, `${name} is not a valid address`); return getAddress(v); };

export function buildServer(opts: { db?: Db; c1: Address; code: string; master: Hex; pc?: ReturnType<typeof publicClient>; agent?: Agent; webDir?: string }) {
  const db = opts.db ?? openDb(process.env.DATABASE_PATH ?? "./data/tendr.sqlite");
  const pc = opts.pc ?? publicClient();
  const agent = opts.agent ?? new Agent(opts.master, opts.code, opts.c1, db);
  const sessionFor = (w: string) => { const r = db.prepare("SELECT expiry, revoked FROM sessions WHERE wallet = ?").get(lc(w)) as any; return r ? { expiry: r.expiry, revoked: !!r.revoked } : null; };
  const engine = () => loadEngine(db, opts.c1, sessionFor);
  const app = Fastify({ logger: false, bodyLimit: 64 * 1024 });
  app.register(rateLimit, { max: 120, timeWindow: "1 minute" });

  app.setErrorHandler((err: any, _req, reply) => {
    const status = err instanceof HttpError ? err.status : err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
    reply.status(status).send({ error: status === 500 ? "something went wrong on our side; try again" : err.message });
  });

  const auth = async (action: string, req: any) => {
    const { signer, signature, ts, body } = req.body ?? {};
    await checkAuth(db, { action, body, ts, signer: addr(signer, "signer"), signature });
    return { signer: lc(signer), body: body ?? {} };
  };

  app.get("/api/health", async () => ({ ok: true, c1: opts.c1, chainId: 42220, attributionCode: opts.code }));
  app.get("/api/config", async () => ({ c1: opts.c1, chainId: 42220, code: opts.code, tokens: TOKENS }));

  // ---- Owner setup (owner signs; config is read back from C1 onchain, never trusted from the client) ----
  app.get("/api/agent-key/:wallet", async (req: any) => {
    const w = addr(req.params.wallet, "wallet");
    return { sessionAddress: agent.sessionAddress(w), sessionPublicKey: agent.sessionPublicKey(w) };
  });

  app.post("/api/sessions", async (req: any) => {
    const { signer, body } = await auth("register-session", req);
    if (!body.serialized?.publicKey) throw new HttpError(400, "missing session");
    const expected = agent.sessionAddress(signer);
    if (lc(body.serialized.walletAddress) !== signer) throw new HttpError(400, "session is for another wallet");
    if (lc(publicKeyToAddress(body.serialized.publicKey)) !== lc(expected)) throw new HttpError(400, "session was not granted to the tendr agent key");
    db.prepare("INSERT INTO sessions (wallet, key_address, serialized, expiry, revoked, warned) VALUES (?,?,?,?,0,0) ON CONFLICT(wallet) DO UPDATE SET key_address=excluded.key_address, serialized=excluded.serialized, expiry=excluded.expiry, revoked=0, warned=0")
      .run(signer, lc(expected), JSON.stringify(body.serialized), Number(body.serialized.expiry));
    await alert(db, signer, "KeyGranted", signer, `tendr agent key active until ${new Date(Number(body.serialized.expiry) * 1000).toUTCString()}.`, body.txHash);
    return { ok: true };
  });

  app.post("/api/sessions/revoked", async (req: any) => {
    const { signer, body } = await auth("session-revoked", req);
    db.prepare("UPDATE sessions SET revoked = 1 WHERE wallet = ?").run(signer);
    await alert(db, signer, "KeyRevoked", signer, "Agent key revoked. tendr can no longer pay from this wallet.", body.txHash);
    return { ok: true };
  });

  app.post("/api/mandates", async (req: any) => {
    const { signer, body } = await auth("register-mandate", req);
    const c1Id = BigInt(body.c1Id);
    const m = await pc.readContract({ address: opts.c1, abi: C1_ABI, functionName: "mandates", args: [c1Id] });
    if (lc(m[0]) !== signer) throw new HttpError(403, "this C1 mandate belongs to another wallet");
    const operator = addr(body.operator, "operator");
    const payees: { address: string; label: string }[] = body.payees ?? [];
    for (const p of payees) if (!(await pc.readContract({ address: opts.c1, abi: C1_ABI, functionName: "isPayee", args: [c1Id, addr(p.address, "payee")] }))) throw new HttpError(400, `${p.address} is not approved in C1`);
    const id = `m_${c1Id}`;
    const period = Number(m[4]) >= 7 * 86400 ? "week" : "day";
    db.prepare("INSERT OR REPLACE INTO mandates (id, owner, wallet, operator, mode, token, c1_id, per_payment_cap, period_cap, period, approval_threshold, expiry, label) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, signer, signer, lc(operator), body.mode, lc(m[1]), c1Id.toString(), m[2].toString(), m[3].toString(), period, BigInt(body.approvalThreshold ?? m[2]).toString(), Number(m[5]), String(body.label ?? "Mandate").slice(0, 60));
    for (const p of payees) db.prepare("INSERT OR REPLACE INTO payees (mandate_id, address, label) VALUES (?,?,?)").run(id, lc(p.address), String(p.label).slice(0, 40));
    return { id };
  });

  app.post("/api/projects", async (req: any) => {
    const { signer, body } = await auth("register-project", req);
    const c1Id = BigInt(body.c1Id);
    const p = await pc.readContract({ address: opts.c1, abi: C1_ABI, functionName: "projects", args: [c1Id] });
    if (lc(p[0]) !== signer) throw new HttpError(403, "this C1 project belongs to another wallet");
    const amounts = await pc.readContract({ address: opts.c1, abi: C1_ABI, functionName: "stageAmounts", args: [c1Id] });
    const id = `p_${c1Id}`;
    db.prepare("INSERT OR REPLACE INTO projects (id, owner, wallet, c1_id, name, contractor, verifier, token, expiry, held, revoked) VALUES (?,?,?,?,?,?,?,?,?,0,0)")
      .run(id, signer, signer, c1Id.toString(), String(body.name ?? "Project").slice(0, 60), lc(p[2]), lc(p[3]), lc(p[1]), Number(p[4]));
    amounts.forEach((a, i) => db.prepare("INSERT OR IGNORE INTO stages (project_id, idx, amount, state) VALUES (?,?,?,?)").run(id, i, a.toString(), "Open"));
    await alert(db, signer, "ProjectCreated", id, `Project "${body.name}" set up: ${amounts.length} stages, ${fmt(amounts.reduce((s, a) => s + a, 0n))} ${sym(p[1])}.`, body.txHash);
    return { id };
  });

  app.post("/api/alerts/funded", async (req: any) => {
    const { signer, body } = await auth("funded", req);
    await alert(db, signer, "Funded", signer, `Funded and converted: ${body.text ?? ""}`.slice(0, 300), body.txHash);
    return { ok: true };
  });

  // ---- Reads ----
  app.get("/api/owner/:wallet", async (req: any) => {
    const w = lc(addr(req.params.wallet, "wallet"));
    return {
      mandates: db.prepare("SELECT * FROM mandates WHERE owner = ?").all(w).map((m: any) => ({ ...m, payees: db.prepare("SELECT address, label FROM payees WHERE mandate_id = ?").all(m.id) })),
      projects: db.prepare("SELECT * FROM projects WHERE owner = ?").all(w).map((p: any) => ({ ...p, stages: db.prepare("SELECT idx, amount, state, tx_hash FROM stages WHERE project_id = ? ORDER BY idx").all(p.id) })),
      paylinks: db.prepare("SELECT * FROM paylinks WHERE owner = ?").all(w),
      session: db.prepare("SELECT key_address, expiry, revoked FROM sessions WHERE wallet = ?").get(w) ?? null,
      requests: db.prepare("SELECT r.* FROM requests r JOIN mandates m ON m.id = r.mandate_id WHERE m.owner = ? ORDER BY at DESC LIMIT 50").all(w),
      events: db.prepare("SELECT at, kind, ref, detail, tx_hash FROM events WHERE owner = ? ORDER BY id DESC LIMIT 50").all(w),
      telegramLinked: !!(db.prepare("SELECT telegram_chat_id FROM users WHERE wallet = ?").get(w) as any)?.telegram_chat_id,
    };
  });
  app.get("/api/mandates/:id", async (req: any) => {
    const m = db.prepare("SELECT * FROM mandates WHERE id = ?").get(req.params.id) as any;
    if (!m) throw new HttpError(404, "mandate not found");
    return { ...m, payees: db.prepare("SELECT address, label FROM payees WHERE mandate_id = ?").all(m.id) };
  });
  app.get("/api/projects/:id", async (req: any) => {
    const p = db.prepare("SELECT * FROM projects WHERE id = ?").get(req.params.id) as any;
    if (!p) throw new HttpError(404, "project not found");
    return { ...p, stages: db.prepare("SELECT idx, amount, state, tx_hash FROM stages WHERE project_id = ? ORDER BY idx").all(p.id), c1: opts.c1 };
  });

  // ---- S3: operator payment request ----
  app.post("/api/requests", async (req: any) => {
    const { signer, body } = await auth("request-payment", req);
    const e = engine();
    const requestId = keccak256(toHex(`${body.mandateId}:${signer}:${body.nonce}`));
    const r = e.request({ requestId, mandateId: String(body.mandateId), payee: addr(body.payee, "payee"), amount: BigInt(body.amount), requestedBy: signer as Address });
    saveRequest(db, r);
    const m = e.mandates.get(r.mandateId);
    const label = m?.payees.get(lc(r.payee)) ?? r.payee;
    if (r.state === "Blocked" && m) await alert(db, m.owner, "Blocked", requestId, `Blocked: ${fmt(r.amount)} ${sym(m.token)} to ${label}. Reason: ${r.reason}.`);
    if (r.state === "PendingApproval" && m) await alert(db, m.owner, "PendingApproval", requestId, `Approval needed: ${fmt(r.amount)} ${sym(m.token)} to ${label}. Reply /approve ${requestId.slice(0, 10)} or open the dashboard.`);
    if (r.state === "Approved" && m) return settle(requestId);
    return r2j(r);
  });

  async function settle(requestId: Hex) {
    const e = engine();
    const r = e.requests.get(requestId)!; const m = e.mandates.get(r.mandateId)!;
    const out = await agent.pay(m.wallet, m.c1MandateId, r.payee, r.amount, requestId);
    e.settle(requestId, out.ok ? { ok: true, txHash: out.txHash } : { ok: false, message: out.message });
    const s = e.requests.get(requestId)!; saveRequest(db, s);
    const label = m.payees.get(lc(r.payee)) ?? r.payee;
    if (s.state === "Paid") await alert(db, m.owner, "Paid", requestId, `Paid ${fmt(r.amount)} ${sym(m.token)} to ${label}.`, s.txHash);
    else await alert(db, m.owner, "Failed", requestId, `Payment of ${fmt(r.amount)} ${sym(m.token)} to ${label} did not go through: ${s.reason}.`);
    return r2j(s);
  }
  const r2j = (r: any) => ({ ...r, amount: r.amount.toString() });

  async function approve(signer: string, prefix: string) {
    const id = findRequest(prefix);
    let r; try { r = engine().ownerApprove(id, signer as Address); } catch (x) { throw new HttpError(403, (x as Error).message); }
    saveRequest(db, r);
    return r.state === "Approved" ? settle(id) : r2j(r);
  }
  app.post("/api/requests/:id/approve", async (req: any) => { const { signer } = await auth("approve", req); return approve(signer, req.params.id); });
  function findRequest(prefix: string): Hex {
    const r = db.prepare("SELECT request_id FROM requests WHERE request_id LIKE ? AND state = 'PendingApproval'").all(`${lc(prefix)}%`) as any[];
    if (r.length !== 1) throw new HttpError(404, "no single pending request matches");
    return r[0].request_id;
  }

  // ---- M1: claim, verifier confirm, release ----
  app.post("/api/projects/:id/stages/:idx/claim", async (req: any) => {
    const { signer } = await auth("claim-stage", req);
    const e = engine(); const idx = Number(req.params.idx);
    try { e.claimStage(req.params.id, idx, signer as Address); } catch (x) { throw new HttpError(400, (x as Error).message); }
    saveStage(db, req.params.id, idx, "Claimed");
    const p = e.projects.get(req.params.id)!; const name = (db.prepare("SELECT name, owner FROM projects WHERE id = ?").get(p.id) as any);
    await alert(db, name.owner, "StageClaimed", `${p.id}:${idx}`, `${name.name}: contractor says stage ${idx + 1} (${fmt(p.stages[idx].amount)} cNGN) is done. Waiting for the verifier.`);
    return { ok: true };
  });

  app.post("/api/projects/:id/stages/:idx/confirm", async (req: any) => {
    const idx = Number(req.params.idx); const sig = req.body?.signature as Hex;
    const e = engine(); const p = e.projects.get(req.params.id); if (!p) throw new HttpError(404, "project not found");
    const meta = db.prepare("SELECT name, owner FROM projects WHERE id = ?").get(p.id) as any;
    try { await e.confirmStage(p.id, idx, sig); }
    catch (x) { await alert(db, meta.owner, "Blocked", `${p.id}:${idx}`, `${meta.name}: stage ${idx + 1} blocked: ${(x as Error).message}.`); throw new HttpError(400, (x as Error).message); }
    saveStage(db, p.id, idx, "Confirmed", { signature: sig });
    await alert(db, meta.owner, "StageConfirmed", `${p.id}:${idx}`, `${meta.name}: verifier confirmed stage ${idx + 1}. Releasing now unless you /hold.`);
    return releaseStage(p.id, idx);
  });

  async function releaseStage(projectId: string, idx: number) {
    const e = engine(); const p = e.projects.get(projectId)!;
    const meta = db.prepare("SELECT name, owner, held FROM projects WHERE id = ?").get(projectId) as any;
    const st = db.prepare("SELECT signature FROM stages WHERE project_id = ? AND idx = ?").get(projectId, idx) as any;
    try { e.releasable(projectId, idx); } catch (x) { return { state: "Confirmed", note: (x as Error).message }; }
    const out = await agent.release(p.wallet, p.c1ProjectId, idx, st.signature);
    if (out.ok) {
      saveStage(db, projectId, idx, "Released", { txHash: out.txHash });
      await alert(db, meta.owner, "Released", `${projectId}:${idx}`, `${meta.name}: released stage ${idx + 1}, ${fmt(p.stages[idx].amount)} cNGN to the contractor.`, out.txHash);
      return { state: "Released", txHash: out.txHash };
    }
    await alert(db, meta.owner, "Blocked", `${projectId}:${idx}`, `${meta.name}: release of stage ${idx + 1} failed: ${out.message.slice(0, 120)}.`);
    return { state: "Confirmed", error: out.message };
  }

  app.post("/api/projects/:id/hold", async (req: any) => {
    const { signer, body } = await auth("hold", req);
    return setHold(signer, req.params.id, !!body.held);
  });
  async function setHold(signer: string, projectId: string, held: boolean) {
    const p = db.prepare("SELECT owner, name FROM projects WHERE id = ?").get(projectId) as any;
    if (!p || p.owner !== signer) throw new HttpError(403, "not your project");
    db.prepare("UPDATE projects SET held = ? WHERE id = ?").run(held ? 1 : 0, projectId);
    await alert(db, signer, held ? "Held" : "Unheld", projectId, `${p.name}: releases ${held ? "on hold" : "resumed"}.`);
    if (!held) { const next = db.prepare("SELECT idx FROM stages WHERE project_id = ? AND state = 'Confirmed' ORDER BY idx LIMIT 1").get(projectId) as any; if (next) return releaseStage(projectId, next.idx); }
    return { ok: true };
  }

  // ---- C5b pay links ----
  app.post("/api/paylinks", async (req: any) => {
    const { signer, body } = await auth("create-paylink", req);
    const token = body.token === "USDT" ? TOKENS.USDT : TOKENS.cNGN;
    const id = randomBytes(6).toString("base64url");
    const every = body.every === "day" || body.every === "week" ? body.every : null;
    const now = Math.floor(Date.now() / 1000);
    db.prepare("INSERT INTO paylinks (id, owner, label, token, expected_amount, every, next_due, created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, signer, String(body.label ?? "Payment").slice(0, 60), lc(token), body.expectedAmount ? BigInt(body.expectedAmount).toString() : null, every, every ? nextDue(now, every) : null, now);
    return { id };
  });
  app.get("/api/paylinks/:id", async (req: any) => {
    const l = db.prepare("SELECT id, owner, label, token, expected_amount, every, next_due FROM paylinks WHERE id = ?").get(req.params.id) as any;
    if (!l) throw new HttpError(404, "pay link not found");
    return { ...l, symbol: sym(l.token), code: opts.code };
  });
  app.post("/api/paylinks/:id/paid", async (req: any) => {
    const l = db.prepare("SELECT * FROM paylinks WHERE id = ?").get(req.params.id) as any;
    if (!l) throw new HttpError(404, "pay link not found");
    const txHash = req.body?.txHash as Hex;
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash ?? "")) throw new HttpError(400, "bad transaction hash");
    const existing = db.prepare("SELECT id FROM receipts WHERE tx_hash = ?").get(lc(txHash)) as any;
    if (existing) return { receiptId: existing.id };
    const c = await confirmPayment(pc as never, { txHash, owner: l.owner, token: l.token, code: opts.code });
    if (!c.ok) throw new HttpError(409, c.reason);
    const id = randomUUID().slice(0, 8);
    db.prepare("INSERT INTO receipts (id, paylink_id, tx_hash, payer, amount, token, block_time, tag) VALUES (?,?,?,?,?,?,?,?)").run(id, l.id, lc(txHash), lc(c.payer), c.amount.toString(), l.token, c.blockTime, c.tag);
    if (l.every) db.prepare("UPDATE paylinks SET next_due = ?, missed_alerted_for = NULL WHERE id = ?").run(nextDue(c.blockTime, l.every), l.id);
    await alert(db, l.owner, "PaymentReceived", l.id, `Payment confirmed: ${fmt(c.amount)} ${sym(l.token)} for "${l.label}".\nReceipt: ${process.env.PUBLIC_BASE_URL ?? ""}/r/${id}`, txHash);
    return { receiptId: id };
  });
  app.get("/api/receipts/:id", async (req: any) => {
    const r = db.prepare("SELECT r.*, p.label, p.owner FROM receipts r JOIN paylinks p ON p.id = r.paylink_id WHERE r.id = ?").get(req.params.id) as any;
    if (!r) throw new HttpError(404, "receipt not found");
    return { ...r, symbol: sym(r.token), display: fmt(r.amount), celoscan: celoscan(r.tx_hash) };
  });

  // ---- Textile proxy (D26): forwards a browser-signed keyless RFQ request; no secrets here ----
  app.post("/api/textile/quote", async (req: any) => {
    const b = req.body ?? {};
    if (b.chainId !== 42220 || lc(b.sellToken ?? "") !== lc(TOKENS.USDT) || lc(b.buyToken ?? "") !== lc(TOKENS.cNGN)) throw new HttpError(400, "only USDT to cNGN on Celo");
    const r = await fetch("https://api.textilecredit.com/v2/rfq/request", { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(75_000),
      body: JSON.stringify({ chainId: 42220, sellToken: b.sellToken, buyToken: b.buyToken, sellAmount: String(b.sellAmount), taker: b.taker, takerProof: b.takerProof }) });
    return { status: r.status, body: await r.json().catch(() => null) };
  });
  app.post("/api/textile/submit", async (req: any) => {
    const b = req.body ?? {};
    const r = await fetch(`https://api.textilecredit.com/v2/rfq/${encodeURIComponent(b.rfqId)}/submit`, { method: "POST", headers: { "content-type": "application/json", "X-Rfq-Claim": String(b.claimToken) }, body: JSON.stringify({ txHash: b.txHash }) });
    return { status: r.status };
  });

  // ---- Telegram linking code (web app shows it; bot /start <code>) ----
  app.post("/api/telegram/code", async (req: any) => {
    const { signer } = await auth("telegram-code", req);
    const code = randomBytes(4).toString("hex");
    db.prepare("INSERT INTO users (wallet, link_code, link_code_expires) VALUES (?,?,?) ON CONFLICT(wallet) DO UPDATE SET link_code=excluded.link_code, link_code_expires=excluded.link_code_expires")
      .run(signer, code, Math.floor(Date.now() / 1000) + 900);
    return { code };
  });

  if (opts.webDir && existsSync(opts.webDir)) {
    app.register(fstatic, { root: resolve(opts.webDir) });
    app.setNotFoundHandler((req, reply) => req.url.startsWith("/api") ? reply.status(404).send({ error: "not found" }) : reply.sendFile("index.html"));
  }
  return { app, db, engine, agent, releaseStage, settle, approve, setHold };
}

/** Periodic checks: missed expected payments, keys expiring within 48 h. */
export async function tick(db: Db, now = Math.floor(Date.now() / 1000)) {
  for (const l of db.prepare("SELECT * FROM paylinks WHERE next_due IS NOT NULL AND next_due < ? AND (missed_alerted_for IS NULL OR missed_alerted_for != next_due)").all(now) as any[]) {
    db.prepare("UPDATE paylinks SET missed_alerted_for = ? WHERE id = ?").run(l.next_due, l.id);
    await alert(db, l.owner, "MissedPayment", l.id, `Expected payment missed: "${l.label}"${l.expected_amount ? ` (${fmt(l.expected_amount)} ${sym(l.token)})` : ""} was due ${new Date(l.next_due * 1000).toUTCString()}. tendr cannot see cash or transfers made outside tendr.`);
  }
  for (const s of db.prepare("SELECT * FROM sessions WHERE revoked = 0 AND warned = 0 AND expiry < ?").all(now + 48 * 3600) as any[]) {
    db.prepare("UPDATE sessions SET warned = 1 WHERE wallet = ?").run(s.wallet);
    await alert(db, s.wallet, "KeyExpiring", s.wallet, `Agent key expires ${new Date(s.expiry * 1000).toUTCString()}. Grant a new one in the dashboard to keep payments running.`);
  }
}
