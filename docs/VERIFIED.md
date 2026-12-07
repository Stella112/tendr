# VERIFIED.md

Every external fact tendr builds on. Date of all reads: 2026-12-04 (Africa/Lagos night, UTC 00:00–01:20).
Status values: **PASS** (proven with evidence), **DOCS** (read in official docs, not yet exercised by a spike), **OPEN** (needs a spike or input), **FAIL**.
Raw log of the read-only spike: `docs/evidence-v0-readonly.log` (from `scripts/v0-readonly.ts`).

## Packages (npm view, 2026-12-04)

| Package | Version pinned | Publisher / repo | Last publish | Licence | Source naming it |
|---|---|---|---|---|---|
| @celo/attribution-tags | 0.7.0 | clabs.co maintainers, github.com/celo-org/attribution-tags | 2026-11-26 | MIT | docs.celo.org/build-on-celo/attribution-tags |
| viem | 2.58.8 | wevm, github.com/wevm/viem | 2026-12-03 | MIT | Celo docs |
| @altananetwork/sdk | 1.2.0 (not installed yet) | doris@functor.sh, github.com/altananetwork/altana-sdk | 2026-11-23 | Apache-2.0 | docs.altana.network quickstart |
| @selfxyz/agent-sdk | 0.3.1 (not installed yet) | self.xyz maintainers, github.com/selfxyz/self-agent-id | 2026-11-30 | **BUSL-1.1** | docs.self.xyz/docs/agent-id/register-an-agent |
| tsx 4.23.15, typescript 7.0.2, vitest 5.1.2, dotenv 18.0.10 | dev tools | npm registry | — | MIT/Apache-2.0/BSD-2 | — |

## V0. Chain and tokens (read-only spike) — PASS

- `forno.celo.org` answers, `chainId=42220`, latest block 84442611 at run time.
- USDT `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e`: `symbol()` = `USD₮`, `decimals()` = 6.
- cNGN `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f`: `symbol()` = `cNGN`, `decimals()` = 6.
- Both match the CLAUDE.md addresses and the Textile address book (fx-docs.textilecredit.com/protocol/address-book.html).
- Contract code present on mainnet for every address below (bytes of runtime code in the log).

## V1. RPC and build wallet — PASS
Build wallet `0xDeB7C9F7DBa79274872CDc4b0F878E9618fd598f` (supplied by Maris) funded: CELO=2.21 USDT=1.79537 (scripts/address.ts). Tagged zero-value tx to self: `0x7723d4a41e08328219f8408bb7794542a6bf4a76393e2f76c40d5ed48a0e8ba7`, status success, block 84491894 (docs/evidence-v1-v2.log).

## V2 onchain — PASS
`verifyTx` on that tx returned `{"codes":["celo_a31db52de193"],"schemaId":0}`.

## V2. Attribution tags — DOCS + unit tests PASS, onchain OPEN

Sources: https://docs.celo.org/build-on-celo/attribution-tags, https://github.com/celo-org/attribution-tags (README, sdk/README.md, BUILDERS.md), and the installed package typings `dist/index.d.ts`.
- Exports confirmed in installed typings: `toDataSuffix(code: string | readonly string[])`, `fromDataSuffix(suffix)`, `verifyTx(args)`, `verifyUserOps`, `verifyIntents`, `withAttribution`, `codeFromHostname`, `codeFromRepo`, `toRoleDataSuffix`, constants `ERC_8021_MARKER`, `ORCHESTRATOR_ADDRESSES`, `ENTRY_POINT_ADDRESSES`.
- Schema 0 suffix layout: `[code][length:1][schema 0x00][marker 0x8021…8021 (16 bytes)]`. Codes: `[a-z0-9_]`, 1–32 bytes.
- `verifyTx({ client, hash })` returns `{ codes, schemaId, ... } | null`; never throws; RPC errors look like `null`, so retry before calling a tx untagged.
- verifyTx also decodes ERC-4337 handleOps and relayed intents through the Celo Orchestrator; credit goes to `sender`, not the relayer. Installed typings: `ORCHESTRATOR_ADDRESSES.celo = 0xAF140d0416A994Aebb3fA6212B16CE6700f09751` (Orchestrator 0.5.5; code present on mainnet, V0 log).
- Docs warning: bundlers and meta-tx relayers can strip trailing bytes; verify onchain.
- Programs credit only the **issued** code. Issued code: `celo_a31db52de193` (Loops House event modal, 2026-12-04). `scripts/check-code.ts` builds suffix `0x63656c6f5f613331646235326465313933110080218021802180218021802180218021` and `fromDataSuffix` decodes it to `{"codes":["celo_a31db52de193"],"schemaId":0}`.
- Docs vs SDK README discrepancy: docs page says "four functions"; package exports more. Harmless; we use the installed typings.
- Unit tests `packages/chain/src/index.test.ts`: 4/4 pass (tag round-trip, no double tag, untagged → null, refuses to run without `ATTRIBUTION_CODE`).

## V3. ERC-8004 — DOCS, registration OPEN

Source: https://docs.celo.org/build-on-celo/build-with-ai/8004, github.com/celo-org/agent-skills (archived 2026-10-21).
- Celo mainnet IdentityRegistry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`, ReputationRegistry `0x8004BAa17C55a88189AE136b182e5fdA19dE9b63` (code present, V0). Altana's networks page lists the same IdentityRegistry.
- `register(string agentURI) returns (uint256 agentId)`; mints the identity to `msg.sender` ("the address you register from owns the identity"). Read agentId from the `Registered(uint256 indexed agentId, string agentURI, address indexed owner)` event.
- Registration JSON (docs page version, preferred over the older SKILL.md shape): `type` = `https://eips.ethereum.org/EIPS/eip-8004#registration-v1`, `name`, `description`, `image`, `services[]`, `x402Support`, `active`, `supportedTrust`, `registrations[]` (added after registering).
- 8004scan.io is not mentioned in the docs read; check it after registering.

