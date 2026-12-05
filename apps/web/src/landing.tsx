// Public landing page. Every figure and claim here is real: transaction links point to Celo mainnet.
const TX = (h: string, label: string) => <a className="ln-tx" href={`https://celoscan.io/tx/${h}`} target="_blank" rel="noreferrer">{label} ↗</a>;

const PINS = [
  { x: 14, y: 22, flag: "🇬🇧", code: "USD₮", place: "London", note: "Owner abroad" },
  { x: 62, y: 18, flag: "🏗️", code: "Stage 2", place: "Enugu", note: "Building project" },
  { x: 70, y: 58, flag: "🛺", code: "₦ daily", place: "Lagos", note: "Keke on hire" },
  { x: 24, y: 70, flag: "🏪", code: "cNGN", place: "Aba", note: "Shop takings" },
];

export function Landing() {
  return <div className="ln">
    <nav className="ln-nav">
      <a className="ln-logo" href="#/">tendr</a>
      <div className="ln-links"><a href="#modes">Modes</a><a href="#how">How it works</a><a href="#proof">Proof</a><a href="https://github.com/Stella112/tendr" target="_blank" rel="noreferrer">GitHub</a></div>
      <a className="ln-cta" href="#/app">Open app</a>
    </nav>

    <section className="ln-hero">
      <div>
        <p className="ln-eyebrow">Live on Celo mainnet</p>
        <h1>Own more.<br />Worry less.</h1>
        <p className="ln-lede">tendr looks after the businesses and assets you own but don't run yourself. Someone else does the work. You set the limits. tendr pays only inside them, and tells you about every naira.</p>
        <ul className="ln-points">
          <li><b>Building at home:</b> stage by stage, only after your verifier confirms.</li>
          <li><b>Cars, keke and equipment on hire:</b> daily pay-ins, hire-purchase and repairs.</li>
          <li><b>Shops:</b> staff pay only approved suppliers, and takings come straight to you.</li>
        </ul>
        <div className="ln-row"><a className="ln-cta big" href="#/app">Start in the app</a><a className="ln-ghost" href="#how">See how it works</a></div>
      </div>
      <div className="ln-map" aria-label="Money moving from an owner abroad to things at home">
        <svg className="ln-lines" viewBox="0 0 100 100" preserveAspectRatio="none">
          {PINS.slice(1).map((p) => <line key={p.place} x1={PINS[0].x + 6} y1={PINS[0].y + 4} x2={p.x + 6} y2={p.y + 4} />)}
        </svg>
        {PINS.map((p, i) => <div key={p.place} className="ln-pin" style={{ left: `${p.x}%`, top: `${p.y}%`, animationDelay: `${i * 0.25}s` }}>
          <span className="ln-flag">{p.flag}</span><span><b>{p.code}</b><small>{p.place} · {p.note}</small></span></div>)}
        <div className="ln-limit">Limit: ₦300,000 per payment · weekly cap · expires in 7 days</div>
      </div>
    </section>

    <section className="ln-strip"><span>Built on</span><b>Celo</b><b>Altana smart wallets</b><b>Textile FX</b><b>cNGN</b><b>ERC-8004 agent ID</b></section>

    <section className="ln-band">
      <p>You set the limits.</p><p>The chain enforces them.</p><p className="dim">You see every payment.</p>
    </section>

    <section id="modes" className="ln-sec">
      <h2>One agent, three ways to use it</h2>
      <div className="ln-cards">
        <article><span className="ln-ic">🏪</span><h3>Shop</h3><p>Your staff run the shop, and tendr runs the money rules.</p>
          <ul><li>Suppliers paid only from your approved list, within your caps</li><li>Customer takings go to your wallet, never a staff account</li><li>Stock, restock orders, customer credit and refunds</li><li>Daily summary of money in and out</li></ul></article>
        <article><span className="ln-ic">🛺</span><h3>Hire</h3><p>Vehicles, keke and equipment someone else operates.</p>
          <ul><li>Daily or weekly pay-ins, with an alert if one is missed</li><li>Hire-purchase and rentals that both sides sign</li><li>Repairs paid only to garages you approved</li><li>Progress for every agreement</li></ul></article>
        <article><span className="ln-ic">🏗️</span><h3>Diaspora</h3><p>Build and invest at home from abroad.</p>
          <ul><li>Dollars become naira stablecoin on Textile FX</li><li>Money released one stage at a time to your contractor</li><li>Released only after the verifier you chose signs</li><li>Hold or stop it at any time</li></ul></article>
      </div>
    </section>

    <section id="how" className="ln-sec">
      <h2>How it works</h2>
      <ol className="ln-steps">
        <li><b>Your wallet, your money</b><span>Funds stay in your own smart wallet. tendr never holds them.</span></li>
        <li><b>Set the rules</b><span>Who can be paid, how much per payment and per week, and when approval is needed.</span></li>
        <li><b>Give the agent a limited key</b><span>It can only pay inside those rules, it expires, and you can switch it off in one tap.</span></li>
        <li><b>Watch on Telegram</b><span>Every payment, block and missed pay-in, with a receipt anyone can check.</span></li>
      </ol>
      <p className="ln-note">No AI decides where your money goes. Fixed rules check every payment, and the blockchain checks them again.</p>
    </section>

    <section id="proof" className="ln-sec">
      <h2>Not a mock-up. Real payments on Celo.</h2>
      <div className="ln-proof">
        <div>{TX("0x0cd9ea1f1980e2c7cb9a6a1d048486514f02df84a7f091c101ec7f38a7515069", "Dollars converted to naira on Textile FX")}</div>
        <div>{TX("0x4c47329726725d0bf09586f14c760c36cb183924c289ef77b4b688208b87fe9f", "Stage 1 released after the verifier signed")}</div>
        <div>{TX("0x1b246b1c19de81f095462c30a3174a1aa25fe0b28220977fe5ac6a1763f80fe3", "Agent paid an approved payee, inside its cap")}</div>
        <div>{TX("0xee96efc36bfb827a1745c3a036e559db10649a9c85391b4e72e39372ec16f2f3", "Over-the-limit payment refused onchain")}</div>
        <div>{TX("0xf899433ca39069223b2efb4b2425504136f92b4cbfa0a328fe9c5a383ce7e98f", "Agent switched off in one transaction")}</div>
        <div>{TX("0x2cf2da062786a018953be0426554948d85c8c11c3a932d25bb7311f71e8ac6cd", "Surplus naira converted back to dollars")}</div>
      </div>
      <p className="ln-note">These are our own test payments. Every transaction is listed in the <a href="https://github.com/Stella112/tendr/blob/main/docs/EVIDENCE.md" target="_blank" rel="noreferrer">evidence file</a>.</p>
    </section>

    <section className="ln-final">
      <h2>Own more. Worry less.</h2>
      <a className="ln-cta big" href="#/app">Open tendr</a>
    </section>

    <footer className="ln-foot">
      <p>tendr never holds your keys or your money. Nigeria's CBN virtual asset rules took effect on 5 Nov 2026; tendr does not claim to be compliant with them or exempt from them.</p>
      <p><a href="https://github.com/Stella112/tendr" target="_blank" rel="noreferrer">Code on GitHub</a> · <a href="https://t.me/tendragentbot" target="_blank" rel="noreferrer">Telegram bot</a> · <a href="https://github.com/Stella112/tendr/issues/new" target="_blank" rel="noreferrer">Report a problem</a></p>
    </footer>
  </div>;
}
