// Chain helpers for tendr. Every external fact here is recorded in docs/VERIFIED.md.
import {
  createPublicClient,
  concat,
  erc20Abi,
  http,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { celo } from "viem/chains";
import { toDataSuffix, fromDataSuffix, verifyTx, type DecodedSuffix } from "@celo/attribution-tags";

export const CELO_CHAIN_ID = 42220 as const;

/** Token addresses from the Textile address book and track page; checked onchain by scripts/v0-readonly.ts (VERIFIED V0). */
export const TOKENS = {
  USDT: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
  cNGN: "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f",
} as const satisfies Record<string, Address>;

export function publicClient(rpcUrl = process.env.CELO_RPC_URL ?? "https://forno.celo.org"): PublicClient {
  return createPublicClient({ chain: celo, transport: http(rpcUrl, { retryCount: 3 }) }) as PublicClient;
}

/** Reads the attribution code; refuses to run without one so no counted tx can go out untagged. */
export function attributionCode(env: NodeJS.ProcessEnv = process.env): string {
  const code = env.ATTRIBUTION_CODE?.trim();
  if (!code) throw new Error("ATTRIBUTION_CODE is not set: no counted transaction may be sent untagged");
  return code;
}

export function attributionSuffix(code: string): Hex {
  return toDataSuffix(code);
}

/** Appends our ERC-8021 suffix to calldata. Refuses to double-tag (indexers read only the last tag). */
export function tagCalldata(data: Hex, code: string): Hex {
  if (fromDataSuffix(data)) throw new Error("calldata already carries an ERC-8021 tag");
  return concat([data, toDataSuffix(code)]);
}

/** Decodes the tag from a mined tx (EOA, ERC-4337 or relayed intent). null = untagged or RPC failure. */
export async function verifyTag(client: PublicClient, hash: Hex): Promise<DecodedSuffix | null> {
  return verifyTx({ client: client as never, hash });
}

export async function readToken(client: PublicClient, token: Address) {
  const [symbol, decimals] = await Promise.all([
    client.readContract({ address: token, abi: erc20Abi, functionName: "symbol" }),
    client.readContract({ address: token, abi: erc20Abi, functionName: "decimals" }),
  ]);
  return { symbol, decimals };
}

export { fromDataSuffix };
