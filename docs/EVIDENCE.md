# EVIDENCE.md

Every counted transaction, with its purpose and decoded tag. None yet: no counted transaction has been sent.

| Tx hash | Date | Purpose | From (role) | verifyTx codes |
|---|---|---|---|---|
| 0x7723d4a41e08328219f8408bb7794542a6bf4a76393e2f76c40d5ed48a0e8ba7 | 2026-12-04 | V1/V2 tag check (build wallet self-tx, 0 value; not user activity) | build wallet | celo_a31db52de193 |
| 0xc236471937b1dd3de3f65e5c402e9be9e20ee92b53e4a5a8f9981b58a85672a2 | 2026-12-04 | ERC-8004 register, agentId 10243 | build/agent wallet | celo_a31db52de193 |
| 0xb0ac11549d845f02d29ce13f22be468a4de0dd3b9260d77cc3fac4c8f0a9190b | 2026-12-04 | USDT approve to Textile reactor | build wallet | (tagged, not verified) |
| 0xd1823f1a91897a231bcdfc62074c7857df95dfbf70761951163bfb8a53badf8e | 2026-12-04 | Textile swap 1.00 USDT -> 1447.77 cNGN | build wallet | celo_a31db52de193 |
| 0x1adf608b96cbced50e68913836401b86190531e5f41a8b30f540b9ada0c5da8e | 2026-12-04 | Altana wallet activation + session grant | test owner 0xeE74 | (relayed) |
| 0x4f4cf5831ad4ea34c11e08f3a9717793d7a316ccfdb4e403a964d255b5716828 | 2026-12-04 | Altana session payment 0.05 USDT inside cap | test owner 0xeE74 | altana,celo_a31db52de193 |
| 0xafd092d925698ca76488756be1372b8d565c33aa59e8dfe72a9e5cb706cbb0b3 | 2026-12-04 | Altana recipient-restriction probe 0.01 USDT | test owner 0xeE74 | altana,celo_a31db52de193 |
| 0xaeaba741927bceab51454568a6260ad16f33ba02372906875650c40d1d08bcb8 | 2026-12-04 | Altana session revoke | test owner 0xeE74 | (relayed) |
| 0x0cd9ea1f1980e2c7cb9a6a1d048486514f02df84a7f091c101ec7f38a7515069 | 2026-12-04 | M1 funding: Textile swap 1.00 USDT -> 1451.07 cNGN via Altana wallet | test owner 0xeE74 | altana,celo_a31db52de193 |
| 0x269913325bf00c60b229aff31f3fae5058f906704a464985f73991d82b97d063 | 2026-12-04 | approve C1 + create mandate 1 | test owner 0xeE74 | altana,celo_a31db52de193 |
| 0x019e5549f88b5c9e5c57022b29acd0b756c9decda123cdef20164a64b2a8a23f | 2026-12-04 | grant agent session (C1.pay only) | test owner 0xeE74 | (relayed) |
| 0x1b246b1c19de81f095462c30a3174a1aa25fe0b28220977fe5ac6a1763f80fe3 | 2026-12-04 | agent pays 100 cNGN via C1 under session | test owner 0xeE74 | altana,celo_a31db52de193 |
| 0xee96efc36bfb827a1745c3a036e559db10649a9c85391b4e72e39372ec16f2f3 | 2026-12-04 | over-cap pay mined and reverted onchain (proof) | test owner 0xeE74 | n/a |
| 0xf899433ca39069223b2efb4b2425504136f92b4cbfa0a328fe9c5a383ce7e98f | 2026-12-04 | revoke agent session | test owner 0xeE74 | (relayed) |
| 0x0dd7e73b5c10310318a7afa92cae9cc96065f527aff579404264c756e6c09cf6 | 2026-12-04 | Phase 2 setup: approve C1 v2, M1 project, M2/M3 mandates (test) | test owner 0xeE74 | altana,celo_a31db52de193 |
| 0x4c47329726725d0bf09586f14c760c36cb183924c289ef77b4b688208b87fe9f | 2026-12-04 | M1 stage 1 release 300 cNGN (test contractor) | test owner 0xeE74 | altana,celo_a31db52de193 |
| 0xdcecc726d42d5966fb0cd5fa9d0ca945bd77db1a5a1f74b40aeb0fe4ce49d2e8 | 2026-12-04 | M1 stage 2 release 400 cNGN (test contractor) | test owner 0xeE74 | altana,celo_a31db52de193 |
| 0xfcbacb4704db746f480fcfa38c453c1e9227daeb958176b30b60004c5f21186e | 2026-12-04 | M2 repair payment 100 cNGN (test garage) | test owner 0xeE74 | altana,celo_a31db52de193 |
| 0x98065b8fd107cbee05e11ca95af0474f7a78a3880d5db06a2d715f1af1c94a4a | 2026-12-04 | M3 supplier payment 60 cNGN (test supplier) | test owner 0xeE74 | altana,celo_a31db52de193 |
