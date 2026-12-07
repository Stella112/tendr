# tendr

**Own more. Worry less.**

tendr is an agent that looks after businesses and assets you own but don't run yourself. You give someone limited authority over money. tendr enforces the limits onchain, and you see every payment.

Live: **https://gettendr.xyz** (Celo mainnet, chain 42220) · Code: https://github.com/Stella112/tendr · Problems: [open an issue](https://github.com/Stella112/tendr/issues/new)

## At a glance

| | |
|---|---|
| **What** | An owner sets limits (who may pay, approved payees, per-payment and daily or weekly caps, expiry, approval threshold). An agent with a capped, expiring Altana session key pays only inside them. The owner sees every payment on Telegram and can revoke in one transaction. |
| **Modes** | Building project from abroad (stage releases after a verifier signs) · Keke, car or equipment hire (daily pay links, missed-payment alerts, capped repairs) · Shop (capped supplier payments, takings straight to the owner, stock book) |
| **Celo** | Mainnet only. Altana smart agentic wallet + session keys, Textile FX USD₮ ⇄ cNGN (automatic top-up and sweep), MiniPay payers, ERC-8004 agent [10243](https://celoscan.io/tx/0xc236471937b1dd3de3f65e5c402e9be9e20ee92b53e4a5a8f9981b58a85672a2), attribution code `celo_a31db52de193` checked with `verifyTx` |
| **Proof** | Every tx hash with its purpose in [`docs/EVIDENCE.md`](docs/EVIDENCE.md). 212 automated tests (30 contract, 163 API, 19 packages). Each claim below links a tx, a test or a log. |

<table>
<tr>
<td align="center" width="25%"><img src="docs/screenshots/landing.png" width="200" alt="tendr home page"><br><sub>gettendr.xyz</sub></td>
<td align="center" width="25%"><img src="docs/screenshots/pay.png" width="200" alt="Pay link: pay in cNGN or USD₮"><br><sub>A pay link: naira, or USD₮ at Textile's rate</sub></td>
<td align="center" width="25%"><img src="docs/screenshots/minipay-receipt.jpg" width="200" alt="Receipt opened inside MiniPay"><br><sub>Paid from inside MiniPay: <a href="https://celoscan.io/tx/0x37b87dfe02d2111193bd27adffc1563d3b30ca4aca75e0e127316c92344eec9f">tagged tx</a></sub></td>
<td align="center" width="25%"><img src="docs/screenshots/telegram-alerts.jpg" width="200" alt="Telegram alerts"><br><sub>The owner's Telegram: key granted, payment confirmed</sub></td>
</tr>
</table>

### Try it in two minutes (no sign-up)

1. **See a real receipt:** https://gettendr.xyz/#/r/193c44aa. It was paid from MiniPay, no login needed.
2. **Open a real pay link:** https://gettendr.xyz/#/pay/8wWqqYuv. Tap *Pay in USD₮* to see the amount at Textile's live rate. Inside MiniPay or a wallet browser you can pay it. Amounts are tiny, and the money goes straight to the owner's wallet.
3. **See what staff see:** [the shop's staff stock page](https://gettendr.xyz/#/stock/0x95e66c2E2ef848DF63690bf75f0549a4aEc53f6D) <img src="docs/screenshots/staff-stock.png" width="120" align="right" alt="Staff stock page">. It shows whose shop it is, and whether your wallet may record.
4. **Run your own business:** open https://gettendr.xyz, *Create a free account* (passkey, no seed phrase), then follow [`docs/TESTER_GUIDE.md`](docs/TESTER_GUIDE.md). A new owner wallet's first action needs about 11.6 CELO once for Altana's registration (see Limitations).

## The problem

For example (an illustration, not one of our users): a Nigerian working in London is building a house for their parents in Enugu. Today they send naira to a site manager and hope. Money for the roof becomes money for something else, and stages get paid before the work is done. The same trust gap exists for a keke or a car that a driver runs for you, and for a shop your staff run.

## Who it is for

| Mode | Users | The job tendr does for them |
|---|---|---|
| **Diaspora** | Africans in the diaspora building or running something at home | Pay a contractor in naira stage by stage, only after a verifier they chose confirms the work, while their money stays in dollars until it is needed |
| **Hire** | Nigerian owners of kekes, cars and equipment on hire purchase or daily hire | Drivers pay the owner's wallet directly through a pay link, a missed payment raises an alert, and repairs go only to approved garages inside a cap |
| **Shop** | Nigerian traders whose staff run the shop | Staff pay only approved suppliers inside caps, and customer takings go straight to the owner's wallet |

**First outside user (7 Dec 2026).** A Diaspora owner using wallet `0x3987…68a1`, which is not ours and was not funded by us (its funder has been active since 2023 with no link to our wallets), ran the full Diaspora loop on the live app:
1. Created the project "My brother house" with 3 stages ([`0xb8570cf4…`](https://celoscan.io/tx/0xb8570cf43cf1cbc15e6729e1991c87a089b6f7c494d88efff7fa837a433d6b95)).
2. Granted the agent key.
3. Had the agent convert 1.00 USD₮ to cNGN on Textile ([`0x7f312e39…`](https://celoscan.io/tx/0x7f312e39a70326e4334e0aab2816deb6c7462ec92ef900d1170f0f58fbda8af6)).
4. Had stage 1 released to their contractor after the verifier signed ([`0x6325340a…`](https://celoscan.io/tx/0x6325340afdec1ec7bf6cc063e77b7e1c9300e9349ed3b1bac6365653352f9de2)).

All of these transactions except the key grant carry our tag. The tester is a trader who also freelances, reached through Maris's own contacts. They hold the owner, contractor and verifier wallets themself; none of the three belongs to our team or was funded by us (the contractor wallet's only token transfer is this release). Afterwards they told Maris they liked it and asked us to keep building. We identify users by wallet, not by personal name: tendr stores no personal data beyond a wallet address and a Telegram ID. **Second outside user (6 Dec 2026).** A friend of Maris paid the hire pay link "keke" in USD₮ from their own MiniPay wallet `0x1a7d…29d5`, with gas paid in USD₮ ([`0x37b87dfe…`](https://celoscan.io/tx/0x37b87dfe02d2111193bd27adffc1563d3b30ca4aca75e0e127316c92344eec9f), tagged). The owner was our test shop wallet, so this counts as an outside payer, not an outside owner. The wallet has been active since 8 Nov 2026 and has no transfers from our wallets.

All other rows in `docs/EVIDENCE.md` are our own test activity.

## How it works

One mandate engine, three modes. Each mode works the same way: the owner sets limits, someone works inside them, and tendr enforces those limits onchain.

| Mode | Who works inside the limits | What tendr enforces |
|---|---|---|
| **M1 Building project** (lead) | contractor, verifier | Money is released one stage at a time, only to the contractor the owner fixed, only after the verifier the owner chose signs that the stage is done. No release can be more than that stage's amount. |
| **M2 Vehicle and asset** | drivers, repair operator | Drivers pay the owner's wallet directly through a pay link with an expected daily or weekly amount. A missed payment alerts the owner. The repair operator can pay only approved garages, inside a weekly cap. |
| **M3 Shop** | staff, customers | Staff can pay only approved suppliers, inside per-payment and period caps. Above a threshold, the owner must approve. Customer takings go straight to the owner's wallet through pay links, never through a staff account. |

### The money path (M1)

1. The owner's wallet is an [Altana](https://docs.altana.network) smart agentic wallet on Celo. The owner key stays in the owner's browser.
2. The owner funds the wallet in USDT and can keep it in dollars. When a stage is released, the agent first changes just enough USD₮ to cNGN on [Textile FX](https://fx-docs.textilecredit.com) in one tagged swap that the wallet sends itself. Later it changes naira left over beyond what the project still needs back to USD₮ (D54). The owner sets the most the agent may ever convert, as an onchain allowance. The owner can also convert by hand.
3. The owner creates the project on our policy contract **C1** ([`0x103fe41c…bf78`](https://celoscan.io/address/0x103fe41ce2f630dccd1703a2e8b9d0878db9bf78)), fixing the contractor, the verifier and the stage amounts.
4. The owner grants the tendr agent an Altana session key. It can call only `C1.pay`, `C1.releaseStage` and Textile's swap contract, with an expiry and a daily USD₮ limit. It pays its network fees in USD₮ when it can. Revoking it is one transaction.
5. The contractor marks a stage done. The verifier signs an EIP-712 confirmation. The agent checks it, and C1 checks it again onchain before paying the contractor.

Altana session keys can restrict which contract and function the agent calls, but not who receives tokens (`docs/VERIFIED.md` V6). That is why C1 exists: it holds the payee allowlist, the caps, the stages and the verifier check. LLMs are never involved in moving money. Every decision is deterministic code plus onchain checks.

## Architecture

```
owner browser (owner key, Altana SDK)  ──execute──▶  Altana wallet (EIP-7702)  ──▶  C1 TendrMandates  ──▶  payees
                                                          ▲ session key (C1 + Textile reactor calls only)
tendr server (Fastify + SQLite + bot) ── agent signs ─────┘
payers / operators / contractors / verifiers: their own wallet (MiniPay or any injected wallet)
```

- `contracts/`: C1 `TendrMandates.sol` (Foundry, OpenZeppelin ECDSA/EIP-712). 30 Foundry tests: double release, wrong caller, wrong signer, unlisted payee, over per-payment cap, over period cap, paused, replay on another mandate, expired.
- `apps/api`: Fastify API, mandate engine (C5), automatic conversion (`convert.ts`), pay links and receipts, Guardian chat and reminders, Telegram bot (grammY), SQLite (`node:sqlite`). 163 Vitest tests (plus 19 in `packages/`).
- `apps/web`: Vite + React, mobile-first. Pages: owner dashboard, new project/vehicle/shop, fund, pay link, operator, contractor claim, verifier confirm, pay, receipt, agreements, report, shop credit and refunds, staff, protected money, stock.
- `packages/chain`: viem client, attribution tag helpers. `packages/altana`: session grant/pay/revoke. `packages/textile`: RFQ quotes (with an API key, or keyless with the owner's signature), price levels and quote checks.
- `scripts/`: one spike per verification gate, plus `evidence.ts`.

Every call to an outside service was checked against official docs first. Sources and findings are in [`docs/VERIFIED.md`](docs/VERIFIED.md), and design choices are in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Track mapping, with proof

| Track | Requirement | Proof |
|---|---|---|
| Textile FX: Stablecoin Corridors | Tagged Textile conversion in the product flow | USDT→cNGN swap sent by the Altana wallet: [`0x0cd9ea1f…5069`](https://celoscan.io/tx/0x0cd9ea1f1980e2c7cb9a6a1d048486514f02df84a7f091c101ec7f38a7515069). Automatic conversion by the agent key with our Textile API key: top-up USD₮→cNGN before a payment [`0xe067c574…1175`](https://celoscan.io/tx/0xe067c574d6ee5188c43d2e811738737ae52798f3af7b7f19c18473137bba1175), and left-over cNGN→USD₮ [`0x1987a0dd…c107`](https://celoscan.io/tx/0x1987a0dd2466b7f9c73c1d20c268cb2e12ea3d5d15f1e8858d00e6f42ac1c107). All verifyTx `altana,celo_a31db52de193` |
| | Local stablecoin reaches a recipient | cNGN stage releases to the contractor: [`0x4c473297…fe9f`](https://celoscan.io/tx/0x4c47329726725d0bf09586f14c760c36cb183924c289ef77b4b688208b87fe9f), [`0xdcecc726…d2e8`](https://celoscan.io/tx/0xdcecc726d42d5966fb0cd5fa9d0ca945bd77db1a5a1f74b40aeb0fe4ce49d2e8). On 7 Dec the first owner from outside the team ran this on the live app: the server's agent converted 1.00 USD₮ to 1,463.26 cNGN on Textile ([`0x7f312e39…8af6`](https://celoscan.io/tx/0x7f312e39a70326e4334e0aab2816deb6c7462ec92ef900d1170f0f58fbda8af6)) and released stage 1, 100 cNGN, to the contractor that owner fixed ([`0x6325340a…9de2`](https://celoscan.io/tx/0x6325340afdec1ec7bf6cc063e77b7e1c9300e9349ed3b1bac6365653352f9de2)), both tagged. The contractor wallet belongs to that outside tester, not to our team, so the cNGN reached a recipient outside the team. |
| Altana: Smart Agentic Wallets | Agent acts from an Altana wallet under a capped, expiring, revocable session key | Grant [`0x019e5549…a23f`](https://celoscan.io/tx/0x019e5549f88b5c9e5c57022b29acd0b756c9decda123cdef20164a64b2a8a23f), agent payment [`0x1b246b1c…0fe3`](https://celoscan.io/tx/0x1b246b1c19de81f095462c30a3174a1aa25fe0b28220977fe5ac6a1763f80fe3), over-cap payment reverted onchain [`0xee96efc3…f2f3`](https://celoscan.io/tx/0xee96efc36bfb827a1745c3a036e559db10649a9c85391b4e72e39372ec16f2f3), revoke [`0xf899433c…e98f`](https://celoscan.io/tx/0xf899433ca39069223b2efb4b2425504136f92b4cbfa0a328fe9c5a383ce7e98f). A key used before expiry [`0x7a5dbd92…c7a`](https://celoscan.io/tx/0x7a5dbd92be4720ba9605f46e6c4bc375adc2521aa64bad102f23d3fa069ddc7a) is refused after it with no revoke (V24). The key's daily USD₮ limit refused a conversion over it, and the agent's swaps paid their fees in USD₮ (V25). |
| All tracks | ERC-8004 identity | agentId 10243, registration [`0xc2364719…72a2`](https://celoscan.io/tx/0xc236471937b1dd3de3f65e5c402e9be9e20ee92b53e4a5a8f9981b58a85672a2) |
| Self Agent ID | Not entered | Registration did not complete (a network timeout, then the Self app declined the scan), the Self-gated x402 service was not built, and the human check failed gate G3 (`docs/VERIFIED.md` V4, `docs/DECISIONS.md` D46). |

Every tagged transaction we know of is listed in [`docs/EVIDENCE.md`](docs/EVIDENCE.md). That file is rebuilt and re-checked onchain by `scripts/evidence.ts`.

## Run it yourself

Requires Node 22+ and pnpm 10.

```
pnpm install
cp .env.example .env      # fill CELO_RPC_URL, ATTRIBUTION_CODE, AGENT_MASTER_KEY (random 32 bytes), C1_ADDRESS
pnpm build                # builds the web app
pnpm start                # API + web on :8787
pnpm test                 # API and package tests
cd contracts && forge test
```

Optional: `TELEGRAM_BOT_TOKEN`. With `PUBLIC_BASE_URL` set to an https URL, the bot uses a webhook and needs `TELEGRAM_WEBHOOK_SECRET`. Without it, the bot uses long polling.

### Reproduce the Textile conversion on mainnet

Each script spends at most 1.00 USD₮ and writes its log to `docs/`. Tags are checked with `verifyTx` at the end.

| Script | What it shows | Needs in `.env` |
|---|---|---|
| `pnpm tsx scripts/v8-textile.ts` | Keyless RFQ from a plain wallet, USD₮ → cNGN, our tag appended to `transactions.swap.data` | `BUILD_WALLET_PRIVATE_KEY` (holding 1 USD₮ and a little CELO), `ATTRIBUTION_CODE` |
| `pnpm tsx scripts/v25-auto-convert.ts` | The server's own `Converter` and `Agent`: an agent session key sweeps cNGN → USD₮ and tops up USD₮ → cNGN from an Altana wallet, then revokes | `ALTANA_TEST_OWNER_KEY` (an Altana wallet already set up), `TEXTILE_API_KEY`, `C1_ADDRESS`, `ATTRIBUTION_CODE` |
| `pnpm tsx scripts/check-tx.ts <hash>` | Read-only: status, fee currency, decoded tags and token transfers of any tx | none |

In the app itself the conversion runs on its own: fund a project in USD₮, turn on automatic conversion in Wallet, and release a stage.

A non-technical walkthrough is in [`docs/TESTER_GUIDE.md`](docs/TESTER_GUIDE.md).

## Limitations, said plainly

- **Two outside users so far.** On 7 Dec, wallet `0x3987…68a1` (funded from a wallet active since 2023 with no link to ours) created a diaspora project on the live app, granted the agent key, and had stage 1 converted and released, all tagged (`docs/EVIDENCE.md`, rows dated 2026-12-07). The tester holds the contractor and verifier wallets too, so the 100 cNGN went to a wallet outside the team but held by the same person who sent it: one real user, not three. Every earlier transaction is our own test activity. The second is a friend of Maris who paid a hire pay link from their own MiniPay on 6 Dec (`0x37b87dfe…`, tagged). That wallet has been active since 8 Nov, before the hackathon, and was never funded by us. The count will stay exact, without padding.
- **Owner keys:** the owner either creates a passkey wallet (the key never leaves the phone's passkey store) or keeps a backup key in the browser (localStorage). Passkey wallets are not yet tested on a phone or mainnet, and they can't fund through Textile yet: there is no documented way for a passkey wallet to sign Textile's quote request (`docs/DECISIONS.md` D43, `docs/BACKLOG.md`).
- **A new Altana wallet needs about 11 CELO once** (about $0.55): a $0.50 key-registration fee set in dollars and charged in CELO at the onchain price, plus about 1 CELO of relay fees (`docs/VERIFIED.md` V17). It is per owner wallet, not per shop, vehicle or project ([top-up tx](https://celoscan.io/tx/0x44c944659515bf67bb47a86fa840dc6d2dd7d1213add2d8253ae069211588202)). After setup, the owner's own actions pay the relay fee in USD₮ when the wallet holds some: about 0.003 USD₮ and no CELO ([tx](https://celoscan.io/tx/0x81cffd85b9a9f95cd6c254b6a498e4fdd948dcc60d946899a96cdabecd564c2a), V21). The registration itself can't be paid in USD₮: Altana's quote asks for CELO either way (V21). Payments the agent makes under its session key still pay 0.1–0.3 CELO each in relay fees. tendr does not pay these fees for owners: sending CELO to an owner's wallet would make that owner "funded by us", so they would no longer count as an independent user (D49).
- **Altana session grants and revokes don't carry our attribution tag.** Payments and swaps through the wallet do (`altana,celo_a31db52de193`).
- **Telegram alerts** run through [@tendragentbot](https://t.me/tendragentbot) (webhook on gettendr.xyz). On 6 Dec 2026 `getWebhookInfo` showed the webhook set with no pending updates. A real alert run on a fresh account has not been recorded yet.
- **MiniPay**: inside MiniPay the app connects the wallet by itself (no connect button, no sign-in signature), and the owner can add USD₮ from MiniPay to the tendr wallet and send it back. MiniPay can't control the tendr wallet itself: Altana's docs say a browser wallet can't be its admin, so a passkey does that (V20). On 6 Dec Maris opened a naira pay link inside MiniPay: the page loaded, connected and reached the token transfer, which failed because MiniPay holds no cNGN (V26). Naira links can now be paid in USD₮ at Textile's rate, the default inside MiniPay (D58). The same link was then paid in USD₮ from MiniPay, tagged, with gas paid in USD₮ (`0x37b87dfe…`, V26): the app signs inside MiniPay (gate G5 pass). Passkeys inside MiniPay are not yet tested.
- **One country, one currency for now.** tendr settles in naira (cNGN, Textile FX). Other African currencies (KES, GHS, ZAR and the West African CFA franc on Mento) are planned, not built (`docs/BACKLOG.md`, D49).
- **Automatic conversion is proven both ways on mainnet.** With our test wallet the agent key topped up USD₮ → cNGN ([`0xe067c574…`](https://celoscan.io/tx/0xe067c574d6ee5188c43d2e811738737ae52798f3af7b7f19c18473137bba1175)) and sold left-over cNGN → USD₮ ([`0x1987a0dd…`](https://celoscan.io/tx/0x1987a0dd2466b7f9c73c1d20c268cb2e12ea3d5d15f1e8858d00e6f42ac1c107)). On 7 Dec the live server ran the top-up and the stage release together for an outside owner (`0x7f312e39…`, then `0x6325340a…`), both tagged. The live server builds the converter in `apps/api/src/server.ts` and calls `topUp` before every agent payment or release. Keys granted before 6 Dec, 11 PM WAT, can't convert.
- **Self Agent ID was planned, then dropped.** We meant to register the tendr agent with Self, so it is backed by a verified human, and to add a small paid service that serves only agents with a valid Self Agent ID. Two registration attempts on 4 Dec failed. The first hit a network timeout. In the second, the Self app declined Maris's ID scan several times without saying why. With no registered agent, the Self-gated service had nothing to check, so we did not build it. Separately, Self's docs describe no way to check from code that an ordinary wallet (a contractor or verifier) belongs to a real person, so we do not claim any human check (`docs/VERIFIED.md` V4, `docs/DECISIONS.md` D46). A project can win in at most two tracks, so we put the time into Altana and Textile. tendr is still registered on ERC-8004 as agent 10243.
- tendr only sees payments made through its own pay links. It cannot see cash or bank transfers.
- Not built: custody, fiat on- and off-ramps, KYC, disputes beyond hold and revoke, multi-contractor projects (`docs/BACKLOG.md`).

## Also built, on the same engine

- **Automatic conversion (D54):** the owner keeps dollars. Before the agent pays or releases a stage, it changes just enough USD₮ to cNGN on Textile, and it sells naira left over beyond reserves and unreleased stages back to USD₮. Limits are onchain: the owner's allowance to Textile's swap contract (total) and the agent key's daily USD₮ cap. The server also refuses a quote more than 2% worse than Textile's own price. Quotes use a Textile API key, so the owner doesn't sign each one.
- **Guardian Memory:** tell Guardian "remind me tomorrow 9am", "Ade pays every Friday 35k" or "service Keke 003 every 3 months". It shows the reminder back, saves it only when you confirm, and sends it to Telegram and the app on time (West Africa Time), even with the app closed. Book shows everything coming up in the next 30 days. "How much did I pay Emeka Motors last time?" answers from confirmed onchain payments, and a payment more than 20% above the last one to the same payee gets a warning before you confirm. A reminder never pays anything (`docs/DECISIONS.md` D51).

Each of these was added after the three modes and is covered by tests (`docs/PROGRESS.md`, `docs/DECISIONS.md` D32 to D45). None of them moves money outside the limits above.

- **Rental, revenue-share and hire-purchase agreements** over pay links. The operator confirms the exact terms with a signature. tendr shows financial progress only (paid, arrears, percent), which is not a transfer of legal ownership.
- **Ledger and reports:** money in and out through tendr by day, week or month, per asset, project or shop, plus a daily Telegram summary.
- **Invoices on payment requests:** required by default. The amount must match, the same invoice can't be paid twice, and unusual amounts (more than twice the payee's usual) wait for the owner.
- **Invoice photo to draft request:** an AI model reads the photo and fills in the form; it never decides or pays. This is off unless the server has `ANTHROPIC_API_KEY`, and it has not yet been tested against the live model.
- **Shop credit and refunds:** per-staff credit limits, a repay link for each credit, and refunds only against a payment tendr confirmed onchain, back to the same payer, approved and paid by the owner.
- **Protected money:** named reserves (for example restocking or emergency) and unreleased project stages. The agent can't pay from either, and the server checks the wallet balance onchain before every agent payment.
- **Stock:** items, stock in with supplier prices, sales, counts, restock alerts, and recorded sales against takings confirmed onchain.
- **Automatic restock orders:** the owner signs a standing order per item (supplier, quantity, agreed price). When stock reaches the restock level, tendr pays it through the normal engine, so caps, approvals and protected money still apply.
- **Voice requests:** the operator speaks a request ("pay Mama Bisi Garage 15,000 for invoice 42"). The phone turns speech into text, and fixed rules fill in the form, with no AI model. Where the phone can't do speech, they type the same sentence.
- **Guardian, across all three modes:** the app opens on a Guardian chat. Guardian speaks first: from recorded state it raises low stock (with the last supplier and price, and a ready restock payment if that supplier is approved), late daily or weekly pay-ins, hire agreements behind or unsigned, overdue customer credit, a stage the contractor says is done (with a link for the verifier), a confirmed stage on hold, payments waiting for approval, protected money larger than the balance, and an agent key that is off or expiring. It also greets the owner with today's takings and what it did on its own in the last 24 hours. Every suggestion only fills the box, opens a page or shares a link (WhatsApp); nothing moves without the owner's preview. The owner can type or say: Shop ("set up shop: staff 0x…, supplier Mama Bisi 0x…, 5,000 per payment, 20,000 a week", "add item rice…", "pay Mama Bisi Stores 2,000 for invoice 12", "sold 3 bags of rice for 13,500"); Hire ("daily pay-in for Keke 003, 9,500", "how far Keke 003", "who owes me"); Diaspora ("create project Mum's house: contractor 0x…, verifier 0x…, stages 2.4m, 3m, 3.6m", "how far Mum's house", "hold Mum's house", "resume Mum's house", "convert 50 dollars to naira"); and money questions ("how much can I withdraw", "how much went out this week"). Fixed rules read these, including common Nigerian Pidgin ("abeg pay…", "who never pay", "wetin I spend", "how e dey for…"). When something is missing Guardian asks ("How much should I pay Mama Bisi Stores?") and the answer completes the instruction. Optionally, a model rewrites looser wording into one of those plain sentences, using the last few messages for context; it can be any OpenAI-compatible provider (for example Fortytwo) or Anthropic, set in `.env` (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`), and free models that may train on requests are refused. The model never pays or decides: the rules re-read its sentence, the owner sees "I read that as …" and confirms, and payments still go through the caps, approvals and the onchain contract. Not yet tested against a live model.
- **Passkey owner wallets:** the owner can create the wallet with a passkey (fingerprint, face or PIN) instead of a backup key, and sign back in on a new phone through their Google or Apple account. Not yet tested on a phone or on mainnet; Textile funding still needs a backup-key wallet.
- **Converting surplus to USDT:** the owner converts surplus cNGN (never protected money or unreleased stages) back to USDT through Textile FX, in one tagged transaction. Tested on mainnet: 1,451 cNGN → 0.999172 USDT, tagged ([`0x2cf2da06…c6cd`](https://celoscan.io/tx/0x2cf2da062786a018953be0426554948d85c8c11c3a932d25bb7311f71e8ac6cd), `docs/VERIFIED.md` V15).

Not built: transcribing recorded audio files (for example forwarded WhatsApp voice notes), WhatsApp beyond receipt links, bank-alert checking (tendr can't see bank transfers or cash), Agent Vault, and rental deposits, bookings and occupancy records (`docs/BACKLOG.md`).

## Threat model

**Funds and keys.** tendr is non-custodial. Money sits in the owner's Altana wallet and moves only through C1. The server holds only the agent's session keys, derived per wallet from `AGENT_MASTER_KEY`. That key can call only `C1.pay`, `C1.releaseStage` and, for keys granted since D54, Textile's swap contract (the reactor), and only until it expires. C1 enforces the payee allowlist, per-payment and period caps, the stage amounts, the fixed contractor and the verifier's EIP-712 signature. So a stolen server can at worst pay approved payees within their caps, or release a stage the verifier has already signed. It can never pay an outside address. The swap contract only fills quotes Textile signed, at market price, into the owner's own wallet, so the worst a stolen key can do there is convert the owner's money between USD₮ and cNGN. That is capped twice onchain: by the allowance the owner gave the swap contract (the total) and by the key's daily USD₮ limit, which counts conversions and fees (V25). It also needs a fresh Textile quote, which needs our Textile API key. The key never gets `approve`. The owner can revoke the key in one transaction, set the conversion allowance to zero, and put a project on hold.

**Requests and replay.** Every write to the API is a `personal_sign` by the acting wallet over the action, its body and a timestamp. It must be at most 10 minutes old and is rejected if seen before. Payment requests carry a nonce, so they are idempotent, and C1 rejects a request ID it has already seen. Releases are once per stage onchain. The API is rate-limited to 120 requests a minute per visitor and 10 a minute for invoice photos. The visitor's address comes from our own Caddy proxy only (D55). Until 6 Dec this limit was registered but never applied; tests now prove it. The Telegram webhook checks Telegram's secret header. A Telegram chat acts as the owner only after it was linked with a single-use, 15-minute code that only the owner's signature can create.

**What is not protected.** If the owner's browser or device is compromised, the owner key is exposed. A verifier who colludes with the contractor can confirm unfinished work; the owner's defences are choosing the verifier, holding releases, and the stage cap. The server's SQLite database holds Telegram chat IDs and wallet addresses only, with no other personal data. The read-only owner views (mandates, ledger, stock) are public to anyone who knows the owner's wallet address, the same as the onchain payments themselves. Every write needs the right wallet's signature.

## Regulation

tendr does not hold users' keys or funds. Nigeria's CBN virtual asset rules took effect on 5 Nov 2026. We do not claim tendr is compliant with them or exempt from them: being non-custodial does not by itself make it compliant.

## Licences

Code in this repo was written during the hackathon (from 20 Nov 2026). Dependencies and their licences: viem (MIT), @celo/attribution-tags (MIT), @altananetwork/sdk (Apache-2.0), fastify, @fastify/static, @fastify/rate-limit (MIT), grammY (MIT), @anthropic-ai/sdk (Apache-2.0), @selfxyz/agent-sdk (BUSL-1.1, used only by the registration script), React and React DOM (MIT), Vite (MIT), OpenZeppelin Contracts (MIT), Foundry forge-std (MIT/Apache-2.0), dotenv (BSD-2-Clause), tsx and Vitest (MIT).
