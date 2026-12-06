// Free wording for Guardian (D45, D48). Only when the fixed rules can't read an instruction and a model is configured
// (llm.ts), the model rewrites it as one of the plain sentences the rules understand. The rules then read that sentence
// against the owner's own payees, items, projects and agreements, and the owner sees the sentence and confirms.
// The model never pays, signs or decides: it can only propose words. Wallet addresses must appear in what the owner
// wrote in this conversation, or the result is refused.
import { askJson, type LlmConfig } from "./llm";

const INTENTS = ["pay", "sale", "stock_in", "report", "stock", "setup", "add_payee", "add_item",
  "project", "project_status", "hold", "resume", "paylink", "owing", "agreement_status", "surplus", "fund", "unknown"] as const;
export type Intent = {
  intent: (typeof INTENTS)[number];
  payee: string | null; amount: string | null; invoice: string | null;
  item: string | null; qty: string | null; unit_price: string | null; total_price: string | null; unit: string | null; restock_at: string | null;
  supplier: string | null; period: "day" | "week" | "month" | null;
  mode: "shop" | "vehicle" | null; operator: string | null; payees: { name: string; address: string }[]; per_payment: string | null; period_cap: string | null;
  name: string | null; address: string | null; wallet_name: string | null;
  contractor?: string | null; verifier?: string | null; stages?: string[]; days?: string | null;
  project?: string | null; asset?: string | null; label?: string | null; every?: "day" | "week" | null; usdt?: string | null;
};
export type Understander = (text: string, ctx: { payees: string[]; items: string[]; wallets: string[]; projects?: string[]; assets?: string[]; history?: string[] }) => Promise<Intent>;

const S = { type: ["string", "null"] } as const;
const FIELDS = ["intent", "payee", "amount", "invoice", "item", "qty", "unit_price", "total_price", "unit", "restock_at", "supplier", "period", "mode", "operator", "payees", "per_payment", "period_cap",
  "name", "address", "wallet_name", "contractor", "verifier", "stages", "days", "project", "asset", "label", "every", "usdt"];
export const SCHEMA = {
  type: "object", additionalProperties: false, required: FIELDS,
  properties: {
    intent: { type: "string", enum: INTENTS },
    payee: S, amount: { ...S, description: "Naira amount as plain digits, e.g. 15000" }, invoice: S,
    item: S, qty: { ...S, description: "Whole number" }, unit_price: S, total_price: S, unit: S, restock_at: S, supplier: S,
    period: { type: ["string", "null"], enum: ["day", "week", "month", null] },
    mode: { type: ["string", "null"], enum: ["shop", "vehicle", null] },
    operator: { ...S, description: "0x wallet of the person who will make payments, copied exactly" },
    payees: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "address"], properties: { name: { type: "string" }, address: { type: "string" } } } },
    per_payment: S, period_cap: S, name: S, address: { ...S, description: "0x wallet copied exactly" }, wallet_name: S,
    contractor: { ...S, description: "0x wallet of the builder, copied exactly" }, verifier: { ...S, description: "0x wallet of the person who checks the work, copied exactly" },
    stages: { type: "array", items: { type: "string" }, description: "Stage amounts in naira as plain digits, in order" }, days: S,
    project: { ...S, description: "Project name, copied from the owner's project list" }, asset: { ...S, description: "Vehicle or asset name, copied from the owner's list" },
    label: { ...S, description: "What a pay link is for, e.g. Keke 003" }, every: { type: ["string", "null"], enum: ["day", "week", null] },
    usdt: { ...S, description: "Dollar amount as plain digits" },
  },
} as const;

export const SYSTEM = `You read one instruction from a Nigerian business owner to their money assistant, Guardian, and fill in the fields.
They may write loose English or Nigerian Pidgin. Amounts are naira as plain digits (15k = 15000, 2.4m = 2400000) unless they say dollars.
Copy names and 0x wallet addresses exactly as written; take names of payees, items, projects and assets from the lists given.
If the latest message answers a question Guardian just asked, combine it with the earlier instruction.
Use null for anything not said. Use intent "unknown" if it is not one of the actions. Never invent addresses or amounts.
Examples:
"abeg settle mama bisi 15k for invoice 12" -> pay, payee "Mama Bisi Stores", amount "15000", invoice "12"
"wetin I spend this week" -> report, period "week"
"how much enter today" -> report, period "day"
"3 rice don go, 13500" -> sale, item "Rice", qty "3", total_price "13500"
"who never remit today" / "which driver no pay" -> owing
"how the house dey" / "where we reach for Mum's house" -> project_status, project "Mum's house"
"stop money for the house make I check am" -> hold, project "Mum's house"
"make dem continue the building" -> resume
"Segun don pay reach how far" -> agreement_status, asset "Keke 003" if that is Segun's asset in the list
"give me link make Keke 003 driver dey pay 9500 every day" -> paylink, label "Keke 003", amount "9500", every "day"
"how much I fit comot without touching restock money" -> surplus
"change 50 dollar to naira" -> fund, usdt "50"`;

