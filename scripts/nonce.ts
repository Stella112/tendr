import { publicClient } from "@tendr/chain";
const pc = publicClient();
const a = process.argv[2] as `0x${string}`;
console.log(`nonce latest=${await pc.getTransactionCount({ address: a })} CELO=${Number(await pc.getBalance({ address: a })) / 1e18}`);
