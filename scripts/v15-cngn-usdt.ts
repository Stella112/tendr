// V15: mainnet round trip through Textile from the Altana test wallet. Maris approved ~$1 (2026-12-05).
// Usage: tsx scripts/v15-cngn-usdt.ts buy   (1.00 USDT -> cNGN)
//        tsx scripts/v15-cngn-usdt.ts sell  (1451 cNGN -> USDT, Textile minimum 1450.51)
import "dotenv/config";
import { appendFileSync } from "node:fs";
import { erc20Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { signerFromPrivateKey } from "@altananetwork/sdk";
import { attributionCode, publicClient, TOKENS, verifyTag } from "@tendr/chain";
import { requestQuote, submitTx } from "@tendr/textile";
import { altanaClient, run } from "@tendr/altana";

const log = (s: string) => { console.log(s); appendFileSync("docs/evidence-v15.log", `${new Date().toISOString()} ${s}\n`); };
const pc = publicClient();
const ownerKey = process.env.ALTANA_TEST_OWNER_KEY as Hex;
const owner = privateKeyToAccount(ownerKey).address;
const client = altanaClient(attributionCode());
const bal = (t: Address) => pc.readContract({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
const tag = async (h: Hex) => { let t = null; for (let i = 0; i < 6 && !t; i++) { t = await verifyTag(pc, h); if (!t) await new Promise((r) => setTimeout(r, 2500)); } return JSON.stringify(t); };

const sell = process.argv[2] === "sell";
const [sellToken, buyToken, amount] = sell ? [TOKENS.cNGN, TOKENS.USDT, 1_451_000_000n] : [TOKENS.USDT, TOKENS.cNGN, 1_000_000n];
const before = { sell: await bal(sellToken), buy: await bal(buyToken) };
if (before.sell < amount) throw new Error(`not enough to sell: have ${before.sell}, need ${amount}`);
const w = await client.createWallet({ signer: signerFromPrivateKey(ownerKey) });
const q = await requestQuote({ chainId: 42220, sellToken, buyToken, sellAmount: amount, taker: owner, maxTakerPays: amount,
  sign: (a) => privateKeyToAccount(ownerKey).signTypedData(a as never) });
log(`${sell ? "cNGN->USDT" : "USDT->cNGN"} quote rfq=${q.rfqId} takerPays=${q.takerPays} buy=${q.buyAmount} expiresAt=${new Date(q.expiresAt).toISOString()}`);
const r = await run(client, { wallet: w, ownerKey }, [{ to: q.approval.to, data: q.approval.data }, { to: q.swap.to, data: q.swap.data }]);
log(`swap via Altana ${JSON.stringify(r)}`);
if (r.ok) {
  log(`submit HTTP ${await submitTx(q.rfqId, q.claimToken, r.txHash)}; verifyTx=${await tag(r.txHash)}`);
  log(`sold ${before.sell - (await bal(sellToken))}, received ${(await bal(buyToken)) - before.buy}`);
}
