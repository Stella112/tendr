# BACKLOG.md

Out-of-scope or deferred items. One line each. Not built.

- V10 MiniPay check: deferred to Phase 3 (needs deployed URL + phone).
- Self Agent ID registration and the Self track: dropped (D46). The Self app declined Maris's ID; the x402 Self-gated endpoint (O1) is not built.
- Rental Mode security deposits (held, eligible, refunded with agreed deductions): not built (D47).
- Rental Mode bookings and occupancy records, and booking-vs-payment reconciliation: not built (D47).
- Rental Mode overdue-return reminders and late-return charges: not built (D47).
- O3 Self human check for operators/contractors/verifiers: not supported by the docs read (G3); not built, not claimed.
- V9 Telegram bot check: skipped for now at Maris's request (D13); must pass before Phase 3.
- Textile funding from a passkey owner wallet (V16): blocked until an ERC-1271 TakerControl signature from the passkey wallet is proven.
- Multi-country (D49): per-business country and settlement currency; Mento for KES, GHS, ZAR, XOF (Mento's docs list only USDT/USDm and USDC/USDm pools, so a USDT→KES route is unconfirmed, V20); a token registry and FX router (Textile for cNGN and its other corridors, Mento elsewhere); currency-aware Guardian wording and reports. Naira-only today (~140 naira references).
- Gas sponsorship (D49, D50: Maris chose not to cover fees before judging): Altana documents no third-party fee payer, and paying an owner's CELO by sending it to their wallet makes them "funded by us" (not an independent user). Needs a sponsor path that doesn't fund the user's wallet, and a hot sponsor key would break CLAUDE.md rule 13. Agent session fees in USD₮ instead of CELO also untested.
- MiniPay app directory listing (developer.minipay.to): not submitted.
- Guardian Memory, not built (D51): learned patterns ("pays late on Mondays", rising supplier prices, repair frequency); conversation stored on the server (today the last 6 messages come from the browser); per-business time zones (everything is WAT); Walrus backup; review/correct screen for remembered facts beyond deleting reminders; new automatic recurring payments beyond standing restock orders (would need new spending authority); model reading of reminder wording (the fixed rules read it; free wording doesn't add reminders yet).
