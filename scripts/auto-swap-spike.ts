// V23 spike: can the agent's session key (not the owner) send a Textile USDT->cNGN swap from the owner's Altana wallet?
// Team test wallet only (ALTANA_TEST_OWNER_KEY). A throwaway session key, allowed only USDT.approve and calls to
// Textile's two Celo settlement contracts, 1.2 USDT a day, 1 hour; revoked at the end. 1 USDT swapped.
// The quote's TakerControl proof is signed by the test owner key here; in the product a Textile API key would
// replace that proof (fx-docs authentication: with a key, takerProof is not checked). Never prints keys.
import "dotenv/config";
import { appendFileSync } from "node:fs";
import { erc20Abi, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { NATIVE_TOKEN, signerFromPrivateKey } from "@altananetwork/sdk";
import { attributionCode, publicClient, TOKENS, verifyTag } from "@tendr/chain";
import { CELO_REACTOR, requestQuote, submitTx } from "@tendr/textile";
import { altanaClient, revokeAgentSession, run } from "@tendr/altana";

const VAULT_EXECUTOR = "0x01b006d5c687bde182aa36F542f1f014144742e2"; // Textile address book, Celo (V20)
const log = (s: string) => { console.log(s); appendFileSync("docs/evidence-auto-swap.log", `${new Date().toISOString()} ${s}\n`); };
const pc = publicClient();
const ownerKey = process.env.ALTANA_TEST_OWNER_KEY as Hex;
const owner = privateKeyToAccount(ownerKey).address;
const client = altanaClient(attributionCode());
const admin = signerFromPrivateKey(ownerKey);
const wallet = await client.createWallet({ signer: admin });
const bal = (t: `0x${string}`) => pc.readContract({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
const [u0, n0, c0] = [await bal(TOKENS.USDT), await bal(TOKENS.cNGN), await pc.getBalance({ address: owner })];
log(`wallet ${owner} USDT ${u0} cNGN ${n0} CELO ${c0}`);
if (u0 < 1_010_000n || c0 < 200_000_000_000_000_000n) { log("stop: test wallet needs 1.01 USDT and 0.2 CELO"); process.exit(1); }

const sessionKey = generatePrivateKey();
const grant = await client.grantSession({
  wallet, signer: admin, sessionSigner: signerFromPrivateKey(sessionKey), expiry: Math.floor(Date.now() / 1000) + 3600,
  feeToken: [TOKENS.USDT, NATIVE_TOKEN], register: false,
  permissions: {
    calls: [{ to: TOKENS.USDT, signature: "approve(address,uint256)" }, { to: CELO_REACTOR }, { to: VAULT_EXECUTOR }],
    spend: [{ token: TOKENS.USDT, limit: 1_200_000n, period: "day" }],
  },
});
log(`grant status=${grant.status} tx=${(grant as any).transactionHash ?? ""}`);

let ok = false;
try {
  const q = await requestQuote({ chainId: 42220, sellToken: TOKENS.USDT, buyToken: TOKENS.cNGN, sellAmount: 1_000_000n, taker: owner, maxTakerPays: 1_000_000n,
    sign: (a) => privateKeyToAccount(ownerKey).signTypedData(a as never) });
  log(`quote rfq=${q.rfqId} takerPays=${q.takerPays} buy=${q.buyAmount} approval.to=${q.approval.to} swap.to=${q.swap.to} expires=${new Date(q.expiresAt).toISOString()}`);
  const r = await run(client, { session: grant as any }, [{ to: q.approval.to, data: q.approval.data }, { to: q.swap.to, data: q.swap.data }]);
  log(`session swap ${JSON.stringify(r)}`);
  if (r.ok) {
    ok = true;
    log(`submit HTTP ${await submitTx(q.rfqId, q.claimToken, r.txHash)}`);
    let t = null; for (let i = 0; i < 6 && !t; i++) { t = await verifyTag(pc, r.txHash); if (!t) await new Promise((s) => setTimeout(s, 2500)); }
    log(`verifyTx ${JSON.stringify(t)}`);
  }
} catch (e: any) { log(`error ${e?.message ?? e}`); }
const rv: any = await revokeAgentSession(client, { ownerKey, session: grant as any });
log(`revoke status=${rv.status} tx=${rv.transactionHash ?? ""}`);
const [u1, n1, c1] = [await bal(TOKENS.USDT), await bal(TOKENS.cNGN), await pc.getBalance({ address: owner })];
log(`after: USDT ${u1 - u0} cNGN +${n1 - n0} CELO ${c1 - c0} ok=${ok}`);
