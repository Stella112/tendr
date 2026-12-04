import { config } from "dotenv";
config({ path: new URL("../../../.env", import.meta.url) });
import { fileURLToPath } from "node:url";
import type { Address, Hex } from "viem";
import { buildServer, tick } from "./server";

const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} is not set in .env`); return v; };
const { app, db } = buildServer({
  c1: need("C1_ADDRESS") as Address,
  code: need("ATTRIBUTION_CODE"),
  master: need("AGENT_MASTER_KEY") as Hex,
  webDir: process.env.WEB_DIR ?? fileURLToPath(new URL("../../web/dist", import.meta.url)),
});
const port = Number(process.env.PORT ?? 8787);
await app.listen({ port, host: "0.0.0.0" });
console.log(`tendr api on :${port}`);
setInterval(() => tick(db).catch((e) => console.error("tick failed:", e.message)), 60_000);
