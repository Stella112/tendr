// C8 data model on node:sqlite (D23). Only a Telegram chat id and wallet addresses are personal data.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export function openDb(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (wallet TEXT PRIMARY KEY, telegram_chat_id TEXT, link_code TEXT, link_code_expires INTEGER);
    CREATE TABLE IF NOT EXISTS mandates (id TEXT PRIMARY KEY, owner TEXT NOT NULL, wallet TEXT NOT NULL, operator TEXT NOT NULL, mode TEXT NOT NULL,
      token TEXT NOT NULL, c1_id TEXT NOT NULL, per_payment_cap TEXT NOT NULL, period_cap TEXT NOT NULL, period TEXT NOT NULL,
      approval_threshold TEXT NOT NULL, expiry INTEGER NOT NULL, label TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS payees (mandate_id TEXT NOT NULL, address TEXT NOT NULL, label TEXT NOT NULL, PRIMARY KEY (mandate_id, address));
    CREATE TABLE IF NOT EXISTS requests (request_id TEXT PRIMARY KEY, mandate_id TEXT NOT NULL, payee TEXT NOT NULL, amount TEXT NOT NULL,
      requested_by TEXT NOT NULL, state TEXT NOT NULL, reason TEXT, tx_hash TEXT, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, owner TEXT NOT NULL, wallet TEXT NOT NULL, c1_id TEXT NOT NULL, name TEXT NOT NULL,
      contractor TEXT NOT NULL, verifier TEXT NOT NULL, token TEXT NOT NULL, expiry INTEGER NOT NULL, held INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS stages (project_id TEXT NOT NULL, idx INTEGER NOT NULL, amount TEXT NOT NULL, state TEXT NOT NULL, signature TEXT, tx_hash TEXT,
      PRIMARY KEY (project_id, idx));
    CREATE TABLE IF NOT EXISTS paylinks (id TEXT PRIMARY KEY, owner TEXT NOT NULL, label TEXT NOT NULL, token TEXT NOT NULL, expected_amount TEXT,
      every TEXT, next_due INTEGER, created_at INTEGER NOT NULL, missed_alerted_for INTEGER);
    CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, paylink_id TEXT NOT NULL, tx_hash TEXT NOT NULL UNIQUE, payer TEXT NOT NULL, amount TEXT NOT NULL,
      token TEXT NOT NULL, block_time INTEGER NOT NULL, tag TEXT);
    CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, owner TEXT, kind TEXT NOT NULL, ref TEXT NOT NULL, detail TEXT NOT NULL, tx_hash TEXT);
    CREATE TABLE IF NOT EXISTS sessions (wallet TEXT PRIMARY KEY, key_address TEXT NOT NULL, serialized TEXT NOT NULL, expiry INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, warned INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS agreements (id TEXT PRIMARY KEY, owner TEXT NOT NULL, operator TEXT NOT NULL, paylink_id TEXT NOT NULL, kind TEXT NOT NULL, asset TEXT NOT NULL,
      token TEXT NOT NULL, total TEXT, instalment TEXT NOT NULL, every TEXT NOT NULL, start INTEGER NOT NULL, grace INTEGER NOT NULL, breaks INTEGER NOT NULL DEFAULT 0,
      maintenance TEXT NOT NULL, terms_hash TEXT NOT NULL, operator_sig TEXT, confirmed_at INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS reports_sent (wallet TEXT NOT NULL, day INTEGER NOT NULL, PRIMARY KEY (wallet, day));
    CREATE TABLE IF NOT EXISTS credit_policies (owner TEXT NOT NULL, staff TEXT NOT NULL, total_cap TEXT NOT NULL, per_customer_cap TEXT NOT NULL, PRIMARY KEY (owner, staff));
    CREATE TABLE IF NOT EXISTS credits (id TEXT PRIMARY KEY, owner TEXT NOT NULL, staff TEXT NOT NULL, customer TEXT NOT NULL, amount TEXT NOT NULL, token TEXT NOT NULL,
      paylink_id TEXT NOT NULL, due INTEGER NOT NULL, state TEXT NOT NULL, reason TEXT, overdue_alerted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS refunds (id TEXT PRIMARY KEY, owner TEXT NOT NULL, receipt_id TEXT NOT NULL, payer TEXT NOT NULL, amount TEXT NOT NULL, token TEXT NOT NULL,
      reason TEXT NOT NULL, requested_by TEXT NOT NULL, state TEXT NOT NULL, tx_hash TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS reserves (owner TEXT NOT NULL, token TEXT NOT NULL, name TEXT NOT NULL, amount TEXT NOT NULL, mandate_id TEXT, PRIMARY KEY (owner, token, name));
    CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL, restock_at INTEGER NOT NULL, sell_price TEXT, warned INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS stock_moves (id INTEGER PRIMARY KEY AUTOINCREMENT, item_id TEXT NOT NULL, owner TEXT NOT NULL, kind TEXT NOT NULL, qty INTEGER NOT NULL,
      unit_cost TEXT, supplier TEXT, price TEXT, by TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS nonces (sig TEXT PRIMARY KEY, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS reminders (id TEXT PRIMARY KEY, owner TEXT NOT NULL, text TEXT NOT NULL, amount TEXT, due INTEGER NOT NULL, every TEXT,
      created_at INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, source TEXT NOT NULL);
  `);
  // Columns added after launch: add them to an existing database, ignore if already there.
  for (const sql of ["ALTER TABLE requests ADD COLUMN invoice_number TEXT", "ALTER TABLE requests ADD COLUMN invoice_amount TEXT", "ALTER TABLE mandates ADD COLUMN require_invoice INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE items ADD COLUMN order_mandate TEXT", "ALTER TABLE items ADD COLUMN order_payee TEXT", "ALTER TABLE items ADD COLUMN order_qty INTEGER", "ALTER TABLE items ADD COLUMN order_unit_cost TEXT"])
    try { db.exec(sql); } catch { /* already added */ }
  return db;
}
export type Db = ReturnType<typeof openDb>;
