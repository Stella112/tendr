// Altana wrapper. Only calls proven in Phase 0 (docs/VERIFIED.md V5-V7) plus quote helpers from the SDK typings.
import {
  createClient, CELO, NATIVE_TOKEN, signerFromPrivateKey, serializeSession, deserializeSession, isAltanaError,
  type Session, type Wallet,
} from "@altananetwork/sdk";
import { encodeFunctionData, type Address, type Hex } from "viem";

export const PAY_SIGNATURE = "pay(uint256,address,uint256,bytes32)";

export function altanaClient(appCode: string) {
  return createClient({ chains: [CELO], appCode, agentIdentity: false });
}
export type AltanaClient = ReturnType<typeof altanaClient>;

/** Session permissions for a tendr agent: only C1.pay on one C1 deployment. Caps live in C1 (D16). */
export function agentPermissions(c1: Address) {
  return { calls: [{ to: c1, signature: PAY_SIGNATURE }], spend: [] as never[] };
}

export async function grantAgentSession(client: AltanaClient, p: { ownerKey: Hex; sessionKey: Hex; c1: Address; expiry: number }) {
  const admin = signerFromPrivateKey(p.ownerKey);
  const wallet = await client.createWallet({ signer: admin });
  const res = await client.grantSession({
    wallet, signer: admin, sessionSigner: signerFromPrivateKey(p.sessionKey), expiry: p.expiry,
    feeToken: NATIVE_TOKEN, feeSpendLimit: 5n * 10n ** 18n, register: false, permissions: agentPermissions(p.c1),
  });
  return { wallet, session: res, serialized: serializeSession(res), status: res.status, legs: res.legs };
}

export function restoreSession(serialized: unknown, sessionKey: Hex): Session {
  return deserializeSession(serialized as never, signerFromPrivateKey(sessionKey));
}

export function payCall(c1: Address, mandateId: bigint, payee: Address, amount: bigint, requestId: Hex) {
  const abi = [{ type: "function", name: "pay", stateMutability: "nonpayable", inputs: [
    { name: "id", type: "uint256" }, { name: "payee", type: "address" }, { name: "amount", type: "uint256" }, { name: "requestId", type: "bytes32" },
  ], outputs: [] }] as const;
  return { to: c1, data: encodeFunctionData({ abi, functionName: "pay", args: [mandateId, payee, amount, requestId] }) };
}

export type ExecOutcome =
  | { ok: true; txHash: Hex; statusCode?: number }
  | { ok: false; code: string; message: string; txHash?: Hex; statusCode?: number };

/** Runs calls under a session or as admin; never throws, so every rejection can be logged. */
export async function run(client: AltanaClient, args: { session: Session } | { wallet: Wallet; ownerKey: Hex }, calls: { to: Address; data: Hex; value?: bigint }[], feeToken: Address = NATIVE_TOKEN): Promise<ExecOutcome> {
  try {
    const r = "session" in args
      ? await client.execute({ session: args.session, calls, feeToken })
      : await client.execute({ wallet: args.wallet, signer: signerFromPrivateKey(args.ownerKey), calls, feeToken });
    if (r.status === "CONFIRMED" && r.transactionHash) return { ok: true, txHash: r.transactionHash, statusCode: r.statusCode };
    return { ok: false, code: `relay_${r.status}`, message: `relay status ${r.status}`, txHash: r.transactionHash, statusCode: r.statusCode };
  } catch (e) {
    return { ok: false, code: isAltanaError(e) ? String((e as { code: string }).code) : "error", message: String((e as Error).message).slice(0, 500) };
  }
}

export async function revokeAgentSession(client: AltanaClient, p: { ownerKey: Hex; session: Session }) {
  const admin = signerFromPrivateKey(p.ownerKey);
  const wallet = await client.createWallet({ signer: admin });
  return client.revokeSession({ wallet, signer: admin, session: p.session, feeToken: NATIVE_TOKEN });
}
