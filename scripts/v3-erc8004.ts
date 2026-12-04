// V3: register tendr agent on the Celo ERC-8004 IdentityRegistry (docs.celo.org/build-on-celo/build-with-ai/8004). Tagged.
import { encodeFunctionData, parseEventLogs } from "viem";
import { account, wallet } from "./lib/wallet";
import { attributionCode, publicClient, tagCalldata, verifyTag } from "../packages/chain/src/index";

const REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" as const;
const abi = [
  { type: "function", name: "register", stateMutability: "nonpayable", inputs: [{ name: "agentURI", type: "string" }], outputs: [{ name: "agentId", type: "uint256" }] },
  { type: "event", name: "Registered", inputs: [{ name: "agentId", type: "uint256", indexed: true }, { name: "agentURI", type: "string", indexed: false }, { name: "owner", type: "address", indexed: true }] },
] as const;
const card = {
  type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  name: "tendr",
  description: "Own more. Worry less. An agent that pays only inside owner-set limits on Celo, with every payment reported on Telegram.",
  image: "",
  services: [],
  x402Support: false,
  active: true,
  supportedTrust: ["reputation"],
};
const uri = `data:application/json;base64,${Buffer.from(JSON.stringify(card)).toString("base64")}`;
const pc = publicClient();
const data = tagCalldata(encodeFunctionData({ abi, functionName: "register", args: [uri] }), attributionCode());
await pc.call({ account: account.address, to: REGISTRY, data }); // simulate first
const hash = await wallet.sendTransaction({ to: REGISTRY, data });
console.log(`tx=${hash}`);
const r = await pc.waitForTransactionReceipt({ hash });
const ev = parseEventLogs({ abi, eventName: "Registered", logs: r.logs });
console.log(`status=${r.status} agentId=${ev[0]?.args.agentId} owner=${ev[0]?.args.owner}`);
let tag = null; for (let i = 0; i < 5 && !tag; i++) { tag = await verifyTag(pc, hash); if (!tag) await new Promise(s => setTimeout(s, 2000)); }
console.log(`verifyTx=${JSON.stringify(tag)}`);
