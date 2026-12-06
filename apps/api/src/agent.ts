// The agent: holds only session keys (one per owner wallet, derived from AGENT_MASTER_KEY + wallet + generation).
// It signs only calls the engine approved, and only C1.pay / C1.releaseStage (session permissions).
import { keccak256, concat, toHex, encodeFunctionData, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { NATIVE_TOKEN, signerFromPrivateKey } from "@altananetwork/sdk";
import { TOKENS } from "@tendr/chain";
import { altanaClient, restoreSession, run, type ExecOutcome } from "@tendr/altana";
import type { Db } from "./db";

export const C1_ABI = [
  { type: "function", name: "pay", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "payee", type: "address" }, { name: "amount", type: "uint256" }, { name: "requestId", type: "bytes32" }], outputs: [] },
  { type: "function", name: "releaseStage", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "stageIndex", type: "uint256" }, { name: "verifierSig", type: "bytes" }], outputs: [] },
  { type: "function", name: "mandates", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [
    { name: "wallet", type: "address" }, { name: "token", type: "address" }, { name: "perPaymentCap", type: "uint128" }, { name: "periodCap", type: "uint128" },
    { name: "periodLength", type: "uint64" }, { name: "expiry", type: "uint64" }, { name: "periodStart", type: "uint64" }, { name: "spentInPeriod", type: "uint128" },
    { name: "paused", type: "bool" }, { name: "revoked", type: "bool" }] },
  { type: "function", name: "isPayee", stateMutability: "view", inputs: [{ type: "uint256" }, { type: "address" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "projects", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [
    { name: "wallet", type: "address" }, { name: "token", type: "address" }, { name: "contractor", type: "address" }, { name: "verifier", type: "address" },
    { name: "expiry", type: "uint64" }, { name: "nextStage", type: "uint32" }, { name: "held", type: "bool" }, { name: "revoked", type: "bool" }] },
  { type: "function", name: "stageAmounts", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "uint256[]" }] },
] as const;

export class Agent {
  readonly client;
  constructor(private master: Hex, appCode: string, readonly c1: Address, private db: Db) { this.client = altanaClient(appCode); }

  generation(wallet: string) {
    const r = this.db.prepare("SELECT key_address FROM sessions WHERE wallet = ?").get(wallet.toLowerCase()) as any;
    const g = this.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'KeyRevoked' AND ref = ?").get(wallet.toLowerCase()) as any;
    return { current: r?.key_address as string | undefined, gen: Number(g?.n ?? 0) };
  }
  keyFor(wallet: string, gen: number): Hex { return keccak256(concat([this.master, toHex(`tendr-session:${wallet.toLowerCase()}:${gen}`)])); }
  /** Address the owner's browser grants the session to. */
  sessionAddress(wallet: string) { return privateKeyToAccount(this.keyFor(wallet, this.generation(wallet).gen)).address; }
  /** Uncompressed secp256k1 public key, as the Altana Signer reports it. */
  sessionPublicKey(wallet: string) { return signerFromPrivateKey(this.keyFor(wallet, this.generation(wallet).gen)).publicKey; }

  session(wallet: string) {
    const r = this.db.prepare("SELECT * FROM sessions WHERE wallet = ?").get(wallet.toLowerCase()) as any;
    if (!r || r.revoked) throw new Error("no active agent key for this wallet");
    const gen = this.generation(wallet).gen;
    return restoreSession(JSON.parse(r.serialized), this.keyFor(wallet, gen));
  }

  /**
   * Runs calls under the session, paying the relay fee in USD₮ when the session has a USD₮ fee allowance (about 40x
   * cheaper than CELO on 6 Dec, V25), else in CELO. Falls back to CELO only when the USD₮ attempt was refused before
   * sending (not enough USD₮ / fee allowance), so a call is never sent twice.
   */
  private async exec(wallet: string, calls: { to: Address; data: Hex }[]): Promise<ExecOutcome> {
    const s = this.session(wallet);
    const r = this.db.prepare("SELECT serialized FROM sessions WHERE wallet = ?").get(wallet.toLowerCase()) as any;
    const spend = (JSON.parse(r?.serialized ?? "{}")?.permissions?.spend ?? []) as { token?: string }[];
    if (spend.some((x) => x.token?.toLowerCase() === TOKENS.USDT.toLowerCase())) {
      const u = await run(this.client, { session: s }, calls, TOKENS.USDT);
      if (u.ok || u.txHash || !/asset deficits|insufficient|spend_limit_exceeded|fee/i.test(`${u.code} ${u.message}`)) return u;
    }
    return run(this.client, { session: s }, calls, NATIVE_TOKEN);
  }

  async pay(wallet: string, c1Id: bigint, payee: Address, amount: bigint, requestId: Hex): Promise<ExecOutcome> {
    return this.exec(wallet, [{ to: this.c1, data: encodeFunctionData({ abi: C1_ABI, functionName: "pay", args: [c1Id, payee, amount, requestId] }) }]);
  }
  /** A Textile swap (reactor call) for automatic conversion (convert.ts); the session must allow the reactor. */
  async swap(wallet: string, tx: { to: Address; data: Hex }): Promise<ExecOutcome> {
    return this.exec(wallet, [tx]);
  }
  async release(wallet: string, c1Id: bigint, idx: number, sig: Hex): Promise<ExecOutcome> {
    return this.exec(wallet, [{ to: this.c1, data: encodeFunctionData({ abi: C1_ABI, functionName: "releaseStage", args: [c1Id, BigInt(idx), sig] }) }]);
  }
}