## V4. Self Agent ID — DOCS; agent part OPEN, human-check part FAIL (from docs)

Source: https://docs.self.xyz/docs/agent-id/ (overview, register-an-agent, sdk-integration, smart-contracts, erc-8004, verification-patterns).
- Binds an agent key to a human's passport/ID ZK proof. Registration needs **a human with the Self mobile app scanning a real passport or ID card on mainnet** (`requestRegistration({ mode: 'linked', ... })` → QR → `waitForCompletion()`). Only Maris can do this.
- Celo mainnet: SelfAgentRegistry `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944`, Hub V2 `0xe57F4773bd9c9d8b6Cd70431117d353298B9f5BF` (code present, V0). 10 agents per human on mainnet.
- Check from code: `verifyAgent(agentKey, { network })` → `{ verified, agentId, expiresAt }` or `{ verified: false, reason: NOT_REGISTERED | NO_HUMAN_PROOF | PROOF_EXPIRED }`. Onchain: `isVerifiedAgent(key) && isProofFresh(agentId)` (both needed; the first stays true after expiry).
- Self Agent ID is an ERC-8004 implementation with a proof-of-human extension; plain `register()` on the Self registry reverts `ProofRequired`. It is separate from the Celo ERC-8004 IdentityRegistry above.
- **Human check for an ordinary (non-agent) address:** not found in the six pages read. Only agent IDs registered through the Self app can be checked. Per gate G3, O3 is not built and not claimed unless further docs prove otherwise.
- No x402 integration described on the pages read.
- Licence of `@selfxyz/agent-sdk` is BUSL-1.1: note in README if used.

## V5 / V6. Altana — DOCS; spikes OPEN

Sources: https://docs.altana.network (networks, create-agentic-wallet, sdk/grant-session, sdk/execute, sdk/revoke-session, sdk/balances, sdk/attribution, sdk/errors, concepts/sessions, concepts/keystore), https://altana.network.
- Celo mainnet supported for wallet execution: export `CELO`, chain 42220, relay `https://relay.altana.network`, KeyStore `0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c`, KeyStoreController `0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6` (code present, V0). No API key or account.
- Wallet = EOA delegated via EIP-7702 to Altana's account contract; the admin key stays with the owner ("The SDK never stores key material"). `client.createWallet({ signer })`; first `execute` activates it. Registration fees paid in CELO.
- `client.grantSession({ wallet, signer: admin, permissions: { calls: [{ to }], spend: [{ limit, period, token }] }, expiry })`. Spend caps are per token per fixed UTC period (`hour`, `day`, `week`, `month`), in smallest units (USDT and cNGN: 6 decimals). `calls` omitted = unrestricted: always set both.
- **Recipient restriction:** `calls` restricts contracts (and per one page, method signatures). No argument or recipient constraint is documented. So an allowed `transfer` on cNGN could pay anyone. Per gate G1 this points to building C1 and allowlisting only C1. Must be confirmed by the V5/V6 spike.
- Relay fees are paid from the session's spend caps; a cap too small for the fee fails with statusCode 300.
- `client.execute({ session, calls: [{ to, data, value }] })` → `{ status: CONFIRMED | FAILED | PENDING, transactionHash, statusCode }`. 300–499 = rejected before inclusion (nothing onchain); 500 = onchain revert. Errors `spend_limit_exceeded`, `call_not_permitted` (relay-reported; docs do not say whether the check is pre-inclusion or onchain). **Acceptance "rejected onchain" may only be provable as a relay rejection or a 500 revert: spike decides.**
- `client.revokeSession({ wallet, signer: admin, session })`: admin only; on Celo one transaction; permanent.
- Remaining spend cap read: **not documented** (`isValidKey`, `getKeys` only). Engine must track spend itself.
- "Reported USDT cap relay issue": changelog notes Celo USD₮ was once permit2-only and now serves eip3009; spend-limit error once named the wrong token (fixed 1.2.0). Whether a current issue exists: OPEN, spike decides.

## V7. Tag through Altana — DOCS, spike OPEN
- Altana `createClient({ chains: [CELO], appCode: ["<our_code>"] })` tags every `execute` with `altana,<our_code>` on the last call that has data (sdk/attribution). `attribution: false` disables it.
- verifyTx decodes relayed intents on the Celo Orchestrator (V2). Whether Altana's Celo txs go through that Orchestrator: undocumented; spike decides.
- Whether a manually appended suffix survives Altana: undocumented. Plan: use `appCode`, do not append our own.

## V8. Textile FX — preview PASS, swap OPEN

Source: https://fx-docs.textilecredit.com (api/v2, rfq, aggregators, authentication, errors, protocol/address-book).
- Base URL `https://api.textilecredit.com/v2`. No API key needed: `POST /v2/rfq/preview` (indicative, no taker); `POST /v2/rfq/request` (firm) needs `taker` + `takerProof` (EIP-712 `TakerControl` v1 signature, `issuedAt` within 60 s; grant then lasts ~12 h).
- Firm response: `quote.{sellAmount, buyAmount, feeAmount, takerPays, expiresAt, orderDeadline, reactor, ...}`, `transactions.approval` and `transactions.swap` (`{to, data, value, chainId}`). Approve `takerPays` to `quote.reactor`, wait, then send `transactions.swap`. Taker must hold the sell token. Quote TTL ≤ 60 s.
- Celo corridor cNGN ↔ USDT listed. LimitOrderReactor `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3` (code present, V0). Fee 2 bps.
- Attribution: keyless callers get no Textile tag (`attributionSuffix: null`), so ours is the only one; do not double-tag.
- **Live spike (V0 log):** preview 1.000000 USDT → 1443.568344 cNGN (fee 0.000199 USDT); `GET /v2/rfq/levels?chainId=42220` USDT→cNGN `minSellAmount` = 1000000 (**1.00 USDT minimum**), max 36,690 USDT.
- Minimum size equals the USD 1 per-tx limit in CLAUDE.md §3.C.11; see questions.

