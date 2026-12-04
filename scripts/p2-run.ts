// Phase 2 mainnet run with TEST addresses (D22). Engine (C5) decides; C1 enforces; Altana session executes.
import "dotenv/config";
import { existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { decodeEventLog, encodeFunctionData, erc20Abi, keccak256, toHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { signerFromPrivateKey } from "@altananetwork/sdk";
import { attributionCode, publicClient, TOKENS, verifyTag } from "@tendr/chain";
import { altanaClient, PAY_SIGNATURE, restoreSession, run } from "@tendr/altana";
import { Engine, STAGE_TYPES } from "../apps/api/src/engine";
import { wallet as buildWallet } from "./lib/wallet";

const S = ".phase2-state.json";
const st: Record<string, any> = existsSync(S) ? JSON.parse(readFileSync(S, "utf8")) : {};
const save = () => writeFileSync(S, JSON.stringify(st, (_, v) => typeof v === "bigint" ? v.toString() : v, 2));
const log = (s: string) => { console.log(s); appendFileSync("docs/evidence-phase2.log", `${new Date().toISOString()} ${s}\n`); };
const pc = publicClient();
const ownerKey = process.env.ALTANA_TEST_OWNER_KEY as Hex;
const owner = privateKeyToAccount(ownerKey).address;
const client = altanaClient(attributionCode());
const adminWallet = () => client.createWallet({ signer: signerFromPrivateKey(ownerKey) });
const tag = async (h: Hex) => { let t = null; for (let i = 0; i < 6 && !t; i++) { t = await verifyTag(pc, h); if (!t) await new Promise(r => setTimeout(r, 2500)); } return JSON.stringify(t); };
const key = (n: string): Hex => { let v = process.env[n]?.trim(); if (!v) { v = generatePrivateKey(); appendFileSync(".env", `\n${n}=${v}\n`); process.env[n] = v; } return v as Hex; };
const addr = (n: string) => privateKeyToAccount(key(n)).address;
const art = () => JSON.parse(readFileSync("contracts/out/TendrMandates.sol/TendrMandates.json", "utf8"));
const R = (s: string) => keccak256(toHex(`${s}:${Date.now()}`));
const cngn = (n: number) => BigInt(n) * 1_000_000n;

const T = {
  contractor: addr("TEST_CONTRACTOR_KEY"), verifierKey: key("TEST_VERIFIER_KEY"),
  garage: addr("TEST_GARAGE_KEY"), supplier: addr("TEST_SUPPLIER_KEY"),
  repairOperator: addr("TEST_REPAIR_OPERATOR_KEY"), staff: addr("TEST_STAFF_KEY"),
  unapprovedGarage: addr("TEST_UNAPPROVED_GARAGE_KEY"),
};
const verifier = privateKeyToAccount(T.verifierKey).address;
const step = process.argv[2];

if (step === "deploy") {
  execSync("forge build", { cwd: "contracts", stdio: "ignore" });
  const a = art();
  const h = await buildWallet.deployContract({ abi: a.abi, bytecode: a.bytecode.object as Hex });
  const rc = await pc.waitForTransactionReceipt({ hash: h });
  st.c1 = rc.contractAddress; save();
  log(`deploy C1 v2=${rc.contractAddress} tx=${h} status=${rc.status}`);
  log(`test addresses ${JSON.stringify({ ...T, verifierKey: undefined, verifier })}`);
}

if (step === "setup") {
  // One admin batch: approve C1 for 1000 cNGN, create M1 project (300+400), M2 mandate (garage, 150/pay, 250/week), M3 mandate (supplier, 100/pay, 150/day).
  const a = art(); const exp = BigInt(Math.floor(Date.now() / 1000) + 3 * 86400);
  const calls = [
    { to: TOKENS.cNGN, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [st.c1, cngn(1000)] }) },
    { to: st.c1, data: encodeFunctionData({ abi: a.abi, functionName: "createProject", args: [TOKENS.cNGN, T.contractor, verifier, [cngn(300), cngn(400)], exp] }) },
    { to: st.c1, data: encodeFunctionData({ abi: a.abi, functionName: "createMandate", args: [TOKENS.cNGN, cngn(150), cngn(250), 7n * 86400n, exp, [T.garage]] }) },
    { to: st.c1, data: encodeFunctionData({ abi: a.abi, functionName: "createMandate", args: [TOKENS.cNGN, cngn(100), cngn(150), 86400n, exp, [T.supplier]] }) },
  ];
  const r = await run(client, { wallet: await adminWallet(), ownerKey }, calls as never);
  log(`setup (approve + project 1 + mandates 1,2) ${JSON.stringify(r)}${r.ok ? ` verifyTx=${await tag(r.txHash)}` : ""}`);
  if (r.ok) {
    const rc = await pc.getTransactionReceipt({ hash: r.txHash });
    for (const l of rc.logs.filter(l => l.address.toLowerCase() === st.c1.toLowerCase())) {
      try { const ev = decodeEventLog({ abi: a.abi, ...l }) as any; if (/Created/.test(ev.eventName)) log(`event ${ev.eventName} id=${ev.args.id}`); } catch {}
    }
    st.projectId = 1; st.m2 = 1; st.m3 = 2; st.exp = Number(exp); save();
  }
}

