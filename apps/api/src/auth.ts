// Every write is a personal_sign over "tendr:<action>:<json>:<unix seconds>" from the acting wallet.
// Altana wallets are EIP-7702 EOAs, so the admin key's EOA signature recovers to the wallet address.
import { verifyMessage, type Address, type Hex } from "viem";
import type { Db } from "./db";

export function authMessage(action: string, body: unknown, ts: number) {
  return `tendr:${action}:${JSON.stringify(body)}:${ts}`;
}

export async function checkAuth(db: Db, p: { action: string; body: unknown; ts: number; signer: Address; signature: Hex }, now = Math.floor(Date.now() / 1000)) {
  if (!Number.isInteger(p.ts) || Math.abs(now - p.ts) > 600) throw new HttpError(401, "signature too old or from the future; check the phone clock");
  const ok = await verifyMessage({ address: p.signer, message: authMessage(p.action, p.body, p.ts), signature: p.signature }).catch(() => false);
  if (!ok) throw new HttpError(401, "signature does not match this wallet");
  const seen = db.prepare("SELECT 1 FROM nonces WHERE sig = ?").get(p.signature);
  if (seen) throw new HttpError(409, "this signed request was already used");
  db.prepare("INSERT INTO nonces (sig, at) VALUES (?, ?)").run(p.signature, now);
}

export class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }
