import { parseCommand } from "./commands";
import { addReminder, calendar, everyText, sendDueReminders, TZ_NAME, whenText } from "./reminders";
import { greeting, nudges, type NudgeInput } from "./nudges";
import { modelUnderstander, toSentence, type Understander } from "./understand";
import { llmConfig, modelName } from "./llm";
import { createHash } from "node:crypto";
import { onHand, reconcile, supplierPrices, type Move } from "./inventory";
import { buildDraft, modelReader, draftFromText, MEDIA, type Reader } from "./drafts";
import "dotenv/config";
import Fastify from "fastify";
import { rateLimiter } from "./limiter";
import fstatic from "@fastify/static";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { publicKeyToAddress } from "viem/accounts";
import { erc20Abi, getAddress, isAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { publicClient, TOKENS } from "@tendr/chain";
import { openDb, type Db } from "./db";
import { checkAuth, HttpError, type PasskeyAuth } from "./auth";
import { getKeys } from "@altananetwork/sdk";
import { alert, celoscan } from "./notify";
import { loadEngine, saveRequest, saveStage } from "./store";
import { Agent, C1_ABI } from "./agent";
import { confirmPayment, nextDue } from "./paylinks";
import { STAGE_TYPES } from "./engine";
import { progress, termsText, type Agreement } from "./agreements";
import { ledgerEntries, periodStart, summarise, reportText } from "./ledger";
import { checkCredit, checkRefund } from "./credit";
import { checkReserves, reservedFor, surplus, type Reserve } from "./reserves";
import { Converter, liveDeps, sessionAllowsConversion } from "./convert";
import { CELO_REACTOR, fetchLevels } from "@tendr/textile";

const fmtN = (v: bigint | string) => (Number(BigInt(v)) / 1e6).toLocaleString("en-NG", { maximumFractionDigits: 2 });
const fmt = (v: bigint | string) => { const n = BigInt(v); return `${n / 1_000_000n}.${(n % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "") || "0"}`.replace(/\.0$/, ""); };
const sym = (t: string) => t.toLowerCase() === TOKENS.cNGN.toLowerCase() ? "cNGN" : t.toLowerCase() === TOKENS.USDT.toLowerCase() ? "USDT" : "tokens";
const lc = (a: string) => a.toLowerCase();
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const addr = (v: unknown, name: string): Address => { if (typeof v !== "string" || !isAddress(v)) throw new HttpError(400, `${name} is not a valid address`); return getAddress(v); };

export function buildServer(opts: { db?: Db; c1: Address; code: string; master: Hex; pc?: ReturnType<typeof publicClient>; agent?: Agent; webDir?: string; reader?: Reader | null; understander?: Understander | null; passkey?: PasskeyAuth ; converter?: Converter ; rateLimit?: number }) {
  const db = opts.db ?? openDb(process.env.DATABASE_PATH ?? "./data/tendr.sqlite");
  const pc = opts.pc ?? publicClient();
  const agent = opts.agent ?? new Agent(opts.master, opts.code, opts.c1, db);
  const converter = opts.converter ?? new Converter(liveDeps({ db, pc, apiKey: opts.agent ? undefined : process.env.TEXTILE_API_KEY || undefined,
    swap: (w, tx) => agent.swap(w, tx), alert: (o, k, r, t, tx) => alert(db, o, k, r, t, tx) }));
  const sessionFor = (w: string) => { const r = db.prepare("SELECT expiry, revoked FROM sessions WHERE wallet = ?").get(lc(w)) as any; return r ? { expiry: r.expiry, revoked: !!r.revoked } : null; };
  const engine = () => loadEngine(db, opts.c1, sessionFor);
  // Caddy on the same host forwards the visitor's address; trust only that hop, so each visitor gets their own limit.
  const app = Fastify({ logger: false, bodyLimit: 64 * 1024, trustProxy: ["127.0.0.1", "::1"] });
  // API rate limit (C10, D55): 120 requests a minute per visitor; a route can set a lower `config.limit` of its own.
  const limit = rateLimiter({ max: opts.rateLimit ?? 120, windowMs: 60_000 });
  app.addHook("onRequest", async (req: any, reply: any) => {
    if (!req.url.startsWith("/api/")) return;
    const own = req.routeOptions?.config?.limit as number | undefined;
    const g = limit(req.ip); const r = own ? limit(`${req.ip} ${req.routeOptions.url}`, own) : g;
    const tight = r.remaining < g.remaining ? r : g;
    reply.header("x-ratelimit-limit", tight.limit).header("x-ratelimit-remaining", tight.remaining);
    if (!g.ok || !r.ok) {
      reply.code(429).header("retry-after", Math.ceil(Math.max(g.ok ? 0 : g.resetMs, r.ok ? 0 : r.resetMs) / 1000))
        .send({ error: "Too many requests. Wait a minute and try again." });
      return reply;
    }
  });

  app.setErrorHandler((err: any, _req, reply) => {
    const status = err instanceof HttpError ? err.status : err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
    if (status === 500) console.error("500:", err?.stack ?? err);
    reply.status(status).send({ error: status === 500 ? "something went wrong on our side; try again" : err.message });
  });

  const base = process.env.PUBLIC_BASE_URL ? new URL(process.env.PUBLIC_BASE_URL) : null;
  const passkey: PasskeyAuth | undefined = opts.passkey ?? (base ? {
    rpId: base.hostname, origin: [base.origin],
    keys: async (w) => (await getKeys(pc as any, w).catch(() => ({ keys: [] }))).keys,
  } : undefined);
  const auth = async (action: string, req: any) => {
    const { signer, signature, ts, body, passkey: proof } = req.body ?? {};
    await checkAuth(db, { action, body, ts, signer: addr(signer, "signer"), signature, passkey: proof }, undefined, passkey);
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
    db.prepare("INSERT OR REPLACE INTO mandates (id, owner, wallet, operator, mode, token, c1_id, per_payment_cap, period_cap, period, approval_threshold, expiry, label, require_invoice) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, signer, signer, lc(operator), body.mode, lc(m[1]), c1Id.toString(), m[2].toString(), m[3].toString(), period, BigInt(body.approvalThreshold ?? m[2]).toString(), Number(m[5]), String(body.label ?? "Mandate").slice(0, 60), body.requireInvoice === false ? 0 : 1);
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
      agreements: (db.prepare("SELECT id FROM agreements WHERE owner = ?").all(w) as any[]).map((a) => agreementView(a.id)),
      creditPolicies: db.prepare("SELECT * FROM credit_policies WHERE owner = ?").all(w),
      credits: (db.prepare("SELECT id FROM credits WHERE owner = ? ORDER BY created_at DESC LIMIT 100").all(w) as any[]).map((c) => creditView(c.id)),
      refunds: db.prepare("SELECT * FROM refunds WHERE owner = ? ORDER BY created_at DESC LIMIT 100").all(w),
      session: db.prepare("SELECT key_address, expiry, revoked FROM sessions WHERE wallet = ?").get(w) ?? null,
      requests: db.prepare("SELECT r.* FROM requests r JOIN mandates m ON m.id = r.mandate_id WHERE m.owner = ? ORDER BY at DESC LIMIT 50").all(w),
      events: db.prepare("SELECT at, kind, ref, detail, tx_hash FROM events WHERE owner = ? ORDER BY id DESC LIMIT 50").all(w),
      telegramLinked: !!(db.prepare("SELECT telegram_chat_id FROM users WHERE wallet = ?").get(w) as any)?.telegram_chat_id,
    };
  });
  app.get("/api/mandates/:id", async (req: any) => {
    const m = db.prepare("SELECT * FROM mandates WHERE id = ?").get(req.params.id) as any;
    if (!m) throw new HttpError(404, "mandate not found");
    let onchain: any = null;
    try { // C1 periods roll from mandate creation, not midnight: read them onchain so the owner sees the real reset time
      const r = await pc.readContract({ address: opts.c1, abi: C1_ABI, functionName: "mandates", args: [BigInt(m.c1_id)] }) as any[];
      const start = Number(r[6]), len = Number(r[4]), now = Math.floor(Date.now() / 1000);
      const k = len > 0 && now >= start + len ? Math.floor((now - start) / len) : 0;
      const resets = start + (k + 1) * len;
      onchain = { spent: k > 0 ? "0" : String(r[7]), resets, resetsText: whenText(resets), paused: r[8], revoked: r[9] };
    } catch { /* chain read failed: the page shows caps without the reset time */ }
    return { ...m, onchain, payees: db.prepare("SELECT address, label FROM payees WHERE mandate_id = ?").all(m.id) };
  });
  app.get("/api/projects/:id", async (req: any) => {
    const p = db.prepare("SELECT * FROM projects WHERE id = ?").get(req.params.id) as any;
    if (!p) throw new HttpError(404, "project not found");
    return { ...p, stages: db.prepare("SELECT idx, amount, state, tx_hash FROM stages WHERE project_id = ? ORDER BY idx").all(p.id), c1: opts.c1 };
  });

  // ---- Invoice photo -> draft (model reads only; operator reviews and submits; engine decides) ----
  // Model features (llm.ts): any OpenAI-compatible provider or Anthropic, from .env; off when none is set.
  const llm = llmConfig();
  const reader = opts.reader !== undefined ? opts.reader : llm ? modelReader(llm) : null;
  const understander = opts.understander !== undefined ? opts.understander : llm ? modelUnderstander(llm) : null;
  app.get("/api/features", async () => ({ invoicePhoto: !!reader, freeWording: !!understander, model: opts.understander !== undefined ? null : modelName(llm) }));
  // A payee the owner approved onchain later (C1 addPayee from their wallet); recorded only if C1 says so.
  app.post("/api/mandates/:id/payees", async (req: any) => {
    const { signer, body } = await auth("add-payee", req);
    const m = db.prepare("SELECT id, owner, c1_id FROM mandates WHERE id = ?").get(String(req.params.id)) as any;
    if (!m || m.owner !== signer) throw new HttpError(404, "mandate not found");
    const a = addr(body.address, "payee");
    if (!(await pc.readContract({ address: opts.c1, abi: C1_ABI, functionName: "isPayee", args: [BigInt(m.c1_id), a] }))) throw new HttpError(400, "this payee is not approved onchain yet");
    const label = String(body.label ?? "").trim().slice(0, 40); if (!label) throw new HttpError(400, "give the payee a name");
    db.prepare("INSERT OR REPLACE INTO payees (mandate_id, address, label) VALUES (?,?,?)").run(m.id, lc(a), label);
    return { ok: true };
  });

  app.post("/api/mandates/:id/draft-from-photo", { bodyLimit: 6 * 1024 * 1024, config: { limit: 10 } }, async (req: any) => {
    if (!reader) throw new HttpError(503, "reading invoice photos is not switched on for this tendr server");
    const { signer, body } = await auth("draft-from-photo", req);
    const m = db.prepare("SELECT id, operator FROM mandates WHERE id = ?").get(String(req.params.id)) as any;
    if (!m || String(body.mandateId) !== m.id) throw new HttpError(404, "mandate not found");
    if (signer !== m.operator) throw new HttpError(403, "only this mandate's operator can draft requests");
    const { image, mediaType } = req.body;
    if (typeof image !== "string" || !MEDIA.includes(mediaType)) throw new HttpError(400, "send a JPEG, PNG or WebP photo");
    if (createHash("sha256").update(image).digest("hex") !== body.imageHash) throw new HttpError(400, "photo does not match the signed request");
    const payees = db.prepare("SELECT address, label FROM payees WHERE mandate_id = ?").all(m.id) as any[];
    let read; try { read = await reader(image, mediaType); } catch (e) { throw new HttpError(502, `could not read the photo: ${(e as Error).message}`); }
    return buildDraft(read, payees);
  });

  app.post("/api/mandates/:id/draft-from-text", async (req: any) => {
    const { signer, body } = await auth("draft-from-text", req);
    const m = db.prepare("SELECT id, operator FROM mandates WHERE id = ?").get(String(req.params.id)) as any;
    if (!m || String(body.mandateId) !== m.id) throw new HttpError(404, "mandate not found");
    if (signer !== m.operator) throw new HttpError(403, "only this mandate's operator can draft requests");
    const text = String(body.text ?? "").slice(0, 500); if (!text.trim()) throw new HttpError(400, "nothing was heard");
    return draftFromText(text, db.prepare("SELECT address, label FROM payees WHERE mandate_id = ?").all(m.id) as any[]);
  });

  // ---- S3: operator payment request ----
  app.post("/api/requests", async (req: any) => {
    const { signer, body } = await auth("request-payment", req);
    const requestId = keccak256(toHex(`${body.mandateId}:${signer}:${body.nonce}`));
    const invoice = body.invoiceNumber ? { number: String(body.invoiceNumber), amount: BigInt(body.invoiceAmount ?? body.amount) } : undefined;
    return submitRequest(requestId, String(body.mandateId), addr(body.payee, "payee"), BigInt(body.amount), signer as Address, invoice);
  });
  async function submitRequest(requestId: Hex, mandateId: string, payee: Address, amount: bigint, requestedBy: Address, invoice?: { number: string; amount: bigint }) {
    const e = engine();
    const r = e.request({ requestId, mandateId, payee, amount, requestedBy, invoice });
    saveRequest(db, r);
    const m = e.mandates.get(r.mandateId);
    const label = (m?.payees.get(lc(r.payee)) ?? r.payee) + (r.invoice ? ` (invoice ${r.invoice.number})` : "");
    if (r.state === "Blocked" && m) await alert(db, m.owner, "Blocked", requestId, `Blocked: ${fmt(r.amount)} ${sym(m.token)} to ${label}. Reason: ${r.reason}.`);
    if (r.state === "PendingApproval" && m) await alert(db, m.owner, "PendingApproval", requestId, `Approval needed: ${fmt(r.amount)} ${sym(m.token)} to ${label}.${r.reason ? ` ${r.reason[0].toUpperCase()}${r.reason.slice(1)}.` : ""} Reply /approve ${requestId.slice(0, 10)} or open the dashboard.`);
    if (r.state === "Approved" && m) return settle(requestId);
    return r2j(r);
  }

  // ---- Protected money: named reserves and unreleased project stages ----
  const reservesOf = (owner: string, token: string): Reserve[] => (db.prepare("SELECT name, amount, mandate_id FROM reserves WHERE owner = ? AND token = ? ORDER BY rowid").all(lc(owner), lc(token)) as any[])
    .map((r) => ({ name: r.name, amount: BigInt(r.amount), mandateId: r.mandate_id }));
  const unreleasedStages = (owner: string, token: string) => (db.prepare("SELECT s.amount FROM stages s JOIN projects p ON p.id = s.project_id WHERE p.owner = ? AND p.token = ? AND p.revoked = 0 AND s.state NOT IN ('Released', 'Revoked', 'Expired')").all(lc(owner), lc(token)) as any[])
    .reduce((t, x) => t + BigInt(x.amount), 0n);
  const balanceOf = async (token: string, wallet: string) => BigInt(await (pc as any).readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }));
  async function reserveCheck(owner: string, wallet: string, token: string, amount: bigint, mandateId: string | null, exceptStage = 0n) {
    const rs = reservesOf(owner, token); const st = unreleasedStages(owner, token) - exceptStage;
    if (!rs.length && st <= 0n) return { ok: true as const };
    return checkReserves(await balanceOf(token, wallet), amount, rs, st, mandateId);
  }

  /** Automatic conversion before a payment (D54): buy the cNGN shortfall with USD₮ if the owner turned it on. */
  async function topUp(owner: string, wallet: string, token: string, amount: bigint, mandateId: string | null, exceptStage: bigint, why: string) {
    const keep = reservedFor(reservesOf(owner, token), unreleasedStages(owner, token) - exceptStage, mandateId);
    return converter.topUp(owner, wallet as Address, token, amount + keep, why);
  }

  function settle(requestId: Hex) {
    const e0 = engine(); const w = e0.mandates.get(e0.requests.get(requestId)!.mandateId)!.wallet;
    return converter.serial(w, () => settleNow(requestId));
  }
  async function settleNow(requestId: Hex) {
    const e = engine();
    const r = e.requests.get(requestId)!; const m = e.mandates.get(r.mandateId)!;
    const label0 = m.payees.get(lc(r.payee)) ?? r.payee;
    const cv = await topUp(m.owner, m.wallet, m.token, r.amount, m.id, 0n, `to pay ${label0}`);
    if (!cv.ok) {
      r.state = "Blocked"; r.reason = `automatic conversion failed: ${cv.reason}`; saveRequest(db, r);
      await alert(db, m.owner, "Blocked", requestId, `Blocked: ${fmt(r.amount)} ${sym(m.token)} to ${label0}. Reason: ${r.reason}.`);
      return r2j(r);
    }
    const rc = await reserveCheck(m.owner, m.wallet, m.token, r.amount, m.id);
    if (!rc.ok) {
      r.state = "Blocked"; r.reason = rc.reason; saveRequest(db, r);
      await alert(db, m.owner, "Blocked", requestId, `Blocked: ${fmt(r.amount)} ${sym(m.token)} to ${m.payees.get(lc(r.payee)) ?? r.payee}. Reason: ${rc.reason}.`);
      return r2j(r);
    }
    const out = await agent.pay(m.wallet, m.c1MandateId, r.payee, r.amount, requestId);
    e.settle(requestId, out.ok ? { ok: true, txHash: out.txHash } : { ok: false, message: out.message, code: out.code });
    const s = e.requests.get(requestId)!; saveRequest(db, s);
    const label = (m.payees.get(lc(r.payee)) ?? r.payee) + (r.invoice ? ` (invoice ${r.invoice.number})` : "");
    if (s.state === "Paid") await alert(db, m.owner, "Paid", requestId, `Paid ${fmt(r.amount)} ${sym(m.token)} to ${label}.`, s.txHash);
    else await alert(db, m.owner, "Failed", requestId, `Payment of ${fmt(r.amount)} ${sym(m.token)} to ${label} did not go through: ${s.reason}.`);
    return r2j(s);
  }
  const r2j = (r: any) => ({ ...r, amount: r.amount.toString(), invoice: r.invoice ? { number: r.invoice.number, amount: r.invoice.amount.toString() } : undefined });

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

  function releaseStage(projectId: string, idx: number) {
    return converter.serial(engine().projects.get(projectId)!.wallet, () => releaseStageNow(projectId, idx));
  }
  async function releaseStageNow(projectId: string, idx: number) {
    const e = engine(); const p = e.projects.get(projectId)!;
    const meta = db.prepare("SELECT name, owner, held FROM projects WHERE id = ?").get(projectId) as any;
    const st = db.prepare("SELECT signature FROM stages WHERE project_id = ? AND idx = ?").get(projectId, idx) as any;
    try { e.releasable(projectId, idx); } catch (x) { return { state: "Confirmed", note: (x as Error).message }; }
    const pt = db.prepare("SELECT token, wallet FROM projects WHERE id = ?").get(projectId) as any;
    const cv = await topUp(meta.owner, pt.wallet, pt.token, p.stages[idx].amount, null, p.stages[idx].amount, `for ${meta.name} stage ${idx + 1}`);
    if (!cv.ok) { await alert(db, meta.owner, "Blocked", `${projectId}:${idx}`, `${meta.name}: release of stage ${idx + 1} blocked: automatic conversion failed: ${cv.reason}.`); return { state: "Confirmed", note: cv.reason }; }
    const rc = await reserveCheck(meta.owner, pt.wallet, pt.token, p.stages[idx].amount, null, p.stages[idx].amount);
    if (!rc.ok) { await alert(db, meta.owner, "Blocked", `${projectId}:${idx}`, `${meta.name}: release of stage ${idx + 1} blocked: ${rc.reason}.`); return { state: "Confirmed", note: rc.reason }; }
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
    return { id: createPaylink(signer, body) };
  });
  function createPaylink(signer: string, body: { label?: string; token?: string; expectedAmount?: string | null; every?: string | null }) {
    const token = body.token === "USDT" ? TOKENS.USDT : TOKENS.cNGN;
    const id = randomBytes(6).toString("base64url");
    const every = body.every === "day" || body.every === "week" ? body.every : null;
    const now = Math.floor(Date.now() / 1000);
    db.prepare("INSERT INTO paylinks (id, owner, label, token, expected_amount, every, next_due, created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, signer, String(body.label ?? "Payment").slice(0, 60), lc(token), body.expectedAmount ? BigInt(body.expectedAmount).toString() : null, every, every ? nextDue(now, every) : null, now);
    return id;
  }
  // D58: MiniPay holds only USDm, USDC and USD₮ (docs.celo.org MiniPay overview, V26), so a naira link may be paid in USD₮
  // at Textile's live rate. Only plain links: agreements and credit sales add up receipts in the link's own token.
  const usdAlt = (l: any) => lc(l.token) === lc(TOKENS.cNGN)
    && !db.prepare("SELECT 1 FROM agreements WHERE paylink_id = ?").get(l.id) && !db.prepare("SELECT 1 FROM credits WHERE paylink_id = ?").get(l.id);
  app.get("/api/paylinks/:id", async (req: any) => {
    const l = db.prepare("SELECT id, owner, label, token, expected_amount, every, next_due FROM paylinks WHERE id = ?").get(req.params.id) as any;
    if (!l) throw new HttpError(404, "pay link not found");
    return { ...l, symbol: sym(l.token), code: opts.code, usdAlt: usdAlt(l), usdToken: TOKENS.USDT };
  });
  /** How much USD₮ pays a naira amount, at Textile's first price level (1 USD₮ lot); rounded up to the payer's cost. */
  app.get("/api/paylinks/:id/usd", async (req: any) => {
    const l = db.prepare("SELECT id, token FROM paylinks WHERE id = ?").get(req.params.id) as any;
    if (!l || !usdAlt(l)) throw new HttpError(404, "this link can only be paid in its own token");
    const amount = BigInt(String(req.query.amount ?? "0")); if (amount <= 0n) throw new HttpError(400, "give an amount");
    const lv = await fetchLevels({ chainId: 42220, sellToken: TOKENS.USDT, buyToken: TOKENS.cNGN, apiKey: process.env.TEXTILE_API_KEY || undefined })
      .catch(() => { throw new HttpError(503, "Textile's rate is not available right now; try again or pay in cNGN"); });
    const first = lv.levels[0];
    const usdt = (amount * first.sell + first.buy - 1n) / first.buy;
    return { usdt: usdt.toString(), ngnPerUsd: Number(first.buy) / Number(first.sell), source: "Textile FX price level" };
  });
  app.post("/api/paylinks/:id/paid", async (req: any) => {
    const l = db.prepare("SELECT * FROM paylinks WHERE id = ?").get(req.params.id) as any;
    if (!l) throw new HttpError(404, "pay link not found");
    const txHash = req.body?.txHash as Hex;
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash ?? "")) throw new HttpError(400, "bad transaction hash");
    const existing = db.prepare("SELECT id FROM receipts WHERE tx_hash = ?").get(lc(txHash)) as any;
    if (existing) return { receiptId: existing.id };
    let paidToken = l.token;
    let c = await confirmPayment(pc as never, { txHash, owner: l.owner, token: l.token, code: opts.code });
    if (!c.ok && usdAlt(l)) { // paid in USD₮ instead (D58)
      const u = await confirmPayment(pc as never, { txHash, owner: l.owner, token: TOKENS.USDT, code: opts.code });
      if (u.ok) { c = u; paidToken = lc(TOKENS.USDT); }
    }
    if (!c.ok) throw new HttpError(409, c.reason);
    const id = randomUUID().slice(0, 8);
    db.prepare("INSERT INTO receipts (id, paylink_id, tx_hash, payer, amount, token, block_time, tag) VALUES (?,?,?,?,?,?,?,?)").run(id, l.id, lc(txHash), lc(c.payer), c.amount.toString(), paidToken, c.blockTime, c.tag);
    if (l.every) db.prepare("UPDATE paylinks SET next_due = ?, missed_alerted_for = NULL WHERE id = ?").run(nextDue(c.blockTime, l.every), l.id);
    const ag = db.prepare("SELECT id FROM agreements WHERE paylink_id = ?").get(l.id) as any;
    const pv = ag ? agreementView(ag.id) : null;
    const extra = pv ? `\n${pv.asset}: ${fmt(pv.progress.paid)} paid${pv.progress.outstanding !== null ? `, ${fmt(pv.progress.outstanding)} outstanding (${pv.progress.percent}%)` : ""}. Status: ${pv.progress.status}${pv.progress.lastPaymentPartial ? " (partial payment)" : ""}.` : "";
    await alert(db, l.owner, "PaymentReceived", l.id, `Payment confirmed: ${fmt(c.amount)} ${sym(paidToken)} for "${l.label}"${paidToken !== l.token ? " (paid in dollars)" : ""}.${extra}\nReceipt: ${process.env.PUBLIC_BASE_URL ?? ""}/r/${id}`, txHash);
    return { receiptId: id };
  });
  app.get("/api/receipts/:id", async (req: any) => {
    const r = db.prepare("SELECT r.*, p.label, p.owner FROM receipts r JOIN paylinks p ON p.id = r.paylink_id WHERE r.id = ?").get(req.params.id) as any;
    if (!r) throw new HttpError(404, "receipt not found");
    return { ...r, symbol: sym(r.token), display: fmt(r.amount), celoscan: celoscan(r.tx_hash) };
  });


  // ---- Ledger and reports (activity through tendr only) ----
  app.get("/api/owner/:wallet/report", async (req: any) => {
    const w = lc(addr(req.params.wallet, "wallet")); const period = ["day", "week", "month"].includes(req.query?.period) ? req.query.period : "week";
    const now = Math.floor(Date.now() / 1000); const r = summarise(ledgerEntries(db, w), periodStart(period, now), now + 1);
    const s = (v: bigint) => v.toString();
    return { period, from: r.from, byToken: Object.fromEntries(Object.entries(r.byToken).map(([t, v]) => [sym(t), { in: s(v.in), out: s(v.out), net: s(v.net) }])),
      byUnit: r.byUnit.map((u) => ({ unit: u.unit, symbol: sym(u.token), in: s(u.in), out: s(u.out), net: s(u.net) })),
      entries: r.entries.slice(0, 200).map((e) => ({ ...e, amount: s(e.amount), symbol: sym(e.token) })) };
  });


  // ---- Reserves ----
  app.post("/api/reserves", async (req: any) => {
    const { signer, body } = await auth("set-reserves", req);
    const token = lc(body.token === "USDT" ? TOKENS.USDT : TOKENS.cNGN);
    const list = Array.isArray(body.reserves) ? body.reserves.slice(0, 10) : [];
    db.prepare("DELETE FROM reserves WHERE owner = ? AND token = ?").run(signer, token);
    for (const r of list) {
      const name = String(r.name ?? "").trim().slice(0, 30); const amount = BigInt(r.amount ?? 0);
      if (!name || amount < 0n) throw new HttpError(400, "each reserve needs a name and an amount of 0 or more");
      const mid = r.mandateId ? String(r.mandateId) : null;
      if (mid && !(db.prepare("SELECT 1 FROM mandates WHERE id = ? AND owner = ?").get(mid, signer))) throw new HttpError(400, `${mid} is not your mandate`);
      db.prepare("INSERT INTO reserves (owner, token, name, amount, mandate_id) VALUES (?,?,?,?,?)").run(signer, token, name, amount.toString(), mid);
    }
    await alert(db, signer, "Reserves", sym(token), `Protected money updated: ${list.map((r: any) => `${r.name} ${fmt(BigInt(r.amount ?? 0))}`).join(", ") || "none"} ${sym(token)}.`);
    return { ok: true };
  });
  app.get("/api/owner/:wallet/allocation", async (req: any) => {
    const w = lc(addr(req.params.wallet, "wallet")); const out: any[] = [];
    for (const [symb, token] of [["cNGN", TOKENS.cNGN], ["USDT", TOKENS.USDT]] as const) {
      const rs = reservesOf(w, token); const st = unreleasedStages(w, token);
      const bal = await balanceOf(token, w).catch(() => null);
      out.push({ symbol: symb, balance: bal?.toString() ?? null, reserves: rs.map((r) => ({ ...r, amount: r.amount.toString() })), stageMoney: st.toString(),
        surplus: bal === null ? null : surplus(bal, rs, st).toString() });
    }
    return out;
  });

  // ---- Stock (shop): entries, sales, counts, restock alerts, supplier prices, takings check ----
  const movesOf = (owner: string) => db.prepare("SELECT item_id, kind, qty, unit_cost, supplier, price, at FROM stock_moves WHERE owner = ? ORDER BY id").all(owner) as Move[];
  const units = (v: unknown, name: string) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 1e9) throw new HttpError(400, `${name} must be a whole number, 0 or more`); return n; };
  const money = (v: unknown, name: string) => { try { const b = BigInt(String(v)); if (b < 0n) throw 0; return b.toString(); } catch { throw new HttpError(400, `${name} is not a valid amount`); } };
  app.post("/api/items", async (req: any) => {
    const { signer, body } = await auth("create-item", req);
    const name = String(body.name ?? "").trim().slice(0, 60); if (!name) throw new HttpError(400, "give the item a name");
    const id = `it_${randomUUID().slice(0, 8)}`;
    db.prepare("INSERT INTO items (id, owner, name, unit, restock_at, sell_price) VALUES (?,?,?,?,?,?)")
      .run(id, signer, name, String(body.unit ?? "pcs").slice(0, 20), units(body.restockAt ?? 0, "restock level"), body.sellPrice ? money(body.sellPrice, "selling price") : null);
    return { id };
  });
  // Automatic restock order: the owner signs a standing order per item (supplier on a shop mandate's allowlist,
  // quantity, agreed unit price). When stock reaches the restock level, tendr submits that order as an owner
  // request through the same engine: caps, approval threshold, unusual-amount check and reserves all still apply.
  app.post("/api/items/:id/auto-order", async (req: any) => {
    const { signer, body } = await auth("item-auto-order", req);
    const it = db.prepare("SELECT * FROM items WHERE id = ?").get(String(req.params.id)) as any;
    if (!it || it.owner !== signer) throw new HttpError(404, "item not found");
    if (body.off) { db.prepare("UPDATE items SET order_mandate = NULL, order_payee = NULL, order_qty = NULL, order_unit_cost = NULL WHERE id = ?").run(it.id); return { ok: true, auto: false }; }
    const m = db.prepare("SELECT id, owner, token FROM mandates WHERE id = ?").get(String(body.mandateId)) as any;
    if (!m || m.owner !== signer) throw new HttpError(400, "choose one of your own payment mandates");
    const payee = lc(addr(body.payee, "supplier"));
    if (!db.prepare("SELECT 1 FROM payees WHERE mandate_id = ? AND address = ?").get(m.id, payee)) throw new HttpError(400, "the supplier must be on that mandate's approved list");
    const qty = units(body.qty, "order quantity"); if (qty === 0) throw new HttpError(400, "order quantity must be more than 0");
    const cost = money(body.unitCost, "price per unit"); if (BigInt(cost) === 0n) throw new HttpError(400, "price per unit must be above 0");
    db.prepare("UPDATE items SET order_mandate = ?, order_payee = ?, order_qty = ?, order_unit_cost = ? WHERE id = ?").run(m.id, payee, qty, cost, it.id);
    return { ok: true, auto: true, orderTotal: (BigInt(cost) * BigInt(qty)).toString() };
  });
  async function autoOrder(it: any, moveId: number) {
    const total = BigInt(it.order_unit_cost) * BigInt(it.order_qty);
    const po = `PO-${it.id}-${moveId}`;
    const r = await submitRequest(keccak256(toHex(`restock:${it.id}:${moveId}`)), it.order_mandate, it.order_payee as Address, total, it.owner as Address, { number: po, amount: total });
    await alert(db, it.owner, "RestockOrder", it.id, `Automatic restock order ${po}: ${it.order_qty} ${it.unit} of ${it.name} for ${fmt(total.toString())} cNGN. Result: ${r.state}${r.reason ? ` (${r.reason})` : ""}.`, (r as any).txHash);
    return r;
  }

  app.post("/api/stock", async (req: any) => { const { signer, body } = await auth("stock-move", req); return stockMove(signer, body); });
  async function stockMove(signer: string, body: any) {
    const it = db.prepare("SELECT * FROM items WHERE id = ?").get(String(body.itemId)) as any; if (!it) throw new HttpError(404, "item not found");
    if (signer !== it.owner && !isStaffOf(it.owner, signer)) throw new HttpError(403, "only the owner or their shop staff can record stock");
    const now = Math.floor(Date.now() / 1000); const moves = movesOf(it.owner); const level = onHand(moves, it.id);
    const kind = body.kind; let qty = units(body.qty, "quantity"); let unitCost = null, supplier = null, price = null;
    if (kind === "in") {
      if (qty === 0) throw new HttpError(400, "quantity must be more than 0");
      unitCost = money(body.unitCost, "cost per unit"); supplier = String(body.supplier ?? "").trim().slice(0, 60); if (!supplier) throw new HttpError(400, "name the supplier");
    } else if (kind === "sale") {
      if (qty === 0) throw new HttpError(400, "quantity must be more than 0");
      if (qty > level) throw new HttpError(400, `only ${level} ${it.unit} in stock; record the stock that came in first, or count it`);
      price = body.price != null && body.price !== "" ? money(body.price, "price") : it.sell_price; if (!price || BigInt(price) === 0n) throw new HttpError(400, "set a price above 0");
    } else if (kind === "count") qty = qty - level; // store the correction
    else throw new HttpError(400, "kind must be in, sale or count");
    const moveId = Number(db.prepare("INSERT INTO stock_moves (item_id, owner, kind, qty, unit_cost, supplier, price, by, at) VALUES (?,?,?,?,?,?,?,?,?)").run(it.id, it.owner, kind, qty, unitCost, supplier, price, signer, now).lastInsertRowid);
    const after = level + (kind === "sale" ? -qty : qty);
    if (kind === "count" && qty !== 0) await alert(db, it.owner, "StockCountDiffers", it.id, `${it.name}: counted ${after} ${it.unit}, records said ${level}. Difference ${qty > 0 ? "+" : ""}${qty}.`);
    if (after <= it.restock_at && !it.warned) {
      const best = supplierPrices(movesOf(it.owner), it.id)[0];
      await alert(db, it.owner, "Restock", it.id, `Restock ${it.name}: ${after} ${it.unit} left (your level is ${it.restock_at}).${best ? ` Cheapest recent supplier: ${best.supplier} at ${fmt(best.unitCost.toString())} cNGN each.` : ""}`);
      db.prepare("UPDATE items SET warned = 1 WHERE id = ?").run(it.id);
      if (it.order_mandate) { const o = await autoOrder(it, moveId); return { ok: true, onHand: after, order: { state: o.state, reason: o.reason, txHash: (o as any).txHash } }; }
    } else if (after > it.restock_at && it.warned) db.prepare("UPDATE items SET warned = 0 WHERE id = ?").run(it.id);
    return { ok: true, onHand: after };
  }

  // ---- Guardian: one typed or spoken instruction from the owner, read by fixed rules (commands.ts) ----
  // Reads answer at once. Payments and record changes are shown first and run only with confirm (a second signature).
  app.post("/api/guardian", async (req: any) => {
    const { signer, body } = await auth("guardian", req);
    const text = String(body.text ?? "").slice(0, 300);
    const payees = (db.prepare("SELECT y.mandate_id, y.address, y.label, m.label AS ml FROM payees y JOIN mandates m ON m.id = y.mandate_id WHERE m.owner = ?").all(signer) as any[])
      .map((r) => ({ mandateId: r.mandate_id, mandateLabel: r.ml, address: r.address, label: r.label }));
    const items = (db.prepare("SELECT id, name, unit, sell_price FROM items WHERE owner = ?").all(signer) as any[]).map((r) => ({ id: r.id, name: r.name, unit: r.unit, sellPrice: r.sell_price }));
    const mandates = (db.prepare("SELECT id, label, mode, c1_id FROM mandates WHERE owner = ?").all(signer) as any[]);
    const projects = (db.prepare("SELECT id, name, held FROM projects WHERE owner = ? AND revoked = 0").all(signer) as any[]);
    const agreements = (db.prepare("SELECT id, asset FROM agreements WHERE owner = ?").all(signer) as any[]);
    const cx = { payees, items, mandates, projects, agreements };
    let c = parseCommand(text, cx); let understood: string | null = null; let keep = text;
    // Follow-up: Guardian asked for something missing; the owner's answer completes the earlier instruction.
    const pending = typeof body.pending === "string" ? body.pending.slice(0, 300) : "";
    if (c.kind === "unclear" && pending && text.trim()) {
      const joined = `${pending} ${text}`.slice(0, 600); const c2 = parseCommand(joined, cx);
      if (c2.kind !== "unclear") { c = c2; understood = joined; } else if (c2.followUp) { c = c2; keep = joined; }
    }
    if (c.kind === "unclear" && understander && text.trim()) {
      // Free wording (D45): the model may only propose a plain sentence; the fixed rules then read it as usual.
      const history = Array.isArray(body.history) ? body.history.slice(-6).map((h: any) => `${h.who === "you" ? "Owner" : "Guardian"}: ${String(h.text ?? "").slice(0, 300)}`) : [];
      const saidSoFar = [pending, ...history, text].join("\n");
      const i = await understander(text, { payees: payees.map((x) => x.label), items: items.map((x) => x.name), wallets: mandates.map((m) => m.label), projects: projects.map((p) => p.name), assets: agreements.map((a) => a.asset), history }).catch(() => null);
      const sentence = i ? toSentence(i, saidSoFar) : null;
      if (sentence) { const c2 = parseCommand(sentence, cx); if (c2.kind !== "unclear") { c = c2; understood = sentence; } }
    }
    const said = (r: any) => (understood && r.reply ? { ...r, understood, reply: `I read that as: "${understood}".\n${r.reply}` } : r);
    if (c.kind === "unclear") return said({ kind: c.kind, reply: c.reason, followUp: c.followUp ? keep.slice(0, 300) : undefined });
    if (c.kind === "projectStatus") {
      const list = c.projectId ? projects.filter((p) => p.id === c.projectId) : projects;
      if (!list.length) return said({ kind: c.kind, reply: "You have no projects yet. Say \"create project …\" to start one." });
      const names: Record<string, string> = { Open: "not started", Claimed: "contractor says done, waiting for the verifier", Confirmed: "verifier confirmed", Released: "paid", Held: "held", Revoked: "cancelled", Expired: "expired" };
      return said({ kind: c.kind, reply: list.map((p) => {
        const st = db.prepare("SELECT idx, amount, state FROM stages WHERE project_id = ? ORDER BY idx").all(p.id) as any[];
        const paid = st.filter((x) => x.state === "Released").reduce((a, x) => a + BigInt(x.amount), 0n); const all = st.reduce((a, x) => a + BigInt(x.amount), 0n);
        return `${p.name}${p.held ? " (on hold)" : ""}: ${st.map((x) => `stage ${x.idx + 1} ₦${fmtN(x.amount)} ${names[x.state] ?? x.state}`).join("; ")}. Paid ₦${fmtN(paid)} of ₦${fmtN(all)}; ₦${fmtN(all - paid)} still protected.`;
      }).join("\n") });
    }
    if (c.kind === "agreementStatus") {
      const list = (c.agreementId ? agreements.filter((a) => a.id === c.agreementId) : agreements).map((a) => agreementView(a.id));
      if (!list.length) return said({ kind: c.kind, reply: "No hire agreements yet. Open Hire to put an asset on hire-purchase or rental." });
      return said({ kind: c.kind, reply: list.map((a: any) => { const g = a.progress;
        const left = g.periodsTotal ? Math.max(0, g.periodsTotal - Math.floor(Number(BigInt(g.paid) / BigInt(a.instalment)))) : null;
        const where = g.status === "OnTrack" ? "On track" : g.status === "Grace" ? `₦${fmtN(g.arrears)} behind, inside the grace you agreed` : g.status === "Overdue" ? `₦${fmtN(g.arrears)} behind: overdue` : g.status === "Completed" ? "Fully paid" : "Not started";
        return `${a.asset} (${a.kind}): ₦${fmtN(g.paid)} paid${g.outstanding !== null ? ` of ₦${fmtN(BigInt(g.paid) + BigInt(g.outstanding))} (${g.percent}%), ₦${fmtN(g.outstanding)} to go${left !== null ? `, ${left} payments left` : ""}` : ""}. ${where}${a.confirmed ? "" : " (operator has not signed yet)"}.`; }).join("\n") });
    }
    if (c.kind === "owing") {
      const { input } = await guardianState(signer, false);
      const owed = nudges(input).filter((n) => /^(late|behind|credit|sign)-/.test(n.id));
      return said({ kind: c.kind, reply: owed.length ? owed.map((n) => `• ${n.text}`).join("\n") : "Nobody owes you right now. I only see payments through tendr pay links, not cash or bank transfers." });
    }
    if (c.kind === "surplus") {
      const bal = await balanceOf(TOKENS.cNGN, signer).catch(() => null);
      if (bal === null) return said({ kind: c.kind, reply: "I couldn't read your balance just now. Try again in a minute." });
      const rs = reservesOf(signer, TOKENS.cNGN); const st = unreleasedStages(signer, TOKENS.cNGN); const free = surplus(bal, rs, st);
      return said({ kind: c.kind, href: "#/reserves", hrefLabel: "Protected money and conversion",
        reply: `Naira balance ₦${fmtN(bal)}.${rs.length ? ` Protected: ${rs.map((r) => `${r.name} ₦${fmtN(r.amount)}`).join(", ")}.` : ""}${st > 0n ? ` Unreleased project stages ₦${fmtN(st)}.` : ""} Free to use or convert to dollars: ₦${fmtN(free > 0n ? free : 0n)}.` });
    }
    if (c.kind === "fund") return said({ kind: c.kind, href: "#/fund", hrefLabel: "Open Fund",
      reply: `Converting dollars needs your own wallet to sign a live Textile FX quote, so I'll open it for you.${c.usdt ? ` Enter ${fmtN(c.usdt)} USD₮.` : ""} You see how much cNGN you get before you sign; the quote lasts about 30 seconds.` });
    // Memory (D51): the calendar, what was paid before, and reminders. Facts come from recorded, confirmed payments.
    if (c.kind === "calendar") {
      const items = calendar(db, signer, Math.floor(Date.now() / 1000), 14);
      return said({ kind: c.kind, href: "#/app/book", hrefLabel: "Open Coming up",
        reply: items.length ? `Next 14 days (${TZ_NAME}):\n${items.slice(0, 12).map((i) => `• ${whenText(i.at)}: ${i.title}${i.amount ? ` ₦${fmtN(i.amount)}` : ""}${i.repeat ? ` (${i.repeat})` : ""}`).join("\n")}`
          : `Nothing due in the next 14 days. Say "remind me …" to add something.` });
    }
    if (c.kind === "lastPaid") {
      const rows = paidTo(signer, c.payee, 3);
      if (!rows.length) return said({ kind: c.kind, reply: c.payeeLabel ? `I have no confirmed payment to ${c.payeeLabel} through tendr yet.` : "I have no confirmed payments through tendr yet." });
      return said({ kind: c.kind, reply: `${rows.map((r: any, i: number) => `${i === 0 ? "Last" : "Before that"}: ₦${fmtN(r.amount)} to ${r.label} on ${whenText(r.at)}${r.invoice_number ? `, invoice ${r.invoice_number}` : ""}. ${celoscan(r.tx_hash)}`).join("\n")}\nFrom confirmed onchain payments in your tendr records.` });
    }
    if (c.kind === "remind") {
      if (c.needsSubject) {
        // "Remind me tomorrow morning": the subject is the owner's previous message in this conversation.
        const prev = (Array.isArray(body.history) ? body.history : []).filter((h: any) => h?.who === "you" && String(h.text ?? "").trim() && String(h.text).trim() !== text.trim()).pop();
        if (!prev) return said({ kind: "unclear", reply: "What should I remind you about?", followUp: text.slice(0, 300) });
        c.text = String(prev.text).slice(0, 200); c.summary = c.summary.replace(`"…"`, `"${c.text}"`);
        understood = `${text.trim()}: ${c.text}`; // the chat confirms with this sentence, which carries the subject
      }
      if (!body.confirm) return said({ kind: c.kind, needsConfirm: true, reply: c.summary });
      addReminder(db, { id: `rm_${randomUUID().slice(0, 8)}`, owner: signer, text: c.text, amount: c.amount, due: c.due, every: c.every, now: Math.floor(Date.now() / 1000) });
      return said({ kind: c.kind, reply: `Reminder saved for ${whenText(c.due)}${c.every ? `, then ${everyText(c.every)}` : ""}. You'll find it in Book under Coming up, where you can delete it.` });
    }
    if (c.kind === "pay" && !body.confirm) {
      // Price memory: compare with the last confirmed payment to the same payee before the owner confirms.
      const last = paidTo(signer, c.payee, 1)[0];
      if (last && BigInt(c.amount) * 100n > BigInt(last.amount) * 120n) {
        const diff = BigInt(c.amount) - BigInt(last.amount); const pct = Number((diff * 1000n) / BigInt(last.amount)) / 10;
        return said({ kind: c.kind, needsConfirm: true, priceJump: { last: last.amount, at: last.at, tx: last.tx_hash, percent: pct },
          reply: `${c.summary}\nHeads up: last time you paid ${c.payeeLabel} ₦${fmtN(last.amount)} on ${whenText(last.at)} (confirmed onchain). This is ₦${fmtN(diff)} more (+${pct}%). You may want an updated quote before you confirm.` });
      }
    }
    if (c.kind === "project") {
      if ([c.contractor, c.verifier].some((a) => lc(a) === signer)) return said({ kind: "unclear", reply: "The contractor and the verifier can't be your own wallet." });
      return said({ kind: c.kind, needsConfirm: true, onchain: true, action: c, reply: c.summary });
    }
    if (c.kind === "report") {
      const now = Math.floor(Date.now() / 1000);
      const r = summarise(ledgerEntries(db, signer), periodStart(c.period, now), now + 1);
      return said({ kind: c.kind, reply: reportText(r, c.period === "day" ? "Today" : c.period === "week" ? "This week" : "This month", sym) });
    }
    if (c.kind === "stock") {
      const moves = movesOf(signer); const list = c.itemId ? items.filter((i) => i.id === c.itemId) : items;
      const rows = (db.prepare("SELECT id, restock_at FROM items WHERE owner = ?").all(signer) as any[]);
      const lines = list.map((i) => { const n = onHand(moves, i.id); const low = n <= (rows.find((r) => r.id === i.id)?.restock_at ?? -1); return `${i.name}: ${n} ${i.unit}${low ? " (low)" : ""}`; });
      return said({ kind: c.kind, reply: lines.length ? lines.join("\n") : "No stock items yet. Add them on the Stock page." });
    }
    // Onchain setup is signed and sent by the owner's own wallet in the browser (the server never holds the owner key).
    if (c.kind === "setup") return said({ kind: c.kind, needsConfirm: true, onchain: true, action: c, reply: c.summary });
    if (c.kind === "addPayee") return said({ kind: c.kind, needsConfirm: true, onchain: true, action: { ...c, c1Id: mandates.find((x) => x.id === c.mandateId)?.c1_id }, reply: c.summary });
    if (!body.confirm) return said({ kind: c.kind, needsConfirm: true, reply: c.summary });
    if (c.kind === "hold") {
      const r: any = await setHold(signer, c.projectId, c.held);
      return said({ kind: c.kind, result: r, reply: c.held ? `"${c.name}" is on hold. No stage will be released until you resume.` : `"${c.name}" resumed.${r.state === "Released" ? " I released the confirmed stage to the contractor." : r.note ? ` A confirmed stage is still waiting: ${r.note}.` : ""}` });
    }
    if (c.kind === "paylink") {
      const id = createPaylink(signer, { label: c.label, expectedAmount: c.amount, every: c.every });
      return said({ kind: c.kind, reply: `Done. Share this link: ${process.env.PUBLIC_BASE_URL ?? ""}/#/pay/${id}` });
    }
    if (c.kind === "addItem") {
      const id = `it_${randomUUID().slice(0, 8)}`;
      db.prepare("INSERT INTO items (id, owner, name, unit, restock_at, sell_price) VALUES (?,?,?,?,?,?)").run(id, signer, c.name, c.unit, c.restockAt, c.sellPrice);
      return said({ kind: c.kind, reply: `Added ${c.name}. Record stock with "received 10 ${c.unit} of ${c.name} from … at … each".` });
    }
    if (c.kind === "pay") {
      const nonce = String(body.nonce ?? ""); if (!/^[\w-]{8,64}$/.test(nonce)) throw new HttpError(400, "missing nonce");
      const r = await submitRequest(keccak256(toHex(`guardian:${signer}:${nonce}`)), c.mandateId, c.payee as Address, BigInt(c.amount), signer as Address,
        c.invoiceNumber ? { number: c.invoiceNumber, amount: BigInt(c.amount) } : undefined);
      const words: Record<string, string> = { Paid: "Paid.", PendingApproval: "Waiting for approval.", Blocked: "Blocked.", Failed: "Failed." };
      return said({ kind: c.kind, result: r, reply: `${words[(r as any).state] ?? (r as any).state}${(r as any).reason ? ` ${(r as any).reason}.` : ""}` });
    }
    const r = c.kind === "sale" ? await stockMove(signer, { itemId: c.itemId, kind: "sale", qty: c.qty, price: c.unitPrice })
      : await stockMove(signer, { itemId: c.itemId, kind: "in", qty: c.qty, unitCost: c.unitCost, supplier: c.supplier });
    return said({ kind: c.kind, result: r, reply: `Recorded. ${c.itemName}: ${r.onHand} in stock.${(r as any).order ? ` Automatic restock order: ${(r as any).order.state}.` : ""}` });
  });
  /** Confirmed onchain payments from this owner's mandates, newest first, optionally to one payee. */
  function paidTo(owner: string, payee: string | null, n: number) {
    return db.prepare(`SELECT r.amount, r.at, r.tx_hash, r.invoice_number, COALESCE(y.label, r.payee) AS label FROM requests r JOIN mandates m ON m.id = r.mandate_id
      LEFT JOIN payees y ON y.mandate_id = r.mandate_id AND lower(y.address) = lower(r.payee)
      WHERE m.owner = ? AND r.state = 'Paid' AND r.tx_hash IS NOT NULL ${payee ? "AND lower(r.payee) = lower(?)" : ""} ORDER BY r.at DESC LIMIT ?`)
      .all(...(payee ? [owner, payee, n] : [owner, n])) as any[];
  }
  app.get("/api/owner/:wallet/calendar", async (req: any) => ({ tz: TZ_NAME, items: calendar(db, lc(addr(req.params.wallet, "wallet")), Math.floor(Date.now() / 1000), 30) }));
  app.post("/api/reminders/:id/delete", async (req: any) => {
    const { signer } = await auth("delete-reminder", req);
    const r = db.prepare("UPDATE reminders SET active = 0 WHERE id = ? AND owner = ? AND active = 1").run(String(req.params.id), signer);
    if (!Number(r.changes)) throw new HttpError(404, "no such reminder");
    return { ok: true };
  });
  // ---- Proactive Guardian (nudges.ts): messages built from recorded state, no model ----
  async function guardianState(owner: string, withBalance = true) {
    const now = Math.floor(Date.now() / 1000); const w = lc(owner);
    const payees = db.prepare("SELECT y.label FROM payees y JOIN mandates m ON m.id = y.mandate_id WHERE m.owner = ?").all(w) as any[];
    const moves = movesOf(w);
    const items = (db.prepare("SELECT id, name, unit, restock_at, order_mandate, order_payee FROM items WHERE owner = ?").all(w) as any[]).map((it) => {
      const last = [...moves].reverse().find((m: any) => m.item_id === it.id && m.kind === "in" && m.supplier) as any;
      const sp = it.order_mandate ? (db.prepare("SELECT label FROM payees WHERE mandate_id = ? AND address = ?").get(it.order_mandate, lc(it.order_payee ?? "")) as any)?.label ?? "your supplier" : null;
      return { id: it.id, name: it.name, unit: it.unit, restockAt: it.restock_at, onHand: onHand(moves, it.id), standingPayee: sp,
        last: last ? { supplier: last.supplier, unitCost: BigInt(last.unit_cost ?? 0), qty: Math.abs(Number(last.qty)) } : null };
    });
    const pending = (db.prepare("SELECT r.request_id, r.payee, r.amount, r.reason, m.token, (SELECT label FROM payees y WHERE y.mandate_id = m.id AND y.address = r.payee) AS pl FROM requests r JOIN mandates m ON m.id = r.mandate_id WHERE m.owner = ? AND r.state = 'PendingApproval' ORDER BY r.at DESC LIMIT 5").all(w) as any[])
      .map((r) => ({ id: r.request_id, payeeLabel: r.pl ?? short(r.payee), amount: BigInt(r.amount), symbol: sym(r.token), reason: r.reason ?? null }));
    const paylinks = (db.prepare("SELECT id, label, every, next_due, expected_amount, token FROM paylinks WHERE owner = ? AND id NOT IN (SELECT paylink_id FROM credits)").all(w) as any[])
      .map((l) => ({ id: l.id, label: l.label, every: l.every, nextDue: l.next_due, expected: l.expected_amount ? BigInt(l.expected_amount) : null, symbol: sym(l.token) }));
    const agreements = (db.prepare("SELECT id FROM agreements WHERE owner = ?").all(w) as any[]).map((a) => agreementView(a.id, now))
      .map((a: any) => ({ id: a.id, asset: a.asset, confirmed: a.confirmed, status: a.progress.status, arrears: BigInt(a.progress.arrears), symbol: a.symbol, paylinkId: a.paylink_id, view: a }));
    const credits = (db.prepare("SELECT id FROM credits WHERE owner = ?").all(w) as any[]).map((c) => creditView(c.id))
      .map((c: any) => ({ id: c.id, customer: c.customer, outstanding: BigInt(c.outstanding), due: c.due, settled: c.settled, state: c.state, symbol: c.symbol, paylinkId: c.paylink_id }));
    const projects = (db.prepare("SELECT id, name, held, token FROM projects WHERE owner = ? AND revoked = 0").all(w) as any[]).map((p) => ({ id: p.id, name: p.name, held: !!p.held,
      stages: (db.prepare("SELECT idx, amount, state FROM stages WHERE project_id = ? ORDER BY idx").all(p.id) as any[]).map((s) => ({ idx: s.idx, amount: BigInt(s.amount), state: s.state })) }));
    const s = sessionFor(w);
    let shortfall: bigint | null = null;
    if (withBalance) { const bal = await balanceOf(TOKENS.cNGN, w).catch(() => null); if (bal !== null) { const sp = surplus(bal, reservesOf(w, TOKENS.cNGN), unreleasedStages(w, TOKENS.cNGN)); shortfall = sp < 0n ? -sp : null; } }
    const needsAgent = !!db.prepare("SELECT 1 FROM mandates WHERE owner = ? UNION SELECT 1 FROM projects WHERE owner = ?").get(w, w);
    const input: NudgeInput = { now, base: process.env.PUBLIC_BASE_URL ?? "", session: s, needsAgent, items, payees, pending, paylinks, agreements, credits, projects, shortfall };
    return { input, now };
  }
  app.get("/api/owner/:wallet/guardian", async (req: any) => {
    const w = lc(addr(req.params.wallet, "wallet"));
    const { input, now } = await guardianState(w);
    const day = periodStart("day", now);
    const rec = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(CAST(r.amount AS INTEGER)), 0) s FROM receipts r JOIN paylinks p ON p.id = r.paylink_id WHERE p.owner = ? AND lower(r.token) = ? AND r.block_time >= ?").get(w, lc(TOKENS.cNGN), day) as any;
    const ev = (kind: string, like = "%") => (db.prepare("SELECT COUNT(*) n FROM events WHERE owner = ? AND kind = ? AND at >= ? AND detail LIKE ?").get(w, kind, now - 86400, like) as any).n as number;
    const hello = greeting({ inCount: rec.n, inAmount: BigInt(rec.s), paid: ev("Paid"), released: ev("Released"), restock: ev("RestockOrder", "%Result: Paid%"), blocked: ev("Blocked") });
    return { greeting: hello, nudges: nudges(input) };
  });

  app.get("/api/owner/:wallet/stock", async (req: any) => {
    const w = lc(addr(req.params.wallet, "wallet")); const period = ["day", "week", "month"].includes(req.query.period) ? req.query.period : "week";
    const now = Math.floor(Date.now() / 1000); const from = periodStart(period, now); const moves = movesOf(w);
    const items = (db.prepare("SELECT id, name, unit, restock_at, sell_price, order_mandate, order_payee, order_qty, order_unit_cost FROM items WHERE owner = ? ORDER BY rowid").all(w) as any[]).map((it) => {
      const level = onHand(moves, it.id);
      return { ...it, onHand: level, low: level <= it.restock_at, suppliers: supplierPrices(moves, it.id).map((p) => ({ supplier: p.supplier, unitCost: p.unitCost.toString(), at: p.at })) };
    });
    const takings = (db.prepare(`SELECT r.amount FROM receipts r JOIN paylinks p ON p.id = r.paylink_id WHERE p.owner = ? AND lower(r.token) = ? AND r.block_time >= ? AND r.block_time < ?
      AND p.id NOT IN (SELECT paylink_id FROM agreements) AND p.id NOT IN (SELECT paylink_id FROM credits)`).all(w, TOKENS.cNGN.toLowerCase(), from, now + 1) as any[]).reduce((s, r) => s + BigInt(r.amount), 0n);
    const rc = reconcile(moves, takings, from, now + 1);
    const who = typeof req.query.who === "string" && /^0x[0-9a-fA-F]{40}$/.test(req.query.who) ? lc(req.query.who) : null;
    return { period, items, recordedSales: rc.recordedSales.toString(), takings: rc.takings.toString(), difference: rc.difference.toString(),
      ...(who ? { who, staff: who === w || isStaffOf(w, who) } : {}) };
  });

  // ---- Credit sales and refunds (shop) ----
  const repaidOn = (paylinkId: string) => (db.prepare("SELECT amount FROM receipts WHERE paylink_id = ?").all(paylinkId) as any[]).reduce((s, r) => s + BigInt(r.amount), 0n);
  function creditView(id: string) {
    const c = db.prepare("SELECT * FROM credits WHERE id = ?").get(id) as any; if (!c) throw new HttpError(404, "credit not found");
    const repaid = repaidOn(c.paylink_id); const amount = BigInt(c.amount);
    return { ...c, symbol: sym(c.token), repaid: repaid.toString(), outstanding: (amount > repaid ? amount - repaid : 0n).toString(), settled: repaid >= amount };
  }
  const isStaffOf = (owner: string, who: string) => !!db.prepare("SELECT 1 FROM credit_policies WHERE owner = ? AND staff = ?").get(owner, who)
    || !!db.prepare("SELECT 1 FROM mandates WHERE owner = ? AND operator = ? AND mode = 'shop'").get(owner, who);
  app.post("/api/credit-policy", async (req: any) => {
    const { signer, body } = await auth("credit-policy", req);
    const staff = lc(addr(body.staff, "staff")); const total = BigInt(body.totalCap ?? -1); const per = BigInt(body.perCustomerCap ?? -1);
    if (total < 0n || per < 0n || per > total) throw new HttpError(400, "limits must be 0 or more, and the per-customer limit no more than the total");
    db.prepare("INSERT INTO credit_policies (owner, staff, total_cap, per_customer_cap) VALUES (?,?,?,?) ON CONFLICT(owner, staff) DO UPDATE SET total_cap=excluded.total_cap, per_customer_cap=excluded.per_customer_cap")
      .run(signer, staff, total.toString(), per.toString());
    await alert(db, signer, "CreditPolicy", staff, `Credit limits for staff ${staff.slice(0, 6)}…: ${fmt(total)} in total, ${fmt(per)} per customer.`);
    return { ok: true };
  });
  app.post("/api/credits", async (req: any) => {
    const { signer, body } = await auth("record-credit", req);
    const owner = lc(addr(body.owner, "owner"));
    if (!isStaffOf(owner, signer)) throw new HttpError(403, "only staff the owner named can record credit sales");
    const amount = BigInt(body.amount ?? 0); const customer = String(body.customer ?? "").trim().slice(0, 60);
    const pol = db.prepare("SELECT * FROM credit_policies WHERE owner = ? AND staff = ?").get(owner, signer) as any;
    const open = (db.prepare("SELECT id FROM credits WHERE owner = ? AND state IN ('Approved', 'PendingApproval')").all(owner) as any[]).map((c) => creditView(c.id))
      .filter((c) => !c.settled).map((c) => ({ customer: c.customer, amount: BigInt(c.amount), repaid: BigInt(c.repaid) }));
    const r = checkCredit(pol ? { totalCap: BigInt(pol.total_cap), perCustomerCap: BigInt(pol.per_customer_cap) } : null, open, customer, amount);
    if (r.state === "Blocked") throw new HttpError(400, r.reason!);
    const token = lc(body.token === "USDT" ? TOKENS.USDT : TOKENS.cNGN); const now = Math.floor(Date.now() / 1000);
    const id = randomBytes(6).toString("base64url"); const plId = randomBytes(6).toString("base64url");
    const due = now + Math.max(1, Math.min(90, Number(body.dueDays ?? 7) | 0)) * 86400;
    db.prepare("INSERT INTO paylinks (id, owner, label, token, expected_amount, every, next_due, created_at) VALUES (?,?,?,?,?,?,?,?)").run(plId, owner, `Credit: ${customer}`, token, amount.toString(), null, null, now);
    db.prepare("INSERT INTO credits (id, owner, staff, customer, amount, token, paylink_id, due, state, reason, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(id, owner, signer, customer, amount.toString(), token, plId, due, r.state, r.reason ?? null, now);
    await alert(db, owner, r.state === "Approved" ? "CreditRecorded" : "CreditPendingApproval", id, r.state === "Approved"
      ? `Credit sale recorded: ${fmt(amount)} ${sym(token)} to ${customer}, due ${new Date(due * 1000).toISOString().slice(0, 10)}.`
      : `Credit sale needs your approval: ${fmt(amount)} ${sym(token)} to ${customer}. ${r.reason}.`);
    return creditView(id);
  });
  app.get("/api/credits/:id", async (req: any) => creditView(req.params.id));
  app.post("/api/credits/:id/decide", async (req: any) => {
    const { signer, body } = await auth("decide-credit", req);
    const c = creditView(req.params.id); if (c.owner !== signer) throw new HttpError(403, "only the owner decides");
    if (c.state !== "PendingApproval") throw new HttpError(409, `credit is ${c.state}`);
    const state = body.approve ? "Approved" : "Rejected";
    db.prepare("UPDATE credits SET state = ? WHERE id = ?").run(state, c.id);
    await alert(db, signer, `Credit${state}`, c.id, `Credit sale to ${c.customer} ${state.toLowerCase()}.`);
    return creditView(c.id);
  });
  app.post("/api/refunds", async (req: any) => {
    const { signer, body } = await auth("request-refund", req);
    const rc = db.prepare("SELECT r.*, p.owner FROM receipts r JOIN paylinks p ON p.id = r.paylink_id WHERE r.id = ?").get(String(body.receiptId ?? "")) as any;
    if (rc && rc.owner !== signer && !isStaffOf(rc.owner, signer)) throw new HttpError(403, "only the owner or their staff can request a refund");
    const done = rc ? (db.prepare("SELECT amount FROM refunds WHERE receipt_id = ? AND state IN ('PendingApproval', 'Paid')").all(rc.id) as any[]).reduce((s, x) => s + BigInt(x.amount), 0n) : 0n;
    const amount = BigInt(body.amount ?? 0);
    const ok = checkRefund(rc ? { amount: BigInt(rc.amount) } : null, done, amount); if (!ok.ok) throw new HttpError(400, ok.reason);
    const reason = String(body.reason ?? "").trim().slice(0, 120); if (!reason) throw new HttpError(400, "a reason is required");
    const id = randomBytes(6).toString("base64url");
    db.prepare("INSERT INTO refunds (id, owner, receipt_id, payer, amount, token, reason, requested_by, state, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, rc.owner, rc.id, rc.payer, amount.toString(), rc.token, reason, signer, "PendingApproval", Math.floor(Date.now() / 1000));
    await alert(db, rc.owner, "RefundRequested", id, `Refund requested: ${fmt(amount)} ${sym(rc.token)} back to ${rc.payer.slice(0, 6)}… for receipt ${rc.id}. Reason: ${reason}. Approve and pay it from the dashboard.`);
    return { id, state: "PendingApproval" };
  });
  app.post("/api/refunds/:id/reject", async (req: any) => {
    const { signer } = await auth("reject-refund", req);
    const f = db.prepare("SELECT * FROM refunds WHERE id = ?").get(req.params.id) as any; if (!f || f.owner !== signer) throw new HttpError(403, "only the owner decides");
    if (f.state !== "PendingApproval") throw new HttpError(409, `refund is ${f.state}`);
    db.prepare("UPDATE refunds SET state = 'Rejected' WHERE id = ?").run(f.id);
    await alert(db, signer, "RefundRejected", f.id, `Refund of ${fmt(f.amount)} ${sym(f.token)} rejected.`);
    return { id: f.id, state: "Rejected" };
  });
  app.post("/api/refunds/:id/paid", async (req: any) => {
    const { signer, body } = await auth("refund-paid", req);
    const f = db.prepare("SELECT * FROM refunds WHERE id = ?").get(req.params.id) as any; if (!f || f.owner !== signer) throw new HttpError(403, "only the owner pays refunds");
    if (f.state !== "PendingApproval") throw new HttpError(409, `refund is ${f.state}`);
    const txHash = body.txHash as Hex; if (!/^0x[0-9a-fA-F]{64}$/.test(txHash ?? "")) throw new HttpError(400, "bad transaction hash");
    if (db.prepare("SELECT 1 FROM refunds WHERE tx_hash = ?").get(lc(txHash))) throw new HttpError(409, "that transaction is already used for a refund");
    const c = await confirmPayment(pc as never, { txHash, owner: f.payer, token: f.token, code: opts.code });
    if (!c.ok) throw new HttpError(409, c.reason);
    if (lc(c.payer) !== f.owner) throw new HttpError(409, "the refund must come from the owner's wallet");
    if (c.amount < BigInt(f.amount)) throw new HttpError(409, "the transaction pays less than the refund");
    db.prepare("UPDATE refunds SET state = 'Paid', tx_hash = ? WHERE id = ?").run(lc(txHash), f.id);
    await alert(db, signer, "RefundPaid", f.id, `Refund paid: ${fmt(f.amount)} ${sym(f.token)} back to ${f.payer.slice(0, 6)}….`, txHash);
    return { id: f.id, state: "Paid", txHash };
  });

  // ---- Asset agreements: hire-purchase, rent-to-own, rental (paid through a pay link) ----
  const PERIOD: Record<string, number> = { day: 86400, week: 604800 };
  function agreementRow(id: string) { const a = db.prepare("SELECT * FROM agreements WHERE id = ?").get(id) as any; if (!a) throw new HttpError(404, "agreement not found"); return a; }
  function terms(a: any) { return termsText({ id: a.id, kind: a.kind, asset: a.asset, owner: a.owner, operator: a.operator, token: `${sym(a.token)} (${a.token})`, total: a.total ? `${fmt(a.total)} ${sym(a.token)}` : null, instalment: `${fmt(a.instalment)} ${sym(a.token)}`, every: a.every, start: a.start, graceInstalments: a.grace, maintenance: a.maintenance }); }
  function agreementView(id: string, now = Math.floor(Date.now() / 1000)) {
    const a = agreementRow(id);
    const pays = (db.prepare("SELECT amount, block_time FROM receipts WHERE paylink_id = ? ORDER BY block_time").all(a.paylink_id) as any[]).map((r) => ({ amount: BigInt(r.amount), at: r.block_time }));
    const ag: Agreement = { kind: a.kind, total: a.total ? BigInt(a.total) : null, instalment: BigInt(a.instalment), periodSeconds: PERIOD[a.every], start: a.start, graceInstalments: a.grace, breakPeriods: a.breaks };
    const p = progress(ag, pays, now);
    const big = (v: bigint | null) => (v === null ? null : v.toString());
    return { ...a, symbol: sym(a.token), terms: terms(a), confirmed: !!a.confirmed_at, payments: pays.length,
      progress: { ...p, paid: big(p.paid)!, expectedSoFar: big(p.expectedSoFar)!, arrears: big(p.arrears)!, outstanding: big(p.outstanding) } };
  }
  app.post("/api/agreements", async (req: any) => {
    const { signer, body } = await auth("create-agreement", req);
    const kind = ["hire-purchase", "rent-to-own", "rental"].includes(body.kind) ? body.kind : null; if (!kind) throw new HttpError(400, "kind must be hire-purchase, rent-to-own or rental");
    const every = body.every === "week" ? "week" : body.every === "day" ? "day" : null; if (!every) throw new HttpError(400, "every must be day or week");
    const instalment = BigInt(body.instalment ?? 0); if (instalment <= 0n) throw new HttpError(400, "instalment must be more than 0");
    const total = kind === "rental" ? null : BigInt(body.total ?? 0); if (total !== null && total < instalment) throw new HttpError(400, "total must be at least one instalment");
    const operator = lc(addr(body.operator, "operator")); if (operator === signer) throw new HttpError(400, "the operator must be someone else");
    const token = lc(body.token === "USDT" ? TOKENS.USDT : TOKENS.cNGN);
    const maintenance = ["owner", "operator", "shared"].includes(body.maintenance) ? body.maintenance : "owner";
    const now = Math.floor(Date.now() / 1000); const id = randomBytes(6).toString("base64url"); const plId = randomBytes(6).toString("base64url");
    const asset = String(body.asset ?? "Asset").slice(0, 60); const grace = Math.max(0, Math.min(30, Number(body.grace ?? 2) | 0));
    db.prepare("INSERT INTO paylinks (id, owner, label, token, expected_amount, every, next_due, created_at) VALUES (?,?,?,?,?,?,?,?)").run(plId, signer, `${asset} ${kind}`, token, instalment.toString(), every, nextDue(now, every), now);
    const row = { id, kind, asset, owner: signer, operator, token, total: total?.toString() ?? null, instalment: instalment.toString(), every, start: now, grace, maintenance };
    const th = keccak256(toHex(terms(row)));
    db.prepare("INSERT INTO agreements (id, owner, operator, paylink_id, kind, asset, token, total, instalment, every, start, grace, maintenance, terms_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, signer, operator, plId, kind, asset, token, row.total, row.instalment, every, now, grace, maintenance, th, now);
    await alert(db, signer, "AgreementCreated", id, `${asset}: ${kind} created. Waiting for the operator to confirm the terms.`);
    return { id, paylinkId: plId };
  });
  app.get("/api/agreements/:id", async (req: any) => agreementView(req.params.id));
  app.post("/api/agreements/:id/confirm", async (req: any) => {
    const { signer, body } = await auth("confirm-agreement", req);
    const a = agreementRow(req.params.id);
    if (signer !== a.operator) throw new HttpError(403, "only the operator named in the agreement can confirm it");
    if (body.termsHash !== a.terms_hash || keccak256(toHex(terms(a))) !== a.terms_hash) throw new HttpError(409, "the terms you saw are not the current terms; reload and read them again");
    if (a.confirmed_at) return agreementView(a.id);
    db.prepare("UPDATE agreements SET operator_sig = ?, confirmed_at = ? WHERE id = ?").run(req.body.signature, Math.floor(Date.now() / 1000), a.id);
    await alert(db, a.owner, "AgreementConfirmed", a.id, `${a.asset}: the operator confirmed the ${a.kind} terms.`);
    return agreementView(a.id);
  });
  app.post("/api/agreements/:id/break", async (req: any) => {
    const { signer, body } = await auth("agreement-break", req);
    const a = agreementRow(req.params.id); if (signer !== a.owner) throw new HttpError(403, "only the owner can approve a break");
    const n = Number(body.periods) | 0; if (n < 1 || n > 60) throw new HttpError(400, "periods must be 1 to 60");
    db.prepare("UPDATE agreements SET breaks = breaks + ? WHERE id = ?").run(n, a.id);
    db.prepare("UPDATE paylinks SET next_due = next_due + ? WHERE id = ?").run(n * PERIOD[a.every], a.paylink_id);
    await alert(db, a.owner, "AgreementBreak", a.id, `${a.asset}: approved break of ${n} ${a.every}(s). Those instalments are not counted as due.`);
    return agreementView(a.id);
  });

  // ---- Textile proxy (D26): forwards a browser-signed keyless RFQ request; no secrets here ----
  app.post("/api/textile/quote", async (req: any) => {
    const b = req.body ?? {};
    const pair = `${lc(b.sellToken ?? "")}>${lc(b.buyToken ?? "")}`;
    if (b.chainId !== 42220 || ![`${lc(TOKENS.USDT)}>${lc(TOKENS.cNGN)}`, `${lc(TOKENS.cNGN)}>${lc(TOKENS.USDT)}`].includes(pair)) throw new HttpError(400, "only USDT and cNGN on Celo");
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
  // ---- Automatic conversion status (D54) and the leftover sweep ----
  app.get("/api/owner/:wallet/conversion", async (req: any) => {
    const w = addr(req.params.wallet, "wallet");
    const al = async (t: Address) => BigInt(await (pc as any).readContract({ address: t, abi: erc20Abi, functionName: "allowance", args: [w, CELO_REACTOR] })).toString();
    let usdtAllowance = "0", cngnAllowance = "0";
    try { [usdtAllowance, cngnAllowance] = [await al(TOKENS.USDT), await al(TOKENS.cNGN)]; } catch { /* shown as 0 */ }
    return { serverReady: converter.enabled, sessionAllows: sessionAllowsConversion(db, w), usdtAllowance, cngnAllowance, reactor: CELO_REACTOR };
  });
  /** Sell left-over cNGN (above reserves, unreleased stages and payments waiting) back to USD₮. Run from start.ts. */
  async function sweepAll(now = Math.floor(Date.now() / 1000)) {
    const out: { wallet: string; result: unknown }[] = [];
    for (const s of db.prepare("SELECT wallet FROM sessions WHERE revoked = 0 AND expiry > ?").all(now + 300) as any[]) {
      const w = s.wallet as string; const t = lc(TOKENS.cNGN);
      const waiting = (db.prepare("SELECT r.amount FROM requests r JOIN mandates m ON m.id = r.mandate_id WHERE m.wallet = ? AND r.state IN ('PendingApproval','Approved')").all(w) as any[])
        .reduce((a, x) => a + BigInt(x.amount), 0n);
      const keep = reservedFor(reservesOf(w, t), unreleasedStages(w, t), null) + waiting;
      const result = await converter.serial(w, () => converter.sweep(w, w as Address, keep, now)).catch((e) => ({ ok: false, reason: (e as Error).message }));
      if (result && (result as any).ok === false) db.prepare("INSERT INTO events (at, owner, kind, ref, detail, tx_hash) VALUES (?, ?, 'ConvertFailed', ?, ?, NULL)").run(now, w, w, String((result as any).reason).slice(0, 300));
      out.push({ wallet: w, result });
    }
    return out;
  }

  return { app, db, engine, agent, releaseStage, settle, approve, setHold, converter, sweepAll };
}

/** Periodic checks: missed expected payments, keys expiring within 48 h. */
export async function tick(db: Db, now = Math.floor(Date.now() / 1000)) {
  // Credit sales past their due date and not fully repaid: alert the owner once.
  for (const c of db.prepare("SELECT * FROM credits WHERE state = 'Approved' AND due < ? AND overdue_alerted = 0").all(now) as any[]) {
    const repaid = (db.prepare("SELECT amount FROM receipts WHERE paylink_id = ?").all(c.paylink_id) as any[]).reduce((s, r) => s + BigInt(r.amount), 0n);
    db.prepare("UPDATE credits SET overdue_alerted = 1 WHERE id = ?").run(c.id);
    if (repaid < BigInt(c.amount)) await alert(db, c.owner, "CreditOverdue", c.id, `Credit overdue: ${c.customer} still owes ${fmt(BigInt(c.amount) - repaid)} ${sym(c.token)}.`);
  }
  // Daily report to each Telegram-linked owner, once per UTC day, for the previous day, only if there was activity.
  const today = periodStart("day", now);
  for (const u of db.prepare("SELECT wallet FROM users WHERE telegram_chat_id IS NOT NULL").all() as any[]) {
    if (db.prepare("SELECT 1 FROM reports_sent WHERE wallet = ? AND day = ?").get(u.wallet, today)) continue;
    db.prepare("INSERT INTO reports_sent (wallet, day) VALUES (?, ?)").run(u.wallet, today);
    const r = summarise(ledgerEntries(db, u.wallet), today - 86400, today);
    if (r.entries.length) await alert(db, u.wallet, "DailyReport", String(today), reportText(r, "Yesterday", sym));
  }
  for (const l of db.prepare("SELECT * FROM paylinks WHERE next_due IS NOT NULL AND next_due < ? AND (missed_alerted_for IS NULL OR missed_alerted_for != next_due)").all(now) as any[]) {
    db.prepare("UPDATE paylinks SET missed_alerted_for = ? WHERE id = ?").run(l.next_due, l.id);
    await alert(db, l.owner, "MissedPayment", l.id, `Expected payment missed: "${l.label}"${l.expected_amount ? ` (${fmt(l.expected_amount)} ${sym(l.token)})` : ""} was due ${new Date(l.next_due * 1000).toUTCString()}. tendr cannot see cash or transfers made outside tendr.`);
  }
  await sendDueReminders(db, now, (owner, ref, text) => alert(db, owner, "Reminder", ref, text));
  for (const s of db.prepare("SELECT * FROM sessions WHERE revoked = 0 AND warned = 0 AND expiry < ?").all(now + 48 * 3600) as any[]) {
    db.prepare("UPDATE sessions SET warned = 1 WHERE wallet = ?").run(s.wallet);
    await alert(db, s.wallet, "KeyExpiring", s.wallet, `Agent key expires ${new Date(s.expiry * 1000).toUTCString()}. Grant a new one in the dashboard to keep payments running.`);
  }
}