if (step === "grant") {
  const k = generatePrivateKey(); appendFileSync(".env", `\nAGENT_SESSION_KEY_P2=${k}\n`);
  const w = await adminWallet();
  const res = await client.grantSession({ wallet: w, signer: signerFromPrivateKey(ownerKey), sessionSigner: signerFromPrivateKey(k),
    expiry: Math.floor(Date.now() / 1000) + 2 * 86400, register: false, feeToken: "0x0000000000000000000000000000000000000000",
    permissions: { calls: [{ to: st.c1, signature: PAY_SIGNATURE }, { to: st.c1, signature: "releaseStage(uint256,uint256,bytes)" }], spend: [] } });
  const { serializeSession } = await import("@altananetwork/sdk");
  st.session = serializeSession(res); st.sessionExpiry = res.expiry; save();
  log(`grant session (pay + releaseStage on C1 v2) status=${res.status} legs=${JSON.stringify(res.legs)}`);
}

// Engine seeded from chain-side config (Phase 3 moves this to SQLite).
function engine() {
  const e = new Engine(st.c1);
  const base = { owner, wallet: owner, token: TOKENS.cNGN, expiry: st.exp, sessionExpiry: st.sessionExpiry, sessionRevoked: false };
  e.mandates.set("m2", { ...base, id: "m2", mode: "vehicle", operator: T.repairOperator, c1MandateId: BigInt(st.m2), payees: new Map([[T.garage.toLowerCase(), "Garage (test)"]]),
    perPaymentCap: cngn(150), periodCap: cngn(250), period: "week", approvalThreshold: cngn(120) });
  e.mandates.set("m3", { ...base, id: "m3", mode: "shop", operator: T.staff, c1MandateId: BigInt(st.m3), payees: new Map([[T.supplier.toLowerCase(), "Supplier (test)"]]),
    perPaymentCap: cngn(100), periodCap: cngn(150), period: "day", approvalThreshold: cngn(80) });
  e.projects.set("p1", { id: "p1", wallet: owner, c1ProjectId: BigInt(st.projectId), contractor: T.contractor, verifier,
    stages: (st.stages ?? [{ amount: cngn(300), state: "Open" }, { amount: cngn(400), state: "Open" }]).map((s: any) => ({ ...s, amount: BigInt(s.amount) })),
    expiry: st.exp, held: false, revoked: false });
  return e;
}
const session = () => restoreSession(st.session, process.env.AGENT_SESSION_KEY_P2!.trim() as Hex);
const a = () => art().abi;

