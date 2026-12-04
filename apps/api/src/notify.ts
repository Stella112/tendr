// Alerts: plain deterministic templates (no LLM). Telegram when linked; always written to events.
import type { Db } from "./db";

export type Sender = (chatId: string, text: string) => Promise<void>;
let sender: Sender | null = null;
export function setSender(s: Sender | null) { sender = s; }

export const celoscan = (tx: string) => `https://celoscan.io/tx/${tx}`;

export async function alert(db: Db, owner: string, kind: string, ref: string, text: string, txHash?: string) {
  db.prepare("INSERT INTO events (at, owner, kind, ref, detail, tx_hash) VALUES (?, ?, ?, ?, ?, ?)")
    .run(Math.floor(Date.now() / 1000), owner.toLowerCase(), kind, ref, text, txHash ?? null);
  const u = db.prepare("SELECT telegram_chat_id FROM users WHERE wallet = ?").get(owner.toLowerCase()) as { telegram_chat_id?: string } | undefined;
  if (!sender || !u?.telegram_chat_id) return;
  const body = txHash ? `${text}\n${celoscan(txHash)}` : text;
  for (let i = 0; i < 4; i++) {
    try { await sender(u.telegram_chat_id, body); return; }
    catch { await new Promise((r) => setTimeout(r, 500 * 2 ** i)); }
  }
}
