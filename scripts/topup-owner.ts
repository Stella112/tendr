import { parseEther } from "viem";
import { wallet } from "./lib/wallet";
import { publicClient } from "../packages/chain/src/index";
const h = await wallet.sendTransaction({ to: "0xeE74ba886b522bC62415476B9A9B3363C925ef9A", value: parseEther(process.argv[2] ?? "0.7") });
await publicClient().waitForTransactionReceipt({ hash: h });
console.log(`topup tx=${h}`);
