import "dotenv/config";
import { createClient, CELO, NATIVE_TOKEN, signerFromPrivateKey, formatQuoteLine } from "@altananetwork/sdk";
import { attributionCode, TOKENS } from "../packages/chain/src/index";
const admin = signerFromPrivateKey(process.env.ALTANA_TEST_OWNER_KEY as `0x${string}`);
const client = createClient({ chains: [CELO], appCode: attributionCode(), agentIdentity: false });
const wallet = await client.createWallet({ signer: admin });
for (const register of [false, true]) {
  try {
    const q = await client.quoteGrantSession({ wallet, signer: admin, sessionSigner: signerFromPrivateKey(process.env.AGENT_SESSION_KEY as `0x${string}`), expiry: Math.floor(Date.now()/1000)+86400, feeToken: NATIVE_TOKEN, register,
      permissions: { calls: [{ to: TOKENS.USDT, signature: "transfer(address,uint256)" }], spend: [{ token: TOKENS.USDT, limit: 200_000n, period: "day" }] } } as any);
    console.log(`register=${register}`, JSON.stringify(q, (_, v) => typeof v === "bigint" ? v.toString() : v).slice(0, 1500));
  } catch (e) { console.log(`register=${register} quote error: ${(e as Error).message.slice(0, 400)}`); }
}
