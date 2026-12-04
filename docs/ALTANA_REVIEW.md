# Altana product review: draft for Maris to post

Post in Altana's Telegram ("SDK - Bug Report" channel). Only one review per team counts, so post only the main one below. The other findings are listed in case Altana asks for more. Every fact here comes from our own mainnet runs (`docs/VERIFIED.md` V5–V7, Phase 1 and Phase 2).

---

## Main review: contract reverts from a session `execute` come back as `unknown`, with the raw selector only

**SDK:** `@altananetwork/sdk` 1.2.0. Celo mainnet (42220), relay `https://relay.altana.network`.

**What we tried:** an agent session allowed to call only `pay(uint256,address,uint256,bytes32)` on our policy contract (`0x103fe41ce2f630dccd1703a2e8b9d0878db9bf78`). Then `client.execute({ session, calls: [pay(...)] })` with an amount over the contract's own per-payment cap, and again with a payee the contract doesn't allow.

**What worked:** the relay refused both before inclusion, so nothing was spent. Session grant: `0x019e5549f88b5c9e5c57022b29acd0b756c9decda123cdef20164a64b2a8a23f`. A valid payment through the same session: `0x1b246b1c19de81f095462c30a3174a1aa25fe0b28220977fe5ac6a1763f80fe3`.

**What didn't:** the error's code was `unknown`, carrying only the raw 4-byte custom error selector (`0x3e762764` = `OverPerPaymentCap()`, `0xa0a30653` = `PayeeNotAllowed()`). This is unlike the SDK's own policy errors (`spend_limit_exceeded`, `call_not_permitted`), which are named. An app has to decode its target contract's errors itself to tell the user why a payment was refused. The docs don't say that a reverting target call surfaces this way, or that the error is a simulation result rather than an onchain revert.

**To reproduce:** grant a session whose `calls` allow any contract function that reverts with a custom error, then `execute` a call that triggers the revert. The result is `statusCode` 300–499, code `unknown`, and the message contains only the selector.

**Suggested fix:** a distinct code such as `target_reverted`, with the revert data as a field, plus a sentence in `sdk/errors` saying the relay simulates before inclusion.

---

## Other findings (only if asked)

1. **Sessions can't restrict recipients.** `CallPermission` is `{ signature, to }`, so a session allowed to call `USDT.transfer` can pay any address. Our 0.01 USDT to an address that wasn't on any list went through: `0xafd092d925698ca76488756be1372b8d565c33aa59e8dfe72a9e5cb706cbb0b3`. We had to build our own contract to hold the payee allowlist.
2. **The first-time Keystore registration cost is a surprise.** A new wallet's first grant needed about 10.05 CELO for the Keystore root registration plus about 0.99 CELO in relay fees, roughly 11 CELO in total (top-up `0x44c944659515bf67bb47a86fa840dc6d2dd7d1213add2d8253ae069211588202`). The default `register` path asked for about 20.15 CELO (two registrations). A grant attempt with 10.5 CELO failed at the relay with code 300. The getting-started pages don't state this cost.
3. **There's no way to read the remaining spend allowance** of a session, so an app has to track spending itself.
4. **Grant and revoke transactions didn't carry our attribution suffix**, while `execute` calls did (`altana,celo_a31db52de193`). Example revoke: `0xf899433ca39069223b2efb4b2425504136f92b4cbfa0a328fe9c5a383ce7e98f`.
