// Guardian commands: the owner types (or says) one plain instruction. Fixed rules read it, no model (CLAUDE.md
// rule 10). Anything that moves money or changes records is shown back first and runs only when the owner
// confirms with a second signature; payments then go through the same engine, caps, approvals and C1.
import { spokenAmount, spokenInvoice } from "./drafts";

export type Payee = { mandateId: string; mandateLabel: string; address: string; label: string };
export type ItemRef = { id: string; name: string; unit: string; sellPrice: string | null };
export type MandateRef = { id: string; label: string; mode: string };
export type Period = "day" | "week" | "month";
export type Command =
  | { kind: "pay"; mandateId: string; payee: string; payeeLabel: string; amount: string; invoiceNumber: string | null; summary: string }
  | { kind: "sale"; itemId: string; itemName: string; qty: number; unitPrice: string; summary: string }
  | { kind: "stockIn"; itemId: string; itemName: string; qty: number; unitCost: string; supplier: string; summary: string }
  | { kind: "report"; period: Period }
  | { kind: "stock"; itemId: string | null }
  | { kind: "addPayee"; mandateId: string; mandateLabel: string; address: string; label: string; summary: string }
  | { kind: "setup"; mode: "shop" | "vehicle"; label: string; operator: string; payees: { address: string; label: string }[]; perPayment: string; periodCap: string; period: "day" | "week"; summary: string }
  | { kind: "addItem"; name: string; unit: string; sellPrice: string | null; restockAt: number; summary: string }
  | { kind: "unclear"; reason: string };

