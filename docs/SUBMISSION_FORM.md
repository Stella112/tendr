# Loops House submission form: text to paste

Logo: `docs/logo.png` (1024×1024).

## Project name
tendr

## Tagline (under 250 characters)
Own more. Worry less. An AI agent on Celo that looks after the businesses and assets you own but don't run yourself: someone else spends inside onchain limits you set, and you see every naira on Telegram.

## Description
**What it is.** tendr lets an owner give someone limited authority over money, and enforces those limits onchain. The owner sets who may pay, which payees are allowed, per-payment and daily or weekly caps, an expiry and an approval threshold. A tendr agent holds only a capped, expiring Altana session key and pays inside those limits. Every payment, block and alert reaches the owner on Telegram. The owner can hold or revoke in one transaction.

**Who it's for.** Nigerians, at home and in the diaspora, who own something that someone else runs:
- **Diaspora building project:** a sender abroad funds a house build. Dollars become cNGN on Textile FX. The agent releases each stage only to the contractor wallet the owner fixed, and only after the verifier the owner chose signs off on the stage.
- **Keke, car or equipment hire:** drivers pay the owner's wallet directly through a pay link with an expected daily amount. tendr confirms each payment onchain, sends a receipt link and alerts the owner when a day is missed. A repair wallet can pay only approved garages, inside a weekly cap.
- **Shop:** staff pay only approved suppliers inside caps. Customer takings go through pay links straight to the owner's wallet, never through a staff account. A simple stock book compares recorded sales with onchain takings.

**How it works on Celo.**
- Celo mainnet only.
- The owner's wallet is a non-custodial Altana smart agentic wallet. The agent holds only a session key that may call our payment contract and the Textile reactor, under a daily USD₮ cap, and it pays network fees in USD₮.
- Automatic conversion: before a payment the agent tops up cNGN from USD₮ on Textile FX, and it sweeps idle cNGN back. It is bounded by the owner's allowance and the session cap, and it refuses quotes more than 2% worse than Textile's price.
- Payers can use MiniPay: a naira pay link can be paid in USD₮ at Textile's rate. A MiniPay payment signed in the app is confirmed onchain with our attribution tag.
- Every counted transaction carries our attribution tag (celo_a31db52de193), checked with verifyTx.
- The agent is registered on ERC-8004 (agent ID 10243).
- Money movement is deterministic code and onchain limits, never a model.

**Honest limits.** tendr can't see cash or bank transfers. It holds no funds, keys or KYC data. Being non-custodial does not by itself make it compliant with Nigeria's CBN virtual asset rules (in force from 5 Nov 2026). Everything we did not build is listed in the README.

Live: https://gettendr.xyz · Code: https://github.com/Stella112/tendr · Evidence (every tx hash): docs/EVIDENCE.md
