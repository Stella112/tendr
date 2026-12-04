// Prints only the build wallet ADDRESS and balances. Never prints the key.
import "dotenv/config";
import { privateKeyToAccount } from "viem/accounts";
import { erc20Abi, formatUnits, type Hex } from "viem";
import { publicClient, TOKENS } from "../packages/chain/src/index";

const raw = process.env.BUILD_WALLET_PRIVATE_KEY?.trim();
if (!raw) { console.log("BUILD_WALLET_PRIVATE_KEY is empty"); process.exit(2); }
const key = (raw.startsWith("0x") ? raw : `0x${raw}`) as Hex;
if (!/^0x[0-9a-fA-F]{64}$/.test(key)) { console.log("BUILD_WALLET_PRIVATE_KEY is not 32 bytes of hex"); process.exit(2); }
const { address } = privateKeyToAccount(key);
const c = publicClient();
const celo = await c.getBalance({ address });
const usdt = await c.readContract({ address: TOKENS.USDT, abi: erc20Abi, functionName: "balanceOf", args: [address] });
const cngn = await c.readContract({ address: TOKENS.cNGN, abi: erc20Abi, functionName: "balanceOf", args: [address] });
console.log(`address=${address} CELO=${formatUnits(celo, 18)} USDT=${formatUnits(usdt, 6)} cNGN=${formatUnits(cngn, 6)}`);