async function releaseStage(index: number) {
  const e = engine();
  e.claimStage("p1", index, T.contractor);
  const sig = await privateKeyToAccount(T.verifierKey).signTypedData({
    domain: { name: "tendr", version: "1", chainId: 42220, verifyingContract: st.c1 }, types: STAGE_TYPES, primaryType: "StageConfirmation",
    message: { projectId: BigInt(st.projectId), stageIndex: BigInt(index), contractor: T.contractor, amount: e.projects.get("p1")!.stages[index].amount } });
  await e.confirmStage("p1", index, sig);
  const rel = e.releasable("p1", index);
  const before = await pc.readContract({ address: TOKENS.cNGN, abi: erc20Abi, functionName: "balanceOf", args: [T.contractor] });
  const r = await run(client, { session: session() }, [{ to: st.c1, data: encodeFunctionData({ abi: a(), functionName: "releaseStage", args: [BigInt(st.projectId), BigInt(index), sig] }) }]);
  log(`M1 release stage ${index + 1} (${rel.amount} to contractor) ${JSON.stringify(r)}${r.ok ? ` verifyTx=${await tag(r.txHash)}` : ""}`);
  if (r.ok) {
    e.markReleased("p1", index, r.txHash);
    st.stages = e.projects.get("p1")!.stages; save();
    const after = await pc.readContract({ address: TOKENS.cNGN, abi: erc20Abi, functionName: "balanceOf", args: [T.contractor] });
    log(`contractor cNGN +${after - before}`);
  }
  return { e, sig };
}

if (step === "m1") {
  await releaseStage(0);
  // Negative checks (no tx): wrong signer, double release.
  const e = engine();
  try { e.claimStage("p1", 0, T.contractor); log("UNEXPECTED: re-claim stage 1 allowed"); } catch (x) { log(`M1 re-claim stage 1 refused by engine: ${(x as Error).message}`); }
  const bad = await privateKeyToAccount(generatePrivateKey()).signTypedData({
    domain: { name: "tendr", version: "1", chainId: 42220, verifyingContract: st.c1 }, types: STAGE_TYPES, primaryType: "StageConfirmation",
    message: { projectId: BigInt(st.projectId), stageIndex: 1n, contractor: T.contractor, amount: cngn(400) } });
  e.claimStage("p1", 1, T.contractor);
  try { await e.confirmStage("p1", 1, bad); log("UNEXPECTED: wrong signer accepted"); } catch (x) { log(`M1 wrong verifier signature refused by engine: ${(x as Error).message}`); }
  await releaseStage(1);
}

async function payFlow(mid: "m2" | "m3", c1Id: number, payee: Address, amount: bigint, by: Address, label: string) {
  const e = engine();
  const r = e.request({ requestId: R(label), mandateId: mid, payee, amount, requestedBy: by });
  if (r.state !== "Approved") { log(`${label}: engine ${r.state}${r.reason ? ` (${r.reason})` : ""}, nothing sent`); return; }
  const out = await run(client, { session: session() }, [{ to: st.c1, data: encodeFunctionData({ abi: a(), functionName: "pay", args: [BigInt(c1Id), payee, amount, r.requestId] }) }]);
  e.settle(r.requestId, out.ok ? { ok: true, txHash: out.txHash } : { ok: false, message: out.message });
  log(`${label}: ${JSON.stringify(out)} -> ${e.requests.get(r.requestId)!.state}${out.ok ? ` verifyTx=${await tag(out.txHash)}` : ""}`);
}

if (step === "m2") {
  await payFlow("m2", st.m2, T.garage, cngn(100), T.repairOperator, "M2 repair 100 cNGN to approved garage");
  await payFlow("m2", st.m2, T.unapprovedGarage, cngn(50), T.repairOperator, "M2 repair 50 cNGN to unapproved garage");
  // Onchain proof that C1 also refuses it if the engine were bypassed: session sends it anyway.
  const out = await run(client, { session: session() }, [{ to: st.c1, data: encodeFunctionData({ abi: a(), functionName: "pay", args: [BigInt(st.m2), T.unapprovedGarage, cngn(50), R("bypass")] }) }]);
  log(`M2 bypass engine, send to unapproved garage anyway: ${JSON.stringify(out)}`);
}

if (step === "m3") {
  await payFlow("m3", st.m3, T.supplier, cngn(60), T.staff, "M3 supplier 60 cNGN inside caps");
  await payFlow("m3", st.m3, T.supplier, cngn(101), T.staff, "M3 supplier 101 cNGN over per-payment cap");
  await payFlow("m3", st.m3, T.supplier, cngn(90), T.staff, "M3 supplier 90 cNGN above approval threshold");
}

if (step === "balances") {
  log(`owner CELO=${Number(await pc.getBalance({ address: owner })) / 1e18} cNGN=${await pc.readContract({ address: TOKENS.cNGN, abi: erc20Abi, functionName: "balanceOf", args: [owner] })}`);
}
