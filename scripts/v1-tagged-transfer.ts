// V1/V2: one tagged zero-value tx from the build EOA to itself, then verifyTx. Prints address and hash only.
import "dotenv/config";
import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";
import { attributionCode, attributionSuffix, publicClient, verifyTag } from "../packages/chain/src/index";

const raw = process.env.BUILD_WALLET_PRIVATE_KEY!.trim();
const account = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
const wallet = createWalletClient({ account, chain: celo, transport: http(process.env.CELO_RPC_URL) });
const pc = publicClient();
const hash = await wallet.sendTransaction({ to: account.address, value: 0n, data: attributionSuffix(attributionCode()) });
console.log(`tx=${hash}`);
const r = await pc.waitForTransactionReceipt({ hash });
console.log(`status=${r.status} block=${r.blockNumber} gasUsed=${r.gasUsed}`);
let tag = null;
for (let i = 0; i < 5 && !tag; i++) { tag = await verifyTag(pc, hash); if (!tag) await new Promise(s => setTimeout(s, 2000)); }
console.log(`verifyTx=${JSON.stringify(tag)}`);
