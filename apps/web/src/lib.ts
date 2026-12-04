import { createPublicClient, createWalletClient, custom, http, encodeFunctionData, erc20Abi, concat, formatUnits, parseUnits, type Address, type Hex } from "viem";
import { celo } from "viem/chains";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { toDataSuffix } from "@celo/attribution-tags";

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
export function forgetOwnerKey() { localStorage.removeItem(OWNER); }
export const ownerAccount = () => { const k = ownerKey(); return k ? privateKeyToAccount(k) : null; };
export async function ownerSigned(action: string, body: unknown) {
  const a = ownerAccount(); if (!a) throw new Error("set up your owner wallet first");
  const ts = Math.floor(Date.now() / 1000);
  return { signer: a.address, ts, body, signature: await a.signMessage({ message: authMessage(action, body, ts) }) };
}

// ---- Phone wallet (MiniPay or any injected wallet) for payers, operators, contractors, verifiers ----
declare global { interface Window { ethereum?: any } }
export async function phoneWallet() {
  if (!window.ethereum) throw new Error("No wallet found. Open this link inside MiniPay or a wallet app's browser.");
  const [account] = await window.ethereum.request({ method: "eth_requestAccounts" });
  const wc = createWalletClient({ account, chain: celo, transport: custom(window.ethereum) });
  try { await wc.switchChain({ id: celo.id }); } catch { /* MiniPay is Celo-only */ }
  return wc;
}
export async function phoneSigned(action: string, body: unknown) {
  const wc = await phoneWallet();
  const ts = Math.floor(Date.now() / 1000);
  const signature = await wc.signMessage({ account: wc.account!, message: authMessage(action, body, ts) });
  return { signer: wc.account!.address, ts, body, signature };
}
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
