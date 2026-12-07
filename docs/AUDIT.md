# tendr feature audit, 6 Dec 2026

Status of every feature as of commit after `e387a0a`. "Mainnet" means a mined Celo mainnet tx exists (hash in `docs/EVIDENCE.md`). Passing API tests alone is not counted as working.

Legend: **Mainnet**: run onchain with a tx hash. **Built, tested**: code and automated tests, never run on mainnet or the live app. **Needs key**: works only once a model API key is on the server. **Missing**: not built.

Facts that apply to everything below:
- The live app (https://gettendr.xyz) has **never been used**: a read-only snapshot of its database on 6 Dec held 0 owners, mandates, pay links, receipts and requests.
- Every mainnet tx so far was sent by our own scripts (`scripts/p1-run.ts`, `p2-run.ts`, `v*.ts`) with team wallets, through the same engine, C1 contract and Altana session the app uses. None went through the live web app.

## Evaluator review (6 Dec, evening): 12 findings, answered with evidence

All three modes (Diaspora projects, Hire, Shop) stay in the product. Nothing was removed or parked; the fixes below tighten what exists.

| # | Finding | Status | Evidence / what changed |
|---|---|---|---|
| 1 | Cap reset times in local time | **Fixed (D53)** | Two different clocks, now both shown. C1 mandate caps roll from the mandate's creation time (`_roll` in `contracts/src/TendrMandates.sol`), not midnight: `/api/mandates/:id` now reads `periodStart`, `periodLength`, `spentInPeriod` onchain and the mandate page shows "Used this day/week" and "Daily/Weekly cap resets Mon 7 Dec, 9 AM WAT". The Altana session's fee allowance resets per UTC day = 1 AM WAT; the Agent permission card says so. |
| 2 | Replace the session when limits change | **Explained in the app; no change needed** | Payee lists and money caps live in C1, not in the session (the session may call only `C1.pay` and `C1.releaseStage`). Owner changes them with `setCaps` / `addPayee` and the same session obeys the new limits immediately. Only a change of *what the agent may call* or of its fee allowance needs a new session (revoke + grant, one tx each). The Agent permission card now says this. |
| 3 | Relay fees inside the right caps | **Fixed in code; mainnet proof not done** | Before: agent sessions used Altana's default fee allowance of 1 CELO/day (≈5 to 7 agent payments). Now `feeSpendLimit` = 5 CELO/day in `apps/web/src/owner.ts` and `packages/altana` (D53). When the allowance runs out the payment is recorded as Failed with "the agent used up today's network-fee allowance (resets at 1 AM WAT); nothing was paid" (engine test). Fees are a separate onchain cap from the cNGN money caps, which C1 enforces. The mainnet run of a 1-wei fee cap did not happen: the test wallet ran out of CELO (`docs/evidence-session-limits.log`, V24). Sessions granted before this change keep 1 CELO/day until re-granted. |
| 4 | Recipient enforcement through C1 | **Mainnet** | Unapproved garage: relay refused, C1 `PayeeNotAllowed` 0xa0a30653 (`docs/evidence-phase2.log`). Session trying `cNGN.transfer` directly, bypassing C1: `call_not_permitted` (`docs/evidence-phase1.log`). Approved payees paid: `0xfcbacb47…`, `0x98065b8f…`; stages only to the registered contractor: `0x4c473297…`, `0xdcecc726…`. |
| 5 | Expiry and permanent revocation | **Mainnet (V24, V5)** | Expiry: session granted `0x2742f511…`, used before expiry `0x7a5dbd92…`, refused 30 s after expiry with `session_expired`, no revoke sent (`docs/evidence-session-limits.log`). Revocation: revoke `0xf899433c…`, later pay fails "Key hash … is unknown"; the server derives a new key per revoke (`agent.ts` generation), so a revoked key never comes back. |
| 6 | Onchain spending enforcement vs SDK x402 checks | **Not applicable: x402 not built** | tendr's agent makes no x402 payments (Self track dropped, D46). Every spend control we claim is onchain: C1 caps and allowlist, session call list, session fee cap. No claim relies on an SDK-side check. |
| 7 | x402 spend records persistent and concurrency-safe | **Not applicable: x402 not built** | Our own spend records are in SQLite with idempotent request ids, and C1 rejects a reused `requestId` onchain, so a replay cannot pay twice (engine and Foundry tests). |
| 8 | ERC-8004 registration and ERC-8021 attribution | **Mainnet** | agentId 10243, tx `0xc2364719…`. `scripts/evidence.ts` re-reads every tx with `verifyTx`: see the count at the top of `docs/EVIDENCE.md` (23 of 38 on 7 Dec; two more were tagged on an earlier read and failed to load on the re-check). Grants/revokes are untagged (Altana sends them); payments, swaps and stage releases are tagged. |
| 9 | Textile settlement to an independent recipient | **Done (7 Dec), one user** | Textile swaps are mainnet and tagged (`0x0cd9ea1f…`, `0x2cf2da06…`, `0xb1ed4789…`). On 7 Dec an outside owner's stage 1 was converted on Textile by the live agent (`0x7f312e39…`) and released to that owner's contractor (`0x6325340a…`). The contractor wallet belongs to that outside tester (Maris confirmed; its only token transfer is this release). |
| 10 | Gas sponsorship shown as builder contribution | **No sponsorship exists** | Owners pay their own fees (CELO, or USD₮ after setup: `0x81cffd85…`). tendr pays no user's gas (D50), so there is nothing to disclose as sponsored. |
| 11 | Guardian memory, reminders, autonomous actions | **Built, tested; live server check** | 23 reminder tests + the Guardian Memory server test (restart, fires once, owner-only delete). Reminders never move money: "pay X on Friday" is refused and turned into a reminder. Autonomous payments are the agent paying inside C1 limits after an operator request or owner approval (mainnet hashes in #4). No Telegram reminder has been received by a real owner yet. |
| 12 | MiniPay, stablecoin fees, multi-currency | **Partial** | Stablecoin fees: mainnet for the owner (`0x81cffd85…`) and, since D54, for the agent key (grant `0xb056a4b8…` and swap `0x1987a0dd…` paid in USD₮, no CELO); the one-off wallet setup still needs ~11 CELO (Altana KeyStore). MiniPay: detection and auto-connect are coded, never tested inside MiniPay on a phone. Multi-currency: payments are cNGN only; other currencies are display-only Textile rates (D52). |

### Feature audit by mode

| Feature | Built | Mainnet | End-to-end tested | Key needed | Real or simulated |
|---|---|---|---|---|---|
| Owner wallet (Altana, passkey or backup key) | yes | yes (test owner) | scripts + browser (no signing on live) | no | real |
| Agent session grant / revoke / expiry | yes | yes | yes (V5, V24) | no | real |
| C1 caps, allowlist, pause, revoke | yes | yes | Foundry + mainnet | no | real |
| Diaspora: fund USD₮ → cNGN via Textile | yes | yes `0x0cd9ea1f…` | script | no (owner signs quote) | real |
| Diaspora: stage claim, verifier signature, release | yes | yes `0x4c473297…`, `0xdcecc726…` | script | no | real |
| Diaspora/all: automatic top-up / sweep by the agent (D54) | yes | top-up `0xe067c574…` and sweep `0x1987a0dd…` (server's Converter, agent key, API-key quotes); a too-small daily cap refused a top-up onchain (V25) | tests (17 + server) | Textile API key (set) | real |
| Hire: pay links + receipts | yes | **no pay-link payment yet** | API tests | no | not yet on mainnet |
| Hire: missed-payment alert | yes | n/a (offchain) | API tests | no | real logic |
| Hire: repair wallet to approved garage | yes | yes `0xfcbacb47…` | script | no | real |
| Shop: supplier payment within caps | yes | yes `0x98065b8f…` | script | no | real |
| Shop: over-cap blocked / waits for approval | yes | revert `0xee96efc3…` | script + tests | no | real |
| Telegram alerts, /hold, /approve | yes | n/a | tests; live bot answers | bot token (set) | real |
| Guardian chat (free wording) | yes | n/a | tests + live | model key (set, Fortytwo) | real; model never decides money |
| Guardian Memory (reminders, Coming up) | yes | n/a | tests + live check | no | real |
| Invoice photo reading | yes | n/a | tests | model key (set) | real |
| x402 / Self Agent ID service | no | no | no | — | not built (D46) |

Blockers outside code: 0 independent users so far; no pay link paid on mainnet; no Textile payout to a recipient outside the team; no MiniPay phone test; Textile API key for automatic conversion (Maris creates it).

### Strongest demo, from what actually works today

1. Guardian chat: owner says "Ade pays every Friday 35k": a reminder is saved and shows in Coming up (live).
2. Owner funds: USD₮ → cNGN through Textile, tagged (mainnet, owner signs the quote).
3. Operator (garage or supplier) asks to be paid; the engine checks payee, caps and fee allowance; the agent pays through C1 under the Altana session without the owner signing (mainnet `0xfcbacb47…`).
4. Over-cap or unapproved payee: refused onchain; Telegram says why (mainnet `0xee96efc3…`, PayeeNotAllowed log).
5. Diaspora stage: verifier signs, agent releases to the fixed contractor (mainnet `0x4c473297…`).
6. Owner revokes in one tx; the next payment is refused (mainnet `0xf899433c…`).

The ideal loop the reviewer described (remember → validate → convert → pay → reconcile → notify) is built end to end since D54. On mainnet the agent has converted both ways (top-up `0xe067c574…`, sweep `0x1987a0dd…`); the top-up and the payment after it have run together in tests, not yet in one live run for a real owner.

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
| Attribution tag on payments, swaps, releases | Mainnet (23 of 38 txs in `docs/EVIDENCE.md` carry `celo_a31db52de193`; Altana grants/revokes do not) |
| Self Agent ID, x402 | Dropped (D46) |
| MiniPay | Not tested (V10) |

## Setup cost ("11 CELO")

Verified 6 Dec (`scripts/altana-fee.ts`, `docs/VERIFIED.md` V17): the Altana KeyStoreController charges a **$0.50** one-time fee to register a new wallet's admin key, converted to CELO by the onchain Chainlink CELO/USD feed (price 0.04793 → 10.43 CELO); any excess sent is refunded. The Altana relay fee was about 0.99 CELO (~$0.05). Total ≈ **$0.55**. It is per owner wallet, not per shop, vehicle or project: those are mandates inside the one shared C1 contract (no contract deployed per business). The wallet itself is an EIP-7702 account, so there is no wallet-contract deployment either. The barrier is holding ~11 CELO, not the dollar cost.
