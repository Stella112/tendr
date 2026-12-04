// Invoice photo -> draft payment request. The model only READS the photo and fills form fields.
// It never decides, signs or sends: the operator reviews the draft and submits it, and the
// deterministic engine plus C1 decide (CLAUDE.md rule 10). Disabled unless ANTHROPIC_API_KEY is set.
import Anthropic from "@anthropic-ai/sdk";

export type InvoiceRead = { payee_name: string | null; invoice_number: string | null; total: string | null; currency: string | null; line_items: { description: string; amount: string | null }[] };
export type Reader = (imageB64: string, mediaType: string) => Promise<InvoiceRead>;
export const MEDIA = ["image/jpeg", "image/png", "image/webp"] as const;

const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["payee_name", "invoice_number", "total", "currency", "line_items"],
  properties: {
    payee_name: { type: ["string", "null"], description: "Business or person the invoice is FROM (who gets paid)" },
    invoice_number: { type: ["string", "null"] },
    total: { type: ["string", "null"], description: "Grand total as a plain decimal number, no currency sign or commas, e.g. 12500.50" },
    currency: { type: ["string", "null"], description: "Currency code or symbol as written, e.g. NGN, ₦, USD" },
    line_items: { type: "array", items: { type: "object", additionalProperties: false, required: ["description", "amount"], properties: { description: { type: "string" }, amount: { type: ["string", "null"] } } } },
  },
} as const;

export function claudeReader(apiKey: string): Reader {
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
  return async (data, media_type) => {
    const res = await client.messages.create({
      model: "claude-opus-5-5", max_tokens: 4000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA as any } },
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: media_type as (typeof MEDIA)[number], data } },
        { type: "text", text: "Read this invoice or receipt and copy what it says into the fields. Use null for anything you cannot read clearly. Do not guess." },
      ] }],
    } as any);
    if (res.stop_reason === "refusal") throw new Error("the photo could not be read");
    const text = res.content.find((b: any) => b.type === "text") as any;
    if (!text) throw new Error("the photo could not be read");
    return JSON.parse(text.text) as InvoiceRead;
  };
}

/** Deterministic: decimal string -> 6-decimal units, or null if not a clean number. */
export function toUnits(v: string | null): bigint | null {
  if (!v) return null; const s = v.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,6})?$/.test(s)) return null;
  const [i, f = ""] = s.split("."); return BigInt(i) * 1_000_000n + BigInt(f.padEnd(6, "0"));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Deterministic: match the name on the invoice to ONE allowlisted payee label, or nothing. */
export function matchPayee(name: string | null, payees: { address: string; label: string }[]) {
  if (!name) return null; const n = norm(name); if (n.length < 3) return null;
  const hits = payees.filter((p) => { const l = norm(p.label); return l.length >= 3 && (l === n || l.includes(n) || n.includes(l)); });
  return hits.length === 1 ? hits[0] : null;
}

export function buildDraft(read: InvoiceRead, payees: { address: string; label: string }[]) {
  const p = matchPayee(read.payee_name, payees); const amount = toUnits(read.total);
  const notes: string[] = [];
  if (!p) notes.push(read.payee_name ? `"${read.payee_name}" is not one of the approved payees, or matches more than one. Choose the payee yourself.` : "No payee name found. Choose the payee yourself.");
  if (amount === null) notes.push("The total could not be read. Type the amount yourself.");
  if (read.currency && !/ngn|₦|naira|cngn/i.test(read.currency)) notes.push(`The invoice is in ${read.currency}, not naira. Check the amount before you send.`);
  return { payee: p?.address ?? null, payeeLabel: p?.label ?? null, amount: amount?.toString() ?? null, invoiceNumber: read.invoice_number?.slice(0, 60) ?? null, read, notes };
}