export function modelUnderstander(cfg: LlmConfig, fetchImpl?: typeof fetch): Understander {
  return async (text, ctx) => {
    const lines = [
      `Approved payees: ${ctx.payees.join(", ") || "none"}`, `Stock items: ${ctx.items.join(", ") || "none"}`, `Payment wallets: ${ctx.wallets.join(", ") || "none"}`,
      `Projects: ${(ctx.projects ?? []).join(", ") || "none"}`, `Hire assets: ${(ctx.assets ?? []).join(", ") || "none"}`,
      ...(ctx.history?.length ? ["", "Conversation so far:", ...ctx.history] : []), "", `Latest message: ${text}`];
    return askJson<Intent>(cfg, { system: SYSTEM, text: lines.join("\n"), schema: SCHEMA, name: "guardian_intent", maxTokens: 1200 }, fetchImpl);
  };
}

const digits = (v: string | null | undefined) => (v && /^\d[\d,]*(\.\d+)?$/.test(v.trim()) ? v.trim().replace(/,/g, "") : null);
/** Rewrite the model's reading as a sentence the fixed rules understand, or null. Addresses must come from the owner's text. */
export function toSentence(i: Intent, original: string): string | null {
  const said = original.toLowerCase();
  const addrs = [i.operator, i.address, i.contractor, i.verifier, ...(i.payees ?? []).map((p) => p.address)].filter(Boolean) as string[];
  if (addrs.some((a) => !/^0x[0-9a-fA-F]{40}$/.test(a) || !said.includes(a.toLowerCase()))) return null;
  switch (i.intent) {
    case "pay": return i.payee && digits(i.amount) ? `pay ${i.payee} ${digits(i.amount)}${i.invoice ? ` for invoice ${i.invoice}` : ""}` : null;
    case "sale": {
      const q = digits(i.qty) ?? "1";
      if (!i.item) return null;
      return digits(i.unit_price) ? `sold ${q} ${i.item} at ${digits(i.unit_price)} each` : digits(i.total_price) ? `sold ${q} ${i.item} for ${digits(i.total_price)}` : `sold ${q} ${i.item}`;
    }
    case "stock_in": return i.item && digits(i.qty) && i.supplier && (digits(i.unit_price) || digits(i.total_price))
      ? `received ${digits(i.qty)} ${i.item} from ${i.supplier} ${digits(i.unit_price) ? `at ${digits(i.unit_price)} each` : `for ${digits(i.total_price)}`}` : null;
    case "report": return `how much money ${i.period === "day" ? "today" : i.period === "month" ? "this month" : "this week"}`;
    case "stock": return `how many ${i.item ?? ""} left`.replace(/\s+/g, " ");
    case "setup": return i.operator && i.payees.length && digits(i.per_payment) && digits(i.period_cap)
      ? `set up ${i.mode === "vehicle" ? "repairs" : "shop"}: staff ${i.operator}, ${i.payees.map((p) => `${p.name} ${p.address}`).join(", ")}, ${digits(i.per_payment)} per payment, ${digits(i.period_cap)} a ${i.period === "day" ? "day" : "week"}` : null;
    case "add_payee": return i.name && i.address ? `add supplier ${i.name} ${i.address}${i.wallet_name ? ` ${i.wallet_name}` : ""}` : null;
    case "add_item": return i.name ? `add item ${i.name}${i.unit ? `, ${i.unit}` : ""}${digits(i.unit_price) ? `, sell at ${digits(i.unit_price)}` : ""}${digits(i.restock_at) ? `, restock at ${digits(i.restock_at)}` : ""}` : null;
    case "project": {
      const st = (i.stages ?? []).map(digits).filter(Boolean) as string[];
      const name = (i.name ?? i.project ?? "Project").replace(/[:,]/g, " ").trim();
      return i.contractor && i.verifier && st.length >= 2 && st.length <= 4
        ? `create project ${name}: contractor ${i.contractor}, verifier ${i.verifier}, stages ${st.join(", ")}${digits(i.days) ? `, ${digits(i.days)} days` : ""}` : null;
    }
    case "project_status": return i.project ? `how far ${i.project}` : "how far with the project";
    case "hold": return i.project ? `hold ${i.project}` : "hold the project";
    case "resume": return i.project ? `resume ${i.project}` : "resume the project";
    case "paylink": return i.label ? `create ${i.every === "day" ? "daily " : i.every === "week" ? "weekly " : ""}pay link for ${i.label.replace(/,/g, " ")}${digits(i.amount) ? `, ${digits(i.amount)}` : ""}` : null;
    case "owing": return "who owes";
    case "agreement_status": return i.asset ? `how far ${i.asset}` : "how far with the hire agreements";
    case "surplus": return "how much can I withdraw";
    case "fund": return `convert ${digits(i.usdt) ?? ""} dollars to naira`.replace(/\s+/g, " ");
    default: return null;
  }
}
