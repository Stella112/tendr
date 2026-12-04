// Phase 1 mainnet run, step by step. State in .phase1-state.json (gitignored). Never prints keys.
import "dotenv/config";
import { existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { encodeFunctionData, erc20Abi, keccak256, toHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { signerFromPrivateKey } from "@altananetwork/sdk";
import { attributionCode, publicClient, TOKENS, verifyTag } from "@tendr/chain";
import { requestQuote, submitTx } from "@tendr/textile";
import { altanaClient, grantAgentSession, payCall, restoreSession, revokeAgentSession, run } from "@tendr/altana";
import { account as build, wallet as buildWallet } from "./lib/wallet";

const S = ".phase1-state.json";
const state: Record<string, any> = existsSync(S) ? JSON.parse(readFileSync(S, "utf8")) : {};
const save = () => writeFileSync(S, JSON.stringify(state, (_, v) => typeof v === "bigint" ? v.toString() : v, 2));
const log = (s: string) => { console.log(s); appendFileSync("docs/evidence-phase1.log", `${new Date().toISOString()} ${s}\n`); };
const pc = publicClient();
const ownerKey = process.env.ALTANA_TEST_OWNER_KEY as Hex;
const owner = privateKeyToAccount(ownerKey).address;
const client = altanaClient(attributionCode());
const wallet = () => client.createWallet({ signer: signerFromPrivateKey(ownerKey) });
const tag = async (h: Hex) => { let t = null; for (let i = 0; i < 6 && !t; i++) { t = await verifyTag(pc, h); if (!t) await new Promise(r => setTimeout(r, 2500)); } return JSON.stringify(t); };
const bal = async (a: Address, t: Address) => pc.readContract({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [a] });

const C1_ABI = [
  { type: "function", name: "createMandate", stateMutability: "nonpayable", inputs: [{ name: "token", type: "address" }, { name: "perPaymentCap", type: "uint128" }, { name: "periodCap", type: "uint128" }, { name: "periodLength", type: "uint64" }, { name: "expiry", type: "uint64" }, { name: "payees", type: "address[]" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "mandateCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "pay", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "payee", type: "address" }, { name: "amount", type: "uint256" }, { name: "requestId", type: "bytes32" }], outputs: [] },
] as const;

const step = process.argv[2];

if (step === "deploy") {
  // Bytecode from `forge build` (contracts/out); deployed with viem so the key never appears in a command line.
  execSync("forge build", { cwd: "contracts", stdio: "ignore" });
  const art = JSON.parse(readFileSync("contracts/out/TendrMandates.sol/TendrMandates.json", "utf8"));
  const h = await buildWallet.deployContract({ abi: art.abi, bytecode: art.bytecode.object as Hex });
  const rc = await pc.waitForTransactionReceipt({ hash: h });
  state.c1 = rc.contractAddress; save();
  log(`deploy C1=${rc.contractAddress} tx=${h} status=${rc.status}`);
}

if (step === "move-usdt") {
  const amt = await bal(build.address, TOKENS.USDT);
  const h = await buildWallet.sendTransaction({ to: TOKENS.USDT, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [owner, amt] }) });
  await pc.waitForTransactionReceipt({ hash: h });
  log(`move ${amt} USDT build->owner tx=${h}; owner USDT=${await bal(owner, TOKENS.USDT)}`);
}

if (step === "swap") {
  const w = await wallet();
  const before = await bal(owner, TOKENS.cNGN);
  const q = await requestQuote({ chainId: 42220, sellToken: TOKENS.USDT, buyToken: TOKENS.cNGN, sellAmount: 1_000_000n, taker: owner, maxTakerPays: 1_000_000n,
    sign: (a) => privateKeyToAccount(ownerKey).signTypedData(a as never) });
  log(`quote rfq=${q.rfqId} takerPays=${q.takerPays} buy=${q.buyAmount} expiresAt=${new Date(q.expiresAt).toISOString()}`);
  const r = await run(client, { wallet: w, ownerKey }, [
    { to: q.approval.to, data: q.approval.data },
    { to: q.swap.to, data: q.swap.data },
  ]);
  log(`swap via Altana ${JSON.stringify(r)}`);
  if (r.ok) {
    log(`swap submit HTTP ${await submitTx(q.rfqId, q.claimToken, r.txHash)}; verifyTx=${await tag(r.txHash)}`);
    log(`owner cNGN +${(await bal(owner, TOKENS.cNGN)) - before}`);
  }
}

if (step === "mandate") {
  const w = await wallet();
  const payee = build.address; // build wallet stands in as the contractor for this test only
  state.payee = payee; state.mandateId = Number(await pc.readContract({ address: state.c1, abi: C1_ABI, functionName: "mandateCount" })) + 1;
  const expiry = BigInt(Math.floor(Date.now() / 1000) + 3 * 86400);
  const r = await run(client, { wallet: w, ownerKey }, [
    { to: TOKENS.cNGN, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [state.c1, 1_000_000_000n] }) }, // 1000 cNGN budget
    { to: state.c1, data: encodeFunctionData({ abi: C1_ABI, functionName: "createMandate", args: [TOKENS.cNGN, 300_000_000n, 500_000_000n, 86400n, expiry, [payee]] }) },
  ]);
  save(); log(`mandate id=${state.mandateId} (cNGN, 300/payment, 500/day, payee=${payee}) ${JSON.stringify(r)}${r.ok ? ` verifyTx=${await tag(r.txHash)}` : ""}`);
}

if (step === "grant") {
  const k = generatePrivateKey();
  appendFileSync(".env", `\nAGENT_SESSION_KEY_P1=${k}\n`);
  const g = await grantAgentSession(client, { ownerKey, sessionKey: k, c1: state.c1, expiry: Math.floor(Date.now() / 1000) + 2 * 86400 });
  state.session = g.serialized; save();
  log(`grant session key=${privateKeyToAccount(k).address} status=${g.status} legs=${JSON.stringify(g.legs)}`);
}

const sess = () => restoreSession(state.session, (process.env.AGENT_SESSION_KEY_P1 ?? "").trim() as Hex);
const rid = (s: string) => keccak256(toHex(`${s}:${Date.now()}`));

if (step === "pay") {
  const before = await bal(state.payee, TOKENS.cNGN);
  const r = await run(client, { session: sess() }, [payCall(state.c1, BigInt(state.mandateId), state.payee, 100_000_000n, rid("ok"))]);
  log(`session pay 100 cNGN to allowed payee ${JSON.stringify(r)}${r.ok ? ` verifyTx=${await tag(r.txHash)}` : ""}`);
  log(`payee cNGN +${(await bal(state.payee, TOKENS.cNGN)) - before}`);
}

if (step === "rejects") {
  const s = sess();
  const over = await run(client, { session: s }, [payCall(state.c1, BigInt(state.mandateId), state.payee, 300_000_001n, rid("over"))]);
  log(`session pay over per-payment cap (300.000001 cNGN) ${JSON.stringify(over)}`);
  const stranger = privateKeyToAccount(generatePrivateKey()).address;
  const bad = await run(client, { session: s }, [payCall(state.c1, BigInt(state.mandateId), stranger, 1_000_000n, rid("bad"))]);
  log(`session pay to non-approved payee ${stranger} ${JSON.stringify(bad)}`);
  const direct = await run(client, { session: s }, [{ to: TOKENS.cNGN, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [stranger, 1n] }) }]);
  log(`session direct cNGN.transfer (bypass attempt) ${JSON.stringify(direct)}`);
}

