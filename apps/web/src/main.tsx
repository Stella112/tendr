import { StrictMode, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { getAddress, isAddress, type Address, type Hex } from "viem";
import "./styles.css";
import { api, balanceOf, config, fmt, forgetOwnerKey, newOwnerKey, ownerAccount, ownerKey, ownerSigned, parse6, pc, payTagged, phoneSigned, phoneWallet, scan, setOwnerKey, short } from "./lib";
import { createMandate, createProject, executeSwap, grantAgent, payRefund, quoteCngnToUsdt, quoteUsdtToCngn, revokeAgent } from "./owner";

const REPORT = "https://github.com/Stella112/tendr/issues/new";

function useRoute() {
  const [h, setH] = useState(location.hash.slice(1) || "/");
  useEffect(() => { const f = () => setH(location.hash.slice(1) || "/"); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const path = (location.pathname !== "/" ? location.pathname : h).split("/").filter(Boolean);
  return path;
}
const go = (p: string) => { location.hash = p; };

function useAction<T>() {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [res, setRes] = useState<T | null>(null);
  const run = async (f: () => Promise<T>) => { setBusy(true); setErr(""); try { setRes(await f()); } catch (e) { setErr(nice(e)); } finally { setBusy(false); } };
  return { busy, err, res, run, setRes };
}
function nice(e: unknown) {
  const m = (e as Error)?.message ?? String(e);
  if (/User rejected|denied/i.test(m)) return "You cancelled in your wallet.";
  if (/insufficient_funds|Not enough CELO|asset deficits/i.test(m)) return "Not enough CELO in the owner wallet to pay network fees. Add CELO and try again.";
  return m.length > 300 ? `${m.slice(0, 300)}…` : m;
}
function useLoad<T>(f: () => Promise<T>, deps: unknown[] = []) {
  const [d, setD] = useState<T | null>(null); const [err, setErr] = useState(""); const [n, setN] = useState(0);
  useEffect(() => { setErr(""); f().then(setD).catch((e) => setErr(nice(e))); }, [...deps, n]);
  return { d, err, reload: () => setN(n + 1) };
}
const Err = ({ m }: { m: string }) => m ? <div className="err">{m} <a href={REPORT} target="_blank">Report a problem</a></div> : null;
const Ok = ({ children }: { children: ReactNode }) => <div className="ok">{children}</div>;
const Tx = ({ h }: { h?: string | null }) => h ? <a href={scan(h)} target="_blank">view on Celoscan</a> : null;
function Field(p: { label: string; value: string; set: (v: string) => void; ph?: string; type?: string }) {
  return <><label>{p.label}</label><input value={p.value} placeholder={p.ph} type={p.type ?? "text"} inputMode={p.type === "number" ? "decimal" : undefined} onChange={(e) => p.set(e.target.value)} /></>;
}
const asAddr = (v: string, name: string): Address => { if (!isAddress(v.trim())) throw new Error(`${name}: not a valid wallet address`); return getAddress(v.trim()); };

// ---------------- Owner ----------------
function OwnerSetup({ done }: { done: () => void }) {
  const [k, setK] = useState(""); const a = useAction<string>();
  return <div className="card">
    <h1>Your owner wallet</h1>
    <p className="mut">Your owner key stays in this browser. tendr's server never sees it. Write the backup down somewhere safe: if you lose it, you lose control of the wallet.</p>
    {!a.res && <button onClick={() => a.run(async () => newOwnerKey())}>Create a new owner wallet</button>}
    {a.res && <div className="card"><b>Your backup key. Write it down now and keep it private.</b><code style={{ wordBreak: "break-all", display: "block", margin: "8px 0" }}>{a.res}</code>
      <p className="mut">Anyone with this key controls the wallet. tendr cannot recover it for you.</p>
      <button onClick={done}>I have written it down</button></div>}
    <Field label="Or paste an existing owner key" value={k} set={setK} ph="0x…" type="password" />
    <button className="secondary" onClick={() => a.run(async () => { setOwnerKey(k.trim() as Hex); done(); return null as any; })}>Use this key</button>
    <p className="mut">A new Altana wallet on Celo needs about 11 CELO once for its onchain registration, plus small fees for each action (0.1–0.3 CELO in our tests).</p>
    <Err m={a.err} />
  </div>;
}

function Dashboard() {
  const [has, setHas] = useState(!!ownerKey());
  const acct = ownerAccount();
  const { d, err, reload } = useLoad(async () => {
    if (!acct) return null;
    const c = await config();
    const [o, celo, cngn, usdt] = await Promise.all([api(`/api/owner/${acct.address}`), pc.getBalance({ address: acct.address }), balanceOf(c.tokens.cNGN, acct.address), balanceOf(c.tokens.USDT, acct.address)]);
    return { o, celo, cngn, usdt };
  }, [has]);
  const g = useAction<string | undefined>(); const tg = useAction<string>();
  if (!has || !acct) return <OwnerSetup done={() => setHas(true)} />;
  const s = d?.o.session;
  return <>
    <div className="card">
      <div className="mut">Owner wallet</div><code>{acct.address}</code>
      {d && <div className="row"><span>{fmt(d.cngn)} cNGN</span><span>{fmt(d.usdt)} USDT</span><span>{fmt(d.celo, 18).slice(0, 6)} CELO</span></div>}
      {d && d.celo < 300000000000000000n && <div className="err">Low CELO: add CELO so tendr can pay network fees.</div>}
    </div>
    <nav><a className="btn" href="#/new/project">New project</a><a className="btn" href="#/new/vehicle">Vehicle</a><a className="btn" href="#/new/shop">Shop</a></nav>
    <nav><a className="btn secondary" href="#/fund">Fund: USDT → cNGN</a><a className="btn secondary" href="#/new/paylink">New pay link</a></nav>
    <nav><a className="btn secondary" href="#/new/agreement">Hire-purchase / rental</a><a className="btn secondary" href="#/report">Money in and out</a></nav>
    <nav><a className="btn secondary" href="#/shop">Shop credit and refunds</a><a className="btn secondary" href="#/reserves">Protect money</a><a className="btn secondary" href={`#/stock/${ownerAccount()?.address}`}>Stock</a></nav>
    <div className="card">
      <h2>Agent key</h2>
      {s && !s.revoked ? <p>Active until {new Date(s.expiry * 1000).toLocaleString()}</p> : <p className="mut">{s?.revoked ? "Revoked." : "Not granted yet."} The agent can only call tendr's payment contract, never move tokens directly.</p>}
      {(!s || s.revoked) && <button disabled={g.busy} onClick={() => g.run(() => grantAgent(7).then((t) => { reload(); return t; }))}>{g.busy ? "Granting…" : "Grant agent key (7 days)"}</button>}
      {s && !s.revoked && <button className="danger" disabled={g.busy} onClick={() => g.run(() => revokeAgent().then((t) => { reload(); return t; }))}>{g.busy ? "Revoking…" : "Revoke agent key (one transaction)"}</button>}
      {g.res && <Ok>Done. <Tx h={g.res} /></Ok>}<Err m={g.err} />
    </div>
    <div className="card">
      <h2>Telegram</h2>
      {d?.o.telegramLinked ? <p>Linked. Alerts go to Telegram.</p> : <>
        <button className="secondary" disabled={tg.busy} onClick={() => tg.run(async () => (await api("/api/telegram/code", await ownerSigned("telegram-code", {}))).code)}>Get a link code</button>
        {tg.res && <Ok>Send <b>/start {tg.res}</b> to the tendr bot within 15 minutes.</Ok>}<Err m={tg.err} /></>}
    </div>
    <Err m={err} />
    {d?.o.projects.map((p: any) => <a key={p.id} className="card" style={{ display: "block", color: "inherit", textDecoration: "none" }} href={`#/project/${p.id}`}>
      <b>{p.name}</b> <span className="pill">Project</span><div className="mut">{p.stages.filter((x: any) => x.state === "Released").length}/{p.stages.length} stages released{p.held ? " · on hold" : ""}</div></a>)}
    {d?.o.mandates.map((m: any) => <a key={m.id} className="card" style={{ display: "block", color: "inherit", textDecoration: "none" }} href={`#/mandate/${m.id}`}>
      <b>{m.label}</b> <span className="pill">{m.mode}</span><div className="mut">{fmt(m.per_payment_cap)} per payment · {fmt(m.period_cap)} per {m.period}</div></a>)}
    {d?.o.agreements?.map((g: any) => <a key={g.id} className="card" style={{ display: "block", color: "inherit", textDecoration: "none" }} href={`#/a/${g.id}`}>
      <b>{g.asset}</b> <span className="pill">{g.kind}</span><div className="mut">{fmt(g.progress.paid)} {g.symbol} paid{g.progress.percent !== null ? ` · ${g.progress.percent}%` : ""} · {g.progress.status}{g.confirmed ? "" : " · waiting for operator"}</div></a>)}
    {d?.o.paylinks.map((l: any) => <div key={l.id} className="card"><b>{l.label}</b> <span className="pill">pay link</span>
      <div className="mut">{l.expected_amount ? `${fmt(l.expected_amount)} expected ` : ""}{l.every ? `every ${l.every}` : ""}</div><code>{location.origin}/#/pay/{l.id}</code></div>)}
    {!!d?.o.requests.filter((r: any) => r.state === "PendingApproval").length && <div className="card"><h2>Waiting for you</h2>
      {d.o.requests.filter((r: any) => r.state === "PendingApproval").map((r: any) => <Approve key={r.request_id} r={r} done={reload} />)}</div>}
    {d && (d.o.creditPolicies.length || d.o.credits.length || d.o.refunds.length || d.o.mandates.some((m: any) => m.mode === "shop")) ? <ShopControls o={d.o} reload={reload} /> : null}
    <div className="card"><h2>Activity</h2>{d?.o.events.map((e: any, i: number) => <div key={i} className="row"><span>{e.detail}</span><Tx h={e.tx_hash} /></div>)}{d && !d.o.events.length && <p className="mut">Nothing yet.</p>}</div>
    <button className="secondary" onClick={() => { if (confirm("Remove the owner key from this browser? Make sure you have the backup.")) { forgetOwnerKey(); setHas(false); } }}>Remove key from this browser</button>
  </>;
}
function Approve({ r, done }: { r: any; done: () => void }) {
  const a = useAction<any>();
  return <div className="row"><span>{fmt(r.amount)} to {short(r.payee)}</span>
    <button style={{ width: "auto", marginTop: 0, padding: "8px 14px" }} disabled={a.busy} onClick={() => a.run(async () => { const x = await api(`/api/requests/${r.request_id.slice(0, 10)}/approve`, await ownerSigned("approve", {})); done(); return x; })}>{a.busy ? "…" : "Approve"}</button><Err m={a.err} /></div>;
}

function NewProject() {
  const [f, setF] = useState({ name: "", contractor: "", verifier: "", s1: "", s2: "", s3: "", s4: "", days: "30" });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const a = useAction<any>();
  return <div className="card"><h1>New building project</h1>
    <p className="mut">The contractor and verifier you set here can never be changed. Money goes only to the contractor, one stage at a time, only after the verifier signs.</p>
    <Field label="Project name" value={f.name} set={set("name")} ph="Mum's house, Enugu" />
    <Field label="Contractor wallet" value={f.contractor} set={set("contractor")} ph="0x…" />
    <Field label="Verifier wallet (the person who checks the work)" value={f.verifier} set={set("verifier")} ph="0x…" />
    {(["s1", "s2", "s3", "s4"] as const).map((k, i) => <Field key={k} label={`Stage ${i + 1} amount (cNGN)${i > 1 ? ", optional" : ""}`} value={f[k]} set={set(k)} type="number" />)}
    <Field label="Days the project stays open" value={f.days} set={set("days")} type="number" />
    <button disabled={a.busy} onClick={() => a.run(() => createProject({ name: f.name || "Project", contractor: asAddr(f.contractor, "Contractor"), verifier: asAddr(f.verifier, "Verifier"),
      amounts: [f.s1, f.s2, f.s3, f.s4].filter((x) => x.trim()).map(parse6), days: Number(f.days) || 30 }))}>{a.busy ? "Creating… (about 20 s)" : "Create project"}</button>
    {a.res && <Ok>Project created. <Tx h={a.res.tx} /> <a href={`#/project/${a.res.id}`}>Open it</a></Ok>}<Err m={a.err} /></div>;
}

function NewMandate({ mode }: { mode: "vehicle" | "shop" }) {
  const v = mode === "vehicle";
  const [f, setF] = useState({ label: v ? "Vehicle repairs" : "Shop suppliers", operator: "", payee: "", payeeLabel: v ? "Garage" : "Supplier", per: "", cap: "", period: v ? "week" : "day", threshold: "", days: "30", invoice: "yes" });
  const set = (k: keyof typeof f) => (x: string) => setF({ ...f, [k]: x });
  const a = useAction<any>();
  return <div className="card"><h1>{v ? "Vehicle repair wallet" : "Shop supplier wallet"}</h1>
    <p className="mut">{v ? "Your repair operator can pay only approved garages, inside a weekly cap." : "Your staff can pay only approved suppliers, inside the caps. Customer takings go to your wallet through pay links."}</p>
    <Field label="Name" value={f.label} set={set("label")} />
    <Field label={v ? "Repair operator wallet" : "Staff wallet"} value={f.operator} set={set("operator")} ph="0x…" />
    <Field label={`Approved ${v ? "garage" : "supplier"} wallet`} value={f.payee} set={set("payee")} ph="0x…" />
    <Field label="Its name" value={f.payeeLabel} set={set("payeeLabel")} />
    <Field label="Most per payment (cNGN)" value={f.per} set={set("per")} type="number" />
    <Field label="Most per period (cNGN)" value={f.cap} set={set("cap")} type="number" />
    <label>Period</label><select value={f.period} onChange={(e) => set("period")(e.target.value)}><option value="day">Day</option><option value="week">Week</option></select>
    <Field label="Ask me first above (cNGN)" value={f.threshold} set={set("threshold")} type="number" />
    <label>Require an invoice number with every payment</label><select value={f.invoice} onChange={(e) => set("invoice")(e.target.value)}><option value="yes">Yes (duplicates blocked)</option><option value="no">No</option></select>
    <Field label="Days it stays open" value={f.days} set={set("days")} type="number" />
    <button disabled={a.busy} onClick={() => a.run(() => createMandate({ mode, label: f.label, operator: asAddr(f.operator, "Operator"), payees: [{ address: asAddr(f.payee, "Payee"), label: f.payeeLabel }],
      perPayment: parse6(f.per), periodCap: parse6(f.cap), period: f.period as "day" | "week", threshold: parse6(f.threshold || f.per), days: Number(f.days) || 30, budget: parse6(f.cap) * 4n, requireInvoice: f.invoice === "yes" }))}>{a.busy ? "Creating…" : "Create"}</button>
    {a.res && <Ok>Created. <Tx h={a.res.tx} /> Share the operator link: <code>{location.origin}/#/op/{a.res.id}</code></Ok>}<Err m={a.err} /></div>;
}

function Fund() {
  const [amt, setAmt] = useState("1"); const q = useAction<any>(); const s = useAction<Hex>();
  const [left, setLeft] = useState(0);
  useEffect(() => { if (!q.res) return; const t = setInterval(() => setLeft(Math.max(0, Math.floor((q.res.expiresAt - Date.now()) / 1000))), 500); return () => clearInterval(t); }, [q.res]);
  return <div className="card"><h1>Fund: USDT → cNGN</h1>
    <p className="mut">Textile FX converts the USDT in your owner wallet to cNGN. Minimum 1 USDT. The quote is firm for about a minute.</p>
    <Field label="USDT to convert" value={amt} set={setAmt} type="number" />
    <button className="secondary" disabled={q.busy} onClick={() => { s.setRes(null); q.run(() => quoteUsdtToCngn(parse6(amt))); }}>{q.busy ? "Getting quote…" : "Get quote"}</button>
    <Err m={q.err} />
    {q.res && <div className="card"><div className="big">{fmt(q.res.buyAmount)} cNGN</div><div className="mut">fee {fmt(q.res.fee)} USDT · {left > 0 ? `expires in ${left}s` : "expired, get a new quote"}</div>
      <button disabled={s.busy || left <= 3} onClick={() => s.run(async () => { const tx = await executeSwap(q.res); await api("/api/alerts/funded", await ownerSigned("funded", { text: `${amt} USDT → ${fmt(q.res.buyAmount)} cNGN`, txHash: tx })); return tx; })}>{s.busy ? "Converting…" : "Convert now"}</button></div>}
    {s.res && <Ok>Converted. <Tx h={s.res} /></Ok>}<Err m={s.err} /></div>;
}

function NewPaylink() {
  const [f, setF] = useState({ label: "", amount: "", every: "day", token: "cNGN" }); const a = useAction<string>();
  return <div className="card"><h1>New pay link</h1>
    <p className="mut">The payer pays your wallet directly. tendr never holds the money and only sees payments made through this link.</p>
    <Field label="What is it for" value={f.label} set={(v) => setF({ ...f, label: v })} ph="Keke daily remittance, Musa" />
    <label>Token</label><select value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })}><option>cNGN</option><option>USDT</option></select>
    <Field label="Expected amount (optional)" value={f.amount} set={(v) => setF({ ...f, amount: v })} type="number" />
    <label>Expected every</label><select value={f.every} onChange={(e) => setF({ ...f, every: e.target.value })}><option value="">No schedule</option><option value="day">Day</option><option value="week">Week</option></select>
    <button disabled={a.busy} onClick={() => a.run(async () => (await api("/api/paylinks", await ownerSigned("create-paylink", { label: f.label, token: f.token, expectedAmount: f.amount ? parse6(f.amount).toString() : undefined, every: f.every || undefined }))).id)}>Create link</button>
    {a.res && <Ok>Share this link: <code>{location.origin}/#/pay/{a.res}</code></Ok>}<Err m={a.err} /></div>;
}

function MandateView({ id }: { id: string }) {
  const { d, err } = useLoad(() => api(`/api/mandates/${id}`), [id]);
  return <div className="card">{d && <><h1>{d.label}</h1>
    <div className="row"><span>Per payment</span><b>{fmt(d.per_payment_cap)} cNGN</b></div>
    <div className="row"><span>Per {d.period}</span><b>{fmt(d.period_cap)} cNGN</b></div>
    <div className="row"><span>Ask owner above</span><b>{fmt(d.approval_threshold)} cNGN</b></div>
    <div className="row"><span>Operator</span><code>{short(d.operator)}</code></div>
    <div className="row"><span>Invoice required</span><span>{d.require_invoice ? "Yes" : "No"}</span></div>
    <div className="row"><span>Open until</span><span>{new Date(d.expiry * 1000).toLocaleDateString()}</span></div>
    <h2>Approved payees</h2>{d.payees.map((p: any) => <div className="row" key={p.address}><span>{p.label}</span><code>{short(p.address)}</code></div>)}
    <p className="mut">Operator link: <code>{location.origin}/#/op/{d.id}</code></p></>}<Err m={err} /></div>;
}

function ProjectView({ id }: { id: string }) {
  const { d, err, reload } = useLoad(() => api(`/api/projects/${id}`), [id]); const h = useAction<any>();
  return <div className="card">{d && <><h1>{d.name}</h1>
    <div className="row"><span>Contractor</span><code>{short(d.contractor)}</code></div><div className="row"><span>Verifier</span><code>{short(d.verifier)}</code></div>
    <h2>Stages</h2>{d.stages.map((s: any) => <div className="row" key={s.idx}><span>Stage {s.idx + 1}: {fmt(s.amount)} cNGN</span><span><span className="pill">{s.state}</span> <Tx h={s.tx_hash} /></span></div>)}
    {ownerAccount()?.address.toLowerCase() === d.owner && <button className="secondary" disabled={h.busy} onClick={() => h.run(async () => { const r = await api(`/api/projects/${id}/hold`, await ownerSigned("hold", { held: !d.held })); reload(); return r; })}>{d.held ? "Resume releases" : "Hold releases"}</button>}
    <p className="mut">Contractor link: <code>{location.origin}/#/claim/{id}</code></p>
    <p className="mut">Verifier link: <code>{location.origin}/#/verify/{id}</code></p></>}<Err m={err || h.err} /></div>;
}


function NewAgreement() {
  const [f, setF] = useState({ kind: "hire-purchase", asset: "", operator: "", total: "", instalment: "", every: "day", grace: "2", maintenance: "shared", token: "cNGN" });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const a = useAction<any>();
  return <div className="card"><h1>New asset agreement</h1>
    <p className="mut">For a car, keke, bus, boat or equipment someone else runs. The operator pays your wallet directly through a pay link. Both of you see the same progress. Completing payments does not by itself transfer legal ownership.</p>
    <label>Type</label><select value={f.kind} onChange={(e) => set("kind")(e.target.value)}><option value="hire-purchase">Hire-purchase</option><option value="rent-to-own">Rent-to-own</option><option value="rental">Rental (no end amount)</option></select>
    <Field label="Asset" value={f.asset} set={set("asset")} ph="Keke 003, Toyota Sienna ABC-123" />
    <Field label="Operator wallet (driver or renter)" value={f.operator} set={set("operator")} ph="0x…" />
    <label>Token</label><select value={f.token} onChange={(e) => set("token")(e.target.value)}><option>cNGN</option><option>USDT</option></select>
    {f.kind !== "rental" && <Field label={`Total price (${f.token})`} value={f.total} set={set("total")} type="number" />}
    <Field label={`Instalment (${f.token})`} value={f.instalment} set={set("instalment")} type="number" />
    <label>Paid every</label><select value={f.every} onChange={(e) => set("every")(e.target.value)}><option value="day">Day</option><option value="week">Week</option></select>
    <Field label="Grace: missed instalments before it counts as overdue" value={f.grace} set={set("grace")} type="number" />
    <label>Who pays for maintenance</label><select value={f.maintenance} onChange={(e) => set("maintenance")(e.target.value)}><option value="owner">Owner</option><option value="operator">Operator</option><option value="shared">Shared</option></select>
    <button disabled={a.busy} onClick={() => a.run(async () => api("/api/agreements", await ownerSigned("create-agreement", { kind: f.kind, asset: f.asset, operator: asAddr(f.operator, "Operator"), token: f.token,
      total: f.kind === "rental" ? undefined : parse6(f.total).toString(), instalment: parse6(f.instalment).toString(), every: f.every, grace: Number(f.grace) || 0, maintenance: f.maintenance })))}>{a.busy ? "Creating…" : "Create agreement"}</button>
    {a.res && <Ok>Created. Send the operator this link to read and confirm the terms: <code>{location.origin}/#/a/{a.res.id}</code></Ok>}<Err m={a.err} /></div>;
}

function AgreementView({ id }: { id: string }) {
  const { d, err, reload } = useLoad(() => api(`/api/agreements/${id}`), [id]); const c = useAction<any>(); const b = useAction<any>();
  const [brk, setBrk] = useState("1");
  const isOwner = !!d && ownerAccount()?.address.toLowerCase() === d.owner;
  const p = d?.progress;
  const label: Record<string, string> = { Completed: "Completed", OnTrack: "On track", Grace: "Behind, within grace", Overdue: "Overdue", NotStarted: "Not started" };
  return <div className="card">{d && <><h1>{d.asset}</h1><span className="pill">{d.kind}</span> <span className="pill">{label[p.status]}</span> {!d.confirmed && <span className="pill">waiting for operator</span>}
    {p.percent !== null && <div style={{ background: "#e6efe9", borderRadius: 8, height: 14, margin: "12px 0" }}><div style={{ width: `${p.percent}%`, background: "#145c3a", height: 14, borderRadius: 8 }} /></div>}
    <div className="row"><span>Paid</span><b>{fmt(p.paid)} {d.symbol}{p.percent !== null ? ` (${p.percent}%)` : ""}</b></div>
    {p.outstanding !== null && <div className="row"><span>Outstanding</span><b>{fmt(p.outstanding)} {d.symbol}</b></div>}
    <div className="row"><span>Instalment</span><span>{fmt(d.instalment)} {d.symbol} every {d.every}</span></div>
    <div className="row"><span>Instalments due so far</span><span>{p.periodsDue}{p.periodsTotal !== null ? ` of ${p.periodsTotal}` : ""}</span></div>
    {p.arrears !== "0" && <div className="row"><span>Behind by</span><b>{fmt(p.arrears)} {d.symbol}</b></div>}
    {p.lastPaymentPartial && <p className="mut">The last payment was a partial instalment.</p>}
    <div className="row"><span>Approved breaks</span><span>{d.breaks} {d.every}(s)</span></div>
    <div className="row"><span>Maintenance paid by</span><span>{d.maintenance}</span></div>
    <a className="btn" href={`#/pay/${d.paylink_id}`}>Pay an instalment</a>
    <h2>Terms</h2><p className="mut" style={{ fontSize: 14 }}>{d.terms}</p>
    {!d.confirmed && !isOwner && <button disabled={c.busy} onClick={() => c.run(async () => { const r = await api(`/api/agreements/${id}/confirm`, await phoneSigned("confirm-agreement", { termsHash: d.terms_hash })); reload(); return r; })}>{c.busy ? "Waiting for signature…" : "I am the operator: I agree to these terms"}</button>}
    {isOwner && <><Field label="Approve a break (instalments not counted as due)" value={brk} set={setBrk} type="number" />
      <button className="secondary" disabled={b.busy} onClick={() => b.run(async () => { const r = await api(`/api/agreements/${id}/break`, await ownerSigned("agreement-break", { periods: Number(brk) })); reload(); return r; })}>Approve break</button></>}
    <p className="mut">Share this page with the operator: <code>{location.origin}/#/a/{id}</code></p></>}<Err m={err || c.err || b.err} /></div>;
}


function ReportPage() {
  const acct = ownerAccount(); const [period, setPeriod] = useState("week");
  const { d, err } = useLoad(async () => acct ? api(`/api/owner/${acct.address}/report?period=${period}`) : null, [period]);
  if (!acct) return <div className="card"><p>Set up your owner wallet first. <a href="#/">Home</a></p></div>;
  return <div className="card"><h1>Money in and out</h1>
    <p className="mut">Only payments that went through tendr: pay-link payments to you, and payments and stage releases made by the agent. Not formal accounting.</p>
    <select value={period} onChange={(e) => setPeriod(e.target.value)}><option value="day">Today</option><option value="week">This week</option><option value="month">This month</option></select>
    {d && <>{Object.entries(d.byToken).map(([t, v]: any) => <div key={t} className="card"><b>{t}</b>
      <div className="row"><span>In</span><b>{fmt(v.in)}</b></div><div className="row"><span>Out</span><b>{fmt(v.out)}</b></div>
      <div className="row"><span>Net</span><b>{v.net.startsWith("-") ? `-${fmt(v.net.slice(1))}` : fmt(v.net)}</b></div></div>)}
      {!Object.keys(d.byToken).length && <p className="mut">No payments in this period.</p>}
      {!!d.byUnit.length && <h2>By asset, project or shop</h2>}
      {d.byUnit.map((u: any) => <div key={u.unit + u.symbol} className="row"><span>{u.unit}</span><span>+{fmt(u.in)} / -{fmt(u.out)} {u.symbol}</span></div>)}
      {!!d.entries.length && <h2>Payments</h2>}
      {d.entries.map((e: any, i: number) => <div key={i} className="row"><span>{new Date(e.at * 1000).toLocaleDateString()} {e.unit}: {e.what}</span><span>{e.dir === "in" ? "+" : "-"}{fmt(e.amount)} {e.symbol} <Tx h={e.tx} /></span></div>)}</>}
    <Err m={err} /></div>;
}


function ShopControls({ o, reload }: { o: any; reload: () => void }) {
  const [f, setF] = useState({ staff: "", total: "", per: "" }); const p = useAction<any>(); const x = useAction<any>();
  const pendingCredits = o.credits.filter((c: any) => c.state === "PendingApproval");
  const openCredits = o.credits.filter((c: any) => c.state === "Approved" && !c.settled);
  const pendingRefunds = o.refunds.filter((r: any) => r.state === "PendingApproval");
  return <div className="card"><h2>Shop: credit and refunds</h2>
    {o.creditPolicies.map((c: any) => <div key={c.staff} className="row"><span>Staff {short(c.staff)}</span><span>{fmt(c.total_cap)} total · {fmt(c.per_customer_cap)} per customer</span></div>)}
    <Field label="Staff wallet allowed to sell on credit" value={f.staff} set={(v) => setF({ ...f, staff: v })} ph="0x…" />
    <Field label="Total credit limit (cNGN)" value={f.total} set={(v) => setF({ ...f, total: v })} type="number" />
    <Field label="Limit per customer (cNGN)" value={f.per} set={(v) => setF({ ...f, per: v })} type="number" />
    <button className="secondary" disabled={p.busy} onClick={() => p.run(async () => { const r = await api("/api/credit-policy", await ownerSigned("credit-policy", { staff: asAddr(f.staff, "Staff"), totalCap: parse6(f.total).toString(), perCustomerCap: parse6(f.per).toString() })); reload(); return r; })}>Save credit limits</button>
    <Err m={p.err} />
    <p className="mut">Staff page: <code>{location.origin}/#/staff/{o.wallet ?? ownerAccount()?.address}</code></p>
    {!!pendingCredits.length && <h2>Credit sales waiting for you</h2>}
    {pendingCredits.map((c: any) => <div key={c.id} className="row"><span>{fmt(c.amount)} {c.symbol} to {c.customer} ({c.reason})</span><span>
      <button style={{ width: "auto", padding: "6px 10px", marginTop: 0 }} onClick={() => x.run(async () => { const r = await api(`/api/credits/${c.id}/decide`, await ownerSigned("decide-credit", { approve: true })); reload(); return r; })}>Approve</button>{" "}
      <button className="secondary" style={{ width: "auto", padding: "6px 10px", marginTop: 0 }} onClick={() => x.run(async () => { const r = await api(`/api/credits/${c.id}/decide`, await ownerSigned("decide-credit", { approve: false })); reload(); return r; })}>Reject</button></span></div>)}
    {!!openCredits.length && <h2>Customers who owe you</h2>}
    {openCredits.map((c: any) => <div key={c.id} className="row"><span>{c.customer}: {fmt(c.outstanding)} {c.symbol} of {fmt(c.amount)}{c.due * 1000 < Date.now() ? " · overdue" : ""}</span><a href={`#/pay/${c.paylink_id}`}>repay link</a></div>)}
    {!!pendingRefunds.length && <h2>Refunds waiting for you</h2>}
    {pendingRefunds.map((r: any) => <div key={r.id} className="row"><span>{fmt(r.amount)} back to {short(r.payer)}: {r.reason}</span><span>
      <button style={{ width: "auto", padding: "6px 10px", marginTop: 0 }} disabled={x.busy} onClick={() => x.run(async () => { const t = await payRefund(r); reload(); return t; })}>{x.busy ? "…" : "Pay refund"}</button>{" "}
      <button className="secondary" style={{ width: "auto", padding: "6px 10px", marginTop: 0 }} onClick={() => x.run(async () => { const t = await api(`/api/refunds/${r.id}/reject`, await ownerSigned("reject-refund", {})); reload(); return t; })}>Reject</button></span></div>)}
    <Err m={x.err} /></div>;
}

function ShopPage() {
  const acct = ownerAccount();
  const { d, err, reload } = useLoad(async () => acct ? api(`/api/owner/${acct.address}`) : null, []);
  if (!acct) return <div className="card"><p>Set up your owner wallet first. <a href="#/">Home</a></p></div>;
  return <>{d && <ShopControls o={d} reload={reload} />}<Err m={err} /></>;
}

function StaffPage({ owner }: { owner: string }) {
  const [c, setC] = useState({ customer: "", amount: "", days: "7" }); const [r, setR] = useState({ receipt: "", amount: "", reason: "" });
  const a = useAction<any>(); const b = useAction<any>();
  return <><div className="card"><h1>Sell on credit</h1><p className="mut">For staff the owner named. Over your limits, the owner must approve. The customer repays through their own link, straight to the owner.</p>
    <Field label="Customer name" value={c.customer} set={(v) => setC({ ...c, customer: v })} ph="Mama Nkechi" />
    <Field label="Amount (cNGN)" value={c.amount} set={(v) => setC({ ...c, amount: v })} type="number" />
    <Field label="Days to repay" value={c.days} set={(v) => setC({ ...c, days: v })} type="number" />
    <button disabled={a.busy} onClick={() => a.run(async () => api("/api/credits", await phoneSigned("record-credit", { owner, customer: c.customer, amount: parse6(c.amount).toString(), dueDays: Number(c.days) || 7 })))}>{a.busy ? "Sending…" : "Record credit sale"}</button>
    {a.res && <Ok>{a.res.state === "Approved" ? "Recorded." : `Sent to the owner: ${a.res.reason}.`} Customer's repay link: <code>{location.origin}/#/pay/{a.res.paylink_id}</code></Ok>}<Err m={a.err} /></div>
    <div className="card"><h1>Ask for a refund</h1><p className="mut">Only for a payment made through tendr. The refund goes back to the same wallet, never more than was paid. The owner approves and pays it.</p>
    <Field label="Receipt number (from the receipt link)" value={r.receipt} set={(v) => setR({ ...r, receipt: v })} ph="a1b2c3d4" />
    <Field label="Amount (cNGN)" value={r.amount} set={(v) => setR({ ...r, amount: v })} type="number" />
    <Field label="Reason" value={r.reason} set={(v) => setR({ ...r, reason: v })} ph="Item returned" />
    <button className="secondary" disabled={b.busy} onClick={() => b.run(async () => api("/api/refunds", await phoneSigned("request-refund", { receiptId: r.receipt.trim(), amount: parse6(r.amount).toString(), reason: r.reason })))}>{b.busy ? "Sending…" : "Request refund"}</button>
    {b.res && <Ok>Sent to the owner for approval.</Ok>}<Err m={b.err} /></div></>;
}


function StockPage({ owner }: { owner: string }) {
  const isOwner = ownerAccount()?.address.toLowerCase() === owner?.toLowerCase();
  const sign = (action: string, body: unknown) => isOwner ? ownerSigned(action, body) : phoneSigned(action, body);
  const [period, setPeriod] = useState("week");
  const { d, err, reload } = useLoad(() => api(`/api/owner/${owner}/stock?period=${period}`), [owner, period]);
  const [ni, setNi] = useState({ name: "", unit: "pcs", restock: "", price: "" }); const [m, setM] = useState({ itemId: "", kind: "sale", qty: "", cost: "", supplier: "", price: "" });
  const a = useAction<any>(); const b = useAction<any>();
  const item = d?.items.find((i: any) => i.id === m.itemId);
  return <>{d && <div className="card"><h1>Stock</h1>
      {!d.items.length && <p className="mut">No items yet.</p>}
      {d.items.map((i: any) => <div key={i.id} className="card"><div className="row"><b>{i.name}</b><span className="pill">{i.onHand} {i.unit}{i.low ? " · restock" : ""}</span></div>
        {i.suppliers.map((s: any, k: number) => <div key={s.supplier} className="row"><span className="mut">{k === 0 && i.suppliers.length > 1 ? "Cheapest: " : ""}{s.supplier}</span><span>{fmt(s.unitCost)} cNGN each</span></div>)}
        {i.order_mandate ? <p className="mut">Automatic order: {i.order_qty} {i.unit} at {fmt(i.order_unit_cost)} cNGN each when stock reaches {i.restock_at}.</p> : null}
        {isOwner && <AutoOrder item={i} owner={owner} done={reload} />}</div>)}
      <h2>Sales against takings</h2>
      <label>Period</label><select value={period} onChange={(e) => setPeriod(e.target.value)}><option value="day">Today</option><option value="week">This week</option><option value="month">This month</option></select>
      <div className="row"><span>Sales recorded by staff</span><b>{fmt(d.recordedSales)} cNGN</b></div>
      <div className="row"><span>Takings confirmed onchain (shop pay links)</span><b>{fmt(d.takings)} cNGN</b></div>
      <div className="row"><span>Difference</span><b>{d.difference.startsWith("-") ? "-" + fmt(d.difference.slice(1)) : fmt(d.difference)} cNGN</b></div>
      <p className="mut">tendr can't see cash or bank transfers, so a gap can be cash sales. It is a prompt to ask, not proof of loss.</p></div>}
    {d && !!d.items.length && <div className="card"><h1>Record stock</h1>
      <label>Item</label><select value={m.itemId} onChange={(e) => setM({ ...m, itemId: e.target.value })}><option value="">Choose…</option>{d.items.map((i: any) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
      <label>What happened</label><select value={m.kind} onChange={(e) => setM({ ...m, kind: e.target.value })}><option value="sale">Sold</option><option value="in">Stock came in</option><option value="count">I counted it</option></select>
      <Field label={m.kind === "count" ? `How many are there now${item ? ` (${item.unit})` : ""}` : `Quantity${item ? ` (${item.unit})` : ""}`} value={m.qty} set={(v) => setM({ ...m, qty: v })} type="number" />
      {m.kind === "in" && <><Field label="Supplier" value={m.supplier} set={(v) => setM({ ...m, supplier: v })} /><Field label="Cost per unit (cNGN)" value={m.cost} set={(v) => setM({ ...m, cost: v })} type="number" /></>}
      {m.kind === "sale" && <Field label={`Price per unit (cNGN)${item?.sell_price ? `, usual ${fmt(item.sell_price)}` : ""}`} value={m.price} set={(v) => setM({ ...m, price: v })} type="number" />}
      <button disabled={a.busy || !m.itemId || m.qty === ""} onClick={() => a.run(async () => { const r = await api("/api/stock", await sign("stock-move", { itemId: m.itemId, kind: m.kind, qty: Number(m.qty),
        ...(m.kind === "in" ? { supplier: m.supplier, unitCost: parse6(m.cost).toString() } : {}), ...(m.kind === "sale" && m.price ? { price: parse6(m.price).toString() } : {}) })); reload(); return r; })}>{a.busy ? "Saving…" : "Save"}</button>
      {a.res && <Ok>Saved. {a.res.onHand} left.{a.res.order ? ` Automatic restock order: ${a.res.order.state}${a.res.order.reason ? ` (${a.res.order.reason})` : ""}.` : ""}</Ok>}<Err m={a.err} /></div>}
    {isOwner && <div className="card"><h1>Add an item</h1>
      <Field label="Name" value={ni.name} set={(v) => setNi({ ...ni, name: v })} ph="Rice 50kg" />
      <Field label="Unit" value={ni.unit} set={(v) => setNi({ ...ni, unit: v })} ph="bags" />
      <Field label="Alert me when stock is at or below" value={ni.restock} set={(v) => setNi({ ...ni, restock: v })} type="number" />
      <Field label="Usual selling price (cNGN, optional)" value={ni.price} set={(v) => setNi({ ...ni, price: v })} type="number" />
      <button className="secondary" disabled={b.busy || !ni.name} onClick={() => b.run(async () => { const r = await api("/api/items", await ownerSigned("create-item", { name: ni.name, unit: ni.unit, restockAt: Number(ni.restock) || 0, sellPrice: ni.price ? parse6(ni.price).toString() : undefined })); reload(); return r; })}>Add item</button>
      <p className="mut">Staff page: <code>{location.origin}/#/stock/{owner}</code></p><Err m={b.err} /></div>}
    <Err m={err} /></>;
}

function AutoOrder({ item, owner, done }: { item: any; owner: string; done: () => void }) {
  const [open, setOpen] = useState(false); const { d } = useLoad(async () => open ? api(`/api/owner/${owner}`) : null, [open]);
  const [f, setF] = useState({ mandateId: item.order_mandate ?? "", payee: item.order_payee ?? "", qty: item.order_qty ? String(item.order_qty) : "", cost: item.order_unit_cost ? fmt(item.order_unit_cost) : "" });
  const a = useAction<any>(); const m = d?.mandates.find((x: any) => x.id === f.mandateId);
  if (!open) return <button className="secondary" onClick={() => setOpen(true)}>{item.order_mandate ? "Change automatic order" : "Order automatically when low"}</button>;
  const send = (b: any) => a.run(async () => { const r = await api(`/api/items/${item.id}/auto-order`, await ownerSigned("item-auto-order", b)); done(); return r; });
  return <div className="card"><p className="mut">When stock reaches {item.restock_at}, tendr pays this order to your supplier from the chosen mandate. Its caps, approval threshold and protected money still apply. Record the stock when it arrives.</p>
    <label>Pay from</label><select value={f.mandateId} onChange={(e) => setF({ ...f, mandateId: e.target.value, payee: "" })}><option value="">Choose…</option>{d?.mandates.map((x: any) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
    <label>Supplier</label><select value={f.payee} onChange={(e) => setF({ ...f, payee: e.target.value })}><option value="">Choose…</option>{m?.payees.map((p: any) => <option key={p.address} value={p.address}>{p.label}</option>)}</select>
    <Field label={`How many ${item.unit} to order`} value={f.qty} set={(v) => setF({ ...f, qty: v })} type="number" />
    <Field label="Agreed price per unit (cNGN)" value={f.cost} set={(v) => setF({ ...f, cost: v })} type="number" />
    <button disabled={a.busy || !f.mandateId || !f.payee || !f.qty || !f.cost} onClick={() => send({ mandateId: f.mandateId, payee: f.payee, qty: Number(f.qty), unitCost: parse6(f.cost).toString() })}>{a.busy ? "Saving…" : "Save automatic order"}</button>
    {item.order_mandate && <button className="secondary" disabled={a.busy} onClick={() => send({ off: true })}>Turn off</button>}
    {a.res && <Ok>{a.res.auto ? `Saved. Each order: ${fmt(a.res.orderTotal)} cNGN.` : "Turned off."}</Ok>}<Err m={a.err} /></div>;
}

const MIN_CNGN = 1_450_510_000n; // Textile /v2/rfq/levels minSellAmount for cNGN to USDT, read 2026-12-05 (V15); the quote re-checks it
function ConvertSurplus({ surplus, done }: { surplus: bigint; done: () => void }) {
  const [amt, setAmt] = useState(""); const q = useAction<any>(); const s = useAction<string>();
  const want = amt ? parse6(amt) : 0n; const left = q.res ? Math.max(0, Math.round((q.res.expiresAt - Date.now()) / 1000)) : 0;
  const [, tick] = useState(0); useEffect(() => { if (!q.res) return; const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, [q.res]);
  const problem = !amt ? "" : want > surplus ? "That is more than your surplus. Protected money and unreleased stages stay in cNGN." : want < MIN_CNGN ? `Textile's minimum is ${fmt(MIN_CNGN)} cNGN (about $1).` : "";
  return <div className="card"><h2>Convert surplus to USDT</h2><p className="mut">Only surplus can be converted here. Textile FX swaps it in one tagged transaction from your wallet.</p>
    <Field label={`Amount (cNGN), up to ${fmt(surplus)}`} value={amt} set={(v) => { setAmt(v); q.setRes(null); }} type="number" />
    {problem && <p className="err">{problem}</p>}
    <button className="secondary" disabled={q.busy || !amt || !!problem} onClick={() => { s.setRes(null); q.run(() => quoteCngnToUsdt(want)); }}>{q.busy ? "Getting quote…" : "Get quote"}</button>
    {q.res && !s.res && <div className="card"><div className="row"><span>You get</span><b>{fmt(q.res.buyAmount)} USDT</b></div><div className="row"><span>Fee (in cNGN)</span><span>{fmt(q.res.fee)}</span></div><p className="mut">Quote valid for {left}s.</p>
      <button disabled={s.busy || left <= 3} onClick={() => s.run(async () => { const tx = await executeSwap(q.res); await api("/api/alerts/funded", await ownerSigned("funded", { text: `Surplus converted: ${amt} cNGN → ${fmt(q.res.buyAmount)} USDT`, txHash: tx })); done(); return tx; })}>{s.busy ? "Converting…" : "Convert now"}</button></div>}
    {s.res && <Ok>Converted. <Tx h={s.res} /></Ok>}<Err m={q.err || s.err} /></div>;
}

function ReservesPage() {
  const acct = ownerAccount();
  const { d, err, reload } = useLoad(async () => acct ? Promise.all([api(`/api/owner/${acct.address}/allocation`), api(`/api/owner/${acct.address}`)]) : null, []);
  const [rows, setRows] = useState<{ name: string; amount: string; mandateId: string }[] | null>(null);
  const a = useAction<any>();
  useEffect(() => { if (d && rows === null) { const c = d[0].find((x: any) => x.symbol === "cNGN");
    setRows(c.reserves.length ? c.reserves.map((r: any) => ({ name: r.name, amount: fmt(r.amount), mandateId: r.mandateId ?? "" })) : [{ name: "restocking", amount: "", mandateId: "" }, { name: "operating", amount: "", mandateId: "" }, { name: "emergency", amount: "", mandateId: "" }]); } }, [d]);
  if (!acct) return <div className="card"><p>Set up your owner wallet first. <a href="#/">Home</a></p></div>;
  return <>{d && d[0].map((t: any) => <div key={t.symbol} className="card"><h2>{t.symbol}</h2>
      <div className="row"><span>In your wallet</span><b>{t.balance === null ? "?" : fmt(t.balance)}</b></div>
      {t.reserves.map((r: any) => <div key={r.name} className="row"><span>Protected: {r.name}{r.mandateId ? ` (for ${r.mandateId})` : ""}</span><span>{fmt(r.amount)}</span></div>)}
      {t.stageMoney !== "0" && <div className="row"><span>Protected: project stages not yet released</span><span>{fmt(t.stageMoney)}</span></div>}
      <div className="row"><span>Available surplus</span><b>{t.surplus === null ? "?" : fmt(t.surplus)}</b></div>
      {t.symbol === "cNGN" && t.surplus !== null && <ConvertSurplus surplus={BigInt(t.surplus)} done={reload} />}</div>)}
    <div className="card"><h1>Protect money (cNGN)</h1>
      <p className="mut">The agent never pays from protected money. A reserve can be given to one mandate (for example restocking to your supplier wallet), and only that mandate may spend it. You can still move your own money yourself.</p>
      {rows?.map((r, i) => <div key={i} className="card">
        <Field label="Name" value={r.name} set={(v) => setRows(rows.map((x, j) => j === i ? { ...x, name: v } : x))} />
        <Field label="Amount (cNGN)" value={r.amount} set={(v) => setRows(rows.map((x, j) => j === i ? { ...x, amount: v } : x))} type="number" />
        <label>Only this mandate may spend it</label><select value={r.mandateId} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, mandateId: e.target.value } : x))}>
          <option value="">None</option>{d?.[1].mandates.map((m: any) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></div>)}
      <button className="secondary" onClick={() => setRows([...(rows ?? []), { name: "", amount: "", mandateId: "" }])}>Add a reserve</button>
      <button disabled={a.busy} onClick={() => a.run(async () => { const r = await api("/api/reserves", await ownerSigned("set-reserves", { token: "cNGN",
        reserves: (rows ?? []).filter((x) => x.name.trim() && x.amount.trim()).map((x) => ({ name: x.name.trim(), amount: parse6(x.amount).toString(), mandateId: x.mandateId || undefined })) })); reload(); return r; })}>{a.busy ? "Saving…" : "Save"}</button>
      {a.res && <Ok>Saved.</Ok>}<Err m={a.err || err} /></div></>;
}

// ---------------- Phone wallet pages ----------------
/** Downscale to at most 1600px JPEG so phone photos stay small. Returns base64 without the data: prefix. */
async function shrinkPhoto(f: File): Promise<string> {
  const img = await createImageBitmap(f); const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85).split(",")[1];
}

function Operator({ id }: { id: string }) {
  const { d, err } = useLoad(() => api(`/api/mandates/${id}`), [id]);
  const [payee, setPayee] = useState(""); const [amt, setAmt] = useState(""); const [inv, setInv] = useState(""); const a = useAction<any>();
  const { d: feat } = useLoad(() => api("/api/features"), []); const ph = useAction<any>();
  const readPhoto = (f: File) => ph.run(async () => {
    const image = await shrinkPhoto(f);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(image)))).map((b) => b.toString(16).padStart(2, "0")).join("");
    const r = await api(`/api/mandates/${id}/draft-from-photo`, { ...(await phoneSigned("draft-from-photo", { mandateId: id, imageHash: hash })), image, mediaType: "image/jpeg" });
    if (r.payee) setPayee(r.payee); if (r.amount) setAmt(fmt(r.amount)); if (r.invoiceNumber) setInv(r.invoiceNumber);
    return r;
  });
  const [said, setSaid] = useState(""); const [listening, setListening] = useState(false); const vx = useAction<any>();
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const draftText = (text: string) => vx.run(async () => {
    const r = await api(`/api/mandates/${id}/draft-from-text`, await phoneSigned("draft-from-text", { mandateId: id, text }));
    if (r.payee) setPayee(r.payee); if (r.amount) setAmt(fmt(r.amount)); if (r.invoiceNumber) setInv(r.invoiceNumber);
    return r;
  });
  const listen = () => {
    const rec = new SR(); rec.lang = "en-NG"; rec.interimResults = false; rec.maxAlternatives = 1;
    rec.onresult = (e: any) => { const t = e.results[0][0].transcript; setSaid(t); draftText(t); };
    rec.onerror = (e: any) => vx.run(async () => { throw new Error(e.error === "not-allowed" ? "Microphone permission was refused. Type it instead." : `Could not hear that (${e.error}). Type it instead.`); });
    rec.onend = () => setListening(false); setListening(true); rec.start();
  };
  return <div className="card">{d && <><h1>Request a payment</h1><p className="mut">{d.label}. Up to {fmt(d.per_payment_cap)} cNGN per payment.</p>
    <div className="card"><label>Say or type it</label><p className="mut">For example: "Pay Mama Bisi Garage 15,000 for invoice 42".</p>
      {SR && <button className="secondary" disabled={listening || vx.busy} onClick={listen}>{listening ? "Listening…" : "🎤 Speak the request"}</button>}
      <Field label={SR ? "Or type it" : "Type it (voice is not supported in this browser)"} value={said} set={setSaid} />
      <button className="secondary" disabled={vx.busy || !said.trim()} onClick={() => draftText(said)}>{vx.busy ? "Reading…" : "Fill the form from this"}</button>
      {vx.res && <p className="mut">Filled from what you said. Check every field before you send.</p>}{vx.res?.notes.map((n: string) => <p key={n} className="err">{n}</p>)}<Err m={vx.err} /></div>
    {feat?.invoicePhoto && <><label className="btn secondary">{ph.busy ? "Reading the photo…" : "Fill from a photo of the invoice"}<input type="file" accept="image/*" capture="environment" hidden disabled={ph.busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) readPhoto(f); e.target.value = ""; }} /></label>
      {ph.res && <div className="card"><p className="mut">Filled from the photo. Check every field before you send: the photo reader can make mistakes, and tendr's limits still decide what gets paid.</p>{ph.res.notes.map((n: string) => <p key={n} className="err">{n}</p>)}</div>}<Err m={ph.err} /></>}
    <label>Pay to</label><select value={payee} onChange={(e) => setPayee(e.target.value)}><option value="">Choose…</option>{d.payees.map((p: any) => <option key={p.address} value={p.address}>{p.label}</option>)}</select>
    <Field label="Amount on the invoice (cNGN)" value={amt} set={setAmt} type="number" />
    <Field label={`Invoice or receipt number${d.require_invoice ? "" : " (optional)"}`} value={inv} set={setInv} ph="INV-0042" />
    {!!d.require_invoice && <p className="mut">The owner requires an invoice number. The same invoice can't be paid twice.</p>}
    <button disabled={a.busy || !payee || !amt || (!!d.require_invoice && !inv.trim())} onClick={() => a.run(async () => api("/api/requests", await phoneSigned("request-payment", { mandateId: id, payee, amount: parse6(amt).toString(), nonce: crypto.randomUUID(), ...(inv.trim() ? { invoiceNumber: inv.trim(), invoiceAmount: parse6(amt).toString() } : {}) })))}>{a.busy ? "Sending…" : "Request payment"}</button>
    {a.res && (a.res.state === "Paid" ? <Ok>Paid. <Tx h={a.res.txHash} /></Ok> : a.res.state === "PendingApproval" ? <Ok>Sent to the owner for approval.</Ok> : <div className="err">{a.res.state}: {a.res.reason}</div>)}</>}<Err m={err || a.err} /></div>;
}

function Claim({ id }: { id: string }) {
  const { d, err, reload } = useLoad(() => api(`/api/projects/${id}`), [id]); const a = useAction<any>();
  const next = d?.stages.find((s: any) => s.state === "Open");
  return <div className="card">{d && <><h1>{d.name}</h1><p className="mut">For the contractor. Tell the owner a stage is finished; the verifier then checks it.</p>
    {d.stages.map((s: any) => <div className="row" key={s.idx}><span>Stage {s.idx + 1}: {fmt(s.amount)} cNGN</span><span className="pill">{s.state}</span></div>)}
    {next && <button disabled={a.busy} onClick={() => a.run(async () => { const r = await api(`/api/projects/${id}/stages/${next.idx}/claim`, await phoneSigned("claim-stage", {})); reload(); return r; })}>{a.busy ? "Sending…" : `Stage ${next.idx + 1} is finished`}</button>}
    {a.res && <Ok>Sent. The verifier has been asked to check.</Ok>}</>}<Err m={err || a.err} /></div>;
}

function Verify({ id }: { id: string }) {
  const { d, err, reload } = useLoad(() => api(`/api/projects/${id}`), [id]); const a = useAction<any>();
  const s = d?.stages.find((x: any) => x.state === "Claimed");
  return <div className="card">{d && <><h1>Check stage</h1><p className="mut">{d.name}. Only sign if you have seen the work yourself. Your signature releases the money to the contractor.</p>
    {s ? <><div className="big">Stage {s.idx + 1}: {fmt(s.amount)} cNGN</div><div className="row"><span>Goes to contractor</span><code>{short(d.contractor)}</code></div>
      <button disabled={a.busy} onClick={() => a.run(async () => {
        const wc = await phoneWallet();
        if (wc.account!.address.toLowerCase() !== d.verifier) throw new Error("This wallet is not the verifier for this project.");
        const signature = await wc.signTypedData({ account: wc.account!, domain: { name: "tendr", version: "1", chainId: 42220, verifyingContract: d.c1 },
          types: { StageConfirmation: [{ name: "projectId", type: "uint256" }, { name: "stageIndex", type: "uint256" }, { name: "contractor", type: "address" }, { name: "amount", type: "uint256" }] },
          primaryType: "StageConfirmation", message: { projectId: BigInt(d.c1_id), stageIndex: BigInt(s.idx), contractor: d.contractor, amount: BigInt(s.amount) } });
        const r = await api(`/api/projects/${id}/stages/${s.idx}/confirm`, { signature }); reload(); return r;
      })}>{a.busy ? "Waiting for signature…" : "I checked it: confirm with one signature"}</button></>
      : <p>No stage is waiting for you.</p>}
    {a.res && (a.res.state === "Released" ? <Ok>Confirmed and released. <Tx h={a.res.txHash} /></Ok> : <Ok>Confirmed. {a.res.note ?? a.res.error ?? ""}</Ok>)}</>}<Err m={err || a.err} /></div>;
}

function Pay({ id }: { id: string }) {
  const { d, err } = useLoad(() => api(`/api/paylinks/${id}`), [id]);
  const [amt, setAmt] = useState(""); const a = useAction<string>();
  useEffect(() => { if (d?.expected_amount) setAmt(fmt(d.expected_amount)); }, [d]);
  return <div className="card">{d && <><h1>{d.label}</h1><p className="mut">You pay the owner's wallet directly: <code>{short(d.owner)}</code></p>
    <Field label={`Amount (${d.symbol})`} value={amt} set={setAmt} type="number" />
    <button disabled={a.busy || !amt} onClick={() => a.run(async () => {
      const c = await config(); const tx = await payTagged(d.token, d.owner, parse6(amt), c.code);
      await pc.waitForTransactionReceipt({ hash: tx });
      for (let i = 0; i < 5; i++) { try { return (await api(`/api/paylinks/${id}/paid`, { txHash: tx })).receiptId; } catch (e) { if (i === 4) throw e; await new Promise((r) => setTimeout(r, 3000)); } }
      return "";
    })}>{a.busy ? "Paying…" : `Pay ${amt || ""} ${d.symbol}`}</button>
    {a.res && <Ok>Paid. <a href={`#/r/${a.res}`}>Open your receipt</a></Ok>}</>}<Err m={err || a.err} /></div>;
}

function Receipt({ id }: { id: string }) {
  const { d, err } = useLoad(() => api(`/api/receipts/${id}`), [id]);
  return <div className="card">{d && <><h1>Receipt</h1><div className="big">{d.display} {d.symbol}</div>
    <div className="row"><span>For</span><span>{d.label}</span></div><div className="row"><span>From</span><code>{short(d.payer)}</code></div>
    <div className="row"><span>To</span><code>{short(d.owner)}</code></div><div className="row"><span>When</span><span>{new Date(d.block_time * 1000).toLocaleString()}</span></div>
    <a className="btn secondary" href={d.celoscan} target="_blank">View on Celoscan</a>
    <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(`Receipt: ${d.display} ${d.symbol} for ${d.label} ${location.href}`)}`}>Share on WhatsApp</a></>}<Err m={err} /></div>;
}

function App() {
  const r = useRoute();
  const [p0, p1, p2] = r;
  let page: ReactNode;
  if (!p0) page = <Dashboard />;
  else if (p0 === "new" && p1 === "project") page = <NewProject />;
  else if (p0 === "new" && (p1 === "vehicle" || p1 === "shop")) page = <NewMandate mode={p1} />;
  else if (p0 === "new" && p1 === "paylink") page = <NewPaylink />;
  else if (p0 === "new" && p1 === "agreement") page = <NewAgreement />;
  else if (p0 === "a") page = <AgreementView id={p1} />;
  else if (p0 === "report") page = <ReportPage />;
  else if (p0 === "staff") page = <StaffPage owner={p1} />;
  else if (p0 === "shop") page = <ShopPage />;
  else if (p0 === "stock") page = <StockPage owner={p1} />;
  else if (p0 === "reserves") page = <ReservesPage />;
  else if (p0 === "fund") page = <Fund />;
  else if (p0 === "mandate") page = <MandateView id={p1} />;
  else if (p0 === "project") page = <ProjectView id={p1} />;
  else if (p0 === "op") page = <Operator id={p1} />;
  else if (p0 === "claim") page = <Claim id={p1} />;
  else if (p0 === "verify") page = <Verify id={p1} />;
  else if (p0 === "pay") page = <Pay id={p1} />;
  else if (p0 === "r") page = <Receipt id={p1} />;
  else page = <p>Page not found. <a href="#/">Home</a></p>;
  void p2;
  return <main><header><b>tendr</b><span>Own more. Worry less.</span></header>{page}</main>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
