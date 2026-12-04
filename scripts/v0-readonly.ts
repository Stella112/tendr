// Phase 0 read-only spike: no keys, no transactions. Proves RPC, chain id, token metadata,
// that the documented contract addresses have code on Celo mainnet, and a keyless Textile preview.
import { publicClient, readToken, TOKENS } from "../packages/chain/src/index";
import type { Address } from "viem";

const client = publicClient();

const CONTRACTS: Record<string, Address> = {
  "ERC-8004 IdentityRegistry (docs.celo.org/.../8004)": "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
  "ERC-8004 ReputationRegistry": "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63",
  "Self SelfAgentRegistry": "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944",
  "Self Hub V2": "0xe57F4773bd9c9d8b6Cd70431117d353298B9f5BF",
  "Altana KeyStore (Celo)": "0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c",
  "Altana KeyStoreController (Celo)": "0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6",
  "Orchestrator 0.5.5 (attribution-tags ORCHESTRATOR_ADDRESSES.celo)": "0xAF140d0416A994Aebb3fA6212B16CE6700f09751",
  "Textile LimitOrderReactor (Celo)": "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3",
  "Permit2": "0x000000000022D473030F116dDEE9F6B43aC78BA3",
};

async function main() {
  const chainId = await client.getChainId();
  const block = await client.getBlockNumber();
  console.log(`chainId=${chainId} latestBlock=${block}`);
  if (chainId !== 42220) throw new Error("not Celo mainnet");

  for (const [name, addr] of Object.entries(TOKENS)) {
    const t = await readToken(client, addr);
    console.log(`token ${name} ${addr} symbol=${t.symbol} decimals=${t.decimals}`);
  }
  for (const [name, addr] of Object.entries(CONTRACTS)) {
    const code = await client.getCode({ address: addr });
    console.log(`code ${addr} bytes=${code ? (code.length - 2) / 2 : 0} ${name}`);
  }

  // Textile keyless preview: indicative only, no taker, no proof (fx-docs.textilecredit.com/api/v2/rfq.html).
  for (const sellAmount of ["1000000", "1100000"]) {
    const res = await fetch("https://api.textilecredit.com/v2/rfq/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chainId: 42220, sellToken: TOKENS.USDT, buyToken: TOKENS.cNGN, sellAmount }),
    });
    console.log(`textile preview sell=${sellAmount} USDT(6dp) -> HTTP ${res.status} ${(await res.text()).slice(0, 900)}`);
  }
  const lv = await fetch(`https://api.textilecredit.com/v2/rfq/levels?chainId=42220`);
  console.log(`textile levels HTTP ${lv.status} ${(await lv.text()).slice(0, 1200)}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
