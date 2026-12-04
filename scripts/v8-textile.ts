// V8: keyless Textile RFQ USDT->cNGN, 1.00 USDT, from the build EOA. Our tag appended to transactions.swap.data.
import { randomBytes } from "node:crypto";
import { erc20Abi, type Hex } from "viem";
import { account, wallet } from "./lib/wallet";
import { attributionCode, publicClient, tagCalldata, TOKENS, verifyTag } from "../packages/chain/src/index";

const API = "https://api.textilecredit.com/v2";
const pc = publicClient();
const chainId = 42220;
const issuedAt = Date.now();
const nonce = `0x${randomBytes(32).toString("hex")}` as Hex;
const signature = await account.signTypedData({
  domain: { name: "Textile Taker Control", version: "1", chainId },
  types: { TakerControl: [{ name: "taker", type: "address" }, { name: "chainId", type: "uint256" }, { name: "nonce", type: "bytes32" }, { name: "issuedAt", type: "uint256" }] },
  primaryType: "TakerControl",
  message: { taker: account.address, chainId: BigInt(chainId), nonce, issuedAt: BigInt(issuedAt) },
});
const res = await fetch(`${API}/rfq/request`, {
  method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(75_000),
  body: JSON.stringify({ chainId, sellToken: TOKENS.USDT, buyToken: TOKENS.cNGN, sellAmount: "1000000", taker: account.address, takerProof: { nonce, issuedAt, signature } }),
});
const body = await res.json() as any;
const q = body?.data?.quote;
console.log(`rfq HTTP ${res.status} status=${body?.data?.status} rfqId=${body?.data?.rfqId} takerPays=${q?.takerPays} buyAmount=${q?.buyAmount} fee=${q?.feeAmount} expiresAt=${q?.expiresAt} reactor=${q?.reactor}`);
if (body?.data?.status !== "quoted") { console.log(JSON.stringify(body).slice(0, 800)); process.exit(1); }
if (BigInt(q.takerPays) > 1_000_000n) throw new Error("takerPays above approved 1.00 USDT");
if (q.reactor.toLowerCase() !== "0xa9aa0a64769cbed4d3b1ceb4df01cde915c235b3") throw new Error(`unexpected reactor ${q.reactor}`);
const { approval, swap } = body.data.transactions;
if (swap.to.toLowerCase() !== q.reactor.toLowerCase()) throw new Error("swap.to != reactor");

const allowance = await pc.readContract({ address: TOKENS.USDT, abi: erc20Abi, functionName: "allowance", args: [account.address, q.reactor] });
if (allowance < BigInt(q.takerPays)) {
  const h = await wallet.sendTransaction({ to: approval.to, data: tagCalldata(approval.data, attributionCode()) });
  await pc.waitForTransactionReceipt({ hash: h }); console.log(`approve tx=${h}`);
}
if (Date.now() > Date.parse(q.expiresAt) - 3000) throw new Error("quote expired before swap; rerun for a new quote");
const before = await pc.readContract({ address: TOKENS.cNGN, abi: erc20Abi, functionName: "balanceOf", args: [account.address] });
const hash = await wallet.sendTransaction({ to: swap.to, data: tagCalldata(swap.data, attributionCode()), value: BigInt(swap.value ?? 0) });
console.log(`swap tx=${hash}`);
const r = await pc.waitForTransactionReceipt({ hash });
const after = await pc.readContract({ address: TOKENS.cNGN, abi: erc20Abi, functionName: "balanceOf", args: [account.address] });
console.log(`swap status=${r.status} cNGN received=${Number(after - before) / 1e6}`);
const sub = await fetch(`${API}/rfq/${body.data.rfqId}/submit`, { method: "POST", headers: { "content-type": "application/json", "X-Rfq-Claim": body.data.claimToken }, body: JSON.stringify({ txHash: hash }) });
console.log(`submit HTTP ${sub.status}`);
let t = null; for (let i = 0; i < 5 && !t; i++) { t = await verifyTag(pc, hash); if (!t) await new Promise(s => setTimeout(s, 2000)); }
console.log(`verifyTx=${JSON.stringify(t)}`);
