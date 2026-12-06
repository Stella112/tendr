// V25 (D54): the server's own Converter (apps/api/src/convert.ts) and Agent fee choice, on mainnet, with a Textile API
// key (no owner signature on quotes) and an agent session key, from the team test owner's Altana wallet.
//  0. team transfer: 0.07 USD₮ build wallet -> test owner (fees only; team test money, never counted as a user)
//  1. owner sets the conversion limit: reactor allowance = Textile's minimum cNGN sell and 1.00 USD₮
//  2. owner grants an agent key: C1 + reactor calls, fees in USD₮ (cap 0.10 USD₮/day) or CELO
//  3. sweep: left-over cNGN (exactly the minimum, ~USD 1.00) -> USD₮
//  4. top-up: a 1,000 cNGN need with ~0 cNGN after the sweep -> buys with 1.00 USD₮ (the minimum). Also answers whether
//     the session's 0.10 USD₮/day cap limits what the reactor pulls (if yes, this step fails with spend_limit_exceeded).
//  5. revoke. Each trade is at most USD 1.00.
import "dotenv/config";
import { appendFileSync } from "node:fs";
import { encodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { NATIVE_TOKEN, serializeSession, signerFromPrivateKey } from "@altananetwork/sdk";
import { attributionCode, publicClient, TOKENS, verifyTag } from "@tendr/chain";
import { CELO_REACTOR, fetchLevels } from "@tendr/textile";
import { altanaClient } from "@tendr/altana";
import { openDb } from "../apps/api/src/db";
import { Agent } from "../apps/api/src/agent";
import { Converter, liveDeps } from "../apps/api/src/convert";
import { wallet as build } from "./lib/wallet";

const C1 = process.env.C1_ADDRESS as Address;
const log = (s: string) => { console.log(s); appendFileSync("docs/evidence-auto-convert.log", `${new Date().toISOString()} ${s}\n`); };
const big = (_: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);
const pc = publicClient();
const apiKey = process.env.TEXTILE_API_KEY; if (!apiKey) { log("stop: no TEXTILE_API_KEY"); process.exit(1); }
const ownerKey = process.env.ALTANA_TEST_OWNER_KEY as Hex;
const owner = privateKeyToAccount(ownerKey).address;
const client = altanaClient(attributionCode());
const admin = signerFromPrivateKey(ownerKey);
const wallet = await client.createWallet({ signer: admin });
const bal = async (t: Address) => BigInt(await pc.readContract({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [owner] }));
const tagOf = async (tx: Hex) => { let t = null; for (let i = 0; i < 6 && !t; i++) { t = await verifyTag(pc, tx); if (!t) await new Promise((s) => setTimeout(s, 2500)); } return t; };

log("---- run 2 (USD₮ fees) ----");
if ((await bal(TOKENS.USDT)) < 60_000n) {
  const h = await build.writeContract({ address: TOKENS.USDT, abi: erc20Abi, functionName: "transfer", args: [owner, 70_000n] } as any);
  await pc.waitForTransactionReceipt({ hash: h });
  log(`0 team transfer 0.07 USDT build wallet -> test owner tx=${h}`);
}
const [u0, n0, c0] = [await bal(TOKENS.USDT), await bal(TOKENS.cNGN), await pc.getBalance({ address: owner })];
log(`wallet ${owner} USDT ${u0} cNGN ${n0} CELO ${c0}`);
const l = await fetchLevels({ chainId: 42220, sellToken: TOKENS.cNGN, buyToken: TOKENS.USDT, apiKey });
if ((l.minSell * l.levels[0].buy) / l.levels[0].sell > 1_000_000n) { log("stop: minimum cNGN sell is above USD 1"); process.exit(1); }
if (n0 < l.minSell) { log("stop: wallet has less cNGN than the minimum sell"); process.exit(1); }

const approve = (t: Address, v: bigint) => ({ to: t, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [CELO_REACTOR, v] }) });
const a = await client.execute({ wallet, signer: admin, calls: [approve(TOKENS.USDT, 1_000_000n), approve(TOKENS.cNGN, l.minSell)], feeToken: TOKENS.USDT });
log(`1 owner conversion limit (1.00 USDT, ${l.minSell} cNGN) status=${a.status} tx=${a.transactionHash}`);
if (a.status !== "CONFIRMED") process.exit(1);

