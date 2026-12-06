// Owner actions through the Altana SDK, signed in this browser with the owner's admin key (never sent anywhere).
import { createClient, CELO, NATIVE_TOKEN, signerFromPrivateKey, signerFromPasskey, serializeSession } from "@altananetwork/sdk";
import { encodeFunctionData, erc20Abi, decodeEventLog, type Address, type Hex } from "viem";
import { randomBytesHex } from "./rand";
import { api, balanceOf, config, ownerKey, ownerAccount, ownerPasskey, ownerSigned, pc, setOwnerPasskey, type PasskeyOwner } from "./lib";

export const C1_ABI = [
  { type: "function", name: "createProject", stateMutability: "nonpayable", inputs: [{ name: "token", type: "address" }, { name: "contractor", type: "address" }, { name: "verifier", type: "address" }, { name: "amounts", type: "uint256[]" }, { name: "expiry", type: "uint64" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "createMandate", stateMutability: "nonpayable", inputs: [{ name: "token", type: "address" }, { name: "perPaymentCap", type: "uint128" }, { name: "periodCap", type: "uint128" }, { name: "periodLength", type: "uint64" }, { name: "expiry", type: "uint64" }, { name: "payees", type: "address[]" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "addPayee", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "payee", type: "address" }], outputs: [] },
  { type: "function", name: "revokeProject", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }], outputs: [] },
  { type: "event", name: "ProjectCreated", inputs: [{ name: "id", type: "uint256", indexed: true }, { name: "wallet", type: "address", indexed: true }, { name: "token", type: "address", indexed: false }, { name: "contractor", type: "address", indexed: false }, { name: "verifier", type: "address", indexed: false }, { name: "amounts", type: "uint256[]", indexed: false }, { name: "expiry", type: "uint64", indexed: false }] },
  { type: "event", name: "MandateCreated", inputs: [{ name: "id", type: "uint256", indexed: true }, { name: "wallet", type: "address", indexed: true }, { name: "token", type: "address", indexed: false }, { name: "perPaymentCap", type: "uint128", indexed: false }, { name: "periodCap", type: "uint128", indexed: false }, { name: "periodLength", type: "uint64", indexed: false }, { name: "expiry", type: "uint64", indexed: false }] },
] as const;

const newClient = (code: string) => createClient({ chains: [CELO], appCode: code, agentIdentity: false });
async function ctx() {
  const c = await config(); const client = newClient(c.code);
  const p = ownerPasskey();
  if (p) return { client, signer: signerFromPasskey(p.credential), wallet: { address: p.address }, c };
  const k = ownerKey(); if (!k) throw new Error("set up your owner wallet first");
  const signer = signerFromPrivateKey(k);
  const wallet = await client.createWallet({ signer });
  return { client, signer, wallet, c };
}

/** New owner wallet whose only admin is a passkey on this phone (Face ID, fingerprint or PIN). No key to write down. */
export async function createPasskeyOwner() {
  const c = await config();
  const w = await newClient(c.code).createPasskeyWallet({ name: "tendr", rpId: location.hostname });
  if (w.signer.credential.kind !== "webauthn") throw new Error("unexpected passkey type");
  const p: PasskeyOwner = { address: w.address, credential: { kind: "webauthn", id: w.signer.credential.id, publicKey: w.signer.credential.publicKey, rpId: location.hostname } };
  setOwnerPasskey(p); return p;
}
/** Sign back in on a new phone or browser: the phone shows its saved tendr passkeys, the wallet is read from the chain. */
export async function recoverPasskeyOwner() {
  const c = await config();
  const w = await newClient(c.code).recoverFromPasskey({ rpId: location.hostname });
  if (w.signer.credential.kind !== "webauthn") throw new Error("unexpected passkey type");
  const p: PasskeyOwner = { address: w.address, credential: { kind: "webauthn", id: w.signer.credential.id, publicKey: w.signer.credential.publicKey, rpId: location.hostname } };
  setOwnerPasskey(p); return p;
}
/** Owner actions pay Altana's relay fee in USD₮ when the wallet holds a little (V21: ~0.003 USD₮ an action, no CELO),
 *  otherwise in CELO. The one-time KeyStore registration on a wallet's first action is always CELO (V21). */
