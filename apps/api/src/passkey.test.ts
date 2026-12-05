import { describe, expect, it } from "vitest";
import { P256, WebAuthnP256, PublicKey } from "ox";
import { verifyPasskey, passkeyChallenge, type PasskeyProof } from "./passkey";
import { checkAuth, authMessage } from "./auth";
import { openDb } from "./db";

const WALLET = "0x1111111111111111111111111111111111111111" as const;
const RP = "gettendr.xyz"; const ORIGIN = "https://gettendr.xyz";

function make() {
  const priv = P256.randomPrivateKey();
  const pub = PublicKey.toHex(P256.getPublicKey({ privateKey: priv })); // 0x04 || x || y
  const sign = (message: string, o: { rpId?: string; origin?: string } = {}): PasskeyProof => {
    const { payload, metadata } = WebAuthnP256.getSignPayload({ challenge: passkeyChallenge(message), rpId: o.rpId ?? RP, origin: o.origin ?? ORIGIN });
    const sig = P256.sign({ payload, privateKey: priv, hash: true });
    return { publicKey: pub, r: `0x${sig.r.toString(16)}`, s: `0x${sig.s.toString(16)}`, authenticatorData: metadata.authenticatorData, clientDataJSON: metadata.clientDataJSON };
  };
  return { pub, sign };
}
const keysOf = (pub: string, extra: Partial<{ keyType: number; expiry: number }> = {}) => async () => [{ keyType: 1, expiry: 0, isSuperAdmin: true, publicKey: `0x${pub.slice(4)}` as `0x${string}`, ...extra }];

describe("passkey owner signatures", () => {
  const { pub, sign } = make();
  const args = (message: string, proof: PasskeyProof) => ({ wallet: WALLET, message, proof, rpId: RP, origin: [ORIGIN] });

  it("accepts a signature from an admin passkey the wallet holds", async () => {
    expect(await verifyPasskey(args("hello", sign("hello")), keysOf(pub))).toBe(true);
  });
  it("rejects a different message", async () => {
    expect(await verifyPasskey(args("pay 1000", sign("pay 1")), keysOf(pub))).toBe(false);
  });
  it("rejects a passkey the wallet does not hold", async () => {
    const other = make();
    expect(await verifyPasskey(args("hello", other.sign("hello")), keysOf(pub))).toBe(false);
  });
  it("rejects a session (expiring) or non-WebAuthn key", async () => {
    expect(await verifyPasskey(args("hello", sign("hello")), keysOf(pub, { expiry: 999 }))).toBe(false);
    expect(await verifyPasskey(args("hello", sign("hello")), keysOf(pub, { keyType: 0 }))).toBe(false);
  });
  it("rejects another site's rpId or origin", async () => {
    expect(await verifyPasskey(args("hello", sign("hello", { rpId: "evil.xyz" })), keysOf(pub))).toBe(false);
    expect(await verifyPasskey(args("hello", sign("hello", { origin: "https://evil.xyz" })), keysOf(pub))).toBe(false);
  });
  it("checkAuth accepts it once, refuses a replay, and refuses passkeys where none are allowed", async () => {
    const db = openDb(":memory:"); const ts = Math.floor(Date.now() / 1000); const body = { a: 1 };
    const proof = sign(authMessage("register-mandate", body, ts));
    const pk = { keys: keysOf(pub), rpId: RP, origin: [ORIGIN] };
    const req = { action: "register-mandate", body, ts, signer: WALLET, signature: "0x" as const, passkey: proof };
    await checkAuth(db, req, undefined, pk);
    await expect(checkAuth(db, req, undefined, pk)).rejects.toThrow("already used");
    await expect(checkAuth(db, { ...req, ts: ts + 1, passkey: sign(authMessage("register-mandate", body, ts + 1)) })).rejects.toThrow("not accepted");
  });
});
