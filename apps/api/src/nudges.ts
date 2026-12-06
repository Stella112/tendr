// Proactive Guardian: what the agent tells the owner without being asked. Deterministic: every message comes from
// recorded state (stock, pay links, agreements, credit, projects, approvals, agent key, protected money). No model.
// Actions only fill the Guardian box (the owner still sees a preview and confirms), open a page, or share a link.
export type Mode = "shop" | "hire" | "diaspora" | "all";
export type Action = { label: string; fill?: string; href?: string; share?: string };
export type Nudge = { id: string; mode: Mode; tone: "bad" | "info" | "good"; text: string; actions: Action[] };

export type NudgeInput = {
  now: number;
  base: string; // public origin for shared links, e.g. https://gettendr.xyz
  session: { expiry: number; revoked: boolean } | null;
  needsAgent: boolean; // the owner has mandates or projects the agent would act on
  items: { id: string; name: string; unit: string; restockAt: number; onHand: number; standingPayee: string | null;
    last: { supplier: string; unitCost: bigint; qty: number } | null }[];
  payees: { label: string }[];
  pending: { id: string; payeeLabel: string; amount: bigint; symbol: string; reason: string | null }[];
  paylinks: { id: string; label: string; every: string | null; nextDue: number | null; expected: bigint | null; symbol: string }[];
  agreements: { id: string; asset: string; confirmed: boolean; status: string; arrears: bigint; symbol: string; paylinkId: string }[];
  credits: { id: string; customer: string; outstanding: bigint; due: number; settled: boolean; state: string; symbol: string; paylinkId: string }[];
  projects: { id: string; name: string; held: boolean; stages: { idx: number; amount: bigint; state: string }[] }[];
  shortfall: bigint | null; // protected money minus balance, when positive
};

export const naira = (v: bigint, symbol = "cNGN") => {
  const n = (Number(v) / 1e6).toLocaleString("en-NG", { maximumFractionDigits: 2 });
  return symbol === "USDT" ? `$${n}` : `₦${n}`;
};
const days = (s: number) => Math.max(1, Math.round(s / 86400));
const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
/** The approved payee whose name matches a free-text supplier name (all key words of one side in the other). */
export function payeeFor(supplier: string, payees: { label: string }[]) {
  const s = words(supplier); const hits = payees.filter((p) => { const l = words(p.label); const kw = (x: string) => x.trim().split(" ").filter((w) => w.length > 2);
    const a = kw(l); const b = kw(s); return (a.length && a.every((w) => s.includes(` ${w} `))) || (b.length && b.every((w) => l.includes(` ${w} `))); });
  return hits.length === 1 ? hits[0].label : null;
}

