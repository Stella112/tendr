# Submission checklist (CLAUDE.md section 10)

Checked 6 Dec 2026, late evening GMT. A box is ticked only with evidence; open items say who they wait on.

- [x] **Public repo that resolves, clean history, no secrets.** `gh repo view Stella112/tendr`: PUBLIC. Every secret value in `.env` (16) was searched for in `git log --all -p` and none was found. No key-shaped strings, and no `.env`, database or key file was ever committed (D55).
- [ ] **Enrolled on the hackathon page, attribution code received and used in every counted tx.** Code `celo_a31db52de193` is in 21 of the 32 transactions in `docs/EVIDENCE.md`, each re-checked onchain with verifyTx. The other 11 are untagged by design: Altana grants and revokes (the relay sends them), one 0-value check and a team top-up. *Enrolment itself: Maris to confirm.*
- [ ] **Agent wallet added to the entry, and ERC-8004 identity registered from that wallet.** agentId 10243, tx `0xc2364719…72a2`. *Adding the wallet to the entry: Maris.*
- [x] **Self Agent ID (only if entering the Self track).** Not entering the Self track (D46). The README says why.
- [x] **README** has the problem, how it works, architecture, track mapping with proof, what is not built and the threat model. Users: the README's "Who it is for" section names the three user groups and the first outside user, identified by wallet.
- [x] **`docs/EVIDENCE.md`** lists every known tx with its purpose, rebuilt by `scripts/evidence.ts` (32 txs, 21 with our code).
- [ ] **Disclosure of who the users are and how they were reached; sponsored gas.** Gas: tendr sponsors none (D50); owners and the agent pay their own fees, in USD₮ where they can. **Users: none yet.** Every transaction is our own test activity, and the README says so.
- [ ] **Demo video script and a recorded demo.** Script: `docs/DEMO_SCRIPT.md`. *Recording: Maris.*
- [x] **AskBots issues answered.** `gh issue list --state all` on 6 Dec, late evening: no issues on the repo.
- [x] **Non-custodial note and the CBN line** are in the README's "Regulation" section, with no claim of compliance or exemption.
- [ ] **Names checked for clashes: tendr.** Maris's to do; not checked by Claude.

## Security checks (C10)

- [x] No secrets in git history (above).
- [x] `pnpm audit` (prod and dev): no known vulnerabilities, 6 Dec.
- [x] C1 contract tests: 30 Foundry tests (README, Architecture).
- [x] API rate limit applied and tested: 120 requests a minute per visitor, invoice photos 10 (it had not been applied before 6 Dec; D55).
- [x] Telegram webhook secret: the live server answers 401 to a wrong or missing secret.
- [x] Threat model in the README, updated for automatic conversion.