if (step === "onchain-revert") {
  // Owner EOA sends C1.pay directly with a fixed gas limit so the revert is mined onchain (proves C1 enforces caps onchain).
  const { createWalletClient, http } = await import("viem");
  const { celo } = await import("viem/chains");
  const ow = createWalletClient({ account: privateKeyToAccount(ownerKey), chain: celo, transport: http(process.env.CELO_RPC_URL) });
  const data = encodeFunctionData({ abi: C1_ABI, functionName: "pay", args: [BigInt(state.mandateId), state.payee, 300_000_001n, rid("onchain")] });
  const h = await ow.sendTransaction({ to: state.c1, data, gas: 120_000n });
  const rc = await pc.waitForTransactionReceipt({ hash: h });
  log(`direct C1.pay over cap from wallet EOA tx=${h} status=${rc.status}`);
}

if (step === "revoke") {
  const r = await revokeAgentSession(client, { ownerKey, session: sess() });
  log(`revoke status=${(r as any).status} tx=${(r as any).transactionHash}`);
  const after = await run(client, { session: sess() }, [payCall(state.c1, BigInt(state.mandateId), state.payee, 1_000_000n, rid("after"))]);
  log(`session pay after revoke ${JSON.stringify(after)}`);
}

if (step === "balances") {
  log(`owner CELO=${Number(await pc.getBalance({ address: owner })) / 1e18} USDT=${await bal(owner, TOKENS.USDT)} cNGN=${await bal(owner, TOKENS.cNGN)}; build CELO=${Number(await pc.getBalance({ address: build.address })) / 1e18}`);
}
