// C5b: confirm a payment to the owner's wallet onchain. tendr never holds the money.
import { erc20Abi, parseEventLogs, type Address, type Hex, type PublicClient } from "viem";
import { verifyTx } from "@celo/attribution-tags";

export async function confirmPayment(pc: PublicClient, p: { txHash: Hex; owner: Address; token: Address; code: string }) {
  const rc = await pc.getTransactionReceipt({ hash: p.txHash }).catch(() => null);
  if (!rc) return { ok: false as const, reason: "transaction not found yet; wait a few seconds and try again" };
  if (rc.status !== "success") return { ok: false as const, reason: "transaction failed onchain" };
  const transfers = parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: rc.logs })
    .filter((l) => l.address.toLowerCase() === p.token.toLowerCase() && l.args.to.toLowerCase() === p.owner.toLowerCase());
  if (!transfers.length) return { ok: false as const, reason: "no payment to the owner's wallet in this transaction" };
  const amount = transfers.reduce((s, l) => s + l.args.value, 0n);
  const block = await pc.getBlock({ blockNumber: rc.blockNumber });
  let tag = null;
  for (let i = 0; i < 4 && !tag; i++) { tag = await verifyTx({ client: pc as never, hash: p.txHash }); if (!tag) await new Promise((r) => setTimeout(r, 1500)); }
  return { ok: true as const, payer: transfers[0].args.from, amount, blockTime: Number(block.timestamp), tagged: !!tag?.codes.includes(p.code), tag: tag?.codes.join(",") ?? null };
}

export function nextDue(from: number, every: "day" | "week") { return from + (every === "day" ? 86400 : 7 * 86400); }
