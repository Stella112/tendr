// Reads the live Altana KeyStoreController registration fee and its price feed (read-only).
import { createPublicClient, http, parseAbi, formatEther } from "viem";
import { celo } from "viem/chains";
const pc = createPublicClient({ chain: celo, transport: http("https://forno.celo.org") });
const C = "0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6";
const tryRead = async (sig: string, fn: string) => { try { return await pc.readContract({ address: C, abi: parseAbi([sig]), functionName: fn as never }); } catch (e) { return "n/a"; } };
(async () => {
const fee = await tryRead("function getRegistrationFeeInWei() view returns (uint256)", "getRegistrationFeeInWei");
console.log("fee wei->CELO", typeof fee === "bigint" ? formatEther(fee) : fee);
console.log("feeUSD", await tryRead("function registrationFeeUSD() view returns (uint256)", "registrationFeeUSD"));
const feed = await tryRead("function priceFeed() view returns (address)", "priceFeed");
console.log("priceFeed", feed);
if (typeof feed === "string" && feed.startsWith("0x")) {
  const ab = parseAbi(["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)", "function description() view returns (string)", "function decimals() view returns (uint8)"]);
  const [d, dec, r] = await Promise.all([pc.readContract({ address: feed as any, abi: ab, functionName: "description" }).catch(() => "?"), pc.readContract({ address: feed as any, abi: ab, functionName: "decimals" }), pc.readContract({ address: feed as any, abi: ab, functionName: "latestRoundData" })]);
  console.log("feed", d, "price", Number(r[1]) / 10 ** Number(dec), "updated", new Date(Number(r[3]) * 1000).toISOString());
}
})();
