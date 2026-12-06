import { config } from "dotenv";
config({ path: new URL("../../../.env", import.meta.url) });
import { fileURLToPath } from "node:url";
import type { Address, Hex } from "viem";
import { buildServer, tick } from "./server";
import { startBot } from "./bot";

const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} is not set in .env`); return v; };
const { app, db, approve, setHold, sweepAll } = buildServer({
  c1: need("C1_ADDRESS") as Address,
  code: need("ATTRIBUTION_CODE"),
  master: need("AGENT_MASTER_KEY") as Hex,
  webDir: process.env.WEB_DIR ?? fileURLToPath(new URL("../../web/dist", import.meta.url)),
});
const base = process.env.PUBLIC_BASE_URL;
const bot = startBot(app, db, { approve, setHold }, process.env.TELEGRAM_BOT_TOKEN, { webhook: !!base?.startsWith("https://"), webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET });
if (!bot) console.log("Telegram: no TELEGRAM_BOT_TOKEN, alerts go to the dashboard only");
const port = Number(process.env.PORT ?? 8787);
await app.listen({ port, host: "0.0.0.0" });
console.log(`tendr api on :${port}`);
if (bot && base?.startsWith("https://")) await bot.api.setWebhook(`${base}/api/telegram/webhook`, { secret_token: process.env.TELEGRAM_WEBHOOK_SECRET });
setInterval(() => tick(db).catch((e) => console.error("tick failed:", e.message)), 60_000);
// Leftover cNGN back to USD₮ (D54): checked every 10 minutes, each wallet at most once every 6 hours.
setInterval(() => sweepAll().catch((e) => console.error("sweep failed:", e.message)), 600_000);