async function ownerFeeToken(wallet: Address, c: Awaited<ReturnType<typeof config>>) {
  const usdt = await balanceOf(c.tokens.USDT, wallet).catch(() => 0n);
  return usdt >= 50_000n ? c.tokens.USDT : NATIVE_TOKEN;
}
async function exec(calls: { to: Address; data: Hex }[]) {
  const { client, signer, wallet, c } = await ctx();
  const r = await client.execute({ wallet, signer, calls, feeToken: await ownerFeeToken(wallet.address, c) });
  if (r.status !== "CONFIRMED" || !r.transactionHash) throw new Error(`Altana relay: ${r.status} (code ${r.statusCode ?? "?"}). Check the wallet has USD₮ or CELO for fees.`);
  return r.transactionHash;
}
async function createdId(tx: Hex, name: "ProjectCreated" | "MandateCreated") {
  const c = await config(); const rc = await pc.getTransactionReceipt({ hash: tx });
  for (const l of rc.logs) if (l.address.toLowerCase() === c.c1.toLowerCase()) {
    try { const e = decodeEventLog({ abi: C1_ABI, ...l }) as any; if (e.eventName === name) return e.args.id as bigint; } catch { /* other event */ }
  }
  throw new Error("could not read the new id from the transaction");
}

export async function createProject(p: { name: string; contractor: Address; verifier: Address; amounts: bigint[]; days: number }) {
  const c = await config(); const total = p.amounts.reduce((s, a) => s + a, 0n);
  const expiry = BigInt(Math.floor(Date.now() / 1000) + p.days * 86400);
  const tx = await exec([
    { to: c.tokens.cNGN, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [c.c1, total] }) },
    { to: c.c1, data: encodeFunctionData({ abi: C1_ABI, functionName: "createProject", args: [c.tokens.cNGN, p.contractor, p.verifier, p.amounts, expiry] }) },
  ]);
  const id = await createdId(tx, "ProjectCreated");
  const r = await api("/api/projects", await ownerSigned("register-project", { c1Id: id.toString(), name: p.name, txHash: tx }));
  return { ...r, tx };
}

export async function createMandate(p: { mode: "vehicle" | "shop"; label: string; operator: Address; payees: { address: Address; label: string }[]; perPayment: bigint; periodCap: bigint; period: "day" | "week"; threshold: bigint; days: number; budget: bigint; requireInvoice?: boolean }) {
  const c = await config();
  const expiry = BigInt(Math.floor(Date.now() / 1000) + p.days * 86400);
  const tx = await exec([
    { to: c.tokens.cNGN, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [c.c1, p.budget] }) },
    { to: c.c1, data: encodeFunctionData({ abi: C1_ABI, functionName: "createMandate", args: [c.tokens.cNGN, p.perPayment, p.periodCap, p.period === "day" ? 86400n : 604800n, expiry, p.payees.map((x) => x.address)] }) },
  ]);
  const id = await createdId(tx, "MandateCreated");
  const r = await api("/api/mandates", await ownerSigned("register-mandate", { c1Id: id.toString(), operator: p.operator, mode: p.mode, label: p.label, approvalThreshold: p.threshold.toString(), payees: p.payees, requireInvoice: p.requireInvoice !== false }));
  return { ...r, tx };
}

/** The agent key never leaves the server; the browser only needs its public key. */
function agentSigner(address: Address, publicKey: Hex) {
  return { type: "privateKey" as const, address, publicKey, signDigest: async () => { throw new Error("the agent signs on the server"); } };
}

/** Textile FX reactor on Celo (V8, V25): the only spender Textile quotes ask to approve; swaps go to it. */
export const TEXTILE_REACTOR = "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3" as const;

