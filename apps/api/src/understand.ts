// Free wording for Guardian (D45). Only when the fixed rules can't read an instruction and ANTHROPIC_API_KEY is set,
// a model rewrites it as one of the plain sentences the rules understand. The rules then read that sentence against
// the owner's own payees and items, and the owner sees the sentence and confirms. The model never pays, signs or
// decides: it can only propose words. Wallet addresses must appear in what the owner wrote, or the result is refused.
import Anthropic from "@anthropic-ai/sdk";

export type Intent = {
  intent: "pay" | "sale" | "stock_in" | "report" | "stock" | "setup" | "add_payee" | "add_item" | "unknown";
  payee: string | null; amount: string | null; invoice: string | null;
  item: string | null; qty: string | null; unit_price: string | null; total_price: string | null; unit: string | null; restock_at: string | null;
  supplier: string | null; period: "day" | "week" | "month" | null;
  mode: "shop" | "vehicle" | null; operator: string | null; payees: { name: string; address: string }[]; per_payment: string | null; period_cap: string | null;
  name: string | null; address: string | null; wallet_name: string | null;
};
export type Understander = (text: string, ctx: { payees: string[]; items: string[]; wallets: string[] }) => Promise<Intent>;

const S = { type: ["string", "null"] } as const;
const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["intent", "payee", "amount", "invoice", "item", "qty", "unit_price", "total_price", "unit", "restock_at", "supplier", "period", "mode", "operator", "payees", "per_payment", "period_cap", "name", "address", "wallet_name"],
  properties: {
    intent: { type: "string", enum: ["pay", "sale", "stock_in", "report", "stock", "setup", "add_payee", "add_item", "unknown"] },
    payee: S, amount: { ...S, description: "Naira amount as plain digits, e.g. 15000" }, invoice: S,
    item: S, qty: { ...S, description: "Whole number" }, unit_price: S, total_price: S, unit: S, restock_at: S, supplier: S,
    period: { type: ["string", "null"], enum: ["day", "week", "month", null] },
    mode: { type: ["string", "null"], enum: ["shop", "vehicle", null] },
    operator: { ...S, description: "0x wallet of the person who will make payments, copied exactly" },
    payees: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "address"], properties: { name: { type: "string" }, address: { type: "string" } } } },
    per_payment: S, period_cap: S, name: S, address: { ...S, description: "0x wallet copied exactly" }, wallet_name: S,
  },
} as const;

export function claudeUnderstander(apiKey: string): Understander {
  const client = new Anthropic({ apiKey, timeout: 30_000, maxRetries: 1 });
  return async (text, ctx) => {
    const res = await client.messages.create({
      model: "claude-opus-5-5", max_tokens: 2000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA as any } },
      system: "You read one instruction from a Nigerian business owner to their money assistant, possibly in Pidgin or loose English, and fill in the fields. Amounts are naira as plain digits (15k = 15000). Copy names and 0x wallet addresses exactly as written. Use null for anything not said. Use intent unknown if it is not one of the listed actions. Never invent addresses or amounts.",
      messages: [{ role: "user", content: `Approved payees: ${ctx.payees.join(", ") || "none"}\nStock items: ${ctx.items.join(", ") || "none"}\nPayment wallets: ${ctx.wallets.join(", ") || "none"}\n\nInstruction: ${text}` }],
    } as any);
    if (res.stop_reason === "refusal") throw new Error("could not read that");
    const block = res.content.find((b: any) => b.type === "text") as any;
    if (!block) throw new Error("could not read that");
    return JSON.parse(block.text) as Intent;
  };
}

const digits = (v: string | null) => (v && /^\d[\d,]*(\.\d+)?$/.test(v.trim()) ? v.trim().replace(/,/g, "") : null);
/** Rewrite the model's reading as a sentence the fixed rules understand, or null. Addresses must come from the owner's text. */
export function toSentence(i: Intent, original: string): string | null {
  const said = original.toLowerCase();
  const addrs = [i.operator, i.address, ...i.payees.map((p) => p.address)].filter(Boolean) as string[];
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
    default: return null;
  }
}
