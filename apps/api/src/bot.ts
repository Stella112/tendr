// C6 Telegram bot. Command logic is a pure function (testable without a token);
// grammY only transports messages. A chat linked with an owner-signed one-time code acts as that owner for /hold and /approve.
import { Bot, webhookCallback } from "grammy";
import type { FastifyInstance } from "fastify";
import type { Db } from "./db";
import { setSender } from "./notify";
import { ledgerEntries, periodStart, reportText, summarise } from "./ledger";
import { TOKENS } from "@tendr/chain";

export type OwnerActions = {
  approve: (owner: string, prefix: string) => Promise<any>;
  setHold: (owner: string, projectId: string, held: boolean) => Promise<any>;
};

const HELP = "tendr commands:\n/status: your projects, mandates and waiting approvals\n/report [day|week|month]: money in and out through tendr\n/hold <project>: stop releases on a project\n/resume <project>: allow releases again\n/approve <request>: approve a payment waiting for you\n/help: this message\nGet a link code from the tendr dashboard, then send /start <code>.";
const amt = (v: string) => { const n = BigInt(v); return `${n / 1_000_000n}.${(n % 1_000_000n).toString().padStart(6, "0")}`.replace(/\.?0+$/, ""); };

export async function handleCommand(db: Db, act: OwnerActions, chatId: string, text: string, now = Math.floor(Date.now() / 1000)): Promise<string> {
  const [cmd0, arg = ""] = text.trim().split(/\s+/, 2);
  const cmd = cmd0.split("@")[0].toLowerCase();
  if (cmd === "/start") {
    if (!arg) return `Welcome to tendr. ${HELP}`;
    const u = db.prepare("SELECT wallet, link_code_expires FROM users WHERE link_code = ?").get(arg.toLowerCase()) as any;
    if (!u || u.link_code_expires < now) return "That code is wrong or expired. Get a new one from the tendr dashboard.";
    db.prepare("UPDATE users SET telegram_chat_id = NULL WHERE telegram_chat_id = ?").run(chatId);
    db.prepare("UPDATE users SET telegram_chat_id = ?, link_code = NULL, link_code_expires = NULL WHERE wallet = ?").run(chatId, u.wallet);
    return `Linked to wallet ${u.wallet.slice(0, 6)}…${u.wallet.slice(-4)}. You will get every alert here. /help for commands.`;
  }
  if (cmd === "/help") return HELP;
  const owner = (db.prepare("SELECT wallet FROM users WHERE telegram_chat_id = ?").get(chatId) as any)?.wallet as string | undefined;
  if (!owner) return "This chat is not linked yet. Get a code from the tendr dashboard and send /start <code>.";
  try {
    if (cmd === "/status") {
      const lines: string[] = [];
      for (const p of db.prepare("SELECT id, name, held FROM projects WHERE owner = ?").all(owner) as any[]) {
        const st = db.prepare("SELECT idx, amount, state FROM stages WHERE project_id = ? ORDER BY idx").all(p.id) as any[];
        lines.push(`Project ${p.name} (${p.id})${p.held ? " ON HOLD" : ""}: ` + st.map((s) => `stage ${s.idx + 1} ${amt(s.amount)} cNGN ${s.state}`).join("; "));
      }
      for (const m of db.prepare("SELECT label, mode, per_payment_cap, period_cap, period FROM mandates WHERE owner = ?").all(owner) as any[])
        lines.push(`${m.label} (${m.mode}): up to ${amt(m.per_payment_cap)} per payment, ${amt(m.period_cap)} per ${m.period}`);
      for (const r of db.prepare("SELECT r.request_id, r.amount FROM requests r JOIN mandates m ON m.id = r.mandate_id WHERE m.owner = ? AND r.state = 'PendingApproval'").all(owner) as any[])
        lines.push(`Waiting for you: ${amt(r.amount)} cNGN, /approve ${r.request_id.slice(0, 10)}`);
      for (const g of db.prepare("SELECT a.asset, a.kind, a.total, a.confirmed_at, (SELECT COALESCE(SUM(CAST(amount AS INTEGER)), 0) FROM receipts r WHERE r.paylink_id = a.paylink_id) AS paid FROM agreements a WHERE a.owner = ?").all(owner) as any[])
        lines.push(`${g.asset} (${g.kind}): ${amt(String(g.paid))} paid${g.total ? ` of ${amt(g.total)}` : ""}${g.confirmed_at ? "" : ", waiting for the operator to confirm"}`);
      const s = db.prepare("SELECT expiry, revoked FROM sessions WHERE wallet = ?").get(owner) as any;
      lines.push(s ? (s.revoked ? "Agent key: revoked." : `Agent key: active until ${new Date(s.expiry * 1000).toUTCString()}.`) : "Agent key: not granted.");
      return lines.join("\n");
    }
    if (cmd === "/report") {
      const period = arg === "day" || arg === "month" ? arg : "week";
      const now = Math.floor(Date.now() / 1000);
      const sym = (t: string) => t === TOKENS.cNGN.toLowerCase() ? "cNGN" : t === TOKENS.USDT.toLowerCase() ? "USDT" : "tokens";
      return reportText(summarise(ledgerEntries(db, owner), periodStart(period, now), now + 1), period === "day" ? "Today" : `This ${period}`, sym);
    }
    if (cmd === "/hold" || cmd === "/resume") {
      if (!arg) return `Send ${cmd} <project id>. /status lists them.`;
      await act.setHold(owner, arg, cmd === "/hold");
      return cmd === "/hold" ? `Releases on ${arg} are on hold.` : `Releases on ${arg} resumed.`;
    }
    if (cmd === "/approve") {
      if (!arg) return "Send /approve <request id>. /status lists them.";
      const r = await act.approve(owner, arg);
      return r.state === "Paid" ? "Approved and paid." : `Approved. State: ${r.state}${r.reason ? ` (${r.reason})` : ""}.`;
    }
  } catch (e) { return `Could not do that: ${(e as Error).message}`; }
  return HELP;
}

/** Wire the bot if TELEGRAM_BOT_TOKEN is set. Webhook in production (secret checked by grammY), long polling otherwise. */
export function startBot(app: FastifyInstance, db: Db, act: OwnerActions, token: string | undefined, opts: { webhookSecret?: string; webhook: boolean }) {
  if (!token) return null;
  const bot = new Bot(token);
  bot.on("message:text", async (ctx) => { await ctx.reply(await handleCommand(db, act, String(ctx.chat.id), ctx.message.text)); });
  bot.catch((e) => console.error("bot error:", e.message));
  setSender(async (chatId, text) => { await bot.api.sendMessage(chatId, text, { link_preview_options: { is_disabled: true } }); });
  if (opts.webhook) {
    if (!opts.webhookSecret) throw new Error("TELEGRAM_WEBHOOK_SECRET is required in webhook mode");
    app.post("/api/telegram/webhook", webhookCallback(bot, "fastify", { secretToken: opts.webhookSecret }));
  } else void bot.start();
  return bot;
}
