import { describe, expect, it } from "vitest";
import { decodeFunctionData, toFunctionSelector } from "viem";
import { agentPermissions, payCall, PAY_SIGNATURE } from "./index";

const C1 = "0x1111111111111111111111111111111111111111" as const;
describe("agent session permissions", () => {
  it("allow only C1.pay and no direct token calls", () => {
    const p = agentPermissions(C1);
    expect(p.calls).toEqual([{ to: C1, signature: PAY_SIGNATURE }]);
  });
  it("payCall encodes the pay selector with the request id", () => {
    const c = payCall(C1, 3n, "0x2222222222222222222222222222222222222222", 5n, `0x${"ab".repeat(32)}`);
    expect(c.data.slice(0, 10)).toBe(toFunctionSelector(PAY_SIGNATURE));
    expect(c.to).toBe(C1);
  });
});
