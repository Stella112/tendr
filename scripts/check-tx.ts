// Read-only: decode the attribution tag and token transfers of one tx. Usage: tsx scripts/check-tx.ts <hash>
import { createPublicClient, http, parseEventLogs, erc20Abi } from "viem";
import { celo } from "viem/chains";
import { verifyTx } from "@celo/attribution-tags";
const hash = process.argv[2] as `0x${string}`;
const pc = createPublicClient({ chain: celo, transport: http(process.env.CELO_RPC_URL || "https://forno.celo.org") });
const rc = await pc.getTransactionReceipt({ hash });
const tx = await pc.getTransaction({ hash });
const tag = await verifyTx({ client: pc as never, hash });
const t = parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: rc.logs }).map((l) => `${l.address} ${l.args.from} -> ${l.args.to} ${l.args.value}`);
console.log(JSON.stringify({ status: rc.status, block: rc.blockNumber.toString(), from: tx.from, to: tx.to, type: tx.type, feeCurrency: (tx as any).feeCurrency ?? null, tags: tag?.codes ?? null, transfers: t }, null, 1));
