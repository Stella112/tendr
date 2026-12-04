import "dotenv/config";
import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";
export function buildKey(): Hex {
  const raw = process.env.BUILD_WALLET_PRIVATE_KEY!.trim();
  return (raw.startsWith("0x") ? raw : `0x${raw}`) as Hex;
}
export const account = privateKeyToAccount(buildKey());
export const wallet = createWalletClient({ account, chain: celo, transport: http(process.env.CELO_RPC_URL) });
