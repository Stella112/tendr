# DECISIONS.md

| # | Date (UTC) | Decision | Why | Reversible |
|---|---|---|---|---|
| D1 | 2026-12-04 | Repo initialised locally with git (branch `main`). No GitHub repo created: making a public repo is Maris's call. | Outward-facing action. | yes |
| D2 | 2026-12-04 | Textile used **keyless** (wallet-only, taker proof). No `TEXTILE_API_KEY`, no `includeAttribution`. | Docs: keyless callers get no Textile tag, so our tag is the only one. | yes |
| D3 | 2026-12-04 | Tag Altana transactions with Altana's `appCode` option, not a hand-appended suffix. | Documented path; manual suffix through the relay is undocumented. Spike V7 must confirm. | yes |
| D4 | 2026-12-04 | `tagCalldata` refuses to tag calldata that already carries an ERC-8021 tag. | Textile docs: indexers read only the last tag. | yes |
| D5 | 2026-12-04 | Mandate engine will track period spend itself. | Altana documents no read for remaining session cap. | yes |
| D6 | 2026-12-04 | Pinned exact versions (`pnpm add -E`). | CLAUDE.md §3.A.3. | yes |
| D7 | 2026-12-04 | Provisional: C1 policy contract likely needed (Altana `calls` restricts contracts, not recipients). Final only after spike V5/V6. | Gate G1. | yes |
| D8 | 2026-12-04 | Maris supplies the build wallet. The key goes into `.env` by Maris, never pasted in chat. Scripts print only the derived address. | CLAUDE.md §3.C.12. | yes |
| D9 | 2026-12-04 | Attribution code `celo_a31db52de193` stored in `.env` as `ATTRIBUTION_CODE`. It is public (it appears onchain), so it is also recorded in VERIFIED.md. | Issued by the event page. | yes |
| D10 | 2026-12-04 | Maris approved in chat: Textile swap of exactly 1.00 USDT, plus about USD 0.10 per transaction in gas and Altana relay fees. Planned build wallet funding: 0.5 CELO + 2.00 USDT. | CLAUDE.md §3.C.11 needs written approval above USD 1. | n/a |
| D11 | 2026-12-04 | Maris approved in chat: pay the Altana Celo KeyStore registration fee (~10.07 CELO) for one test owner wallet 0xeE74ba886b522bC62415476B9A9B3363C925ef9A. | Needed to finish V5/V7. | no (fee spent) |
| D12 | 2026-12-04 | Maris approved raising Altana grant spend to ~11.03 CELO (10.046 KeyStore fee + 0.988 relay fee); 0.7 CELO moved from build wallet to test owner. | Quote from quoteGrantSession. | no |
| D13 | 2026-12-04 | Telegram check V9 skipped for now at Maris's request; to be done before Phase 3. | Maris instruction. | yes |
| D14 | 2026-12-04 | Lead story chosen by Maris: M1 (diaspora project). M2 and M3 stay in scope, built after M1 per the cut line. | Phase 0 acceptance needs the lead story chosen. | yes |
| D15 | 2026-12-04 | C1 (`TendrMandates`) is called **by the owner's Altana wallet** (msg.sender = wallet) under the agent's session key, and pulls tokens with `transferFrom(wallet, payee, amount)` against an approval the owner sets to the budget. Funds never leave the owner's wallet until paid (non-custodial). | Altana session txs come from the wallet, not from an agent EOA (V5/V7). Altana cannot restrict recipients (V6). | yes |
| D16 | 2026-12-04 | Session permissions allow only `pay(uint256,address,uint256)` on C1 (stage release added in Phase 2). No direct token calls, so the agent cannot bypass C1. Caps are enforced by C1 (Altana spend caps do not see `transferFrom` pulls); Altana keeps the native fee cap. | Simplest design meeting G1 fallback. | yes |
| D17 | 2026-12-04 | Phase 1 builds C1's payee/caps/expiry/pause/revoke part only, because Phase 1 acceptance needs a non-approved payee rejected. Stages + verifier signatures stay in Phase 2. | Acceptance test ordering. | yes |
| D18 | 2026-12-04 | M1 funding swap is sent **from the Altana wallet** as one admin `execute` batch `[approve(reactor), swap]`. Taker = Altana wallet address. Tag comes from Altana `appCode` (`altana,celo_a31db52de193`); we do not append a second suffix. | Textile: indexers read only the last tag. Altana tags the last call with data. | yes |
| D19 | 2026-12-04 | Revoked session keys cannot be reused (Altana: revocation is permanent), so each grant uses a fresh session key; `.env` holds the current one. | Altana sessions doc. | yes |
| D20 | 2026-12-04 | Maris approved a second Textile swap of exactly 1.00 USDT (Phase 1 M1 funding path, from the Altana owner wallet). | CLAUDE.md §3.C.11. | no |
| D21 | 2026-12-04 | Maris confirmed 4 extra txs from the build wallet (nonce 13 vs 9 from scripts, ~6 CELO) were their own. Key not considered exposed. | Security check. | n/a |
