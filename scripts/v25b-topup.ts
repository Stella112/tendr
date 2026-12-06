// V25b (D54): a successful automatic top-up USD₮ -> cNGN by the agent key, through the server's own Converter and Agent,
// with a Textile API key quote. Test owner's Altana wallet; the owner's reactor allowance (1.00 USDT) is left from V25.
// The agent key's daily USD₮ cap is 1.50 (V25 showed a 0.10 cap refuses the 1.00 pull). Trade: exactly 1.00 USDT.
import "dotenv/config";
import { appendFileSync } from "node:fs";
import { erc20Abi, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { NATIVE_TOKEN, serializeSession, signerFromPrivateKey } from "@altananetwork/sdk";
import { attributionCode, publicClient, TOKENS, verifyTag } from "@tendr/chain";
import { CELO_REACTOR } from "@tendr/textile";
import { altanaClient } from "@tendr/altana";
import { openDb } from "../apps/api/src/db";
import { Agent } from "../apps/api/src/agent";
import { Converter, liveDeps } from "../apps/api/src/convert";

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
const allowance = async (t: Address) => BigInt(await pc.readContract({ address: t, abi: erc20Abi, functionName: "allowance", args: [owner, CELO_REACTOR] }));

log("---- run 3 (top-up) ----");
const [u0, n0, c0] = [await bal(TOKENS.USDT), await bal(TOKENS.cNGN), await pc.getBalance({ address: owner })];
log(`wallet ${owner} USDT ${u0} cNGN ${n0} CELO ${c0}; reactor allowance USDT ${await allowance(TOKENS.USDT)}`);
if (u0 < 1_030_000n) { log("stop: needs 1.03 USDT (1.00 trade + fees)"); process.exit(1); }

const sessionKey = generatePrivateKey();
const g: any = await client.grantSession({ wallet, signer: admin, sessionSigner: signerFromPrivateKey(sessionKey), expiry: Math.floor(Date.now() / 1000) + 1800,
  feeToken: [TOKENS.USDT, NATIVE_TOKEN], feeSpendLimit: 5n * 10n ** 18n, register: false,
  permissions: { calls: [{ to: C1, signature: "pay(uint256,address,uint256,bytes32)" }, { to: C1, signature: "releaseStage(uint256,uint256,bytes)" }, { to: CELO_REACTOR }],
    spend: [{ token: TOKENS.USDT, limit: 1_500_000n, period: "day" }] } });
const ser = serializeSession(g) as any;
log(`1 grant (USDT cap 1.50/day) status=${g.status} legs=${JSON.stringify(g.legs?.map((x: any) => x.transactionHash))}`);
if (g.status !== "granted") process.exit(1);

const db = openDb(":memory:");
db.prepare("INSERT INTO sessions (wallet, key_address, serialized, expiry, revoked, warned) VALUES (?,?,?,?,0,0)")
  .run(owner.toLowerCase(), privateKeyToAccount(sessionKey).address.toLowerCase(), JSON.stringify(ser), Math.floor(Date.now() / 1000) + 1800);
const agent = new Agent("0x00" as Hex, attributionCode(), C1, db);
(agent as any).session = () => g; // this run's key
const conv = new Converter(liveDeps({ db, pc, apiKey, swap: (w, tx) => agent.swap(w, tx), alert: async (_o, k, _r, t, tx) => log(`  alert ${k}: ${t} ${tx ?? ""}`) }));

// A payment of 1,000 cNGN more than the wallet holds: the shortfall rounds up to Textile's 1.00 USDT minimum.
const have = await bal(TOKENS.cNGN); const need = have + 1_000_000_000n;
const r = await conv.topUp(owner, owner, TOKENS.cNGN, need, "to pay a test payee (proof run)");
log(`2 top-up for ${need} cNGN (had ${have}) ${JSON.stringify(r, big)}`);
if ((r as any).converted) {
  let t = null; for (let i = 0; i < 6 && !t; i++) { t = await verifyTag(pc, (r as any).converted.tx); if (!t) await new Promise((s) => setTimeout(s, 2500)); }
  const now = await bal(TOKENS.cNGN);
  log(`  verifyTx ${JSON.stringify(t)}; cNGN ${have} -> ${now}; covers the need: ${now >= need}`);
}
log(`  reactor allowance left USDT ${await allowance(TOKENS.USDT)}`);

const rv: any = await client.revokeSession({ wallet, signer: admin, session: g, feeToken: TOKENS.USDT }).catch((e: any) => ({ status: `error ${e.message?.slice(0, 160)}` }));
log(`3 revoke status=${rv.status} tx=${rv.transactionHash ?? ""}`);
const [u1, n1, c1] = [await bal(TOKENS.USDT), await bal(TOKENS.cNGN), await pc.getBalance({ address: owner })];
log(`after: USDT ${u1 - u0} cNGN +${n1 - n0} CELO ${c1 - c0}`);