/**
 * Automatic conversion limit (D54): the owner approves the Textile reactor for at most `usd` USD₮ and the naira
 * equivalent of cNGN (at up to ₦2,000 per $1, a cushion over today's ~₦1,460). The allowance is the onchain cap
 * on what the agent can ever convert; 0 turns conversion off. One owner-signed transaction.
 */
export async function setConversionLimit(usd: number) {
  const { c } = await ctx();
  const u = BigInt(Math.round(usd * 1e6)); const n = BigInt(Math.round(usd * 2000)) * 1_000_000n;
  return exec([
    { to: c.tokens.USDT, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [TEXTILE_REACTOR, u] }) },
    { to: c.tokens.cNGN, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [TEXTILE_REACTOR, n] }) },
  ]);
}

/** The agent's daily network-fee allowance in CELO, enforced onchain by the session (Altana default is 1 CELO). */
export const AGENT_FEE_CAP_CELO = 5;
const AGENT_FEE_CAP = BigInt(AGENT_FEE_CAP_CELO) * 10n ** 18n;

/**
 * Agent key (D54, V25): may call only C1.pay, C1.releaseStage and the Textile reactor. Fees in USD₮ (about 40x cheaper
 * than CELO on 6 Dec) or CELO. Onchain daily caps: `dailyUsd` USD₮ (conversions pulled by the reactor and fees both
 * count, V25) and AGENT_FEE_CAP_CELO CELO for fees. Altana periods are UTC days: they reset at 1 AM WAT.
 */
export async function grantAgent(days: number, dailyUsd: number) {
  const { client, signer, wallet, c } = await ctx();
  const k = await api(`/api/agent-key/${wallet.address}`);
  const usdtFirst = (await ownerFeeToken(wallet.address, c)) === c.tokens.USDT;
  const res = await client.grantSession({ wallet, signer, sessionSigner: agentSigner(k.sessionAddress, k.sessionPublicKey) as never,
    expiry: Math.floor(Date.now() / 1000) + days * 86400, register: false,
    feeToken: usdtFirst ? [c.tokens.USDT, NATIVE_TOKEN] : [NATIVE_TOKEN, c.tokens.USDT], feeSpendLimit: AGENT_FEE_CAP,
    permissions: { calls: [{ to: c.c1, signature: "pay(uint256,address,uint256,bytes32)" }, { to: c.c1, signature: "releaseStage(uint256,uint256,bytes)" }, { to: TEXTILE_REACTOR }],
      spend: [{ token: c.tokens.USDT, limit: BigInt(Math.round(dailyUsd * 1e6)), period: "day" }] } });
  if (res.status !== "granted") throw new Error(`grant failed: ${JSON.stringify(res.legs)}`);
  const tx = res.legs?.[0]?.transactionHash;
  await api("/api/sessions", await ownerSigned("register-session", { serialized: serializeSession(res), txHash: tx }));
  return tx;
}

export async function revokeAgent() {
  const { client, signer, wallet, c } = await ctx();
  const k = await api(`/api/agent-key/${wallet.address}`);
  const session = { walletAddress: wallet.address, signer: agentSigner(k.sessionAddress, k.sessionPublicKey), publicKey: k.sessionPublicKey, permissions: {}, expiry: 0 };
  const r: any = await client.revokeSession({ wallet, signer, session: session as never, feeToken: await ownerFeeToken(wallet.address, c) });
  if (r.status !== "revoked") throw new Error(`revoke failed: ${JSON.stringify(r.legs ?? r.status)}`);
  await api("/api/sessions/revoked", await ownerSigned("session-revoked", { txHash: r.transactionHash }));
  return r.transactionHash as Hex;
}

