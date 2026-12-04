// V5/V6/V7 Altana spike. Test owner key + session key are generated once into .env (never printed).
import "dotenv/config";
import { appendFileSync, readFileSync } from "node:fs";
import { encodeFunctionData, erc20Abi, parseEther, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createClient, CELO, NATIVE_TOKEN, signerFromPrivateKey, isAltanaError } from "@altananetwork/sdk";
import { account as build, wallet as buildWallet } from "./lib/wallet";
import { attributionCode, publicClient, TOKENS, verifyTag } from "../packages/chain/src/index";

function key(name: string): Hex {
  let v = process.env[name]?.trim();
  if (!v) { v = generatePrivateKey(); appendFileSync(".env", `\n${name}=${v}\n`); process.env[name] = v; }
  return v as Hex;
}
const ownerKey = key("ALTANA_TEST_OWNER_KEY");
const sessKey = key("AGENT_SESSION_KEY");
const owner = privateKeyToAccount(ownerKey);
const sess = privateKeyToAccount(sessKey);
const pc = publicClient();
const log = (s: string) => console.log(s);
log(`owner=${owner.address} sessionKeyAddr=${sess.address}`);

const step = process.argv[2];
const client = createClient({ chains: [CELO], appCode: attributionCode(), agentIdentity: false });
const admin = signerFromPrivateKey(ownerKey);

const bal = async (a: `0x${string}`) => {
  const c = await pc.getBalance({ address: a });
  const u = await pc.readContract({ address: TOKENS.USDT, abi: erc20Abi, functionName: "balanceOf", args: [a] });
  return `CELO=${Number(c) / 1e18} USDT=${Number(u) / 1e6}`;
};

if (step === "fund") {
  for (const tx of [
    { to: owner.address, value: parseEther("0.3") },
    { to: TOKENS.USDT, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [owner.address, 400_000n] }) },
  ]) { const h = await buildWallet.sendTransaction(tx as never); await pc.waitForTransactionReceipt({ hash: h }); log(`fund tx=${h}`); }
  log(`owner ${await bal(owner.address)}`);
}

if (step === "grant" || step === "all") {
  const wallet = await client.createWallet({ signer: admin });
  log(`altanaWallet=${wallet.address}`);
  const expiry = Math.floor(Date.now() / 1000) + 24 * 3600;
  const res = await client.grantSession({
    wallet, signer: admin, sessionSigner: signerFromPrivateKey(sessKey), expiry, feeToken: NATIVE_TOKEN, register: false,
    permissions: {
      calls: [{ to: TOKENS.USDT, signature: "transfer(address,uint256)" }],
      spend: [{ token: TOKENS.USDT, limit: 200_000n, period: "day" }], // 0.20 USDT/day
    },
  });
  log(`grant status=${res.status} legs=${JSON.stringify(res.legs ?? (res as any).legs, (_, v) => typeof v === "bigint" ? v.toString() : v)}`);
  const { serializeSession } = await import("@altananetwork/sdk");
  appendFileSync(".altana-session.json", JSON.stringify(serializeSession(res)) + "\n");
}

async function exec(label: string, calls: { to: `0x${string}`; data: Hex }[]) {
  const { deserializeSession } = await import("@altananetwork/sdk");
  const lines = readFileSync(".altana-session.json", "utf8").trim().split("\n");
  const session = deserializeSession(JSON.parse(lines[lines.length - 1]), signerFromPrivateKey(sessKey));
  try {
    const r = await client.execute({ session, calls, feeToken: NATIVE_TOKEN });
    log(`${label}: status=${r.status} code=${r.statusCode} tx=${r.transactionHash}`);
    if (r.transactionHash) { let t = null; for (let i = 0; i < 5 && !t; i++) { t = await verifyTag(pc, r.transactionHash); if (!t) await new Promise(s => setTimeout(s, 2000)); } log(`${label}: verifyTx=${JSON.stringify(t)}`); }
  } catch (e) { log(`${label}: THREW code=${isAltanaError(e) ? (e as any).code : "?"} msg=${String((e as Error).message).slice(0, 300)}`); }
}
const xfer = (to: `0x${string}`, amt: bigint) => ({ to: TOKENS.USDT as `0x${string}`, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amt] }) });

if (step === "spend" || step === "all") {
  await exec("inside-cap 0.05 to build", [xfer(build.address, 50_000n)]);
  await exec("over-cap 0.30 to build", [xfer(build.address, 300_000n)]);
  await exec("unlisted-recipient 0.01 to sessionAddr", [xfer(sess.address, 10_000n)]);
  await exec("disallowed-contract cNGN.transfer 0", [{ to: TOKENS.cNGN, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [build.address, 0n] }) }]);
}
if (step === "revoke") {
  const { deserializeSession } = await import("@altananetwork/sdk");
  const lines = readFileSync(".altana-session.json", "utf8").trim().split("\n");
  const session = deserializeSession(JSON.parse(lines[lines.length - 1]), signerFromPrivateKey(sessKey));
  const wallet = await client.createWallet({ signer: admin });
  const r = await client.revokeSession({ wallet, signer: admin, session, feeToken: NATIVE_TOKEN });
  log(`revoke=${JSON.stringify(r, (_, v) => typeof v === "bigint" ? v.toString() : v)}`);
  await exec("after-revoke 0.01 to build", [xfer(build.address, 10_000n)]);
}
log(`owner ${await bal(owner.address)}`);
