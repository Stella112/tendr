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
