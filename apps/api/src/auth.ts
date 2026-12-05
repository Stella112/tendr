// Every write is a personal_sign over "tendr:<action>:<json>:<unix seconds>" from the acting wallet.
// Altana wallets are EIP-7702 EOAs, so the admin key's EOA signature recovers to the wallet address.
import { verifyMessage, type Address, type Hex } from "viem";
import type { Db } from "./db";
import { verifyPasskey, type KeyReader, type PasskeyProof } from "./passkey";

export type PasskeyAuth = { keys: KeyReader; rpId: string; origin: string[] };

export function authMessage(action: string, body: unknown, ts: number) {
  return `tendr:${action}:${JSON.stringify(body)}:${ts}`;
}

export async function checkAuth(db: Db, p: { action: string; body: unknown; ts: number; signer: Address; signature: Hex; passkey?: PasskeyProof }, now = Math.floor(Date.now() / 1000), pk?: PasskeyAuth) {
  if (!Number.isInteger(p.ts) || Math.abs(now - p.ts) > 600) throw new HttpError(401, "signature too old or from the future; check the phone clock");
  const message = authMessage(p.action, p.body, p.ts);
  let nonce: string;
  if (p.passkey) {
    // Passkey owner (Altana passkey wallet): only for owners, so only where the server was given a key reader.
    if (!pk) throw new HttpError(401, "passkey signatures are not accepted here");
    const ok = await verifyPasskey({ wallet: p.signer, message, proof: p.passkey, rpId: pk.rpId, origin: pk.origin }, pk.keys).catch(() => false);
    if (!ok) throw new HttpError(401, "passkey signature does not match this wallet");
    nonce = `pk:${p.passkey.r}:${p.passkey.s}`.toLowerCase();
  } else {
    const ok = await verifyMessage({ address: p.signer, message, signature: p.signature }).catch(() => false);
    if (!ok) throw new HttpError(401, "signature does not match this wallet");
    nonce = p.signature;
  }
  const seen = db.prepare("SELECT 1 FROM nonces WHERE sig = ?").get(nonce);
  if (seen) throw new HttpError(409, "this signed request was already used");
  db.prepare("INSERT INTO nonces (sig, at) VALUES (?, ?)").run(nonce, now);
}

export class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }
