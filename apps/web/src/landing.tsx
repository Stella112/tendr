// Public landing page. Every figure and claim here is real: transaction links point to Celo mainnet.
const PROOF: [string, string][] = [
  ["0x0cd9ea1f1980e2c7cb9a6a1d048486514f02df84a7f091c101ec7f38a7515069", "Dollars converted to naira on Textile FX"],
  ["0x4c47329726725d0bf09586f14c760c36cb183924c289ef77b4b688208b87fe9f", "Stage 1 released after the verifier signed"],
  ["0x1b246b1c19de81f095462c30a3174a1aa25fe0b28220977fe5ac6a1763f80fe3", "Agent paid an approved payee, inside its cap"],
  ["0xee96efc36bfb827a1745c3a036e559db10649a9c85391b4e72e39372ec16f2f3", "Payment over the cap refused onchain"],
  ["0xf899433ca39069223b2efb4b2425504136f92b4cbfa0a328fe9c5a383ce7e98f", "Agent key revoked in one transaction"],
  ["0x2cf2da062786a018953be0426554948d85c8c11c3a932d25bb7311f71e8ac6cd", "Surplus naira converted back to dollars"],
];

// Hero map: one owner abroad, three things at home. Coordinates in % of the panel.
const OWNER = { x: 16, y: 20, sym: "$", code: "USD₮", place: "London", note: "Owner" };
const PINS = [
  { x: 56, y: 14, sym: "₦", code: "Stage 2 of 3", place: "Enugu", note: "Building" },
  { x: 58, y: 46, sym: "₦", code: "₦4,000 a day", place: "Lagos", note: "Keke on hire" },
  { x: 22, y: 66, sym: "₦", code: "Supplier paid", place: "Aba", note: "Shop" },
];

const MODES = [
  { t: "Shop", s: "Your staff run it. tendr runs the money rules.",
    l: ["Suppliers paid only from your list, inside caps", "Customer takings land in your wallet, not a staff account", "Stock, restock orders, customer credit, refunds"] },
  { t: "Hire", s: "Cars, keke and equipment someone else operates.",
    l: ["Daily or weekly pay-ins, with an alert when one is missed", "Hire-purchase and rentals both sides sign", "Repairs paid only to garages you approved"] },
  { t: "Diaspora", s: "Build at home while you live abroad.",
    l: ["Dollars become naira stablecoin on Textile FX", "One stage at a time, only to your contractor", "Only after the verifier you chose signs"] },
];

const STEPS = [
  ["Your wallet", "Money stays in your own smart wallet. tendr never holds it."],
  ["Your rules", "Who can be paid, how much per payment and per week, when you must approve."],
  ["A limited key", "The agent can pay only inside those rules. It expires, and you can revoke it."],
  ["Every payment on Telegram", "Paid, blocked or missed, each with a receipt anyone can check."],
];

export function Landing() {
  return <div className="ln">
    <nav className="ln-nav">
      <a className="ln-logo" href="#/">tendr</a>
      <div className="ln-links"><a href="#modes">Modes</a><a href="#how">How it works</a><a href="#proof">Proof</a><a href="https://github.com/Stella112/tendr" target="_blank" rel="noreferrer">GitHub</a></div>
      <a className="ln-open" href="#/app">Open app</a>
    </nav>

    <section className="ln-hero">
      <div className="ln-copy">
        <h1>Own more.<br />Worry less.</h1>
        <p className="ln-lede">An agent for the businesses and assets you own but don't run yourself. Someone else does the work. You set the limits, the agent pays only inside them, and you see every payment.</p>
        <dl className="ln-facts">
          <div><dt>Building projects</dt><dd>released stage by stage</dd></div>
          <div><dt>Vehicles on hire</dt><dd>daily pay-ins and repairs</dd></div>
          <div><dt>Shops</dt><dd>suppliers inside caps</dd></div>
        </dl>
        <a className="ln-btn" href="#/app">Start in the app</a>
      </div>
      <div className="ln-map" aria-label="Money moving from an owner in London to a building project, a keke and a shop in Nigeria">
        <svg className="ln-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {PINS.map((p, i) => <g key={p.place}>
            <path id={`r${i}`} d={`M${OWNER.x + 3} ${OWNER.y + 5} L${OWNER.x + 3} ${p.y + 5} L${p.x + 3} ${p.y + 5}`} />
            <circle r=".9"><animateMotion dur={`${3 + i * .6}s`} repeatCount="indefinite" begin={`${i * .8}s`}><mpath href={`#r${i}`} /></animateMotion></circle>
          </g>)}
        </svg>
        {[OWNER, ...PINS].map((p) => <div key={p.place} className={`ln-pin${p === OWNER ? " own" : ""}`} style={{ left: `${p.x}%`, top: `${p.y}%` }}>
          <span className="ln-sym">{p.sym}</span><span><b>{p.code}</b><small>{p.place} · {p.note}</small></span></div>)}
        <div className="ln-limit"><span>Per payment</span><b>₦300,000</b><span>Per week</span><b>₦900,000</b><span>Key expires</span><b>7 days</b></div>
      </div>
    </section>

    <div className="ln-strip"><b>Celo</b><b>Altana</b><b>Textile FX</b><b>cNGN</b><b>ERC-8004</b><b>Telegram</b></div>

    <section className="ln-band" aria-label="You set the limits. The chain enforces them.">
      <p>You set</p><p className="r">the limits</p><p className="c">The chain</p><p className="r">enforces them</p>
    </section>

    <section id="modes" className="ln-tree">
      <div className="ln-stem" />
      <h2>One set of limits</h2>
      <p className="ln-sub">Three ways to use it. The same agent and the same rules underneath.</p>
      <svg className="ln-branch" viewBox="0 0 300 80" preserveAspectRatio="none" aria-hidden="true">
        <path d="M150 0 V20 C150 50 50 40 50 80" /><path d="M150 0 V80" /><path d="M150 0 V20 C150 50 250 40 250 80" />
      </svg>
      <div className="ln-modes">{MODES.map((m) => <article key={m.t}><h3>{m.t}</h3><p>{m.s}</p><ul>{m.l.map((x) => <li key={x}>{x}</li>)}</ul></article>)}</div>
    </section>

    <section id="how" className="ln-sec">
      <h2>How it works</h2>
      <ol className="ln-route">{STEPS.map(([t, s]) => <li key={t}><b>{t}</b><span>{s}</span></li>)}</ol>
      <p className="ln-note">No AI decides where money goes. Fixed rules check every payment, then the contract checks them again.</p>
    </section>

    <section id="proof" className="ln-sec">
      <h2>Real payments on Celo</h2>
      <div className="ln-table">{PROOF.map(([h, t]) =>
        <a key={h} href={`https://celoscan.io/tx/${h}`} target="_blank" rel="noreferrer"><span>{t}</span><code>{h.slice(0, 8)}…{h.slice(-6)}</code><i>View</i></a>)}</div>
      <p className="ln-note">Our own test payments, under $1 each. All of them are in the <a href="https://github.com/Stella112/tendr/blob/main/docs/EVIDENCE.md" target="_blank" rel="noreferrer">evidence file</a>.</p>
    </section>

    <section className="ln-final">
      <h2>Own more.<br />Worry less.</h2>
      <a className="ln-btn" href="#/app">Open tendr</a>
    </section>

    <footer className="ln-foot">
      <span className="ln-logo">tendr</span>
      <p>tendr never holds your keys or your money. Nigeria's CBN virtual asset rules took effect on 5 Nov 2026; tendr does not claim to be compliant with them or exempt from them.</p>
      <p><a href="https://github.com/Stella112/tendr" target="_blank" rel="noreferrer">GitHub</a><a href="https://t.me/tendragentbot" target="_blank" rel="noreferrer">Telegram bot</a><a href="https://github.com/Stella112/tendr/issues/new" target="_blank" rel="noreferrer">Report a problem</a></p>
    </footer>
  </div>;
}
