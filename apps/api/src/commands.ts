// Guardian commands: the owner types (or says) one plain instruction. Fixed rules read it, no model (CLAUDE.md
// rule 10). Anything that moves money or changes records is shown back first and runs only when the owner
// confirms with a second signature; payments then go through the same engine, caps, approvals and C1.
import { spokenAmount, spokenInvoice } from "./drafts";

export type Payee = { mandateId: string; mandateLabel: string; address: string; label: string };
export type ItemRef = { id: string; name: string; unit: string; sellPrice: string | null };
export type Period = "day" | "week" | "month";
export type Command =
  | { kind: "pay"; mandateId: string; payee: string; payeeLabel: string; amount: string; invoiceNumber: string | null; summary: string }
  | { kind: "sale"; itemId: string; itemName: string; qty: number; unitPrice: string; summary: string }
  | { kind: "stockIn"; itemId: string; itemName: string; qty: number; unitCost: string; supplier: string; summary: string }
  | { kind: "report"; period: Period }
  | { kind: "stock"; itemId: string | null }
  | { kind: "unclear"; reason: string };

const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
const STOP = new Set(["ltd", "limited", "and", "the", "co", "of", "for"]);
const keyWords = (label: string) => words(label).trim().split(" ").filter((x) => x.length > 1 && !STOP.has(x));
/** Names whose every key word appears in the text; the longest match wins only if it is the single longest. */
function oneByName<T>(text: string, list: T[], name: (t: T) => string): T | null | "many" {
  const t = words(text);
  const hits = list.filter((x) => { const w = keyWords(name(x)); return w.length > 0 && w.every((k) => t.includes(` ${k} `) || t.includes(` ${k}s `)); });
  if (hits.length <= 1) return hits[0] ?? null;
  const best = Math.max(...hits.map((h) => keyWords(name(h)).length));
  const top = hits.filter((h) => keyWords(name(h)).length === best);
  return top.length === 1 ? top[0] : "many";
}
const money = (v: bigint) => { const n = Number(v) / 1e6; return n.toLocaleString("en-NG", { maximumFractionDigits: 2 }); };
const periodOf = (t: string): Period => /\b(today|day|daily)\b/.test(t) ? "day" : /\b(month|monthly)\b/.test(t) ? "month" : "week";
/** First whole number in the text that is not part of a money amount after "for"/"at"/"₦". */
const firstQty = (t: string) => { const m = t.match(/\b(\d{1,5})\b(?!\s*(k|thousand|million|naira|cngn|,\d))/); return m ? Number(m[1]) : null; };
/** The money figure after "for", "at", "@", "₦" or "price". */
const priceIn = (t: string) => { const m = t.match(/(?:\bfor\b|\bat\b|@|₦|\bprice\b)\s*₦?\s*(\d[\d,]*(?:\.\d{1,6})?\s*(?:k\b|thousand|million)?)/i); return m ? spokenAmount(m[1]) : null; };