export function nudges(x: NudgeInput): Nudge[] {
  const out: Nudge[] = []; const now = x.now;
  const payLink = (id: string) => `${x.base}/#/pay/${id}`;

  // Agent permission: without a live key nothing runs on its own.
  if (x.needsAgent && (!x.session || x.session.revoked))
    out.push({ id: "key-off", mode: "all", tone: "bad", text: "I can't pay or release anything on my own yet: the agent key is off. Give me a limited key (caps and approved payees still apply).", actions: [{ label: "Open wallet", href: "#/app/wallet" }] });
  else if (x.session && !x.session.revoked && x.session.expiry - now < 48 * 3600)
    out.push({ id: `key-exp-${x.session.expiry}`, mode: "all", tone: "info", text: `My key expires ${x.session.expiry <= now ? "now" : `in ${((h) => `${h} hour${h > 1 ? "s" : ""}`)(Math.max(1, Math.round((x.session.expiry - now) / 3600)))}`}. After that, staff requests and stage releases wait.`, actions: [{ label: "Open wallet", href: "#/app/wallet" }] });

  for (const r of x.pending)
    out.push({ id: `pend-${r.id}`, mode: "all", tone: "bad", text: `Waiting for you: ${naira(r.amount, r.symbol)} to ${r.payeeLabel}.${r.reason ? ` ${r.reason[0].toUpperCase()}${r.reason.slice(1)}.` : ""}`, actions: [{ label: "Review", href: "#/app/guardian" }] });

  if (x.shortfall !== null && x.shortfall > 0n)
    out.push({ id: `short-${x.shortfall}`, mode: "all", tone: "bad", text: `Your protected money is ${naira(x.shortfall)} more than your naira balance. I will block payments that dip into it until you add money or lower a reserve.`, actions: [{ label: "Protected money", href: "#/reserves" }] });

  // Shop: low stock, with the last supplier and price, and a ready payment if that supplier is approved.
  for (const it of x.items.filter((i) => i.restockAt > 0 && i.onHand <= i.restockAt)) {
    const head = `${it.name} is low: ${it.onHand} ${it.unit} left (your level is ${it.restockAt}).`;
    if (it.standingPayee) { out.push({ id: `low-${it.id}-${it.onHand}`, mode: "shop", tone: "info", text: `${head} Your automatic order to ${it.standingPayee} runs when the next sale is recorded.`, actions: [] }); continue; }
    const p = it.last ? payeeFor(it.last.supplier, x.payees) : null;
    const total = it.last ? it.last.unitCost * BigInt(it.last.qty) : 0n;
    const tail = it.last ? ` ${it.last.supplier} supplied your last ${it.last.qty} ${it.unit} at ${naira(it.last.unitCost)} each (${naira(total)}).` : "";
    const actions: Action[] = p && total > 0n ? [{ label: "Prepare restock payment", fill: `pay ${p} ${(Number(total) / 1e6).toFixed(0)} for invoice RESTOCK-${it.name.toUpperCase().replace(/[^A-Z0-9]+/g, "-").slice(0, 20)}` }]
      : [{ label: "Record stock in", fill: `received 10 ${it.unit} of ${it.name} from ${it.last?.supplier ?? "…"} at ${it.last ? (Number(it.last.unitCost) / 1e6).toFixed(0) : "…"} each` }];
    out.push({ id: `low-${it.id}-${it.onHand}`, mode: "shop", tone: "bad", text: `${head}${tail}${p && total > 0n ? " Shall I prepare the payment? You will see it before it goes." : ""}`, actions });
  }

  // Shop: customer credit past its due date.
  for (const c of x.credits.filter((c) => c.state === "Approved" && !c.settled && c.due < now))
    out.push({ id: `credit-${c.id}`, mode: "shop", tone: "bad", text: `${c.customer} owes ${naira(c.outstanding, c.symbol)} on credit, due ${days(now - c.due)} day${days(now - c.due) > 1 ? "s" : ""} ago.`,
      actions: [{ label: "Send repay link", share: `Hello ${c.customer}, please pay ${naira(c.outstanding, c.symbol)} here: ${payLink(c.paylinkId)}` }] });

  // Hire: agreements behind or not yet signed.
  const agreementLinks = new Set(x.agreements.map((a) => a.paylinkId));
  for (const a of x.agreements) {
    if (!a.confirmed) out.push({ id: `sign-${a.id}`, mode: "hire", tone: "info", text: `${a.asset}: the operator has not signed the agreement yet. Payments are tracked once they sign.`, actions: [{ label: "Send agreement", share: `Please read and sign the agreement for ${a.asset}: ${x.base}/#/a/${a.id}` }] });
    else if ((a.status === "Overdue" || a.status === "Grace") && a.arrears > 0n)
      out.push({ id: `behind-${a.id}-${a.arrears}`, mode: "hire", tone: a.status === "Overdue" ? "bad" : "info", text: `${a.asset} is ${naira(a.arrears, a.symbol)} behind${a.status === "Grace" ? " (still inside the grace you agreed)" : ""}.`,
        actions: [{ label: "Send pay link", share: `Hello, ${a.asset} is ${naira(a.arrears, a.symbol)} behind. Pay here: ${payLink(a.paylinkId)}` }, { label: "Show progress", fill: `how far ${a.asset}` }] });
  }
  // Hire/shop: expected pay-ins that are late (agreements and credit links are covered above).
  for (const l of x.paylinks.filter((l) => l.every && l.nextDue !== null && l.nextDue < now && !agreementLinks.has(l.id)))
    out.push({ id: `late-${l.id}-${l.nextDue}`, mode: "hire", tone: "bad", text: `"${l.label}": the ${l.every === "day" ? "daily" : "weekly"} pay-in${l.expected ? ` of ${naira(l.expected, l.symbol)}` : ""} is late by ${days(now - l.nextDue!)} day${days(now - l.nextDue!) > 1 ? "s" : ""}.`,
      actions: [{ label: "Send pay link", share: `Hello, your ${l.every === "day" ? "daily" : "weekly"} payment for ${l.label}${l.expected ? ` (${naira(l.expected, l.symbol)})` : ""} is due. Pay here: ${payLink(l.id)}` }] });

  // Diaspora: stage events that need the owner or the verifier.
  for (const p of x.projects) {
    const claimed = p.stages.find((s) => s.state === "Claimed");
    const confirmed = p.stages.find((s) => s.state === "Confirmed");
    if (claimed) out.push({ id: `claimed-${p.id}-${claimed.idx}`, mode: "diaspora", tone: "info", text: `${p.name}: the contractor says stage ${claimed.idx + 1} (${naira(claimed.amount)}) is done. I release it only after your verifier signs.`,
      actions: [{ label: "Send to verifier", share: `Please check stage ${claimed.idx + 1} of ${p.name} on site, then confirm here: ${x.base}/#/verify/${p.id}` }] });
    if (confirmed && p.held) out.push({ id: `heldconf-${p.id}-${confirmed.idx}`, mode: "diaspora", tone: "bad", text: `${p.name}: your verifier confirmed stage ${confirmed.idx + 1} (${naira(confirmed.amount)}), but releases are on hold.`,
      actions: [{ label: "Resume and release", fill: `resume ${p.name}` }] });
    else if (p.held) out.push({ id: `held-${p.id}`, mode: "diaspora", tone: "info", text: `${p.name} is on hold. I will not release any stage until you resume it.`, actions: [{ label: "Resume", fill: `resume ${p.name}` }] });
  }
  return out;
}

/** One opening line: what came in today and what the agent did on its own in the last 24 hours. */
export function greeting(g: { inCount: number; inAmount: bigint; paid: number; released: number; restock: number; blocked: number }) {
  const parts: string[] = [];
  parts.push(g.inCount ? `${g.inCount} payment${g.inCount > 1 ? "s" : ""} came in today (${naira(g.inAmount)}).` : "No payments have come in through tendr today.");
  const did = [g.paid && `made ${g.paid} payment${g.paid > 1 ? "s" : ""}`, g.released && `released ${g.released} project stage${g.released > 1 ? "s" : ""}`, g.restock && `placed ${g.restock} restock order${g.restock > 1 ? "s" : ""}`].filter(Boolean);
  if (did.length) parts.push(`In the last 24 hours I ${did.length > 1 ? `${did.slice(0, -1).join(", ")} and ${did[did.length - 1]}` : did[0]} inside your rules.`);
  if (g.blocked) parts.push(`I blocked ${g.blocked} request${g.blocked > 1 ? "s" : ""} that broke your rules.`);
  return parts.join(" ");
}
