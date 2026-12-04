// V4 spike: register the tendr agent on Self Agent ID (Celo mainnet, linked mode).
// The human (Maris) scans the QR with the Self app and a real passport/ID. The generated agent key
// is appended to .env as SELF_AGENT_KEY and never printed. Usage: tsx scripts/v4-self-register.ts <humanAddress>
import { appendFileSync, writeFileSync } from "node:fs";
import { ExpiredSessionError, requestRegistration, verifyAgent } from "@selfxyz/agent-sdk";

const human = process.argv[2];
if (!/^0x[0-9a-fA-F]{40}$/.test(human ?? "")) throw new Error("pass the human wallet address");
const qrPath = new URL("../apps/api/data/self-qr.png", import.meta.url);

const session = await requestRegistration({ mode: "linked", network: "mainnet", humanAddress: human });
const png = await fetch(session.scanUrl);
if (!png.ok) throw new Error(`QR download failed: HTTP ${png.status}`);
writeFileSync(qrPath, Buffer.from(await png.arrayBuffer()));
console.log("QR saved:", qrPath.pathname);
console.log("deepLink:", session.deepLink);
console.log("agentAddress:", session.agentAddress, "expiresAt:", session.expiresAt);
for (const l of session.humanInstructions ?? []) console.log("-", l);

// Network blips must not lose the session: the token rotates inside the session object, so keep polling it.
let r;
for (;;) {
  try { r = await session.waitForCompletion(); break; }
  catch (e) { if (e instanceof ExpiredSessionError) throw e; console.log("poll error, retrying:", (e as Error).message); await new Promise((ok) => setTimeout(ok, 5000)); }
}
console.log("REGISTERED agentId:", r.agentId, "agentAddress:", r.agentAddress);
const key = await session.exportKey();
appendFileSync(new URL("../.env", import.meta.url), `\nSELF_AGENT_KEY=${key}\nSELF_AGENT_ADDRESS=${r.agentAddress}\nSELF_AGENT_ID=${r.agentId}\n`);
console.log("agent key saved to .env as SELF_AGENT_KEY (not printed)");
try { console.log("verifyAgent:", JSON.stringify(await verifyAgent(r.agentAddress, { network: "mainnet" }))); } catch (e) { console.log("verifyAgent failed:", (e as Error).message); }