const sessionKey = generatePrivateKey();
const g: any = await client.grantSession({ wallet, signer: admin, sessionSigner: signerFromPrivateKey(sessionKey), expiry: Math.floor(Date.now() / 1000) + 3600,
  feeToken: [TOKENS.USDT, NATIVE_TOKEN], feeSpendLimit: 5n * 10n ** 18n, register: false,
  permissions: { calls: [{ to: C1, signature: "pay(uint256,address,uint256,bytes32)" }, { to: C1, signature: "releaseStage(uint256,uint256,bytes)" }, { to: CELO_REACTOR }],
    spend: [{ token: TOKENS.USDT, limit: 100_000n, period: "day" }] } });
const ser = serializeSession(g) as any;
log(`2 grant status=${g.status} legs=${JSON.stringify(g.legs?.map((x: any) => x.transactionHash))} spend=${JSON.stringify(ser.permissions.spend)}`);
if (g.status !== "granted") process.exit(1);
log(`  after grant: USDT ${await bal(TOKENS.USDT)} CELO ${await pc.getBalance({ address: owner })}`);

// The production Agent and Converter, on a throwaway DB holding this session (the agent key is this run's key).
const db = openDb(":memory:");
db.prepare("INSERT INTO sessions (wallet, key_address, serialized, expiry, revoked, warned) VALUES (?,?,?,?,0,0)")
  .run(owner.toLowerCase(), privateKeyToAccount(sessionKey).address.toLowerCase(), JSON.stringify(ser), Math.floor(Date.now() / 1000) + 3600);
const agent = new Agent("0x00" as Hex, attributionCode(), C1, db);
(agent as any).session = () => g; // this run's key, not one derived from AGENT_MASTER_KEY
const conv = new Converter(liveDeps({ db, pc, apiKey, swap: (w, tx) => agent.swap(w, tx), alert: async (_o, k, _r, t, tx) => log(`  alert ${k}: ${t} ${tx ?? ""}`) }));

const before3 = [await bal(TOKENS.USDT), await bal(TOKENS.cNGN)];
const r3 = await conv.sweep(owner, owner, n0 - l.minSell);
log(`3 sweep ${JSON.stringify(r3, big)}`);
if ((r3 as any).converted) log(`  verifyTx ${JSON.stringify(await tagOf((r3 as any).converted.tx))}; USDT ${before3[0]} -> ${await bal(TOKENS.USDT)}, cNGN ${before3[1]} -> ${await bal(TOKENS.cNGN)}`);
log(`  second sweep at once: ${JSON.stringify(await conv.sweep(owner, owner, 0n), big)}`);

const have = await bal(TOKENS.cNGN);
const r4 = await conv.topUp(owner, owner, TOKENS.cNGN, have + 1_000_000_000n, "to pay a test payee (proof run)");
log(`4 top-up for ${have + 1_000_000_000n} cNGN (had ${have}) ${JSON.stringify(r4, big)}`);
if ((r4 as any).converted) log(`  verifyTx ${JSON.stringify(await tagOf((r4 as any).converted.tx))}; cNGN now ${await bal(TOKENS.cNGN)}`);
for (const t of [TOKENS.USDT, TOKENS.cNGN]) log(`  reactor allowance left ${t === TOKENS.USDT ? "USDT" : "cNGN"}: ${await pc.readContract({ address: t, abi: erc20Abi, functionName: "allowance", args: [owner, CELO_REACTOR] })}`);

const rv: any = await client.revokeSession({ wallet, signer: admin, session: g, feeToken: TOKENS.USDT }).catch((e) => ({ status: `error ${e.message?.slice(0, 160)}` }));
log(`5 revoke status=${rv.status} tx=${rv.transactionHash ?? ""}`);
const [u1, n1, c1] = [await bal(TOKENS.USDT), await bal(TOKENS.cNGN), await pc.getBalance({ address: owner })];
log(`after: USDT ${u1 - u0} cNGN ${n1 - n0} CELO ${c1 - c0}`);
