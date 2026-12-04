import { describe, expect, it } from "vitest";
import { encodeFunctionData, erc20Abi } from "viem";
import { attributionCode, fromDataSuffix, tagCalldata } from "./index";

const CODE = "celo_test1234"; // local-dev code from celo-org/attribution-tags BUILDERS.md; never used for counted tx

describe("attribution tagging", () => {
  const transfer = encodeFunctionData({
    abi: erc20Abi,
    functionName: "transfer",
    args: ["0x000000000000000000000000000000000000dEaD", 1n],
  });

  it("appends a suffix that decodes back to our code and keeps the original calldata as prefix", () => {
    const tagged = tagCalldata(transfer, CODE);
    expect(tagged.startsWith(transfer)).toBe(true);
    expect(fromDataSuffix(tagged)?.codes).toEqual([CODE]);
  });

  it("refuses to tag twice", () => {
    expect(() => tagCalldata(tagCalldata(transfer, CODE), CODE)).toThrow(/already/);
  });

  it("untagged calldata decodes to null", () => {
    expect(fromDataSuffix(transfer)).toBeNull();
  });

  it("refuses to run without ATTRIBUTION_CODE", () => {
    expect(() => attributionCode({} as NodeJS.ProcessEnv)).toThrow(/ATTRIBUTION_CODE/);
  });
});