## V9. Telegram — OPEN (needs a bot token from BotFather; only Maris can create it).

## V10. MiniPay — OPEN (needs a deployed URL and Maris's phone; scheduled with Phase 3 web work unless Maris wants it earlier).

## V11. Track requirement lists — OPEN (event page found, lists not yet copied)
- Event page (login-gated): https://www.loops.house/agents-open-for-business/playground/ideate. Seen 2026-12-04 01:25 Lagos in a screenshot Maris supplied.
- "Required for this event" modal: our Celo mainnet code is `celo_a31db52de193`. Paraphrase: tag every transaction before sending; untagged transactions never count.
- Same modal, "Add your agent wallet": the wallet the agent sends tagged transactions from. It must stay the same for the whole event, and the score is tied to it. **Not saved yet.**
- The Altana and Self track requirement lists were not visible in the screenshot.
- Earlier note: the Loops House page for "Agents Open for Business" could not be found by web search (results show only participant repos and a celo-org/docs PR #2457 mentioning a $5,000 pool and the Dec 7 09:00 GMT deadline). Altana's own site mentions only a BNB hackathon prize. Need the page URL (it may need a login).

## x402 (Phase 5 only) — DOCS
Source: https://docs.celo.org/build-on-celo/build-with-ai/x402. Facilitator `https://api.x402.celo.org` (`/settle` needs `X-API-Key`). cNGN settles via Permit2 (`0x000000000022D473030F116dDEE9F6B43aC78BA3`); first payer sends `approve(Permit2, amount)`. x402 settlements are **not** tagged by the facilitator yet (attribution-tags README).

## Spike results 2026-12-04 (afternoon Lagos)

### V3 ERC-8004 — PASS (8004scan display not yet checked)
Tagged `register(string)` from build wallet: tx `0xc236471937b1dd3de3f65e5c402e9be9e20ee92b53e4a5a8f9981b58a85672a2`, agentId **10243**, owner `0xDeB7C9F7DBa79274872CDc4b0F878E9618fd598f`, verifyTx `celo_a31db52de193` (docs/evidence-v3.log). Agent URI is a data: URI with the registration-v1 JSON.

### V8 Textile — PASS
Keyless RFQ with EIP-712 TakerControl proof (fx-docs .../api/v2/authentication.html): rfq `rfq_PlEtgRibZSMokLTU`, takerPays 1000000, buyAmount 1447767893, fee 199, reactor = address book. Approve `0xb0ac11549d845f02d29ce13f22be468a4de0dd3b9260d77cc3fac4c8f0a9190b`; swap `0xd1823f1a91897a231bcdfc62074c7857df95dfbf70761951163bfb8a53badf8e` success; Transfer logs: 999801 USDT to maker 0xa601…BA40, 199 USDT fee to 0x5172…cbA4, **1447.767893 cNGN** to build wallet. verifyTx on swap: `celo_a31db52de193`. Submit HTTP 200. Minimum 1.00 USDT; quote expiresAt is an ISO string (~60 s). Script bug found and fixed: expiry check parsed ISO with Number() (NaN); now Date.parse.

### V5 Altana — FAIL x2 (stopped per rule)
Test owner `0xeE74ba886b522bC62415476B9A9B3363C925ef9A` (generated, key in .env) funded 0.3 CELO + 0.4 USDT: `0x0284499130f628c8a6e844cb7b7721f16f83f12db506a704ff924928313c9a52`, `0xf079bd1be2da0dd2d77f03e4e3c61c44f83bd81b7292e5b6a70e96e469d95154`. Session key addr `0x856441d8ce486512A8078C1d9ad449e337240791`.
- Attempt 1 grantSession (register default): `insufficient_funds` "needs about 20.146944 CELO": two calls to KeyStoreController 0x47bA…D1D6 each sending 10.073 CELO.
- Attempt 2 with `register: false`: still `insufficient_funds` "needs about 10.073472 CELO": one call (selector 0xcedf4d38, first-time root/admin KeyStore registration) sending 10.073 CELO.
- So on Celo a new Altana wallet's first action needs ~10.07 CELO KeyStore fee (SDK `registrationValueFor`, "registration fees are always paid in the chain's native token"). Unknown whether refundable.
- The relay request showed the session permission encoding: call `{selector 0xa9059cbb, to USDT}`, spend `{USDT 0x30d40/day}`, plus an auto CELO fee cap 1 CELO/day and a call to Orchestrator `0xaf14…9751` — confirms Altana txs go through the Orchestrator that verifyTx decodes (G4 likely OK, unproven).
- Permissions are selector+contract only: recipient restriction not possible natively (V6 answer from SDK types `CallPermission = {signature,to}`). C1 needed.

### V5 / V6 / V7 Altana — rerun after funding (D11, D12)
- Real cost (quoteGrantSession): KeyStore root registration 10.046 CELO + relay fee 0.988 CELO = 11.033 CELO. Top-up `0x44c944659515bf67bb47a86fa840dc6d2dd7d1213add2d8253ae069211588202`.
- First grant attempt with 10.5 CELO: relay code 300 before inclusion, nothing spent (nonce 0).
- **Wallet + session grant — PASS:** `register:false`, calls `[{to: USDT, signature: transfer(address,uint256)}]`, spend 0.20 USDT/day, expiry 24 h. Tx `0x1adf608b96cbced50e68913836401b86190531e5f41a8b30f540b9ada0c5da8e`. Owner admin = 0xeE74…ef9A (EIP-7702 wallet at same address). SDK also adds a 1 CELO/day native fee cap and an Orchestrator call permission.
- **Spend inside cap — PASS:** 0.05 USDT, tx `0x4f4cf5831ad4ea34c11e08f3a9717793d7a316ccfdb4e403a964d255b5716828`.
- **Spend over cap — REJECTED, but at the relay before inclusion** (`spend_limit_exceeded`), no tx hash. Not an onchain revert. Phase 1 acceptance "rejected onchain" can only be shown as the relay's simulation of the account's onchain check unless we submit directly.
- **Disallowed contract — REJECTED at relay** (`call_not_permitted`), no tx hash.
- **V6 recipients — natively NOT restrictable (PASS as answer):** 0.01 USDT to an unlisted address went through: `0xafd092d925698ca76488756be1372b8d565c33aa59e8dfe72a9e5cb706cbb0b3`. → C1 required (G1 fallback).
- **Revoke — PASS:** one tx `0xaeaba741927bceab51454568a6260ad16f33ba02372906875650c40d1d08bcb8`; next payment refused ("Key hash … is unknown").
- USDT cap relay issue: not seen; USDT cap enforced correctly.
- **V7 tag through Altana — PASS:** verifyTx on both executed txs = `{"codes":["altana","celo_a31db52de193"],"schemaId":0,"sender":"0xee74…ef9a"}`. Credit goes to the Altana wallet (sender), not the relay. (G4 PASS)

## Phase 1 mainnet run (2026-12-04) — log: docs/evidence-phase1.log
- C1 `TendrMandates` deployed: `0xe31234bc6e9d78b40cf8a57315ba918a042d46d9` (tx `0x13e82b8b6547488f5491fb72fb700cb56cccb59bf936d188b16b414869ec3d02`).
- M1 funding: Textile quote with taker = Altana wallet (EOA-signed TakerControl accepted for the 7702 wallet). One admin execute batch [approve, swap]: `0x0cd9ea1f1980e2c7cb9a6a1d048486514f02df84a7f091c101ec7f38a7515069`, +1451.066818 cNGN in the Altana wallet, verifyTx `altana,celo_a31db52de193`, sender = wallet.
- Mandate 1 created by the wallet (approve C1 1000 cNGN + createMandate 300/payment, 500/day, 3 days, payee = build wallet as test stand-in): `0x269913325bf00c60b229aff31f3fae5058f906704a464985f73991d82b97d063`, tagged.
- Session grant (calls: only `pay(uint256,address,uint256,bytes32)` on C1; register:false; no second KeyStore fee): `0x019e5549f88b5c9e5c57022b29acd0b756c9decda123cdef20164a64b2a8a23f`. Cost ~0.12 CELO.
- Session payment 100 cNGN to allowed payee: `0x1b246b1c19de81f095462c30a3174a1aa25fe0b28220977fe5ac6a1763f80fe3`, payee +100 cNGN, verifyTx `altana,celo_a31db52de193`.
- Over per-payment cap via session: refused at relay with C1 revert `0x3e762764` = `OverPerPaymentCap()`.
- Non-approved payee via session: refused at relay with C1 revert `0xa0a30653` = `PayeeNotAllowed()`.
- Bypass (session calls cNGN.transfer directly): `call_not_permitted`.
- Same over-cap call sent directly from the wallet EOA with fixed gas, **mined and reverted onchain**: `0xee96efc36bfb827a1745c3a036e559db10649a9c85391b4e72e39372ec16f2f3` (status reverted).
- Revoke: `0xf899433ca39069223b2efb4b2425504136f92b4cbfa0a328fe9c5a383ce7e98f`; next session pay refused ("Key hash … is unknown").
- Relay error codes for C1 reverts come back as `unknown` with the raw selector; the engine must decode C1 selectors itself.

## Phase 2 mainnet run (2026-12-04) — TEST addresses (D22) — log: docs/evidence-phase2.log
- C1 v2 (stages): `0x103fe41ce2f630dccd1703a2e8b9d0878db9bf78`, deploy `0xdf7daad248dc3ed24e3ac9ea403a6ae23a961c69803174b490cc79d5be99504d`.
- Setup batch (approve 1000 cNGN, project 1, mandates 1-2): `0x0dd7e73b5c10310318a7afa92cae9cc96065f527aff579404264c756e6c09cf6` (tagged).
- Session (pay + releaseStage only): `0xd3ee68da1df008919b10866d9222eaae18f9a5d7ebe842ffcb475650d9f4ac2c`.
- M1 stage 1 (300 cNGN, verifier EIP-712 signature, engine checked first): `0x4c47329726725d0bf09586f14c760c36cb183924c289ef77b4b688208b87fe9f`; stage 2 (400 cNGN): `0xdcecc726d42d5966fb0cd5fa9d0ca945bd77db1a5a1f74b40aeb0fe4ce49d2e8`. Both tagged; contractor +300/+400 cNGN. Engine's viem typed-data digest matches C1's OZ EIP712 digest (C1 accepted the signatures).
- M2 approved garage 100 cNGN: `0xfcbacb4704db746f480fcfa38c453c1e9227daeb958176b30b60004c5f21186e` (tagged). Unapproved garage: engine Blocked; bypassing the engine, C1 refused `PayeeNotAllowed` (0xa0a30653).
- M3 supplier 60 cNGN: `0x98065b8fd107cbee05e11ca95af0474f7a78a3880d5db06a2d715f1af1c94a4a` (tagged). 101 cNGN: engine Blocked (over per-payment cap). 90 cNGN: PendingApproval.
- Relay fees observed: ~0.1–0.3 CELO per action on Celo.

## V12. Can the owner use a wallet app instead of a pasted key? (2026-12-04)
Sources: @altananetwork/sdk 1.2.0 `dist/internal/signer.d.ts` and `dist/createPasskeyWallet.d.ts` (installed package); docs.altana.network pages /use-cases/7-onboard-from-browser-wallets, /sdk/create-passkey-wallet, /sdk/recover-from-passkey, /getting-started/passkey, /sdk/grant-session, /sdk/revoke-session, /sdk/execute (read 2026-12-04).
- Browser wallets cannot be the admin signer. SDK source: "Injected browser wallets (MetaMask, Trust Wallet, Rabby, …) are NOT a signer type: they refuse the two signatures the 7702 flow needs". Docs: `SignerType` is "privateKey" | "passkey", no injected signer.
- Supported alternative: passkey admin (WebAuthn P-256). `client.createPasskeyWallet({ name, rpId })` creates it; `client.recoverFromPasskey({ rpId })` re-opens it on any device where the passkey is synced (iCloud Keychain / Google Password Manager). Recover docs: "Drop-in compatible with client.execute, client.grantSession". revokeSession supports passkey sessions.
- Docs recommend: passkey as admin, browser wallet only to fund it.
- Cost: "Same as createWallet": the first execute registers the admin key in KeyStore (our privateKey wallet paid about 11 CELO for this). No amount is stated in the docs; quoteGrantSession gives live figures.
- Limits: the passkey is bound to the rpId (defaults to the page host); recovery needs the same rpId and a wallet that has transacted once. MiniPay / in-app webview support: not stated (unverified). Adding a passkey to an existing privateKey wallet: not documented (unverified). Losing all synced passkeys: not documented.

## V13. Passkey owner wallets: what else they would touch (2026-12-04)
- Server auth: the SDK has no plain message signing for a passkey wallet. A possible path: the server verifies a WebAuthn assertion (ox `WebAuthnP256.verify`, which checks challenge, origin and rpId) against the wallet's admin key read onchain via `getKeys()`. The onchain key encoding has not been checked against a live passkey wallet (unverified).
- Textile funding: Textile's authentication page (fx-docs.textilecredit.com/api/v2/authentication.html, read 2026-12-04) says "EOAs verify by ecrecover; smart accounts (Safe, 4337) verify on-chain via EIP-1271". EIP-7702 is not mentioned.
- Altana ERC-1271: the SDK's `signOrder` / `signOrderTypedData` (dist/signOrder.d.ts) sign with a *session*, and "Requires `approveSignatureChecker` to have authorized, for this session, the contract that will call `isValidSignature`". No admin-passkey ERC-1271 path is documented. Whether Textile's off-chain isValidSignature check would pass for a passkey wallet is unverified, and testing it needs a new passkey wallet (~11 CELO registration) plus a ≥1 USDT swap.

## V14. Anthropic API for invoice photos (2026-12-04)
- Package: `npm view @anthropic-ai/sdk` (2026-12-04) returned version 1.17.0, maintainers on anthropic.com addresses, last modified 2026-12-03. Pinned at 1.17.0 in apps/api.
- Request shape taken from the bundled official Claude API skill (TypeScript README and tool-use.md): base64 `image` content block, `output_config.format` for structured JSON, model id `claude-opus-5-5`.
- Live call: not yet made. No ANTHROPIC_API_KEY is in .env. Until Maris adds one, the feature is off (`/api/features` returns `invoicePhoto: false`) and only the tests with a fake reader have run. Status: UNVERIFIED end to end.

## V4 (continued). Self Agent ID registration attempts (2026-12-04)
- `@selfxyz/agent-sdk` 0.3.1 (`npm view`: BUSL-1.1, maintainers on self.xyz addresses, modified 2026-11-30). Script: `scripts/v4-self-register.ts`, linked mode, mainnet, human address = build wallet 0xDeB7…598f, no disclosures requested.
- Attempt 1: session created (QR served), then the script died on a network timeout to the Self API while polling. `getAgentsForHuman` afterwards: 0 agents.
- Attempt 2: polling made retry-safe; Maris scanned and the Self app declined the request several times. The cause is not known (not reported to us). Stopped at Maris's request. No agent registered, no key stored.
- Status: OPEN. Self track not entered until a registration succeeds.
- 2026-12-04 23:57 Lagos, screenshot from Maris: the event page header now shows "CELO ✓ ALL SET" (agent wallet saved; the saved address is not visible in the screenshot, and the one suggested was 0xDeB7C9F7DBa79274872CDc4b0F878E9618fd598f). The "Smart Agentic Wallets | Altana" track is selected; its requirement list is still not visible on that view.

## V11 (continued). Altana track requirements (copied 2026-12-05 from the Loops House event page text Maris pasted)
Requirements, verbatim:
- "Agent acts from an Altana wallet on Celo mainnet"
- "At least one session key with a spend cap, contract allowlist, or expiry, shown in the demo"
- "The demo shows a revoke transaction and the agent being stopped"
- "ERC-8004 identity"
Also on the page: XP is credited to "the Altana wallet you built with (the address registered on the Keystore), so include that address in your submission". Product reviews (optional, one per team) go to the SDK - Bug Report channel in Altana's Telegram, with a tx hash from the Altana wallet, then the review link goes in the submission.
Event rules seen on the same page: every entry registers on ERC-8004; public repo; attribution tag in every counted tx; x402 sellers register their PayTo address; sponsored gas is not a builder contribution. Self Agent ID track needs "payments through x402"; Agent Vault is a separate track (not entered, CLAUDE.md).

Check against tendr (evidence above in this file):
| Requirement | Status | Evidence |
|---|---|---|
| Agent acts from an Altana wallet on mainnet | MET | agent payment `0x1b246b1c…0fe3`, stage releases `0x4c473297…fe9f`, `0xdcecc726…d2e8`; sender = Altana wallet 0xeE74…ef9A |
| Session key with cap, allowlist or expiry | MET onchain; demo video NOT yet recorded | grants `0x019e5549…a23f` (calls only C1.pay, expiry), `0xd3ee68da…ac2c` (pay + releaseStage only) |
| Revoke tx and agent stopped | MET onchain; demo video NOT yet recorded | revoke `0xf899433c…e98f`, next agent pay refused ("Key hash … is unknown") |
| ERC-8004 identity | MET | agentId 10243, `0xc2364719…72a2` |
Altana wallet for XP (registered on the Keystore): `0xeE74ba886b522bC62415476B9A9B3363C925ef9A`.

## V15. Textile cNGN -> USDT (2026-12-05)
- Docs (https://fx-docs.textilecredit.com/, read 2026-12-05): Celo row of "Live corridors today" lists "cNGN ↔ USDT"; RFQ takes `sellToken`/`buyToken` forming "an enabled RFQ corridor"; minimum is "the corridor's dollar floor (default $1 ...)". No one-way statement.
- Live (no transaction): `POST /v2/rfq/preview` sell cNGN `0xF682…a4f` buy USDT `0x4806…D5e` on 42220: 491 cNGN -> 0.338107 USDT; 1500 cNGN -> 1.032913 USDT (status "preview"). `GET /v2/rfq/levels?chainId=42220` cNGN->USDT `minSellAmount` 1450510000 (1450.51 cNGN).
- Mainnet round trip (Maris approved ~$1, 2026-12-05; log docs/evidence-v15.log): 1.00 USDT -> 1451.266917 cNGN `0x4536e09f9f8a99aa1c70de067fecf3d4c0829c86fbafebbaba4d8b408ed82b20`; then **1451 cNGN -> 0.999172 USDT** `0x2cf2da062786a018953be0426554948d85c8c11c3a932d25bb7311f71e8ac6cd`. Both via the Altana wallet, Textile submit HTTP 200, verifyTx `altana,celo_a31db52de193`, sender = wallet. Status: **PASS**.

## V16. Passkey owner wallets (2026-12-05), partly verified
- Sources: installed @altananetwork/sdk 1.2.0 `dist/createPasskeyWallet.d.ts`, `dist/recoverFromPasskey.d.ts`, `dist/internal/passkey.{d.ts,js}`, `dist/internal/account.d.ts` (read 2026-12-05). `createPasskeyWallet({ name, rpId })` puts the wallet address in the credential's userHandle; `recoverFromPasskey` reads it back and rebuilds the signer from KeyStore. A passkey signer's `signDigest` throws ("A passkey can't be used to sign a raw digest directly"), so tendr's owner API signatures use a direct WebAuthn assertion instead. Account `getKeys()` returns `{expiry, keyType, isSuperAdmin, publicKey}`, keyType 1 = WebAuthnP256.
- ox 0.14.67 (`npm view ox`: published 2026-11-12, maintainers jmoxey, awkweb; same version viem 2.58.8 depends on): `WebAuthnP256.verify` checks rpIdHash, UP flag, type webauthn.get, challenge and origin (source read in `_esm/webauthn/Authentication.js`).
- Verified by test (apps/api/src/passkey.test.ts, 6 tests): accepted for a held admin passkey; rejected for another message, an unheld key, an expiring or non-WebAuthn key, another rpId or origin; replay refused; refused where passkeys are not enabled.
- UNVERIFIED on mainnet: that the onchain publicKey of a real passkey admin is the 64-byte x||y our check compares (expected from the SDK comment "Flat P256 public key (x || y)"); passkey creation and signing in MiniPay's in-app browser; Textile TakerControl with a passkey wallet (Textile says smart accounts verify by EIP-1271; no admin-passkey 1271 path is documented). Needs Maris's phone and ~11 CELO in the new wallet.

## V17. Altana KeyStore registration fee, what "11 CELO" is (2026-12-06)
- Source: installed @altananetwork/sdk 1.2.0 `dist/internal/keystore.d.ts` (read 2026-12-06): `getRegistrationFeeInWei()` is oracle-driven, "a USD fee (currently $0.50)"; excess `msg.value` is refunded to the sender.
- Onchain read (`scripts/altana-fee.ts`, KeyStoreController 0x47bA…D1D6): `registrationFeeUSD` = 0.5e18; `getRegistrationFeeInWei` = 10.4319 CELO; `priceFeed` 0x0568fD19986748cEfF3301e55c0eb1E729E0Ab7e, "CELO / USD", 0.04793, updated 2026-12-06T13:50:50Z.
- So the one-time cost is $0.50 for the admin-key registration plus the relay fee (~0.99 CELO, ~$0.05 at that price): about $0.55 per owner wallet. Shops, vehicles and projects are mandates in the shared C1 contract, so no per-business cost beyond gas/relay fees.

## V18. Fortytwo inference API, docs only (2026-12-06)
- Sources: https://docs.fortytwo.network/docs/quickstart.md, /docs/models.md, /docs/access.md, /docs/pricing.md, /docs/limits.md, /docs/chat-completions.md, /legal/terms-of-service.md (read 2026-12-06).
- Base URL `https://api.fortytwo.network/v1`, `POST /chat/completions`, `Authorization: Bearer <key>`; server-side only (no browser CORS). Prepaid credits from $5; no free credit.
- Models: `qwen/qwen3.8-27b`, `deepseek/deepseek-v4.1-flash-1017` (+ `:free`), `nvidia/nemotron-3.5-super-vl`; all list text and image input (PNG/JPEG/WebP). JSON mode, `json_schema` strict, tool calling supported.
- `:free` model requests are used for training: do not send user data there (CLAUDE.md §3.C.14). Paid requests: zero retention by default.
- Not yet exercised by a spike: no key.

### V19 Fortytwo live check (2026-12-06)
- GET https://api.fortytwo.network/v1/models with our key: `qwen/qwen3.8-27b`, `deepseek/deepseek-v4.1-flash-1017`, `deepseek/deepseek-v4.1-flash-1017:free` (`free_tier.mandatory_data_collection: true`), `nvidia/nemotron-3.5-super-vl`.
- Docs (docs.fortytwo.network/docs/models, /pricing): DeepSeek V4.1 Flash 1017: context 1,048,576, max output 262,144, image input, `json_schema` strict; $0.30 in / $1.20 out per 1M tokens; prepaid credits, no minimum.
- Maris chose `deepseek/deepseek-v4.1-flash-1017` (local .env only so far).
- Test: "abeg settle mama bisi 15k for invoice 12" through `modelUnderstander` -> intent pay, payee "Mama Bisi Stores", amount 15000, invoice 12 -> rules sentence "pay Mama Bisi Stores 15000 for invoice 12". Took 43 s. Two one-word test calls took 15 s and 50 s. The 45 s abort in `llm.ts` is too tight for this provider today.

### V20 Multi-currency, gas and MiniPay docs (2026-12-06, read only, nothing built)
- Altana browser wallets (docs.altana.network/use-cases/7-onboard-from-browser-wallets): an injected wallet (MiniPay, MetaMask) cannot be the admin signer; signer types are privateKey or passkey. Recommended: browser wallet = funding source, passkey = admin. tendr already uses a passkey admin (D43).
- Altana fees (docs.altana.network/concepts/networks, /sdk/grant-session): on Celo the relay fee can be paid in CELO, USDC, USDT, USAT or EURm via `feeToken`. Whether the KeyStore root registration fee (~$0.50) can be paid in a stablecoin is not stated. No third-party sponsorship or paymaster is documented. tendr already uses `register: false` (no session registration fee, V5 rerun); the remaining ~10 CELO is the root registration.
- MiniPay (docs.minipay.xyz wallet-connection, test-in-minipay): detect `window.ethereum?.isMiniPay === true`; never show a connect button; no sign-in signature. Passkey/WebAuthn support in the WebView and typed-data signing: not stated. Test steps: Settings > About > tap version, Developer Settings, Developer Mode, Load test page.
- Celo fee currencies (docs.celo.org/build/tools/contracts/fee-currencies): mainnet allowlist includes USDT (adapter 0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72), USDC (adapter 0x2F25deB3848C207fc8E0c34035B3Ba7fC157602B), NGNm, KESm, GHSm, ZARm, XOFm. **cNGN is not on the list.** MiniPay pays gas in the stablecoin the user holds most of and may override feeCurrency.
- Mento (docs.mento.org/mento-v3 addresses): KES 0x456a3D04…B0d0, GHS 0xfAeA5F34…7313, ZAR 0x4c35853A…0BF6, XOF 0x73F93dcc…9A08, NGN(m) 0xE2702Bd9…6F71; pools listed are USDC/USDm and USDT/USDm only; a USDT->KES route is not stated. SDK `@mento-protocol/mento-sdk` (version not stated). Mento NGNm is a different token from Textile's cNGN.
- Textile address book: Celo corridors include cNGN, wARS, wBRL, wMXN, wCOP, COPM, IDRX, VGBP, VCHF vs USDT. No KES, GHS, ZAR or XOF corridor.
- Rule note: CLAUDE.md section 5 says an independent user is a wallet "not funded by us". Paying an owner's ~10 CELO registration by sending them CELO would make that owner not independent.

### V21 Altana fees in USD₮ (2026-12-06, scripts/altana-usdt-fee.ts, scripts/altana-usdt-fee-run.ts)
- `client.feeCurrencies()` on Celo: CELO, EURm, USAT, USDC, USD₮ (rate TTL 300 s).
- New, unregistered wallet, `quoteExecute` with feeToken CELO and with feeToken USD₮: both `insufficient_funds` "Not enough CELO for the registration: needs about 11.268182 CELO". The KeyStore registration is CELO only.
- Registered team test wallet 0xeE74…ef9A: quote with CELO = 0.1429 CELO; with USD₮ = 0.006524 USD₮, nativeNeeded 0.
- Mainnet: 0-value owner action with feeToken USD₮, tx `0x81cffd85b9a9f95cd6c254b6a498e4fdd948dcc60d946899a96cdabecd564c2a`: CONFIRMED, spent 0.003011 USD₮ and 0 CELO; verifyTx codes `altana`, `celo_a31db52de193`. Team wallet, not counted as user activity.

### V22 Textile live levels for other currencies (2026-12-06, GET /v2/rfq/levels?chainId=42220, read only)
USDT -> X on Celo, min sell 1 USDT for all; max sell right now: cNGN 25,669 USDT; wARS 17,051; IDRX 4,633; wBRL 10.14; wCOP 4.32; COPM, VGBP, VCHF, wMXN 0 (no liquidity). No Kenyan, Ghanaian, South African or CFA corridor on Textile (address book, V20).

### V23 Agent session key can run a Textile swap from the owner's Altana wallet (2026-12-06, scripts/auto-swap-spike.ts)
- Textile docs (fx-docs.textilecredit.com/api/v2/authentication.html, read 2026-12-06): with `Authorization: Bearer <key>` (scope `trades:write`) "leave takerProof out"; the proof is not checked. Without a key, a verified proof gives a ~12 h server-side grant bound to the caller (session or IP). Smart accounts verify by EIP-1271; EIP-7702 not mentioned. Approve the sell token to `quote.spender` with plain ERC-20 approve, "never to Permit2". Textile never broadcasts.
- Mainnet, team test wallet 0xeE74…ef9A: throwaway session granted with only `USDT.approve(address,uint256)`, calls to the Celo reactor 0xa9AA…35b3 and vault executor 0x01b0…42e2, USDT spend cap 1.2/day, 1 h. Grant `0xeec86e7008264c9e984f593eb0bc00f83a2a3033d543f19162066ca0a11034bd`.
- Quote rfq_qFISYHdRZGPQ29EX (TakerControl signed by the test owner key, standing in for an API key): 1 USDT -> 1463.263316 cNGN, approval.to = USDT, swap.to = reactor.
- **Session-key swap CONFIRMED:** `0xb1ed4789ed4d1f0371e7634fa74f07890dd2b35fe2b98ebc160fb77b53b94af7`, submit HTTP 200, verifyTx codes `altana`, `celo_a31db52de193`. Wallet: -1.008342 USDT (1 + fee), +1463.263316 cNGN. Revoke `0x4317f24e50d7d21a0680faa3d399aed824350d8147bf225d43cfe5ca1d0ea272`.
- Open: an automatic flow also needs the quote without the owner's signature, i.e. a Textile API key with `trades:write` (none in .env). cNGN->USDT by session not run (wallet lacked the 1,458.89 cNGN minimum; it now holds ~1,954 cNGN).

## V24 Session expiry and fee cap on mainnet (6 Dec 2026)
- Script `scripts/session-limits-spike.ts`, log `docs/evidence-session-limits.log`. Test owner 0xeE74…ef9A, only call allowed `USDT.approve(vault executor, 0)` (moves no money).
- Session granted `0x2742f51192bd06d7af0a81546b733e50baffbd2734e3a4e3b0813b49b8f54656` with a 150 s expiry; used before expiry `0x7a5dbd92be4720ba9605f46e6c4bc375adc2521aa64bad102f23d3fa069ddc7a` (both mined, status success); 30 s after expiry (block time 1796589502 > 1796589473) the relay refused it: `session_expired`. No revoke was sent.
- Fee cap (feeSpendLimit 1 wei CELO): NOT RUN. The grant was refused with "quote has asset deficits": the wallet had 0.154 CELO left. SDK source (sessions.d.ts) says feeSpendLimit is a daily spend cap per fee token in the session's permissions; errors.js maps `ExceededSpendLimit` 0x9054c912 to `spend_limit_exceeded`. Unverified on mainnet.

## V25 Automatic conversion with a Textile API key and the agent session (6 Dec 2026)
- Textile docs (fx-docs.textilecredit.com/api/v2/authentication.html, rfq.html, errors.html, read 6 Dec): with `Authorization: Bearer tx_live_…` leave `takerProof` out; any taker with enough sell-token balance; `includeAttribution` is opt-in, default off (we leave it off, our tag is the only one); 60 requests/min and 4 outstanding RFQs per key; send `transactions.swap` from the taker; the approval is a plain ERC-20 approve to the quote's spender.
- Keyed quote, read-only (6 Dec 20:5x): HTTP 200 `quoted`, approval decoded = `approve(0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3 /*reactor*/, sellAmount)`, swap.to = reactor. Levels: cNGN->USDT minimum 1,461.126 cNGN (~0.999 USDT); USDT->cNGN minimum 1.00 USDT.
- Altana grant fee quotes (quoteGrantSession, no tx): agent key with C1 calls only 0.3355 CELO; with C1 + reactor 0.7296 CELO; the same paid in USD₮ 0.018781 USDT. feeSpendLimit does not change the fee.
- Mainnet run `scripts/v25-auto-convert.ts`, log `docs/evidence-auto-convert.log`, using the server's own `Converter` and `Agent`:
  - owner conversion limit (reactor allowance 1.00 USDT + 1,461.48 cNGN) `0xdcc9da55…`, fee in USDT;
  - agent key grant (C1 pay/release + reactor; USDT spend cap 0.10/day; fees USDT or CELO) `0xb056a4b8…`, fee in USDT (CELO balance unchanged);
  - **sweep by the agent key: 1,461.484 cNGN -> 0.998473 USDT `0x1987a0dd2466b7f9c73c1d20c268cb2e12ea3d5d15f1e8858d00e6f42ac1c107`, verifyTx `altana`, `celo_a31db52de193`, relay fee ~0.0075 USDT, no CELO spent.** A second sweep at once: skipped ("swept recently");
  - top-up 1.00 USDT -> cNGN refused before sending with `spend_limit_exceeded`: the session's USDT cap (0.10/day) counts what the reactor pulls, not only fees. So the session's daily USD₮ cap is a second onchain limit on conversions;
  - revoke `0x527fbdcb…`, fee in USDT. Net for the run: +0.974578 USDT, -1,461.484 cNGN, 0 CELO (every fee paid in USDT).
- V25b, after Maris topped up the test wallet: agent key grant with a 1.50 USDT/day cap `0x21900eb3…` (fee USDT); **top-up by the agent key through the server's Converter: 1.00 USDT -> 1,462.550522 cNGN `0xe067c574d6ee5188c43d2e811738737ae52798f3af7b7f19c18473137bba1175`, verifyTx `altana`, `celo_a31db52de193`**; cNGN 493.11 -> 1,955.66, covering the 1,493.11 need; reactor USDT allowance 1.00 -> 0 (the owner's limit is used up as designed); revoke `0x27b9ec45…`. Net: -1.018617 USDT (1.00 trade + fees), 0 CELO.

## V26 MiniPay and naira pay links (6 Dec 2026)
- MiniPay docs on docs.celo.org (read this session): MiniPay holds USDm, USDC and USD₮, has no CELO and pays gas in stablecoins. They describe no in-app swap, and cNGN is not among MiniPay's tokens.
- Observed by Maris on a phone, 6 Dec ~23:40 GMT: the tendr pay page for the "keke" 10 cNGN link opened inside MiniPay and connected the MiniPay wallet. Paying failed before sending with "ERC20: transfer amount exceeds balance": the cNGN contract refused because the MiniPay wallet holds no cNGN. So the app loads and connects inside MiniPay. A completed signature inside MiniPay is still unconfirmed.
- Consequence: a payer using MiniPay cannot pay a naira link in cNGN. See D58.
- **Signed inside MiniPay (6 Dec 23:50 GMT, a friend's MiniPay; corrected 7 Dec: the wallet is not Maris's):** the keke link paid in USD₮ from MiniPay wallet 0x1a7d…29d5 to the owner 0x95e6…3f6D. Tx `0x37b87dfe02d2111193bd27adffc1563d3b30ca4aca75e0e127316c92344eec9f`, block 84696687, status success. Type `cip64` with fee currency 0x0e2a3e05… (the USD₮ fee adapter), so MiniPay paid gas in USD₮ (net fee 1,035 atomic, about $0.001). 6,838 atomic USD₮ reached the owner. verifyTx decodes `celo_a31db52de193`, so our suffix survives MiniPay's signing path. tendr confirmed the payment, stored the receipt `193c44aa` and sent the Telegram alert "(paid in dollars)". Read with `scripts/check-tx.ts`. **Gate G5: the app opens and signs inside MiniPay: pass.** Whether the MiniPay wallet is team or independent is for Maris to state; it is not counted as an independent user here.
