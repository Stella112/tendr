import "dotenv/config";
import { attributionCode, attributionSuffix, fromDataSuffix } from "../packages/chain/src/index";
const code = attributionCode();
const suffix = attributionSuffix(code);
console.log(`code=${code} suffix=${suffix} decoded=${JSON.stringify(fromDataSuffix(suffix))}`);
