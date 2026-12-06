// V21 mainnet check: one owner action from the team's registered test wallet with the relay fee paid in USDT.
// The call is a 0 USDT transfer to itself, so the only cost is the fee (quoted ~0.0065 USDT).
import "dotenv/config";
import { createClient, CELO, signerFromPrivateKey } from "@altananetwork/sdk";
import { encodeFunctionData, erc20Abi, createPublicClient, http } from "viem";
import { celo } from "viem/chains";
import { verifyTx } from "@celo/attribution-tags";
const USDT = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e";
const pc = createPublicClient({ chain: celo, transport: http("https://forno.celo.org") });
const client = createClient({ chains: [CELO], appCode: process.env.ATTRIBUTION_CODE!, agentIdentity: false });
const signer = signerFromPrivateKey(process.env.ALTANA_TEST_OWNER_KEY as `0x${string}`);
const wallet = await client.createWallet({ signer });
const bal = (t: `0x${string}`) => pc.readContract({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [wallet.address] });
const [u0, c0] = [await bal(USDT), await pc.getBalance({ address: wallet.address })];
const r = await client.execute({ wallet, signer, feeToken: USDT,
  calls: [{ to: USDT, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [wallet.address, 0n] }) }] });
console.log("status", r.status, "tx", r.transactionHash);
if (r.transactionHash) {
  await pc.waitForTransactionReceipt({ hash: r.transactionHash });
  const [u1, c1] = [await bal(USDT), await pc.getBalance({ address: wallet.address })];
  console.log("USDT spent (6dp):", (u0 - u1).toString(), "CELO spent (wei):", (c0 - c1).toString());
  console.log("tag:", JSON.stringify(await verifyTx({ client: pc as never, hash: r.transactionHash })));
}
