import { StrictMode, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { getAddress, isAddress, parseUnits, type Address, type Hex } from "viem";
import "./styles.css";
import { api, balanceOf, config, connectFundingWallet, fundingWallet, hasInjectedWallet, isMiniPay, fmt, forgetOwnerKey, newOwnerKey, ownerAddress, hasOwner, ownerPasskey, passkeySupported, ownerSigned, parse6, pc, payTagged, phoneSigned, sendCelo, walletSetUp, SETUP_CELO, phoneWallet, scan, setOwnerKey, short } from "./lib";
import { Landing } from "./landing";
import { addPayeeOnchain, createMandate, createPasskeyOwner, createProject, recoverPasskeyOwner, executeSwap, grantAgent, AGENT_FEE_CAP_CELO, payRefund, setConversionLimit, sendToOwnWallet, quoteCngnToUsdt, quoteUsdtToCngn, revokeAgent } from "./owner";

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
  if (/transfer amount exceeds balance/i.test(m)) return "This wallet doesn't hold enough of this token for the payment. MiniPay holds dollars, not naira: choose Pay in USD₮.";
  if (/insufficient_funds|Not enough CELO|asset deficits/i.test(m)) return "Not enough in the owner wallet for network fees. A new wallet needs CELO once for its setup fee (about 11 CELO); after that a little USD₮ covers fees.";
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
  const mp = isMiniPay();
  const [path, setPath] = useState<"" | "minipay" | "wallet" | "new">(mp ? "wallet" : "");
  const [k, setK] = useState(""); const a = useAction<string>(); const pk = useAction<any>(); const w = useAction<string>();
  const [useKey, setUseKey] = useState(!passkeySupported());
  // Inside MiniPay the wallet connects by itself: no button, no sign-in signature.
  useEffect(() => { if (mp && !fundingWallet()) w.run(connectFundingWallet); }, []);
  const funding = w.res ?? fundingWallet();
  const passkeyButtons = <>
    <button disabled={pk.busy} onClick={() => pk.run(async () => { const r = await createPasskeyOwner(); done(); return r; })}>{pk.busy ? "Waiting for your phone…" : path === "new" ? "Create account with a passkey" : "Enable Guardian"}</button>
    <button className="secondary" disabled={pk.busy} onClick={() => pk.run(async () => { const r = await recoverPasskeyOwner(); done(); return r; })}>I already have a tendr passkey</button>
    <Err m={pk.err} />
    {!useKey && <button className="secondary" onClick={() => setUseKey(true)}>Use a backup key instead</button>}
  </>;
  return <div className="card">
    {!path && <>
      <h1>Own more. Worry less.</h1><p className="mut">Your businesses and assets, taken care of.</p>
      <button onClick={() => setPath("minipay")}>Continue with MiniPay</button>
      <button className="secondary" onClick={() => { setPath("wallet"); if (hasInjectedWallet()) w.run(connectFundingWallet); }}>Connect existing wallet</button>
      <button className="secondary" onClick={() => setPath("new")}>Create a free account</button>
      <p className="mut">No seed phrases. Your money stays under your control.</p>
    </>}
    {path === "minipay" && <>
      <h1>Open tendr in MiniPay</h1>
      <p className="mut">Open <b>gettendr.xyz</b> inside the MiniPay app and your MiniPay wallet connects by itself.</p>
      <p className="mut">tendr is not yet listed in MiniPay's app directory. Until it is, open it from MiniPay's developer settings: Settings → About → tap the version number until developer mode turns on → Developer Settings → Load test page → enter gettendr.xyz.</p>
      <button className="secondary" onClick={() => navigator.clipboard?.writeText(location.origin + "/#/app")}>Copy the tendr link</button>
    </>}
    {path === "wallet" && <>
      <h1>{mp ? "MiniPay connected" : "Your wallet"}</h1>
      {funding ? <div className="row"><span>{mp ? "MiniPay" : "Connected wallet"}</span><code>{short(funding)}</code></div>
        : w.busy ? <p className="mut">Connecting…</p>
        : !hasInjectedWallet() ? <p className="mut">No wallet app found in this browser. Open gettendr.xyz inside MiniPay or your wallet app's browser, or create a free account instead.</p>
        : <button onClick={() => w.run(connectFundingWallet)}>Connect wallet</button>}
      <Err m={w.err} />
      <p className="mut">{mp ? "MiniPay" : "This wallet"} stays your personal wallet: you add money from it and take money back to it. Guardian works from a separate tendr wallet that only you control, with your phone's fingerprint, face or PIN. No key to write down, and tendr never holds it.</p>
      {passkeySupported() ? passkeyButtons : <p className="mut">This browser can't create a passkey. Use a backup key below{mp ? ", or open gettendr.xyz in Chrome or Safari to create the passkey" : ""}.</p>}
    </>}
    {path === "new" && <>
      <h1>Create a free account</h1>
      {passkeySupported() && <p className="mut">Sign in with your phone's fingerprint, face or PIN. There is no key to write down: the passkey is saved in your Google or Apple account, so a new phone signed in to that account can open the wallet again. tendr never sees it.</p>}
      {passkeySupported() && passkeyButtons}
    </>}
    {path && (useKey || !passkeySupported()) && path !== "minipay" && <>
      <p className="mut">Backup-key wallet: the key stays in this browser and tendr's server never sees it. If you lose the key, you lose the wallet.</p>
      {!a.res && <button onClick={() => a.run(async () => newOwnerKey())}>Create a new backup-key wallet</button>}
      {a.res && <div className="card"><b>Your backup key. Write it down now and keep it private.</b><code style={{ wordBreak: "break-all", display: "block", margin: "8px 0" }}>{a.res}</code>
        <p className="mut">Anyone with this key controls the wallet. tendr cannot recover it for you.</p>
        <button onClick={done}>I have written it down</button></div>}
      <Field label="Or paste an existing owner key" value={k} set={setK} ph="0x…" type="password" />
      <button className="secondary" onClick={() => a.run(async () => { setOwnerKey(k.trim() as Hex); done(); return null as any; })}>Use this key</button>
      <Err m={a.err} />
    </>}
    {path && path !== "minipay" && <p className="mut">Creating the account is free. Its first action (for example setting up a shop) pays Altana's one-time $0.50 registration, which Altana charges in CELO (about 11 CELO today, plus about 1 CELO relay fee). After that, your own actions cost about $0.003 each in USD₮ when the wallet holds a little USD₮. Payments the agent makes pay their fee in USD₮ too. Converting dollars on Textile FX needs a backup-key wallet for now.</p>}
    {path && !mp && <button className="secondary" onClick={() => setPath("")}>‹ Other ways to start</button>}
  </div>;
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

/** A link someone else must open: shown large, with Copy, Share (the phone's share sheet, else WhatsApp) and Open. */
function LinkCard({ url, title, note, text }: { url: string; title?: string; note?: string; text?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { window.prompt("Copy this link", url); } };
  const share = async () => {
    const msg = text ? `${text} ${url}` : url;
    if (navigator.share) { try { await navigator.share({ title: title ?? "tendr", text: text ?? "", url }); return; } catch { /* closed: fall back */ } }
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
  };
  return <div className="linkcard">
    {title && <b className="lc-title">{title}</b>}
    <div className="lc-url">{url.replace(/^https?:\/\//, "")}</div>
    <div className="lc-btns">
      <button onClick={copy}>{copied ? "Copied ✓" : "Copy"}</button>
      <button className="secondary" onClick={share}>Share</button>
      <a className="secondary btnlike" href={url} target="_blank" rel="noopener">Open</a>
    </div>
    {note && <p className="mut" style={{ margin: "8px 0 0" }}>{note}</p>}
  </div>;
}
const tokenSym = (t: string) => (/f6829d7393dae24509eb1e52ee8e572e2e271a4f/i.test(t) || t === "cNGN" ? "cNGN" : "USD₮");

function NewPaylink() {
  const [f, setF] = useState({ label: "", amount: "", every: "day", token: "cNGN" }); const a = useAction<string>();
  return <div className="card"><h1>New pay link</h1>
    <p className="mut">The payer pays your wallet directly. tendr never holds the money and only sees payments made through this link.</p>
    <Field label="What is it for" value={f.label} set={(v) => setF({ ...f, label: v })} ph="Keke daily remittance, Musa" />
    <label>Token</label><select value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })}><option>cNGN</option><option>USDT</option></select>
    <Field label="Expected amount (optional)" value={f.amount} set={(v) => setF({ ...f, amount: v })} type="number" />
    <label>Expected every</label><select value={f.every} onChange={(e) => setF({ ...f, every: e.target.value })}><option value="">No schedule</option><option value="day">Day</option><option value="week">Week</option></select>
    <button disabled={a.busy} onClick={() => a.run(async () => (await api("/api/paylinks", await ownerSigned("create-paylink", { label: f.label, token: f.token, expectedAmount: f.amount ? parse6(f.amount).toString() : undefined, every: f.every || undefined }))).id)}>Create link</button>
    {a.res && <><Ok>Link created. Send it to whoever pays you. They pay your wallet directly from MiniPay or any wallet.</Ok>
      <LinkCard url={`${location.origin}/#/pay/${a.res}`} title={f.label || "Pay link"} text={`Pay ${f.label || "me"} with tendr:`}
        note="You can find this link again any time: Book tab → Pay links." /></>}<Err m={a.err} /></div>;
}

function MandateView({ id }: { id: string }) {
  const { d, err } = useLoad(() => api(`/api/mandates/${id}`), [id]);
  return <div className="card">{d && <><h1>{d.label}</h1>
    <div className="row"><span>Per payment</span><b>{fmt(d.per_payment_cap)} cNGN</b></div>
    <div className="row"><span>Per {d.period}</span><b>{fmt(d.period_cap)} cNGN</b></div>
    {d.onchain && <div className="row"><span>Used this {d.period}</span><b>{fmt(d.onchain.spent)} of {fmt(d.period_cap)} cNGN</b></div>}
    {d.onchain && <div className="row"><span>{d.period === "day" ? "Daily" : "Weekly"} cap resets</span><span>{d.onchain.resetsText}</span></div>}
    {d.onchain?.revoked ? <div className="row"><span>Onchain</span><b>Revoked</b></div> : d.onchain?.paused ? <div className="row"><span>Onchain</span><b>Paused</b></div> : null}
    <div className="row"><span>Ask owner above</span><b>{fmt(d.approval_threshold)} cNGN</b></div>
    <div className="row"><span>Operator</span><code>{short(d.operator)}</code></div>
    <div className="row"><span>Invoice required</span><span>{d.require_invoice ? "Yes" : "No"}</span></div>
    <div className="row"><span>Open until</span><span>{new Date(d.expiry * 1000).toLocaleDateString()}</span></div>
    <h2>Approved payees</h2>{d.payees.map((p: any) => <div className="row" key={p.address}><span>{p.label}</span><code>{short(p.address)}</code></div>)}
    <h2>Operator link</h2>
    <LinkCard url={`${location.origin}/#/op/${d.id}`} title="For your staff or operator" text={`${d.label}: request payments here:`} note="Send this to the operator. They open it with their own wallet to ask for payments to the approved payees." /></>}<Err m={err} /></div>;
}

function ProjectView({ id }: { id: string }) {
  const { d, err, reload } = useLoad(() => api(`/api/projects/${id}`), [id]); const h = useAction<any>();
  return <div className="card">{d && <><h1>{d.name}</h1>
    <div className="row"><span>Contractor</span><code>{short(d.contractor)}</code></div><div className="row"><span>Verifier</span><code>{short(d.verifier)}</code></div>
    <h2>Stages</h2>{d.stages.map((s: any) => <div className="row" key={s.idx}><span>Stage {s.idx + 1}: {fmt(s.amount)} cNGN</span><span><span className="pill">{s.state}</span> <Tx h={s.tx_hash} /></span></div>)}
    {ownerAddress()?.toLowerCase() === d.owner && <button className="secondary" disabled={h.busy} onClick={() => h.run(async () => { const r = await api(`/api/projects/${id}/hold`, await ownerSigned("hold", { held: !d.held })); reload(); return r; })}>{d.held ? "Resume releases" : "Hold releases"}</button>}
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
  const isOwner = !!d && ownerAddress()?.toLowerCase() === d.owner;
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
  const acct = ownerAddress() ? { address: ownerAddress()! } : null; const [period, setPeriod] = useState("week");
  const { d, err } = useLoad(async () => acct ? api(`/api/owner/${acct.address}/report?period=${period}`) : null, [period]);
  if (!acct) return <div className="card"><p>Set up your owner wallet first. <a href="#/app">Open the app</a></p></div>;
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
    <LinkCard url={`${location.origin}/#/staff/${o.wallet ?? ownerAddress()}`} title="Staff page: credit sales and refunds" text="Record credit sales and refund requests for the shop here:" note="Send this to your staff. They open it with their own wallet (for example MiniPay); only the staff wallet you allowed above can use it." />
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
  const acct = ownerAddress() ? { address: ownerAddress()! } : null;
  const { d, err, reload } = useLoad(async () => acct ? api(`/api/owner/${acct.address}`) : null, []);
  if (!acct) return <div className="card"><p>Set up your owner wallet first. <a href="#/app">Open the app</a></p></div>;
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
  const isOwner = ownerAddress()?.toLowerCase() === owner?.toLowerCase();
  const sign = (action: string, body: unknown) => isOwner ? ownerSigned(action, body) : phoneSigned(action, body);
  const [period, setPeriod] = useState("week");
  const [who, setWho] = useState<string | null>(null); const [looked, setLooked] = useState(isOwner);
  useEffect(() => { if (isOwner || !window.ethereum) { setLooked(true); return; }
    window.ethereum.request({ method: isMiniPay() ? "eth_requestAccounts" : "eth_accounts" }).then((x: string[]) => setWho(x[0] ?? null)).catch(() => {}).finally(() => setLooked(true)); }, []);
  const { d, err, reload } = useLoad(() => looked ? api(`/api/owner/${owner}/stock?period=${period}${who ? `&who=${who}` : ""}`) : Promise.resolve(null), [owner, period, who, looked]);
  const [ni, setNi] = useState({ name: "", unit: "pcs", restock: "", price: "" }); const [m, setM] = useState({ itemId: "", kind: "sale", qty: "", cost: "", supplier: "", price: "" });
  const a = useAction<any>(); const b = useAction<any>();
  const item = d?.items.find((i: any) => i.id === m.itemId);
  const KIND_HELP: Record<string, string> = { in: "A delivery arrived. Enter how many, who supplied them and the cost of one.", sale: "You sold some. Enter how many; the price is filled in if the owner set one.", count: "You counted what is on the shelf. Enter the number you counted; tendr tells the owner if it differs from the records." };
  return <>{d && (isOwner
      ? <div className="card"><h1>Your stock book</h1><p className="mut">Add each product once (bottom of this page). Then you or your staff record what happens: <b>Stock came in</b>, <b>Sold</b> or <b>I counted it</b>. Telegram tells you when an item is low or a count doesn't match. These are records only: no money moves here.</p></div>
      : <div className="card"><h1>Shop stock</h1><p className="mut">You're recording stock for the shop of <code>{short(owner)}</code>. Choose the item, say what happened and tap Save; your wallet signs each entry so the owner knows who recorded it. No money moves here.</p>
        {!window.ethereum ? <div className="err">Open this link inside MiniPay or a wallet app's browser to record stock.</div>
          : !who ? <p className="mut">Your wallet will ask to connect when you tap Save.</p>
          : d.staff === false ? <div className="err">This wallet <code>{short(who)}</code> isn't on this shop's staff list, so saving will be refused. Ask the owner to make you the operator of a shop mandate, or to allow you to sell on credit.</div>
          : <Ok>Signed in as shop staff: <code>{short(who)}</code></Ok>}</div>)}
    {d && <div className="card"><h1>Stock</h1>
      {!d.items.length && <p className="mut">No items yet.{isOwner ? " Add one below." : " The owner adds items first."}</p>}
      {d.items.map((i: any) => <div key={i.id} className="card"><div className="row"><b>{i.name}</b><span className="pill">{i.onHand} {i.unit} in stock{i.low ? " · low, restock" : ""}</span></div>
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
      <label>What happened</label><select value={m.kind} onChange={(e) => setM({ ...m, kind: e.target.value })}><option value="sale">Sold</option><option value="in">Stock came in</option><option value="count">I counted it</option></select><p className="mut">{KIND_HELP[m.kind]}</p>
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
      <LinkCard url={`${location.origin}/#/stock/${owner}`} title="Staff page: stock" text="Record stock coming in, sales and counts for the shop here:" note="Send this to your staff. They open it with their own wallet (for example MiniPay) and sign each entry. Only wallets you made shop staff can record stock: the operator of a shop mandate, or a staff wallet you allowed to sell on credit." /><Err m={b.err} /></div>}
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
  const acct = ownerAddress() ? { address: ownerAddress()! } : null;
  const { d, err, reload } = useLoad(async () => acct ? Promise.all([api(`/api/owner/${acct.address}/allocation`), api(`/api/owner/${acct.address}`)]) : null, []);
  const [rows, setRows] = useState<{ name: string; amount: string; mandateId: string }[] | null>(null);
  const a = useAction<any>();
  useEffect(() => { if (d && rows === null) { const c = d[0].find((x: any) => x.symbol === "cNGN");
    setRows(c.reserves.length ? c.reserves.map((r: any) => ({ name: r.name, amount: fmt(r.amount), mandateId: r.mandateId ?? "" })) : [{ name: "restocking", amount: "", mandateId: "" }, { name: "operating", amount: "", mandateId: "" }, { name: "emergency", amount: "", mandateId: "" }]); } }, [d]);
  if (!acct) return <div className="card"><p>Set up your owner wallet first. <a href="#/app">Open the app</a></p></div>;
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
      {SR && <button className="secondary" disabled={listening || vx.busy} onClick={listen}>{listening ? "Listening…" : "Speak the request"}</button>}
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
  const [usd, setUsd] = useState(isMiniPay()); const [q, setQ] = useState<any>(null); const [qErr, setQErr] = useState("");
  useEffect(() => { if (d?.expected_amount) setAmt(fmt(d.expected_amount)); }, [d]);
  useEffect(() => {
    setQ(null); setQErr("");
    if (!d?.usdAlt || !usd || !amt || !(Number(amt) > 0)) return;
    const t = setTimeout(() => api(`/api/paylinks/${id}/usd?amount=${parse6(amt)}`).then(setQ).catch((e) => setQErr(nice(e))), 300);
    return () => clearTimeout(t);
  }, [d, usd, amt]);
  const inUsd = !!(d?.usdAlt && usd);
  const usdShow = q ? fmt(q.usdt) : "";
  // The payer's balances, read without a prompt (eth_accounts), so nobody taps Pay for a payment their wallet can't cover.
  const [me, setMe] = useState<{ a: Address; tok: bigint; usdt: bigint } | null>(null); const [nb, setNb] = useState(0);
  useEffect(() => {
    if (!d || !window.ethereum) return;
    (async () => {
      const [a] = await window.ethereum!.request({ method: isMiniPay() ? "eth_requestAccounts" : "eth_accounts" });
      if (!a) return;
      const [tok, usdt] = await Promise.all([balanceOf(d.token, a), d.usdAlt ? balanceOf(d.usdToken, a) : Promise.resolve(0n)]);
      setMe({ a, tok, usdt });
    })().catch(() => setMe(null));
  }, [d, nb]);
  const need = inUsd ? (q ? BigInt(q.usdt) : null) : (amt && Number(amt) > 0 ? parse6(amt) : null);
  const have = me ? (inUsd ? me.usdt : me.tok) : null;
  const short_ = need !== null && have !== null && have < need;
  return <div className="card">{d && <><h1>{d.label}</h1><p className="mut">You pay the owner's wallet directly: <code>{short(d.owner)}</code></p>
    <Field label={`Amount (${d.symbol})`} value={amt} set={setAmt} type="number" />
    {d.usdAlt && <div className="seg" style={{ margin: "8px 0" }}>
      <button className={inUsd ? "btn secondary" : "btn"} onClick={() => setUsd(false)}>Pay in {d.symbol}</button>
      <button className={inUsd ? "btn" : "btn secondary"} onClick={() => setUsd(true)}>Pay in USD₮</button></div>}
    {inUsd && <p className="mut">{isMiniPay() ? "MiniPay holds dollars, not naira, so you pay the same value in USD₮. " : ""}
      {q ? <>{amt} {d.symbol} is about <b>{usdShow} USD₮</b> at Textile FX's current rate (₦{Math.round(q.ngnPerUsd).toLocaleString()} per $1). The owner receives USD₮.</> : qErr ? "" : "Getting the rate…"}</p>}
    {me && <p className="mut">Your wallet <code>{short(me.a)}</code> holds {fmt(me.tok)} {d.symbol}{d.usdAlt ? <> and {fmt(me.usdt)} USD₮</> : null}. <a href="" onClick={(e) => { e.preventDefault(); setNb(nb + 1); }}>Check again</a></p>}
    {short_ && <div className="err">Not enough {inUsd ? "USD₮" : d.symbol} in this wallet: this payment needs {fmt(need!)}, you have {fmt(have!)}.
      {d.usdAlt && !inUsd && me!.usdt > 0n ? " Try Pay in USD₮." : d.usdAlt && inUsd && me!.tok >= parse6(amt || "0") && parse6(amt || "0") > 0n ? ` Try Pay in ${d.symbol}.` : inUsd ? " Add USD₮ to this wallet, then tap Check again. tendr accepts USD₮ only, not other dollar tokens." : ` Add ${d.symbol} to this wallet, then tap Check again.`}</div>}
    <button disabled={a.busy || !amt || (inUsd && !q) || short_} onClick={() => a.run(async () => {
      const c = await config();
      const tx = inUsd ? await payTagged(d.usdToken, d.owner, BigInt(q.usdt), c.code) : await payTagged(d.token, d.owner, parse6(amt), c.code);
      await pc.waitForTransactionReceipt({ hash: tx });
      for (let i = 0; i < 5; i++) { try { return (await api(`/api/paylinks/${id}/paid`, { txHash: tx })).receiptId; } catch (e) { if (i === 4) throw e; await new Promise((r) => setTimeout(r, 3000)); } }
      return "";
    })}>{a.busy ? "Paying…" : inUsd ? `Pay ${usdShow || "…"} USD₮` : `Pay ${amt || ""} ${d.symbol}`}</button>
    {a.res && <Ok>Paid. <a href={`#/r/${a.res}`}>Open your receipt</a></Ok>}</>}<Err m={err || qErr || a.err} /></div>;
}

function Receipt({ id }: { id: string }) {
  const { d, err } = useLoad(() => api(`/api/receipts/${id}`), [id]);
  return <div className="card">{d && <><h1>Receipt</h1><div className="big">{d.display} {d.symbol}</div>
    <div className="row"><span>For</span><span>{d.label}</span></div><div className="row"><span>From</span><code>{short(d.payer)}</code></div>
    <div className="row"><span>To</span><code>{short(d.owner)}</code></div><div className="row"><span>When</span><span>{new Date(d.block_time * 1000).toLocaleString()}</span></div>
    <a className="btn secondary" href={d.celoscan} target="_blank">View on Celoscan</a>
    <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(`Receipt: ${d.display} ${d.symbol} for ${d.label} ${location.href}`)}`}>Share on WhatsApp</a></>}<Err m={err} /></div>;
}

// ---------------- App shell: three modes, bottom nav, no sidebar ----------------
type Mode = "shop" | "hire" | "diaspora";
const MODES: { id: Mode; label: string; ic: string }[] = [{ id: "shop", label: "Shop", ic: "🏪" }, { id: "hire", label: "Hire", ic: "🛺" }, { id: "diaspora", label: "Diaspora", ic: "🏗️" }];
function useMode(): [Mode, (m: Mode) => void] {
  const [m, setM] = useState<Mode>(() => (localStorage.getItem("tendr.mode") as Mode) || "diaspora");
  return [m, (x) => { localStorage.setItem("tendr.mode", x); setM(x); }];
}
const ago = (t: number) => { const s = Math.floor(Date.now() / 1000) - t; return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`; };
const ICONS: Record<string, string> = {"mic": "<rect x=\"9\" y=\"3\" width=\"6\" height=\"11\" rx=\"3\"/><path d=\"M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21\"/>", "send": "<path d=\"M4 12 20 4l-6 16-3-7z\"/>", "bell": "<path d=\"M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z\"/><path d=\"M10 20.5a2 2 0 0 0 4 0\"/>", "gear": "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1\"/>", "home": "<path d=\"M4 11 12 4l8 7v9h-5v-6H9v6H4z\"/>", "book": "<path d=\"M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z\"/><path d=\"M5 17a3 3 0 0 1 3-3h11\"/>", "wallet": "<rect x=\"3.5\" y=\"6\" width=\"17\" height=\"13\" rx=\"2\"/><path d=\"M16 12.5h4.5\"/><path d=\"M6 6l9-3 1 3\"/>", "guardian": "<path d=\"M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z\"/><path d=\"m9 12 2 2 4-4\"/>", "upcoming": "<rect x=\"4\" y=\"5\" width=\"16\" height=\"15\" rx=\"2\"/><path d=\"M4 10h16M8.5 3v4M15.5 3v4\"/><path d=\"M12 13v3l2 1\"/>"};
const Ico = ({ n }: { n: string }) => <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[n] }} />;
const EVBAD = new Set(["Blocked", "KeyRevoked", "StockCountDiffers", "PaymentMissed", "Failed"]);

function useOwnerData() {
  const acct = ownerAddress() ? { address: ownerAddress()! } : null;
  const r = useLoad(async () => {
    if (!acct) return null;
    const c = await config();
    const [o, celo, cngn, usdt, alloc, setUp] = await Promise.all([api(`/api/owner/${acct.address}`), pc.getBalance({ address: acct.address }), balanceOf(c.tokens.cNGN, acct.address), balanceOf(c.tokens.USDT, acct.address), api(`/api/owner/${acct.address}/allocation`).catch(() => null), walletSetUp(acct.address).catch(() => true)]);
    return { o, celo, cngn, usdt, alloc, setUp };
  }, []);
  return { acct, ...r };
}

function attention(d: any, mode: Mode) {
  const out: { ic: string; t: string; s: string; href?: string; kind?: "info" }[] = [];
  if (!d) return out;
  const o = d.o;
  if (!d.setUp && d.celo < 11_000_000_000_000_000_000n) out.push({ ic: "⛽", t: "One-time setup: add CELO", s: `Your wallet's first action pays Altana's one-time $0.50 registration, and Altana takes it only in CELO (about ${SETUP_CELO} CELO). After that, fees are paid in USD₮.`, href: "#/app/wallet" });
  else if (d.setUp && d.usdt < 50_000n && d.celo < 300_000_000_000_000_000n) out.push({ ic: "⛽", t: "Add a little USD₮ for fees", s: "Your actions and the agent's payments pay a fee of about $0.003–0.01 each in USD₮.", href: "#/app/wallet" });
  if (!o.telegramLinked) out.push({ ic: "💬", t: "Get alerts on Telegram", s: "Link @tendragentbot in 30 seconds.", href: "#/app/guardian", kind: "info" });
  if (mode === "shop") {
    const c = o.credits.filter((x: any) => x.state === "PendingApproval").length + o.refunds.filter((x: any) => x.state === "PendingApproval").length;
    if (c) out.push({ ic: "🧾", t: `${c} credit sale or refund to decide`, s: "Staff asked for your approval.", href: "#/shop" });
  }
  return out;
}

const QUICK: Record<Mode, { ic: string; t: string; href: (w: string) => string }[]> = {
  shop: [{ ic: "🔗", t: "Takings link", href: () => "#/new/paylink" }, { ic: "📦", t: "Stock", href: (w) => `#/stock/${w}` }, { ic: "🧾", t: "Credit & refunds", href: () => "#/shop" }, { ic: "📊", t: "Report", href: () => "#/report" }],
  hire: [{ ic: "📝", t: "New agreement", href: () => "#/new/agreement" }, { ic: "🔗", t: "Daily pay-in", href: () => "#/new/paylink" }, { ic: "🔧", t: "Repair wallet", href: () => "#/new/vehicle" }, { ic: "📊", t: "Report", href: () => "#/report" }],
  diaspora: [{ ic: "🏗️", t: "New project", href: () => "#/new/project" }, { ic: "💱", t: "Fund in $", href: () => "#/fund" }, { ic: "🛡️", t: "Protect money", href: () => "#/reserves" }, { ic: "📊", t: "Report", href: () => "#/report" }],
};
const PRIMARY: Record<Mode, { t: string; href: string }> = { shop: { t: "Set up shop payments", href: "#/new/shop" }, hire: { t: "Put an asset on hire", href: "#/new/agreement" }, diaspora: { t: "Start a project", href: "#/new/project" } };

function Shell({ tab, children, mode, setMode, alerts }: { tab: string; children: ReactNode; mode: Mode; setMode: (m: Mode) => void; alerts?: number }) {
  return <div className="shell">
    <div className="topbar"><div className="t1"><a className="logo" href="#/">tendr</a>
      <div style={{ display: "flex", gap: 8 }}><a className="iconbtn" href="#/app/guardian" aria-label="Alerts"><Ico n="bell" />{!!alerts && <span className="dot" />}</a><a className="iconbtn" href="#/app/settings" aria-label="Settings"><Ico n="gear" /></a></div></div>
      <div className="modes">{MODES.map((m) => <button key={m.id} className={m.id === mode ? "on" : ""} onClick={() => setMode(m.id)}>{m.label}</button>)}</div></div>
    <main>{children}</main>
    <nav className="bottomnav">{[["home", "Home", "#/app"], ["book", "Book", "#/app/book"], ["upcoming", "Coming up", "#/app/upcoming"], ["wallet", "Wallet", "#/app/wallet"], ["guardian", "Guardian", "#/app/guardian"]].map(([k, t, h]) =>
      <a key={k} href={h} className={tab === k ? "on" : ""}><Ico n={k} />{t}</a>)}</nav>
  </div>;
}

function Sheet({ open, close, children }: { open: boolean; close: () => void; children: ReactNode }) {
  if (!open) return null;
  return <div className="sheet-bg" onClick={close}><div className="sheet" onClick={(e) => e.stopPropagation()}><div className="grab" />{children}</div></div>;
}

function HomeTab({ mode, data }: { mode: Mode; data: ReturnType<typeof useOwnerData> }) {
  const { d, err, acct } = data; const [sheet, setSheet] = useState(false);
  const w = acct!.address; const att = attention(d, mode);
  const prot = d?.alloc?.find((x: any) => x.symbol === "cNGN");
  const items = !d ? [] : mode === "diaspora" ? d.o.projects.map((p: any) => ({ ic: "🏗️", t: p.name, s: `${p.stages.filter((x: any) => x.state === "Released").length} of ${p.stages.length} stages released${p.held ? " · on hold" : ""}`, href: `#/project/${p.id}` }))
    : mode === "hire" ? [...(d.o.agreements ?? []).map((g: any) => ({ ic: "🛺", t: g.asset, s: `${g.kind} · ${fmt(g.progress.paid)} ${g.symbol} paid${g.progress.percent !== null ? ` · ${g.progress.percent}%` : ""} · ${g.progress.status}`, href: `#/a/${g.id}` })),
      ...d.o.mandates.filter((m: any) => m.mode === "vehicle").map((m: any) => ({ ic: "🔧", t: m.label, s: `Repairs: up to ${fmt(m.per_payment_cap)} per payment`, href: `#/mandate/${m.id}` }))]
    : d.o.mandates.filter((m: any) => m.mode === "shop").map((m: any) => ({ ic: "🏪", t: m.label, s: `Suppliers: up to ${fmt(m.per_payment_cap)} per payment, ${fmt(m.period_cap)} per ${m.period}`, href: `#/mandate/${m.id}` }));
  return <>
    <div className="hero"><div className="lbl">{mode === "diaspora" ? "Money for projects at home" : mode === "hire" ? "Money from your assets" : "Shop money"}</div>
      <div className="num">₦{d ? fmt(d.cngn) : "…"}</div>
      <div className="sub"><span>${d ? fmt(d.usdt) : "…"} USD₮</span>{prot && <span>₦{fmt((BigInt(prot.balance ?? 0) - BigInt(prot.surplus ?? 0)).toString())} protected</span>}</div></div>
    <GuardianChat o={d?.o} wallet={w} mode={mode} extra={att} onDone={data.reload} />
    <div className="qa">{QUICK[mode].map((q) => <a key={q.t} href={q.href(w)}><span>{q.ic}</span>{q.t}</a>)}<a href="#" onClick={(e) => { e.preventDefault(); setSheet(true); }}><span /> More</a></div>
    <div className="sec-h"><h2>{mode === "diaspora" ? "Projects" : mode === "hire" ? "Assets" : "Shop"}</h2><a href="#/app/book">Book ›</a></div>
    {items.length ? items.map((x: any) => <a key={x.href} className="tile" href={x.href}><span className="ic">{x.ic}</span><span className="grow"><b>{x.t}</b><span className="mut">{x.s}</span></span><span className="chev">›</span></a>)
      : d && <a className="tile" href={PRIMARY[mode].href}><span className="ic">＋</span><span className="grow"><b>Nothing here yet</b><span className="mut">{PRIMARY[mode].t}</span></span></a>}
    <div className="sec-h"><h2>Recent activity</h2><a href="#/app/guardian">All ›</a></div>
    <div className="feed">{d?.o.events.slice(0, 6).map((e: any, i: number) => <div key={i} className="it"><span className={`evdot ${EVBAD.has(e.kind) ? "bad" : ""}`} /><span>{e.detail} <Tx h={e.tx_hash} /></span><span className="when">{ago(e.at)}</span></div>)}{d && !d.o.events.length && <p className="mut">Nothing yet.</p>}</div>
    <Err m={err} />
    <Sheet open={sheet} close={() => setSheet(false)}><h2>Quick actions</h2>
      {[...QUICK.diaspora, ...QUICK.hire, ...QUICK.shop].filter((q, i, a) => a.findIndex((x) => x.t === q.t) === i).map((q) => <a key={q.t} className="tile" href={q.href(w)} onClick={() => setSheet(false)}><span className="ic">{q.ic}</span><span className="grow"><b>{q.t}</b></span><span className="chev">›</span></a>)}
    </Sheet>
  </>;
}

const BOOK: Record<Mode, { ic: string; t: string; s: string; href: (w: string) => string }[]> = {
  shop: [
    { ic: "📦", t: "Sales and stock", s: "Record sales, stock in and counts. Restock alerts and automatic orders.", href: (w) => `#/stock/${w}` },
    { ic: "🚚", t: "Suppliers", s: "Staff pay only approved suppliers, inside caps.", href: () => "#/new/shop" },
    { ic: "🧾", t: "Customer credit and refunds", s: "Staff credit limits, repay links, refunds you approve.", href: () => "#/shop" },
    { ic: "🔗", t: "Takings links", s: "Customers pay your wallet directly. Receipt for every payment.", href: () => "#/new/paylink" },
    { ic: "🛡️", t: "Capital and protected money", s: "Restocking and operating money the agent can't touch.", href: () => "#/reserves" },
    { ic: "📊", t: "Reports", s: "Money in and out, sales against takings.", href: () => "#/report" },
  ],
  hire: [
    { ic: "📝", t: "Hire-purchase and rentals", s: "Agreements both sides sign, with progress and arrears.", href: () => "#/new/agreement" },
    { ic: "🔗", t: "Daily and weekly pay-ins", s: "Drivers pay your wallet. Missed pay-ins alert you.", href: () => "#/new/paylink" },
    { ic: "🔧", t: "Maintenance", s: "A repair wallet that pays only approved garages, inside a weekly cap.", href: () => "#/new/vehicle" },
    { ic: "🛡️", t: "Maintenance reserve", s: "Keep repair money aside.", href: () => "#/reserves" },
    { ic: "📊", t: "Reports", s: "Money in and out per asset.", href: () => "#/report" },
  ],
  diaspora: [
    { ic: "🏗️", t: "Projects and milestones", s: "Stages, contractor and verifier fixed by you.", href: () => "#/new/project" },
    { ic: "💱", t: "Fund in dollars", s: "USD₮ becomes naira stablecoin on Textile FX.", href: () => "#/fund" },
    { ic: "🛡️", t: "Budget and protected money", s: "Unreleased stages are always protected. Convert surplus back to dollars.", href: () => "#/reserves" },
    { ic: "📊", t: "Reports", s: "What went out, to whom, with proof.", href: () => "#/report" },
  ],
};
function BookTab({ mode, data }: { mode: Mode; data: ReturnType<typeof useOwnerData> }) {
  const w = data.acct!.address; const o = data.d?.o;
  return <><h1>{MODES.find((m) => m.id === mode)!.label} book</h1>
    {BOOK[mode].map((b) => <a key={b.t} className="tile" href={b.href(w)}><span className="ic">{b.ic}</span><span className="grow"><b>{b.t}</b><span className="mut">{b.s}</span></span><span className="chev">›</span></a>)}
    {mode === "diaspora" && o?.projects.map((p: any) => <a key={p.id} className="tile" href={`#/project/${p.id}`}><span className="ic">📍</span><span className="grow"><b>{p.name}</b><span className="mut">Contractor {short(p.contractor)} · verifier {short(p.verifier)}</span></span><span className="chev">›</span></a>)}
    {o && <><div className="sec-h" id="paylinks"><h2>Pay links</h2><a href="#/new/paylink">+ New</a></div>
      {o.paylinks.length ? o.paylinks.map((l: any) => <LinkCard key={l.id} url={`${location.origin}/#/pay/${l.id}`} title={`🔗 ${l.label}`} text={`Pay ${l.label} with tendr:`}
        note={l.expected_amount ? `Expects ${fmt(l.expected_amount)} ${tokenSym(l.token)}${l.every ? ` every ${l.every}` : ""}${l.next_due ? `. Next due ${new Date(l.next_due * 1000).toLocaleString()}` : ""}.` : `Any amount, in ${tokenSym(l.token)}.`} />)
        : <p className="mut">None yet. <a href="#/new/paylink">Create one</a>.</p>}</>}
  </>;
}

/** Guardian Memory (D51): reminders the owner set by chat, plus dates already in the records, for the next 30 days. */
const SOURCE: Record<string, string> = { reminder: "⏰", paylink: "🔗", agreement: "🧾", credit: "💳", project: "🏗️", key: "🔑" };
function ComingUp({ wallet }: { wallet: string }) {
  const { d, err, reload } = useLoad(() => api(`/api/owner/${wallet}/calendar`), [wallet]); const x = useAction<any>(); const [all, setAll] = useState(false);
  const items: any[] = d?.items ?? []; const shown = all ? items : items.slice(0, 5);
  const when = (t: number) => new Date(t * 1000).toLocaleString("en-GB", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return <div className="card"><h2 style={{ marginTop: 0 }}>Coming up</h2>
    {!d && !err && <p className="mut">Loading…</p>}
    {d && !items.length && <p className="mut">Nothing due in the next 30 days. Tell Guardian, for example "remind me to service Keke 003 every 3 months" or "Ade pays every Friday 35k".</p>}
    {shown.map((i, k) => <div key={`${i.source}${i.id ?? ""}${i.at}${k}`} className="row"><span>{SOURCE[i.source] ?? "•"} <b>{when(i.at)}</b> {i.title}{i.amount ? ` ₦${fmt(i.amount)}` : ""}{i.repeat ? <span className="mut"> ({i.repeat})</span> : null}</span>
      {i.source === "reminder" && <button className="secondary" style={{ width: "auto", padding: "4px 10px", marginTop: 0 }} disabled={x.busy}
        onClick={() => x.run(async () => { const r = await api(`/api/reminders/${i.id}/delete`, await ownerSigned("delete-reminder", {})); reload(); return r; })}>Delete</button>}</div>)}
    {items.length > 5 && <button className="secondary" onClick={() => setAll(!all)}>{all ? "Show less" : `Show all ${items.length}`}</button>}
    <p className="mut">Times in West Africa Time. ⏰ are reminders you set; the rest come from your pay links, agreements, credit sales, projects and agent key. Deleting a reminder deletes all its repeats.</p>
    <Err m={err || x.err} /></div>;
}

function AgentKey({ data }: { data: ReturnType<typeof useOwnerData> }) {
  const g = useAction<string | undefined>(); const s = data.d?.o.session; const [daily, setDaily] = useState("50");
  return <div className="card"><h2 style={{ marginTop: 0 }}>Agent permission</h2>
    {s && !s.revoked ? <p>Active until <b>{new Date(s.expiry * 1000).toLocaleString()}</b>. It can only pay through tendr's rules: approved payees, your caps, stages your verifier signed.</p> : <p className="mut">{s?.revoked ? "Switched off." : "Not given yet."} The agent can only call tendr's payment contract, never move your money directly.</p>}
    {(!s || s.revoked) && <><label>Most USD₮ the agent may use per day (conversions and fees)<input inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value)} /></label>
      <button disabled={g.busy || !(Number(daily) > 0)} onClick={() => g.run(() => grantAgent(7, Number(daily)).then((t) => { data.reload(); return t; }))}>{g.busy ? "Granting…" : "Grant agent key (7 days)"}</button></>}
    {s && !s.revoked && <button className="danger" disabled={g.busy} onClick={() => g.run(() => revokeAgent().then((t) => { data.reload(); return t; }))}>{g.busy ? "Revoking…" : "Revoke agent key (one transaction)"}</button>}
    <p className="mut">Limits checked onchain: the agent can call only tendr's payment contract and Textile's swap contract. Each day it can use at most the USD₮ you set (dollars it converts and its network fees both count) and {AGENT_FEE_CAP_CELO} CELO in fees; both reset at 1 AM WAT. It pays fees in USD₮ when it can, which is much cheaper than CELO. Changing a mandate's caps or payees happens in the contract and keeps this key; changing the daily limit or giving the agent new kinds of action needs a new key (revoke, then grant). Keys given before 6 Dec, 11 PM, cannot convert and pay fees only in CELO: grant again to update.</p>
    {g.res && <Ok>Done. <Tx h={g.res} /></Ok>}<Err m={g.err} /></div>;
}

function AutoConvert({ wallet, keyActive }: { wallet: Address; keyActive: boolean }) {
  const a = useAction<string>(); const [usd, setUsd] = useState("20");
  const { d, err } = useLoad(() => api(`/api/owner/${wallet}/conversion`), [wallet, a.res]);
  const on = d && (BigInt(d.usdtAllowance) > 0n || BigInt(d.cngnAllowance) > 0n);
  return <div className="card"><h2 style={{ marginTop: 0 }}>Automatic conversion</h2>
    <p className="mut">Keep dollars (USD₮). When a payment or project stage needs naira, the agent changes just enough USD₮ to cNGN on Textile first. Naira left over beyond your reserves, unreleased stages and waiting payments is changed back to USD₮ (checked every few hours). Every conversion is alerted with its transaction.</p>
    {d && <>
      <div className="row"><span>Dollars it may still convert</span><b>${fmt(d.usdtAllowance)}</b></div>
      <div className="row"><span>Naira it may still convert back</span><b>₦{fmt(d.cngnAllowance)}</b></div>
      {!d.serverReady && <p className="mut">Not available on this server yet.</p>}
      {d.serverReady && keyActive && !d.sessionAllows && <p className="mut">Your agent key was given before conversion existed. Revoke it and grant it again (below) so the agent can convert.</p>}
      {d.serverReady && !keyActive && <p className="mut">Grant the agent key (below) to use this.</p>}
      <label>Most the agent may convert in total (USD₮)<input inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} /></label>
      <button disabled={a.busy || !(Number(usd) > 0)} onClick={() => a.run(() => setConversionLimit(Number(usd)))}>{a.busy ? "Signing…" : on ? `Set the limit to $${usd}` : `Turn on, up to $${usd}`}</button>
      {on && <button className="secondary" disabled={a.busy} onClick={() => a.run(() => setConversionLimit(0))}>Turn off</button>}
      <p className="mut">The limit is checked onchain: it is an allowance from your wallet to Textile's swap contract, used up as the agent converts. The agent only uses Textile's quotes and refuses one more than 2% worse than Textile's own listed price.</p></>}
    {a.res && <Ok>Done. <Tx h={a.res} /></Ok>}<Err m={err || a.err} /></div>;
}

function WalletTab({ data }: { data: ReturnType<typeof useOwnerData> }) {
  const { d, acct } = data;
  return <><h1>Wallet</h1>
    <div className="card"><div className="mut">Your wallet (only you hold the key)</div><code>{acct!.address}</code>
      <div className="row"><span>Naira (cNGN)</span><b>₦{d ? fmt(d.cngn) : "…"}</b></div>
      <div className="row"><span>Dollars (USD₮)</span><b>${d ? fmt(d.usdt) : "…"}</b></div>
      <div className="row"><span>CELO</span><b>{d ? fmt(d.celo, 18).slice(0, 6) : "…"}</b></div>
      {d && (d.setUp ? <div className="row"><span>One-time setup</span><b>Done</b></div>
        : <div className="ok" style={{ marginTop: 8 }}><b>One-time setup still to do.</b> Your wallet is a smart wallet from Altana. Its very first action (creating a shop, vehicle or project, or giving the agent its key) also registers it with Altana. Altana charges $0.50 for that, once, and takes it only in CELO: about <b>{SETUP_CELO} CELO</b> at today's price. USD₮ can't pay it. Add the CELO below from your own wallet, or send CELO to the address above. After setup you never need CELO again: fees are paid in USD₮.</div>)}
      <p className="mut">Your own actions pay fees in USD₮ when this wallet holds a little (about $0.003 each). The agent pays its fees in USD₮ too when its key allows it.</p></div>
    <OwnWallet acct={acct!.address} usdt={d?.usdt} reload={data.reload} setUp={d?.setUp ?? true} />
    {d?.alloc?.filter((t: any) => t.symbol === "cNGN").map((t: any) => <div key={t.symbol} className="card"><h2 style={{ marginTop: 0 }}>Where your naira is</h2>
      {t.reserves.map((r: any) => <div key={r.name} className="row"><span>{r.name}</span><span>₦{fmt(r.amount)}</span></div>)}
      {t.stageMoney !== "0" && <div className="row"><span>Unreleased project stages</span><span>₦{fmt(t.stageMoney)}</span></div>}
      <div className="row"><span>Free to use</span><b>₦{t.surplus === null ? "?" : fmt(t.surplus)}</b></div></div>)}
    <AutoConvert wallet={acct!.address} keyActive={!!d?.o?.session && !d.o.session.revoked} />
    <a className="tile" href="#/fund"><span className="ic">💱</span><span className="grow"><b>Dollars → naira</b><span className="mut">Convert USD₮ to cNGN on Textile FX</span></span><span className="chev">›</span></a>
    <a className="tile" href="#/reserves"><span className="ic">🔁</span><span className="grow"><b>Naira → dollars, and protected money</b><span className="mut">Convert surplus back to USD₮. Set reserves.</span></span><span className="chev">›</span></a>
    <AgentKey data={data} />
  </>;
}

/** The owner's own phone wallet (MiniPay or other): add USD₮ to the tendr wallet, or take it back. */
function OwnWallet({ acct, usdt, reload, setUp }: { acct: Address; usdt?: bigint; reload: () => void; setUp: boolean }) {
  const [own, setOwn] = useState(fundingWallet()); const [amt, setAmt] = useState(""); const [back, setBack] = useState(""); const [cel, setCel] = useState(SETUP_CELO);
  const c = useAction<string>(); const add = useAction<string>(); const out = useAction<string>(); const addC = useAction<string>();
  const ownBal = useLoad(async () => (own ? balanceOf((await config()).tokens.USDT, own as Address) : null), [own, add.res, out.res]);
  const ownCelo = useLoad(async () => (own ? pc.getBalance({ address: own as Address }) : null), [own, addC.res]);
  useEffect(() => { if (isMiniPay() && !own) c.run(async () => { const a = await connectFundingWallet(); setOwn(a); return a; }); }, []);
  const name = isMiniPay() ? "MiniPay" : "your wallet";
  return <div className="card"><h2 style={{ marginTop: 0 }}>{isMiniPay() ? "MiniPay" : "Your own wallet"}</h2>
    {!own ? <>{hasInjectedWallet() ? <button className="secondary" disabled={c.busy} onClick={() => c.run(async () => { const a = await connectFundingWallet(); setOwn(a); return a; })}>{c.busy ? "Connecting…" : "Connect MiniPay or your wallet"}</button>
      : <p className="mut">Open gettendr.xyz inside MiniPay or your wallet app to add money from it.</p>}<Err m={c.err} /></>
      : <>
        <div className="row"><span>{name}</span><code>{short(own)}</code></div>
        <div className="row"><span>USD₮ in {name}</span><b>{ownBal.d == null ? "…" : `${fmt(ownBal.d)}`}</b></div>
        <Field label="Add USD₮ to your tendr wallet" value={amt} set={setAmt} type="number" ph="5" />
        <button disabled={add.busy || !amt || !hasInjectedWallet()} onClick={() => add.run(async () => {
          const wc = await phoneWallet(); if (wc.account!.address.toLowerCase() !== own.toLowerCase()) throw new Error(`Switch to ${short(own)} in your wallet app first.`);
          const k = await config(); const tx = await payTagged(k.tokens.USDT, acct, parse6(amt), k.code); await pc.waitForTransactionReceipt({ hash: tx }); reload(); return tx;
        })}>{add.busy ? "Confirm in your wallet…" : `Add ${amt || ""} from ${name}`}</button>
        {add.res && <Ok>Added. <Tx h={add.res} /></Ok>}<Err m={add.err} />
        <Field label={`Send USD₮ back to ${name}`} value={back} set={setBack} type="number" ph={usdt ? fmt(usdt) : ""} />
        <button className="secondary" disabled={out.busy || !back} onClick={() => out.run(async () => {
          const k = await config(); const tx = await sendToOwnWallet(k.tokens.USDT, own as Address, parse6(back)); reload(); return tx;
        })}>{out.busy ? "Sending…" : `Send ${back || ""} to ${name}`}</button>
        {out.res && <Ok>Sent. <Tx h={out.res} /></Ok>}<Err m={out.err} />
        {!setUp && <>
          <div className="row" style={{ marginTop: 12 }}><span>CELO in {name}</span><b>{ownCelo.d == null ? "…" : fmt(ownCelo.d, 18).slice(0, 7)}</b></div>
          <Field label={`Add CELO for the one-time setup (about ${SETUP_CELO})`} value={cel} set={setCel} type="number" ph={SETUP_CELO} />
          <button disabled={addC.busy || !(Number(cel) > 0) || !hasInjectedWallet()} onClick={() => addC.run(async () => {
            const wc = await phoneWallet(); if (wc.account!.address.toLowerCase() !== own.toLowerCase()) throw new Error(`Switch to ${short(own)} in your wallet app first.`);
            const tx = await sendCelo(acct, parseUnits(cel, 18)); await pc.waitForTransactionReceipt({ hash: tx }); reload(); return tx;
          })}>{addC.busy ? "Confirm in your wallet…" : `Add ${cel || ""} CELO from ${name}`}</button>
          {isMiniPay() && <p className="mut">MiniPay holds stablecoins, not CELO. Send CELO from another wallet or an exchange to the tendr address above.</p>}
          {addC.res && <Ok>Added. <Tx h={addC.res} /></Ok>}<Err m={addC.err} />
        </>}
      </>}
  </div>;
}

type Act = { label: string; fill?: string; href?: string; share?: string };
type Said = { who: "you" | "guardian"; text: string; bad?: boolean; confirm?: { text: string; onchain?: any }; acts?: Act[]; nid?: string };
const EXAMPLES: Record<Mode, (o: any) => string[]> = {
  shop: (o) => {
    const payee = o?.mandates?.filter((m: any) => m.mode === "shop").flatMap((m: any) => m.payees ?? [])[0]?.label;
    return o?.mandates?.some((m: any) => m.mode === "shop")
      ? [payee ? `pay ${payee} 2,000 for invoice 12` : "add supplier Ade Foods 0x…", "sold 3 bags of rice for 13,500", payee ? `how much did I pay ${payee} last time` : "who owes me", "remind me to pay the supplier on the 15th"]
      : ["set up shop: staff 0x…, supplier Mama Bisi 0x…, 5,000 per payment, 20,000 a week", "add item rice, bags, sell at 4,500, restock at 5", "how much came in this week"];
  },
  hire: (o) => [
    "daily pay-in for Keke 003, 9,500",
    ...(o?.agreements?.[0] ? [`how far ${o.agreements[0].asset}`] : []),
    "who never pay today",
    "remind me to service Keke 003 every 3 months",
    o?.mandates?.some((m: any) => m.mode === "vehicle") ? "how much went out this week" : "set up repairs: driver 0x…, garage Mama Ngozi Motors 0x…, 20,000 per payment, 50,000 a week"],
  diaspora: (o) => o?.projects?.length
    ? [`how far ${o.projects[0].name}`, `hold ${o.projects[0].name}`, "what's coming up", "convert 50 dollars to naira"]
    : ["create project Mum's house: contractor 0x…, verifier 0x…, stages 2,400,000, 3,000,000, 3,600,000", "convert 50 dollars to naira"],
};
const hour = () => { const h = new Date().getHours(); return h < 12 ? "Good morning." : h < 17 ? "Good afternoon." : "Good evening."; };
const GONE = "tendr.dismissed";
/** Server links may be bare paths ("/#/pay/x") when it has no public address; make them full links for sharing. */
const abs = (t: string) => t.replace(/(^|[\s(:])\/#\//g, `$1${location.origin}/#/`);
const gone = (): string[] => { try { return JSON.parse(localStorage.getItem(GONE) ?? "[]"); } catch { return []; } };

function GuardianChat({ o, wallet, mode, extra, onDone }: { o: any; wallet: string; mode: Mode; extra?: { ic: string; t: string; s: string; href?: string; kind?: "info" }[]; onDone: () => void }) {
  const [text, setText] = useState(""); const [log, setLog] = useState<Said[]>([]); const [listening, setListening] = useState(false); const a = useAction<any>();
  const [pending, setPending] = useState<string | null>(null); const [hidden, setHidden] = useState<string[]>(gone);
  const g = useLoad(() => api(`/api/owner/${wallet}/guardian`), [wallet, o]);
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const add = (x: Said) => setLog((l) => [...l, { ...x, text: abs(x.text) }].slice(-20));
  const end = useRef<HTMLDivElement>(null); const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (log.length) end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [log.length, a.busy]);
  const history = () => log.slice(-6).map((x) => ({ who: x.who, text: x.text.slice(0, 300) }));
  const send = (t: string) => { if (!t.trim()) return; add({ who: "you", text: t }); setText("");
    a.run(async () => { const r = await api("/api/guardian", await ownerSigned("guardian", { text: t, pending, history: history() }));
      setPending(r.kind === "unclear" && r.followUp ? r.followUp : null);
      add({ who: "guardian", text: r.reply, acts: r.href ? [{ label: r.hrefLabel ?? "Open", href: r.href }] : undefined,
        confirm: r.needsConfirm ? { text: r.understood ?? t, onchain: r.onchain ? r.action : undefined } : undefined }); return r; }); };
  const clear = (i: number) => setLog((l) => l.map((x, j) => (j === i ? { ...x, confirm: undefined } : x)));
  const confirm = (c: NonNullable<Said["confirm"]>, i: number) => { clear(i);
    a.run(async () => {
      if (c.onchain?.kind === "setup") {
        const x = c.onchain; add({ who: "guardian", text: "Confirm in your wallet. This sends one transaction." });
        const r = await createMandate({ mode: x.mode, label: x.label, operator: x.operator, payees: x.payees, perPayment: BigInt(x.perPayment), periodCap: BigInt(x.periodCap), period: x.period,
          threshold: BigInt(x.perPayment), days: 30, budget: BigInt(x.periodCap) * 5n, requireInvoice: true });
        add({ who: "guardian", text: `Done. "${x.label}" is set up. Share this link with ${short(x.operator)} so they can request payments: ${location.origin}/#/op/${r.id}\nTransaction: ${scan(r.tx)}` });
      } else if (c.onchain?.kind === "addPayee") {
        const x = c.onchain; add({ who: "guardian", text: "Confirm in your wallet. This sends one transaction." });
        const tx = await addPayeeOnchain({ mandateId: x.mandateId, c1Id: x.c1Id, address: x.address, label: x.label });
        add({ who: "guardian", text: `Done. ${x.label} is approved on "${x.mandateLabel}".\nTransaction: ${scan(tx)}` });
      } else if (c.onchain?.kind === "project") {
        const x = c.onchain; add({ who: "guardian", text: "Confirm in your wallet. This sends one transaction." });
        const r = await createProject({ name: x.name, contractor: x.contractor, verifier: x.verifier, amounts: x.amounts.map((v: string) => BigInt(v)), days: x.days });
        add({ who: "guardian", text: `Done. "${x.name}" is set up with ${x.amounts.length} stages. Send the contractor ${location.origin}/#/claim/${r.id} and the verifier ${location.origin}/#/verify/${r.id}. Fund it in dollars when you are ready.\nTransaction: ${scan(r.tx)}`, acts: [{ label: "Fund in dollars", href: "#/fund" }] });
      } else {
        const r = await api("/api/guardian", await ownerSigned("guardian", { text: c.text, confirm: true, nonce: crypto.randomUUID() }));
        add({ who: "guardian", text: r.reply, acts: r.href ? [{ label: r.hrefLabel ?? "Open", href: r.href }] : undefined });
      }
      onDone(); return true;
    });
  };
  const cancel = (i: number) => { clear(i); add({ who: "guardian", text: "Cancelled. Nothing was done." }); };
  const hide = (id: string) => { const n = [...hidden, id].slice(-200); localStorage.setItem(GONE, JSON.stringify(n)); setHidden(n); };
  const act = (x: Act) => {
    if (x.fill) { setText(x.fill); box.current?.focus(); }
    else if (x.share) window.open(`https://wa.me/?text=${encodeURIComponent(abs(x.share))}`, "_blank", "noopener");
    else if (x.href) location.hash = x.href.replace(/^#/, "");
  };
  const listen = () => {
    const rec = new SR(); rec.lang = "en-NG"; rec.interimResults = false; rec.maxAlternatives = 1;
    rec.onresult = (e: any) => send(e.results[0][0].transcript);
    rec.onerror = (e: any) => a.run(async () => { throw new Error(e.error === "not-allowed" ? "Microphone permission was refused. Type it instead." : `Could not hear that (${e.error}). Type it instead.`); });
    rec.onend = () => setListening(false); setListening(true); rec.start();
  };
  const [allNudges, setAllNudges] = useState(false);
  const nudges: Said[] = [
    ...(g.d?.nudges ?? []).filter((n: any) => (n.mode === "all" || n.mode === mode) && !hidden.includes(n.id))
      .map((n: any) => ({ who: "guardian" as const, text: n.text, bad: n.tone === "bad", acts: n.actions, nid: n.id })),
    ...(extra ?? []).filter((x) => !hidden.includes(`x-${x.t}`)).map((x) => ({ who: "guardian" as const, text: `${x.t}. ${x.s}`, acts: x.href ? [{ label: "Open", href: x.href }] : [], nid: `x-${x.t}` })),
  ];
  const Msg = ({ x, i }: { x: Said; i: number }) => <div className={`msg ${x.who}${x.bad ? " bad" : ""}`}><Linkified text={x.text} />
    {x.confirm && <div className="row2"><button disabled={a.busy} onClick={() => confirm(x.confirm!, i)}>{x.confirm.onchain ? "Review and sign" : "Do it"}</button><button className="secondary" disabled={a.busy} onClick={() => cancel(i)}>Cancel</button></div>}
    {(!!x.acts?.length || x.nid) && <div className="row2">{x.acts?.map((y) => <button key={y.label} className={y.fill ? "" : "secondary"} onClick={() => act(y)}>{y.label}</button>)}
      {x.nid && <button className="secondary" onClick={() => hide(x.nid!)}>Not now</button>}</div>}</div>;
  return <section className="chat">
    <div className="msg guardian">{hour()} {g.d?.greeting ?? ""} {nudges.length ? `${nudges.length === 1 ? "One thing needs" : `${nudges.length} things need`} your attention.` : "Nothing needs you right now."}</div>
    {(allNudges ? nudges : nudges.slice(0, 2)).map((x, i) => <Msg key={x.nid ?? i} x={x} i={-1} />)}
    {nudges.length > 2 && <button className="chip more" onClick={() => setAllNudges(!allNudges)}>{allNudges ? "Show fewer" : `Show ${nudges.length - 2} more`}</button>}
    {!log.length && <div className="chips">{EXAMPLES[mode](o).map((x) => <button key={x} className="chip" onClick={() => setText(x)}>{x}</button>)}</div>}
    {log.map((x, i) => <Msg key={i} x={x} i={i} />)}
    {a.busy && <div className="msg guardian mut">Working… a free-worded message can take up to a minute.</div>}
    {a.err && <div className="msg guardian bad">{a.err} <a href={REPORT} target="_blank" rel="noreferrer">Report a problem</a></div>}
    <div ref={end} />
    <form className="ask" onSubmit={(e) => { e.preventDefault(); send(text); }}>
      <input ref={box} value={text} onChange={(e) => setText(e.target.value)} placeholder={pending ? "Answer Guardian…" : "Tell Guardian what to do…"} aria-label="Instruction for Guardian" />
      {SR && <button type="button" className="secondary" disabled={listening || a.busy} onClick={listen} aria-label="Speak">{listening ? "…" : <Ico n="mic" />}</button>}
      <button type="submit" disabled={a.busy || !text.trim()} aria-label="Send"><Ico n="send" /></button>
    </form>
  </section>;
}
function Linkified({ text }: { text: string }) {
  return <span style={{ whiteSpace: "pre-line" }}>{text.split(/(https?:\/\/\S+)/).map((p, i) => /^https?:/.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer">{p.includes("celoscan") ? "View on Celoscan" : p}</a> : p)}</span>;
}

function GuardianTab({ data }: { data: ReturnType<typeof useOwnerData> }) {
  const { d, reload } = data; const tg = useAction<string>(); const o = d?.o;
  const pend = o?.requests.filter((r: any) => r.state === "PendingApproval") ?? [];
  return <><h1>Guardian</h1>
    <p className="mut">Guardian is tendr's agent. It works for you around the clock, inside the rules you set. No AI decides where money goes; fixed rules and the blockchain do.</p>

    {!!pend.length && <div className="card"><h2 style={{ marginTop: 0 }}>Waiting for you</h2>{pend.map((r: any) => <Approve key={r.request_id} r={r} done={reload} />)}</div>}
    <AgentKey data={data} />
    <div className="card"><h2 style={{ marginTop: 0 }}>What Guardian does on its own</h2>
      {["Checks every payment request: approved payee, caps, invoice, duplicates, unusual amounts, protected money", "Releases a project stage only after your verifier signs", "Pays your automatic restock orders when stock runs low", "Alerts you when a pay-in is missed or credit is overdue", "Warns you 48 hours before its key expires", "Sends you a daily money summary"].map((t) => <div key={t} className="row"><span>✓ {t}</span></div>)}</div>
    <div className="card"><h2 style={{ marginTop: 0 }}>Telegram</h2>
      {o?.telegramLinked ? <p>Linked. Every alert also goes to Telegram. Reply <b>/approve</b>, <b>/hold</b> or <b>/status</b> there.</p> : <>
        <p className="mut">Get every alert on your phone and approve from Telegram.</p>
        <button className="secondary" disabled={tg.busy} onClick={() => tg.run(async () => (await api("/api/telegram/code", await ownerSigned("telegram-code", {}))).code)}>Get a link code</button>
        {tg.res && <Ok>Send <b>/start {tg.res}</b> to <a href="https://t.me/tendragentbot" target="_blank">@tendragentbot</a> within 15 minutes.</Ok>}<Err m={tg.err} /></>}</div>
    <div className="sec-h"><h2>Everything Guardian did</h2></div>
    <div className="feed">{o?.events.map((e: any, i: number) => <div key={i} className="it"><span className={`evdot ${EVBAD.has(e.kind) ? "bad" : ""}`} /><span>{e.detail} <Tx h={e.tx_hash} /></span><span className="when">{ago(e.at)}</span></div>)}{o && !o.events.length && <p className="mut">Nothing yet.</p>}</div>
  </>;
}

function SettingsTab({ onRemoved }: { onRemoved: () => void }) {
  return <><h1>Settings</h1>
    <div className="card"><div className="mut">Owner wallet{ownerPasskey() ? " (passkey)" : " (backup key)"}</div><code>{ownerAddress()}</code></div>
    <a className="tile" href="https://github.com/Stella112/tendr/blob/main/docs/TESTER_GUIDE.md" target="_blank"><span className="ic">📘</span><span className="grow"><b>Guide</b></span><span className="chev">›</span></a>
    <a className="tile" href={REPORT} target="_blank"><span className="ic">🐞</span><span className="grow"><b>Report a problem</b></span><span className="chev">›</span></a>
    <button className="secondary" onClick={() => { if (confirm(ownerPasskey() ? "Sign out of the owner wallet on this browser? You can sign back in with your passkey." : "Remove the owner key from this browser? Make sure you have the backup.")) { forgetOwnerKey(); onRemoved(); } }}>Remove key from this browser</button></>;
}

const OWNER_PAGES = new Set(["new", "a", "report", "shop", "stock", "reserves", "fund", "mandate", "project"]);
function App() {
  const r = useRoute();
  const [p0, p1] = r;
  const [mode, setMode] = useMode();
  const [has, setHas] = useState(hasOwner());
  const data = useOwnerData();
  if (!p0) return <Landing />;
  const staffStock = p0 === "stock" && ownerAddress()?.toLowerCase() !== (p1 ?? "").toLowerCase(); // the staff link, opened by someone other than the owner
  if (p0 === "app" || (OWNER_PAGES.has(p0) && !staffStock)) {
    const isTab = p0 === "app"; const tab = isTab ? (p1 || "home") : "book";
    const alerts = attention(data.d, mode).filter((a) => !a.kind).length;
    let body: ReactNode;
    if (!has || !data.acct) body = <OwnerSetup done={() => { setHas(true); location.reload(); }} />;
    else if (!isTab) body = <><a className="back" href="#/app" onClick={(e) => { if (history.length > 1) { e.preventDefault(); history.back(); } }}>‹ Back</a>{ownerPage(p0, p1)}</>;
    else if (tab === "book") body = <BookTab mode={mode} data={data} />;
    else if (tab === "wallet") body = <WalletTab data={data} />;
    else if (tab === "upcoming") body = <ComingUp wallet={data.acct!.address} />;
    else if (tab === "guardian") body = <GuardianTab data={data} />;
    else if (tab === "settings") body = <SettingsTab onRemoved={() => setHas(false)} />;
    else body = <HomeTab mode={mode} data={data} />;
    return <Shell tab={tab} mode={mode} setMode={setMode} alerts={alerts}>{body}</Shell>;
  }
  let page: ReactNode;
  if (p0 === "staff") page = <StaffPage owner={p1} />;
  else if (p0 === "stock") page = <StockPage owner={p1} />;
  else if (p0 === "op") page = <Operator id={p1} />;
  else if (p0 === "claim") page = <Claim id={p1} />;
  else if (p0 === "verify") page = <Verify id={p1} />;
  else if (p0 === "pay") page = <Pay id={p1} />;
  else if (p0 === "r") page = <Receipt id={p1} />;
  else page = <p>Page not found. <a href="#/">Home</a></p>;
  return <div className="public"><div className="pubtop"><a href="#/">tendr</a><span className="mut">Own more. Worry less.</span></div>{page}</div>;
}
function ownerPage(p0: string, p1: string): ReactNode {
  if (p0 === "new" && p1 === "project") return <NewProject />;
  if (p0 === "new" && (p1 === "vehicle" || p1 === "shop")) return <NewMandate mode={p1} />;
  if (p0 === "new" && p1 === "paylink") return <NewPaylink />;
  if (p0 === "new" && p1 === "agreement") return <NewAgreement />;
  if (p0 === "a") return <AgreementView id={p1} />;
  if (p0 === "report") return <ReportPage />;
  if (p0 === "shop") return <ShopPage />;
  if (p0 === "stock") return <StockPage owner={p1} />;
  if (p0 === "reserves") return <ReservesPage />;
  if (p0 === "fund") return <Fund />;
  if (p0 === "mandate") return <MandateView id={p1} />;
  if (p0 === "project") return <ProjectView id={p1} />;
  return <p>Page not found.</p>;
}


createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
