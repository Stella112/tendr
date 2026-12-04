import { parseEventLogs, erc20Abi, type Hex } from "viem";
import { publicClient } from "../packages/chain/src/index";
const r = await publicClient().getTransactionReceipt({ hash: process.argv[2] as Hex });
for (const l of parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: r.logs })) console.log(`${l.address} ${l.args.from} -> ${l.args.to} ${l.args.value}`);
