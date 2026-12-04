# tendr demo video script (about 2 minutes)

Record the screen on a phone or laptop at https://gettendr.xyz. Use small amounts (under $1). Keep Celoscan open in a second tab.

The Altana track requires two things to be **shown**: a session key with a spend cap, allowlist or expiry, and a revoke transaction with the agent then being stopped. Scenes 3 and 5 cover them, so don't cut them.

**Before recording**
- Open the dashboard with the owner wallet `0xeE74…ef9A`. Check you have a vehicle or shop mandate with an approved payee, and a little CELO for fees.
- Open the operator page for that mandate on a second device or tab (the operator wallet).
- Open Telegram with @tendragentbot linked (`/start <code>`), so alerts appear on screen.

---

### Scene 1: the problem (0:00–0:15)
**Show:** the gettendr.xyz home page.
**Say:** "I live abroad and own things in Nigeria that I don't run myself: a building project, a car someone drives for me, a shop. Today I send money and hope. tendr is an agent that pays only inside limits I set, enforced onchain on Celo, and tells me about every payment."

### Scene 2: the owner's wallet and limits (0:15–0:35)
**Show:** the dashboard, then the mandate page: approved payees, per-payment cap, weekly cap, expiry.
**Say:** "My money stays in my own Altana smart wallet. I never hand it over. Here I've set who can be paid, how much per payment, how much per week, and when this permission ends."

### Scene 3: grant the agent a session key (0:35–0:55) ★ required
**Do:** tap **Grant agent key (7 days)**. Wait for the transaction, then open it on Celoscan.
**Say:** "Now I give the tendr agent a session key. It can only call our payment contract, and only until it expires. The contract checks the payee list and the caps. Altana records this onchain, and any app can read it."

### Scene 4: the agent pays, and refuses (0:55–1:20)
**Do (operator device):** say or type "Pay Mama Bisi Garage 100 for invoice 12", then tap **Request payment**. Show **Paid** and the Celoscan link, and the Telegram alert.
**Do:** request a payment to a garage that isn't approved, or one over the cap. Show it **Blocked**, and the Telegram alert with the reason.
**Say:** "The garage gets paid in naira stablecoin within seconds, and I get a message. A payment outside my limits never happens."

### Scene 5: revoke, and the agent is stopped (1:20–1:45) ★ required
**Do (owner):** tap **Revoke agent key (one transaction)**. Open the revoke transaction on Celoscan.
**Do (operator):** request the same valid payment again. Show it **Blocked: agent key revoked**.
**Say:** "One transaction and the agent can no longer spend. Here it tries again, and it's stopped."

### Scene 6: close (1:45–2:00)
**Show:** the Money in and out report, then the GitHub README.
**Say:** "tendr: building projects, vehicles and shops, all from one engine on Celo mainnet. Every payment is tagged, and every claim is backed by a transaction hash in our repo. Own more. Worry less."

---

**Optional extra scene (Textile track, about 20 s):** on **Protect money**, show the surplus figure, then **Convert surplus to USDT**, **Get quote**, **Convert now**. Say: "Surplus naira goes back to dollars through Textile FX in one tagged swap. Protected money never moves."

**After recording:** paste the grant, payment, blocked and revoke transaction hashes into `docs/EVIDENCE.md`, or give them to Claude to add.

---

# One short video per mode

The main video above uses the vehicle repair wallet. Record these as separate clips of about 1 minute each, or add them after scene 4. Each needs **real people in the other roles** (on their own phones and wallets) if they are to count as named users: a contractor and a verifier, a driver, shop staff, a supplier and a customer.

## Diaspora building project (M1, the lead story)
Roles: you (the sender abroad), a **contractor**, and a **verifier** (for example a relative or engineer who visits the site).
1. **New project:** set the name (for example "Mum's house, Enugu"), 2 stages with small amounts (for example 300 and 400 cNGN), the contractor's wallet and the verifier's wallet. Tap **Create project**. *Say:* "Only this contractor can be paid, and only after this verifier confirms."
2. **Fund:** convert 1 USDT to cNGN with **Get quote**, then **Convert now**. Show the Textile rate and the tagged transaction. *Say:* "Dollars become naira stablecoin on Textile FX, inside my own wallet."
3. **Contractor** opens their link and taps **Stage 1 is finished**. Show the Telegram alert.
4. **Verifier** opens their link after seeing the work and taps **I checked it: confirm with one signature**. The agent releases stage 1 to the contractor. Show **Released**, Celoscan, and the Telegram alert.
5. *Optional:* tap **Hold releases** to show you can pause the project at any time.
*Say:* "The roof money can only become roof money."

## Hire-purchase / rent-to-own (vehicle)
Roles: you (the owner) and the **driver** (operator).
1. **New agreement:** choose hire-purchase, enter the asset (for example "Keke, LG 123 XY"), the driver's wallet, the total, the instalment (for example 500 cNGN weekly) and the grace period. Tap **Create agreement**.
2. **Driver** opens the agreement link and taps **I am the operator: I agree to these terms** (one signature).
3. **Driver** taps **Pay an instalment** and pays from their own wallet. Show the progress bar (paid, what's outstanding, percent) and the Telegram alert.
*Say:* "Both sides signed the same terms. Every instalment is confirmed onchain and tracked. This is payment progress, not a legal ownership transfer."

## Shop (M3)
Roles: you (the owner), **staff**, a **supplier**, and a **customer**.
1. **Customer pays takings straight to you:** a customer pays your shop's pay link from their wallet, then opens the receipt. *Say:* "Takings never pass through a staff account."
2. **Staff pays a supplier inside the caps:** on the operator page, staff request a payment to an approved supplier with the invoice number. It's **Paid**. A larger amount is **sent to you for approval**; tap **Approve** in the dashboard or `/approve` in Telegram.
3. **Stock:** staff record a sale; when stock reaches the restock level, the automatic restock order pays the supplier. Show the Telegram alert.
4. **Report:** open **Money in and out** to show takings, supplier payments, and sales against takings.
*Say:* "My staff can run the shop. They just can't move my money outside the rules."

Costs: all of these run from the test wallet with amounts under $1 each. Creating a project or mandate and each payment cost a little CELO in fees.
