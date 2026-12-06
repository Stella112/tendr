# PROGRESS.md

## 2026-12-04 — Phase 0 (in progress)
- CLAUDE.md written from build prompt sections 2–11.
- Repo scaffold: pnpm workspace, `.gitignore`, `.env.example`, `packages/chain` (viem client, tagging, token helpers).
- Official docs read for attribution tags, Altana, Textile FX, Self Agent ID, ERC-8004, x402 → docs/VERIFIED.md.
- Unit tests: packages/chain 4/4 pass.
- Read-only mainnet spike (`scripts/v0-readonly.ts`): chain id, token metadata, contract code, Textile preview + levels. Log: docs/evidence-v0-readonly.log.
- Blocked on Maris: attribution code, build wallet, Telegram token, Loops House URL, named users, GitHub repo.
- V1/V2/V3/V5/V6/V7/V8 run on mainnet; results in VERIFIED.md, hashes in EVIDENCE.md. V9 skipped (D13). V4, V10, V11 open.
- Phase 1: Textile + Altana + C1 packages built and tested; full money path run on mainnet (see VERIFIED.md Phase 1).
- Phase 2: C1 stages + engine built; M1 (2 stages), M2, M3 run on mainnet with test addresses.

## 2026-12-04, Phase 3 (in progress)
- Web app (apps/web, Vite + React): owner dashboard (key setup, grant/revoke agent key, Telegram code, approvals, activity), new project, vehicle and shop mandates, fund USDT to cNGN via the Textile proxy, pay links, operator, contractor claim, verifier confirm (EIP-712), pay page, public receipt with WhatsApp share. `vite build` and `tsc --noEmit` pass.
- apps/api/src/start.ts serves the API and the built web app on one port (8787 by default), with a 60 s tick for missed-payment and key-expiry alerts. Smoke run: /api/health returned ok with C1 v2 and chain 42220; / and /pay/abc returned index.html; /api/nope returned a JSON 404.
- API tests: 24 passed.
- Still to do: Telegram bot (waiting for a token), a real phone run, screenshots.
- Telegram bot (apps/api/src/bot.ts): /start <code>, /status, /hold, /resume, /approve, /help; 6 offline tests (30 API tests pass). Not run against Telegram yet: no token.
- Local browser check at phone size (375x812) with a throwaway, unfunded key, no transactions: owner setup shows the backup key, the dashboard reads mainnet balances, a signed call returned a Telegram link code, an empty project form shows "Contractor: not a valid wallet address", an unknown pay link shows "pay link not found". No console errors. Not yet tested: anything that signs a transaction, MiniPay, a real phone.
- Deployed: https://tendr.38-49-209-149.sslip.io (pm2 + Caddy on hbar-vps). /api/health over HTTPS returned 200 with C1 v2, chain 42220 and our code; the owner setup page loads at phone size with no console errors.
- Phase 4 prep (2026-12-04): secret scan of git history (no .env value found; three keys in history are Foundry's public default test keys used in contract tests); pnpm audit fixed (ws override 8.23.1, now 'No known vulnerabilities found'); scripts/evidence.ts re-checks every hash onchain (14 of 19 carry our code; the 5 untagged are Altana grants and revokes and the reverted over-cap proof); README with track mapping, limitations and threat model; docs/TESTER_GUIDE.md (screenshots pending).
- Hire-purchase / rent-to-own / rental agreements: progress logic (8 tests, incl. the 41-of-400 = 10.25% example), API routes (2 tests: only the operator confirms exact terms, only the owner approves breaks, bad terms rejected), web pages, dashboard list, payment alerts with progress, /status. 40 API tests pass. Local browser check: created an agreement, page shows 0 of 400, outstanding 3,800,000 cNGN, terms text.
- Ledger and reports: money in (pay-link receipts) and out (paid requests, stage releases) by token and by asset/project/shop, for today, this week or this month; web page, /report bot command, and a daily Telegram summary of the previous day (once per day, only with activity). 5 new tests; 45 API tests pass.
- Maintenance/supplier invoices: invoice required by default, amount must match, duplicates blocked (normalised number), unusual amounts (>2x median) wait for the owner; invoice shown in alerts; web fields. 47 API tests pass.
- Credit sales and refunds: rules (5 tests), API (2 tests: staff-only credit, limits, owner decides, repayment via link; refund only against a confirmed payment, not above it, owner/staff only, reject). 54 API tests pass. The refund-paid onchain check is not covered by a test. Local browser check: shop page saves credit limits and lists them.
- Protected money (reserves): rules (4 tests incl. the 250,000 -> 50,000 surplus example), API test (payment dipping into reserves blocked before the agent pays; allocation shows balance and surplus), web page. 59 API tests pass.
- Invoice photo to draft request (D37): the model only reads the photo; deterministic payee match (exactly one approved label or none) and amount parse; the operator reviews and submits the normal signed request. Operator only, the photo must match the signed hash, 10 per minute. 3 unit tests + 1 API test with a fake reader. Deployed; off on the live server (`/api/features` -> `{"invoicePhoto":false}`) until ANTHROPIC_API_KEY is added. No live model call has been made.
- Stock (D38): items with restock levels, stock in (supplier, unit cost), sales (can't sell more than on hand), counts (difference alerts the owner), restock alert once per dip with the cheapest recent supplier, supplier price list per item, recorded sales vs takings confirmed onchain. 3 unit tests + 1 API test; 67 API tests pass. Local browser check: the stock page renders against a fresh server.
- Passkey owner wallets (D43, V16): create / sign back in with a passkey, owner actions signed by WebAuthn and checked against the wallet's onchain admin key (6 tests). Not yet run on a phone or mainnet. Textile funding still needs a backup-key wallet.
- Guardian command box (D44): parser 6 tests, API test (preview then confirm, approval above threshold, unknown payee and staff refused, stock in, sale, stock and money questions). Checked in the browser at phone size against a local server.
- Guardian v2 (D45): setup by talking, add supplier (onchain, verified isPayee before recording), add item, optional free wording via model rewrite to a plain sentence (address check), chat as the Home screen. Tests: commands 8, understand 2, API 3 new (91 total). Not tested live: onchain setup from chat, free wording (no Anthropic key on the server).

## 2026-12-06, pre-submission check
- Live: https://gettendr.xyz/api/health -> ok, C1 0x103f…bf78, chain 42220, code celo_a31db52de193; the old sslip.io host 301s to it. /api/features -> invoicePhoto false, freeWording false (no Anthropic key on the server).
- Telegram: getMe -> @tendragentbot; getWebhookInfo -> https://gettendr.xyz/api/telegram/webhook, 0 pending updates. No real alert run on a fresh account yet (needs a person's phone).
- Browser at 375x812 on the live site, no signing: landing, owner wallet screen and bottom nav render; unknown pay link and receipt show "not found" with a Report a problem link. Only console errors are those two expected 404 lookups.
- Live database snapshot (VACUUM INTO, read-only copy): 0 users, mandates, pay links, receipts, requests, events. No one has onboarded on the live app yet.
- scripts/evidence.ts re-run with that snapshot: 21 txs, 16 with our code, 0 outside payers.
- Tests: API 91, textile 10, chain 4, altana 2, contracts 30, all pass.
- README: fixed stale test count and owner-key/passkey line, added the live-database and webhook facts.
- Still open for submission: named users (MARIS TO FILL), independent users (0), Telegram alert run, phone/MiniPay run (V10), tester-guide screenshots, demo recording, AskBots issues.
- 2026-12-06: Self track dropped (D46); Rental deposits, bookings and returns put in BACKLOG (D47). Docs only.
- 2026-12-06: feature audit (docs/AUDIT.md); V17 Altana fee = $0.50 USD-pegged + relay (~$0.55 per owner wallet); V18 Fortytwo docs read, no key yet.
- 2026-12-06: Guardian A–C (D48). Proactive messages, Diaspora/Hire commands, Pidgin, follow-ups, provider-agnostic model layer. Tests: API 113 (nudges 7, commands 13, model layer 8, server 22 incl. an end-to-end Guardian test). Local browser check at 375x812 against a throwaway database and unfunded key (no transactions): Diaspora status in Pidgin, hold with preview and confirm, Hire "who never pay today", daily pay-in link, Shop low-stock message -> fill -> confirm -> message cleared; no console errors. Not tested: a live model call (no key), onchain project creation from chat.
- 2026-12-06: deployed 530be35 to hbar-vps (git archive, pnpm install --frozen-lockfile, web build, pm2 restart). Live: /api/health 200 (C1 v2, 42220, our code); /api/features `{"invoicePhoto":false,"freeWording":false,"model":null}` (no model key on the server); `/api/owner/:wallet/guardian` 200; Telegram webhook still set to gettendr.xyz, 0 pending, no last error; app page at 375x812 has no console errors and no sideways scroll.
- 2026-12-06: model wait raised to 90 s (ac43f52) and deployed. Fortytwo settings (base URL, key, model deepseek/deepseek-v4.1-flash-1017) copied from the local .env to the server .env without printing; old server .env kept as a timestamped backup. Live /api/features -> invoicePhoto true, freeWording true, model deepseek/deepseek-v4.1-flash-1017. Test from the server: "who never remit today" -> intent owing -> "who owes" in 11 s. No owner has used it yet; no invoice photo tested live.
