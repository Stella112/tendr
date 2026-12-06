import { createPublicClient, createWalletClient, custom, http, encodeFunctionData, erc20Abi, concat, formatUnits, parseUnits, type Address, type Hex } from "viem";
import { celo } from "viem/chains";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { toDataSuffix } from "@celo/attribution-tags";
import { WebAuthnP256 } from "ox";
import { keccak256, toHex } from "viem";

export const pc = createPublicClient({ chain: celo, transport: http("https://forno.celo.org") });
export type Config = { c1: Address; code: string; tokens: { USDT: Address; cNGN: Address } };
let cfg: Config | null = null;
export async function config(): Promise<Config> { if (!cfg) cfg = await api<Config>("/api/config"); return cfg; }

export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `server returned ${r.status}` }));
  if (!r.ok) throw new Error(j.error ?? `request failed (${r.status})`);
  return j;
}
export const authMessage = (action: string, body: unknown, ts: number) => `tendr:${action}:${JSON.stringify(body)}:${ts}`;

// ---- Owner key: only in this browser (D25) ----
const OWNER = "tendr.ownerKey";
export const ownerKey = () => localStorage.getItem(OWNER) as Hex | null;
export function setOwnerKey(k: Hex) { privateKeyToAccount(k); localStorage.setItem(OWNER, k); }
export function newOwnerKey() { const k = generatePrivateKey(); setOwnerKey(k); return k; }
export function forgetOwnerKey() { localStorage.removeItem(OWNER); localStorage.removeItem(OWNER_PK); }
export const ownerAccount = () => { const k = ownerKey(); return k ? privateKeyToAccount(k) : null; };

// ---- Or a passkey owner (D43): the browser stores only the wallet address and the passkey's public id. ----
// The private key never leaves the phone's secure chip; it is synced by Google Password Manager / iCloud Keychain.
const OWNER_PK = "tendr.ownerPasskey";
export type PasskeyOwner = { address: Address; credential: { kind: "webauthn"; id: string; publicKey: Hex; rpId?: string } };
export const ownerPasskey = (): PasskeyOwner | null => { try { return JSON.parse(localStorage.getItem(OWNER_PK) ?? "null"); } catch { return null; } };
export function setOwnerPasskey(p: PasskeyOwner) { localStorage.removeItem(OWNER); localStorage.setItem(OWNER_PK, JSON.stringify(p)); }
export const hasOwner = () => !!ownerKey() || !!ownerPasskey();
export const ownerAddress = (): Address | null => ownerAccount()?.address ?? ownerPasskey()?.address ?? null;
export const passkeySupported = () => typeof window !== "undefined" && !!window.PublicKeyCredential;

export async function ownerSigned(action: string, body: unknown) {
  const ts = Math.floor(Date.now() / 1000); const message = authMessage(action, body, ts);
  const a = ownerAccount();
  if (a) return { signer: a.address, ts, body, signature: await a.signMessage({ message }) };
  const p = ownerPasskey(); if (!p) throw new Error("set up your owner wallet first");
  const r = await WebAuthnP256.sign({ challenge: keccak256(toHex(message)), credentialId: p.credential.id, rpId: p.credential.rpId ?? location.hostname });
  return { signer: p.address, ts, body, signature: "0x",
    passkey: { publicKey: p.credential.publicKey, r: toHex(r.signature.r), s: toHex(r.signature.s), authenticatorData: r.metadata.authenticatorData, clientDataJSON: r.metadata.clientDataJSON } };
}

// ---- Phone wallet (MiniPay or any injected wallet) for payers, operators, contractors, verifiers ----
declare global { interface Window { ethereum?: any } }
/** Inside MiniPay (docs.minipay.xyz, V20): connect on load, never show a connect button or ask for a sign-in signature. */
export const isMiniPay = () => typeof window !== "undefined" && window.ethereum?.isMiniPay === true;
export const hasInjectedWallet = () => typeof window !== "undefined" && !!window.ethereum;
export async function phoneWallet() {
  if (!window.ethereum) throw new Error("No wallet found. Open this link inside MiniPay or a wallet app's browser.");
  const [account] = await window.ethereum.request({ method: "eth_requestAccounts" });
  const wc = createWalletClient({ account, chain: celo, transport: custom(window.ethereum) });
  try { await wc.switchChain({ id: celo.id }); } catch { /* MiniPay is Celo-only */ }
  return wc;
}
// The owner's personal wallet (MiniPay or another phone wallet). It only funds the tendr wallet and receives money back:
// an injected wallet cannot control an Altana wallet (Altana docs, V20), so a passkey does that.
const FUNDING = "tendr.fundingWallet";
export const fundingWallet = () => localStorage.getItem(FUNDING) as Address | null;
export async function connectFundingWallet() {
  const wc = await phoneWallet(); localStorage.setItem(FUNDING, wc.account!.address); return wc.account!.address;
}
export async function phoneSigned(action: string, body: unknown) {
  const wc = await phoneWallet();
  const ts = Math.floor(Date.now() / 1000);
  const signature = await wc.signMessage({ account: wc.account!, message: authMessage(action, body, ts) });
  return { signer: wc.account!.address, ts, body, signature };
}
/** Plain CELO transfer from the phone wallet to the owner's tendr wallet (the one-time Altana setup fee, V21). */
export async function sendCelo(to: Address, amount: bigint) {
  const wc = await phoneWallet();
  return wc.sendTransaction({ account: wc.account!, to, value: amount, chain: celo });
}
/** An Altana wallet that has done its first action carries EIP-7702 delegation code (0xef0100…). */
export async function walletSetUp(a: Address) { const c = await pc.getCode({ address: a }); return !!c && c !== "0x"; }
/** Altana's one-time registration, quoted 6 Dec for a new wallet: 11.41 CELO ($0.50 priced in CELO). We suggest a little more. */
export const SETUP_CELO = "11.6";

export async function payTagged(token: Address, to: Address, amount: bigint, code: string) {
  const wc = await phoneWallet();
  const data = concat([encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] }), toDataSuffix(code)]);
  return wc.sendTransaction({ account: wc.account!, to: token, data, chain: celo });
}

export const fmt = (v: string | bigint, d = 6) => { const s = formatUnits(BigInt(v), d); return s.includes(".") ? s.replace(/\.?0+$/, "") : s; };
export const parse6 = (v: string) => parseUnits(v.trim() || "0", 6);
export const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const scan = (tx: string) => `https://celoscan.io/tx/${tx}`;
export const balanceOf = (t: Address, a: Address) => pc.readContract({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [a] });