export function parseCommand(text: string, ctx: { payees: Payee[]; items: ItemRef[] }): Command {
  const t = text.trim().toLowerCase();
  if (!t) return { kind: "unclear", reason: "Type an instruction." };

  if (/^(pay|send|transfer)\b/.test(t)) {
    const p = oneByName(t, ctx.payees, (x) => x.label);
    if (p === "many") return { kind: "unclear", reason: "That name matches more than one approved payee. Use the full name." };
    if (!p) return { kind: "unclear", reason: "No approved payee with that name. Add them to a mandate first, or check the spelling." };
    const amount = spokenAmount(t.replace(/\b(invoice|inv|receipt)\s*(number|no\.?|#)?\s*[a-z]*[-\s]?\d[\w-]*/gi, ""));
    if (!amount) return { kind: "unclear", reason: "No amount found. Say how much, for example \"pay Mama Bisi 2,000\"." };
    if (/\b(dollar|dollars|usd|usdt)\b/.test(t)) return { kind: "unclear", reason: "Payments go out in naira (cNGN). Give the amount in naira." };
    const invoiceNumber = spokenInvoice(text);
    return { kind: "pay", mandateId: p.mandateId, payee: p.address, payeeLabel: p.label, amount: amount.toString(), invoiceNumber,
      summary: `Pay ${p.label} ₦${money(amount)}${invoiceNumber ? ` for invoice ${invoiceNumber}` : ""}, from "${p.mandateLabel}". Your caps and approval rules still apply.` };
  }

  if (/^(sold|sell|sale|record (a )?sale)\b/.test(t)) {
    const it = oneByName(t, ctx.items, (x) => x.name);
    if (it === "many") return { kind: "unclear", reason: "That matches more than one item. Use the full item name." };
    if (!it) return { kind: "unclear", reason: "No stock item with that name. Add it on the Stock page first." };
    const qty = firstQty(t.replace(/(?:\bfor\b|\bat\b|@|₦|\bprice\b).*/, "")) ?? 1;
    const p = priceIn(t);
    let unit: bigint | null = p === null ? (it.sellPrice ? BigInt(it.sellPrice) : null) : /\b(each|per|a piece|apiece)\b/.test(t) ? p : p / BigInt(qty);
    if (!unit || unit <= 0n) return { kind: "unclear", reason: "No price found. Say the price, for example \"sold 3 bags of rice for 13,500\"." };
    return { kind: "sale", itemId: it.id, itemName: it.name, qty, unitPrice: unit.toString(), summary: `Record a sale: ${qty} ${it.unit} of ${it.name} at ₦${money(unit)} each (₦${money(unit * BigInt(qty))}).` };
  }

  if (/^(bought|received|got|restocked|stock in)\b/.test(t)) {
    const it = oneByName(t, ctx.items, (x) => x.name);
    if (it === "many") return { kind: "unclear", reason: "That matches more than one item. Use the full item name." };
    if (!it) return { kind: "unclear", reason: "No stock item with that name. Add it on the Stock page first." };
    const qty = firstQty(t.replace(/(?:\bfor\b|\bat\b|@|₦|\bprice\b).*/, "")) ?? 0;
    if (!qty) return { kind: "unclear", reason: "How many came in? For example \"received 10 bags of rice from Ade at 4,000 each\"." };
    const p = priceIn(t); const unit = p === null ? null : /\b(each|per|apiece)\b/.test(t) ? p : p / BigInt(qty);
    const sup = text.match(/\bfrom\s+(.+?)(?=\s+(?:for|at|@|₦|price)\b|$)/i)?.[1]?.trim().slice(0, 60);
    if (!unit || !sup) return { kind: "unclear", reason: "Say who it came from and the price, for example \"received 10 bags of rice from Ade at 4,000 each\"." };
    return { kind: "stockIn", itemId: it.id, itemName: it.name, qty, unitCost: unit.toString(), supplier: sup, summary: `Record stock in: ${qty} ${it.unit} of ${it.name} from ${sup} at ₦${money(unit)} each.` };
  }

  if (/\b(how many|in stock|stock|left)\b/.test(t) && !/\b(went out|spent|came in|earned|takings)\b/.test(t)) {
    const it = oneByName(t, ctx.items, (x) => x.name);
    return { kind: "stock", itemId: it && it !== "many" ? it.id : null };
  }
  if (/\b(how much|spent|went out|paid out|came in|earned|takings|report|summary|money)\b/.test(t)) return { kind: "report", period: periodOf(t) };
  return { kind: "unclear", reason: "I can: pay an approved payee (\"pay Mama Bisi 2,000 for invoice 12\"), record a sale (\"sold 3 bags of rice for 13,500\"), record stock in (\"received 10 bags of rice from Ade at 4,000 each\"), show stock (\"how many rice left\") and show money in and out (\"how much went out this week\")." };
}
