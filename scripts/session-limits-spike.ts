// V24 spike (evaluator review findings 3 and 5): on Celo mainnet, from the test owner's Altana wallet,
// (a) a session works before its expiry and is refused after it, with no revoke;
// (b) relay fees count against the session's fee cap (feeSpendLimit): a session with a 1-wei CELO fee cap cannot pay a relay fee.
// The only call allowed is USDT.approve(vault executor, 0): it moves no money. Spend: relay fees only.
import "dotenv/config";
import { appendFileSync } from "node:fs";
import { encodeFunctionData, erc20Abi, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { NATIVE_TOKEN, signerFromPrivateKey } from "@altananetwork/sdk";
import { attributionCode, publicClient, TOKENS } from "@tendr/chain";
import { altanaClient, run } from "@tendr/altana";

const VAULT_EXECUTOR = "0x01b006d5c687bde182aa36F542f1f014144742e2";
const log = (s: string) => { console.log(s); appendFileSync("docs/evidence-session-limits.log", `${new Date().toISOString()} ${s}\n`); };
const pc = publicClient();
const ownerKey = process.env.ALTANA_TEST_OWNER_KEY as Hex;
const owner = privateKeyToAccount(ownerKey).address;
const client = altanaClient(attributionCode());
const admin = signerFromPrivateKey(ownerKey);
const wallet = await client.createWallet({ signer: admin });
const c0 = await pc.getBalance({ address: owner });
log(`wallet ${owner} CELO ${c0}`);
if (c0 < 150_000_000_000_000_000n) { log("stop: test wallet needs 0.15 CELO"); process.exit(1); }

const call = { to: TOKENS.USDT, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [VAULT_EXECUTOR, 0n] }) };
const permissions = { calls: [{ to: TOKENS.USDT, signature: "approve(address,uint256)" }], spend: [] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// (a) expiry
const expiry = Math.floor(Date.now() / 1000) + 150;
const a: any = await client.grantSession({ wallet, signer: admin, sessionSigner: signerFromPrivateKey(generatePrivateKey()), expiry, feeToken: NATIVE_TOKEN, register: false, permissions });
log(`(a) grant status=${a.status} expiry=${new Date(expiry * 1000).toISOString()} legs=${JSON.stringify(a.legs?.map((l: any) => l.transactionHash))}`);
log(`(a) before expiry ${JSON.stringify(await run(client, { session: a }, [call]))}`);
const wait = expiry * 1000 - Date.now() + 30_000;
log(`(a) waiting ${Math.round(wait / 1000)} s past expiry, no revoke`);
await sleep(wait);
const blockTs = (await pc.getBlock()).timestamp;
log(`(a) after expiry (block time ${blockTs} > expiry ${expiry}: ${blockTs > BigInt(expiry)}) ${JSON.stringify(await run(client, { session: a }, [call]))}`);

// (b) fee cap
const b: any = await client.grantSession({ wallet, signer: admin, sessionSigner: signerFromPrivateKey(generatePrivateKey()), expiry: Math.floor(Date.now() / 1000) + 600,
  feeToken: NATIVE_TOKEN, feeSpendLimit: 1n, register: false, permissions });
log(`(b) grant (fee cap 1 wei CELO/day) status=${b.status} legs=${JSON.stringify(b.legs?.map((l: any) => l.transactionHash))}`);
log(`(b) call needing a relay fee ${JSON.stringify(await run(client, { session: b }, [call]))}`);

const c1 = await pc.getBalance({ address: owner });
log(`after: CELO ${c1 - c0}`);