const ADDR = /0x[0-9a-fA-F]{40}\b/g;
const FILLER = /\b(add|approve|new|a|an|the|supplier|suppliers|payee|garage|mechanic|vendor|called|named|with|wallet|address|is|at|to|and|staff|operator|driver|manager|attendant|my|set|up|setup|create|start|shop|repairs?|for|of|cap|caps|per|payment|week|day|weekly|daily|naira)\b/gi;
const nameBefore = (before: string) => before.replace(/[^A-Za-z0-9 &'.-]/g, " ").replace(FILLER, " ").replace(/\b\d[\d,]*(k|thousand|million)?\b/gi, " ").replace(/\s+/g, " ").trim().split(" ").slice(-4).join(" ");
const amountBefore = (t: string, after: RegExp) => { const m = t.match(new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?\\s*(?:k\\b|thousand|million)?)\\s*(?:naira\\s*|cngn\\s*)?(?:${after.source})`, "i")); return m ? spokenAmount(m[1]) : null; };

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

export function parseCommand(text: string, ctx: { payees: Payee[]; items: ItemRef[]; mandates?: MandateRef[] }): Command {
  const t = text.trim().toLowerCase();
  if (!t) return { kind: "unclear", reason: "Type an instruction." };
  const addrs = [...text.matchAll(ADDR)].map((m) => ({ a: m[0], i: m.index! }));
  const noAddr = t.replace(ADDR, " wallet ");

  if (/^(set ?up|create|start|open|new)\b/.test(t) && /\b(shop|store|supplier|repair|repairs|garage|vehicle|keke|car|bus|truck)\b/.test(t) && addrs.length) {
    const mode = /\b(shop|store|supplier|suppliers)\b/.test(t) ? "shop" : "vehicle";
    const opM = text.match(/\b(staff|operator|driver|manager|attendant|mechanic|cashier)\b[^0-9]{0,30}?(0x[0-9a-fA-F]{40})/i);
    if (!opM) return { kind: "unclear", reason: "Say who will make the payments, with their wallet, for example \"staff 0x…\"." };
    const operator = opM[2];
    const payees = addrs.filter((x) => x.a.toLowerCase() !== operator.toLowerCase()).map((x) => {
      const prev = addrs.filter((y) => y.i < x.i).pop(); const from = prev ? prev.i + 42 : 0;
      return { address: x.a, label: nameBefore(text.slice(from, x.i)) };
    });
    if (!payees.length) return { kind: "unclear", reason: "Name at least one supplier or garage with their wallet, for example \"supplier Mama Bisi 0x…\"." };
    if (payees.some((p) => !p.label)) return { kind: "unclear", reason: "Put a name before each wallet, for example \"supplier Mama Bisi 0x…\"." };
    const perPayment = amountBefore(noAddr, /(?:per|a|each|for each|max per)\s*(?:payment|transaction)/);
    const day = /\b(a|per)\s*day\b|\bdaily\b/.test(noAddr);
    const periodCap = amountBefore(noAddr, /(?:a|per|each)\s*(?:week|day)|weekly|daily/);
    if (!perPayment || !periodCap) return { kind: "unclear", reason: "Give both limits, for example \"5,000 per payment, 20,000 a week\"." };
    if (periodCap < perPayment) return { kind: "unclear", reason: "The weekly (or daily) limit must be at least the per-payment limit." };
    const label = mode === "shop" ? "Shop suppliers" : "Repairs";
    return { kind: "setup", mode, label, operator, payees, perPayment: perPayment.toString(), periodCap: periodCap.toString(), period: day ? "day" : "week",
      summary: `Set up "${label}": ${operator.slice(0, 6)}…${operator.slice(-4)} can pay only ${payees.map((p) => p.label).join(", ")}, up to ₦${money(perPayment)} per payment and ₦${money(periodCap)} a ${day ? "day" : "week"}. This is an onchain transaction from your wallet.` };
  }

  if (/^(add|approve|new)\b/.test(t) && /\b(supplier|payee|garage|mechanic|vendor)\b/.test(t)) {
    if (addrs.length !== 1) return { kind: "unclear", reason: "Give exactly one wallet address, for example \"add supplier Mama Bisi 0x…\"." };
    const label = nameBefore(text.slice(0, addrs[0].i)) || nameBefore(text.slice(addrs[0].i + 42));
    if (!label) return { kind: "unclear", reason: "Give the supplier a name, for example \"add supplier Mama Bisi 0x…\"." };
    const ms = ctx.mandates ?? [];
    if (!ms.length) return { kind: "unclear", reason: "Set up a shop or repair wallet first, for example \"set up shop: staff 0x…, supplier Mama Bisi 0x…, 5,000 per payment, 20,000 a week\"." };
    const named = ms.length === 1 ? ms[0] : oneByName(t, ms, (m) => m.label);
    const byMode = !named || named === "many" ? ms.filter((m) => (/\b(garage|mechanic|repair)\b/.test(t) ? m.mode === "vehicle" : m.mode === "shop")) : [];
    const m = named && named !== "many" ? named : byMode.length === 1 ? byMode[0] : null;
    if (!m) return { kind: "unclear", reason: `Which one? Say the name: ${ms.map((x) => `"${x.label}"`).join(", ")}.` };
    return { kind: "addPayee", mandateId: m.id, mandateLabel: m.label, address: addrs[0].a, label,
      summary: `Approve ${label} (${addrs[0].a.slice(0, 6)}…${addrs[0].a.slice(-4)}) as a payee on "${m.label}". This is an onchain transaction from your wallet.` };
  }

  if (/^(add|new|create)\b/.test(t) && /\b(item|product|stock)\b/.test(t)) {
    const nm = text.match(/\b(?:item|product|stock item|stock)\s*:?\s*([A-Za-z][A-Za-z0-9 '&-]{0,40}?)(?=,|\s+(?:in|sold|sell|sells|at|price|restock|reorder|alert|when)\b|$)/i)?.[1]?.trim();
    if (!nm) return { kind: "unclear", reason: "Name the item, for example \"add item rice, bags, sell at 4,500, restock at 5\"." };
    const unit = t.match(/\b(bags|pcs|pieces|bottles|cartons|crates|tins|packs|kg|litres|liters|sachets|boxes|units)\b/)?.[1] ?? "pcs";
    const sp = t.match(/\b(?:sell(?:s)?(?: at| for)?|price)\s*₦?\s*(\d[\d,]*(?:\.\d+)?\s*(?:k\b|thousand)?)/)?.[1];
    const rs = t.match(/\b(?:restock|reorder|alert)(?: me)?(?: at| when| below| under)?\s*(\d{1,5})\b/)?.[1];
    const sell = sp ? spokenAmount(sp) : null;
    return { kind: "addItem", name: nm.slice(0, 60), unit, sellPrice: sell?.toString() ?? null, restockAt: rs ? Number(rs) : 0,
      summary: `Add stock item "${nm}" (${unit})${sell ? `, selling at ₦${money(sell)}` : ""}${rs ? `, alert me at ${rs} left` : ""}.` };
  }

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
  return { kind: "unclear", reason: "I can: set up a shop or repair wallet (\"set up shop: staff 0x…, supplier Mama Bisi 0x…, 5,000 per payment, 20,000 a week\"), approve a supplier (\"add supplier Ade Foods 0x…\"), add a stock item (\"add item rice, bags, sell at 4,500, restock at 5\"), pay an approved payee (\"pay Mama Bisi 2,000 for invoice 12\"), record a sale (\"sold 3 bags of rice for 13,500\"), record stock in (\"received 10 bags of rice from Ade at 4,000 each\"), show stock (\"how many rice left\") and show money in and out (\"how much went out this week\")." };
}
