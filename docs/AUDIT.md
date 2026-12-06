# tendr feature audit, 6 Dec 2026

Status of every feature as of commit after `e387a0a`. "Mainnet" means a mined Celo mainnet tx exists (hash in `docs/EVIDENCE.md`). Passing API tests alone is not counted as working.

Legend: **Mainnet**: run onchain with a tx hash. **Built, tested**: code and automated tests, never run on mainnet or the live app. **Needs key**: works only once a model API key is on the server. **Missing**: not built.

Facts that apply to everything below:
- The live app (https://gettendr.xyz) has **never been used**: a read-only snapshot of its database on 6 Dec held 0 owners, mandates, pay links, receipts and requests.
- Every mainnet tx so far was sent by our own scripts (`scripts/p1-run.ts`, `p2-run.ts`, `v*.ts`) with team wallets, through the same engine, C1 contract and Altana session the app uses. None went through the live web app.

## Autonomous execution (delegated Altana authority, no per-payment owner signature)

| What | Status | Evidence |
|---|---|---|
| Agent pays an approved payee with its session key (owner signs nothing for that payment) | Mainnet | `0x1b246b1c…` (100 cNGN), M2 repair `0xfcbacb47…`, M3 supplier `0x98065b8f…` |
| Agent releases an M1 stage after the verifier's EIP-712 signature, owner not involved | Mainnet | `0x4c473297…`, `0xdcecc726…` |
| Over-cap payment refused onchain even when the engine is bypassed | Mainnet | `0xee96efc3…` (reverted) |
| Staff/operator request inside caps → agent pays automatically | Built, tested (mainnet via script only) | engine + server tests; the M2/M3 hashes above went through the same engine |
| Automatic restock order (standing order, then agent pays when stock hits the level) | Built, tested | D40, inventory/API tests. Never run on mainnet |
| Owner-typed Guardian payment | Built, tested | The owner taps "Do it", which signs an API message (passkey or key). It is **not** an onchain owner signature: the agent's session key sends the tx |

## Guardian (chat), updated after D48

| What | Status |
|---|---|
| Shop: setup, add supplier, add item, pay, sale, stock in, stock level, report | Built, tested (fixed rules). Onchain setup from chat not run on mainnet |
| Diaspora: create project (onchain from owner wallet), status, hold, resume, open Fund | Built, tested; project creation from chat not run on mainnet |
| Hire: pay-in links, agreement progress, who owes | Built, tested |
| Money questions: what I can withdraw, money in/out | Built, tested |
| Proactive messages in the chat from recorded state | Built, tested; checked in a local browser |
| Nigerian Pidgin | Partial: common phrases normalised by fixed rules (tested); wider Pidgin needs the model path |
| Follow-up questions when information is missing | Built, tested (one step: the answer completes the instruction) |
| Conversation context | Model path only: last 6 messages go to the model. Needs key |
| Free wording via a model (OpenAI-compatible such as Fortytwo, or Anthropic) | Built, tested against a fake endpoint. Needs key; no live call made |
| Invoice photo via the same provider | Built, tested against a fake endpoint. Needs key; no live call made |

## Guardian Memory (D51)

| What | Status |
|---|---|
| Reminders by chat, one-off and repeating, WAT | Built, tested (23 date tests; end-to-end test saves by chat, restarts on the same database file, fires once to Telegram, repeat rolls forward) |
| Coming up list (reminders + pay-link dues, instalments, credit dues, project deadlines, key expiry) | Built, tested |
| "How much did I pay X last time" from confirmed payments | Built, tested |
| Warning when a payment is >20% above the last one to that payee | Built, tested |
| Learned patterns, stored conversations, per-business time zones, Walrus, model reading of reminders | Missing (BACKLOG) |

## Proactive alerts (Telegram + in-app list)

Built, tested: key granted/revoked/expiring, payment blocked, approval needed, paid, failed, stage claimed/confirmed/released/held, project created, funded/converted, pay-link payment received with receipt link, missed expected payment, restock order, stock count differs, low stock, protected money changed, daily summary. Not yet received on a real phone (V9 run pending).

Missing: overdue credit-sale alerts, unusual-expense alert as a standalone message (it shows as "approval needed"), maintenance-reserve-low alert.

## Shop Agent

| What | Status |
|---|---|
| Capped supplier payments, allowlist enforced by C1 | Mainnet (`0x98065b8f…`) |
| Invoices required, duplicate blocked, unusual amounts wait for owner | Built, tested |
| Pay links for takings, receipts | Built, tested; never paid on the live app |
| Credit sales, refunds | Built, tested (refund-paid onchain check has no test) |
| Protected money / surplus | Built, tested; surplus cNGN→USDT via Textile is Mainnet (`0x2cf2da06…`) |
| Stock, restock alerts, automatic restock orders, sales vs onchain takings | Built, tested |
| Invoice photo → draft request | Needs key (vision model); no live model call made |
| Supplier price comparison | Partial: cheapest recent supplier shown on restock; no cross-supplier quotes |

## Hire (vehicles and assets)

| What | Status |
|---|---|
| Repair wallet: approved garages, weekly cap; unapproved garage blocked | Mainnet (`0xfcbacb47…`; unapproved refused by engine and onchain in `p2-run`) |
| Daily/weekly remittance pay links, missed-payment alert | Built, tested |
| Hire-purchase / rent-to-own / revenue-share ledger (41 of 400 = 10.25%) | Built, tested |
| Maintenance reserves | Partial: generic named reserves exist; no per-vehicle reserve logic |
| Rental deposits, bookings, occupancy, overdue returns | Missing (D47) |
| Asset profitability per vehicle | Partial: ledger per asset; no profitability ranking |

## Diaspora (projects)

| What | Status |
|---|---|
| USDT→cNGN via Textile into the Altana wallet, tagged | Mainnet (`0x0cd9ea1f…`) |
| Project with stages, fixed contractor and verifier (C1) | Mainnet (`0x0dd7e73b…`) |
| Verifier EIP-712 confirm → autonomous release | Mainnet (`0x4c473297…`, `0xdcecc726…`) |
| Hold / revoke | Revoke Mainnet (`0xf899433c…`); hold built, tested |
| Material/supplier payments inside a project | Missing as a project feature (possible today only as a separate shop-style mandate) |
| Budget overrun requests | Missing |
| Funding from a passkey wallet | Missing (no documented ERC-1271 path, BACKLOG) |

## Identity and attribution

| What | Status |
|---|---|
| ERC-8004 agent registration | Mainnet (agentId 10243, `0xc2364719…`) |
| Attribution tag on payments, swaps, releases | Mainnet (16 of 21 txs carry `celo_a31db52de193`; Altana grants/revokes do not) |
| Self Agent ID, x402 | Dropped (D46) |
| MiniPay | Not tested (V10) |

## Setup cost ("11 CELO")

Verified 6 Dec (`scripts/altana-fee.ts`, `docs/VERIFIED.md` V17): the Altana KeyStoreController charges a **$0.50** one-time fee to register a new wallet's admin key, converted to CELO by the onchain Chainlink CELO/USD feed (price 0.04793 → 10.43 CELO); any excess sent is refunded. The Altana relay fee was about 0.99 CELO (~$0.05). Total ≈ **$0.55**. It is per owner wallet, not per shop, vehicle or project: those are mandates inside the one shared C1 contract (no contract deployed per business). The wallet itself is an EIP-7702 account, so there is no wallet-contract deployment either. The barrier is holding ~11 CELO, not the dollar cost.