/** M1 funding: Textile keyless quote (taker = Altana wallet), then [approve, swap] in one Altana batch. */
export const quoteUsdtToCngn = (sellAmount: bigint) => quoteSwap("USDT", "cNGN", sellAmount);
/** Surplus conversion (D42): cNGN back to USDT, same keyless flow, same checks. */
export const quoteCngnToUsdt = (sellAmount: bigint) => quoteSwap("cNGN", "USDT", sellAmount);
async function quoteSwap(sell: "USDT" | "cNGN", buy: "USDT" | "cNGN", sellAmount: bigint) {
  const { wallet, c } = await ctx(); const acct = ownerAccount();
  if (!acct) throw new Error("Converting with Textile FX needs a backup-key owner wallet for now. A passkey wallet can't yet make the signature Textile asks for (unverified, see VERIFIED V16).");
  const nonce = randomBytesHex(32); const issuedAt = Date.now();
  const signature = await acct.signTypedData({ domain: { name: "Textile Taker Control", version: "1", chainId: 42220 },
    types: { TakerControl: [{ name: "taker", type: "address" }, { name: "chainId", type: "uint256" }, { name: "nonce", type: "bytes32" }, { name: "issuedAt", type: "uint256" }] },
    primaryType: "TakerControl", message: { taker: wallet.address, chainId: 42220n, nonce, issuedAt: BigInt(issuedAt) } });
  const r = await api("/api/textile/quote", { chainId: 42220, sellToken: c.tokens[sell], buyToken: c.tokens[buy], sellAmount: sellAmount.toString(), taker: wallet.address, takerProof: { nonce, issuedAt, signature } });
  const d = r.body?.data;
  if (r.status !== 200 || d?.status !== "quoted") throw new Error(`No quote from Textile: ${d?.reason ?? r.body?.error?.message ?? r.status}`);
  const q = d.quote;
  if (BigInt(q.takerPays) > sellAmount) throw new Error("quote asks for more than you chose");
  if (q.reactor.toLowerCase() !== "0xa9aa0a64769cbed4d3b1ceb4df01cde915c235b3" || d.transactions.swap.to.toLowerCase() !== q.reactor.toLowerCase()) throw new Error("unexpected Textile contract");
  return { rfqId: d.rfqId as string, claimToken: d.claimToken as string, buyAmount: BigInt(q.buyAmount), fee: BigInt(q.feeAmount), expiresAt: Date.parse(q.expiresAt), approval: d.transactions.approval, swap: d.transactions.swap };
}
export async function executeSwap(q: Awaited<ReturnType<typeof quoteUsdtToCngn>>) {
  if (Date.now() > q.expiresAt - 3000) throw new Error("quote expired; get a new one");
  const tx = await exec([{ to: q.approval.to, data: q.approval.data }, { to: q.swap.to, data: q.swap.data }]);
  await api("/api/textile/submit", { rfqId: q.rfqId, claimToken: q.claimToken, txHash: tx }).catch(() => null);
  return tx;
}

/** Owner pays an approved refund from the Altana wallet, back to the original payer. */
export async function payRefund(f: { id: string; payer: Address; amount: string; token: Address }) {
  const tx = await exec([{ to: f.token, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [f.payer, BigInt(f.amount)] }) }]);
  await api(`/api/refunds/${f.id}/paid`, await ownerSigned("refund-paid", { txHash: tx }));
  return tx;
}

/** Guardian "add supplier …": approve one more payee on an existing mandate, onchain from the owner's wallet, then record it. */
export async function addPayeeOnchain(p: { mandateId: string; c1Id: string; address: Address; label: string }) {
  const c = await config();
  const tx = await exec([{ to: c.c1, data: encodeFunctionData({ abi: C1_ABI, functionName: "addPayee", args: [BigInt(p.c1Id), p.address] }) }]);
  await api(`/api/mandates/${p.mandateId}/payees`, await ownerSigned("add-payee", { address: p.address, label: p.label }));
  return tx;
}

/** Move money from the tendr wallet back to the owner's own phone wallet (MiniPay or other). Owner-signed. */
export async function sendToOwnWallet(token: Address, to: Address, amount: bigint) {
  return exec([{ to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] }) }]);
}
