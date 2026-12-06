// Read-only (V21): can a brand-new Altana wallet's first action, including the one-time KeyStore registration,
// be paid in USDT instead of CELO? Uses a throwaway key that is never funded and never stored; nothing is signed onchain.
import { createClient, CELO, NATIVE_TOKEN, signerFromPrivateKey } from "@altananetwork/sdk";
import { generatePrivateKey } from "viem/accounts";
import { encodeFunctionData, erc20Abi } from "viem";
const USDT = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e";
const client = createClient({ chains: [CELO], appCode: "celo_a31db52de193", agentIdentity: false });
const signer = signerFromPrivateKey(generatePrivateKey());
const wallet = await client.createWallet({ signer });
const calls = [{ to: USDT, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [wallet.address, 0n] }) }] as const;
const show = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 1);
console.log("fee currencies:", show(await client.feeCurrencies()));
for (const [name, feeToken] of [["CELO", NATIVE_TOKEN], ["USDT", USDT]] as const) {
  try { console.log(`quoteExecute feeToken=${name}:`, show(await client.quoteExecute({ wallet, signer, calls: calls as any, feeToken }))); }
  catch (e: any) { console.log(`quoteExecute feeToken=${name}: ERROR`, e?.code ?? "", e?.message ?? e); }
}

// Same quote from the team's already-registered test owner wallet (ALTANA_TEST_OWNER_KEY): fees after setup.
import "dotenv/config";
if (process.env.ALTANA_TEST_OWNER_KEY) {
  const s2 = signerFromPrivateKey(process.env.ALTANA_TEST_OWNER_KEY as `0x${string}`);
  const w2 = await client.createWallet({ signer: s2 });
  const c2 = [{ to: USDT, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [w2.address, 0n] }) }];
  console.log("registered test wallet:", w2.address);
  for (const [name, feeToken] of [["CELO", NATIVE_TOKEN], ["USDT", USDT]] as const) {
    try { console.log(`registered quoteExecute feeToken=${name}:`, show(await client.quoteExecute({ wallet: w2, signer: s2, calls: c2 as any, feeToken }))); }
    catch (e: any) { console.log(`registered quoteExecute feeToken=${name}: ERROR`, e?.code ?? "", e?.message ?? e); }
  }
}
