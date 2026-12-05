// Owner actions signed with a passkey (Altana passkey wallets, D43).
// The browser signs keccak256(authMessage) as the WebAuthn challenge. We accept it only if the P256 public key
// is an admin key the wallet itself holds onchain (Altana account getKeys(), keyType 1 = WebAuthnP256, no expiry),
// the rpId hash is our domain, and the origin is our site. Nothing here can move money.
import { WebAuthnP256, PublicKey } from "ox";
import { keccak256, toHex, type Address, type Hex } from "viem";

export type PasskeyProof = { publicKey: Hex; r: Hex; s: Hex; authenticatorData: Hex; clientDataJSON: string };
export type AccountKey = { expiry: number; keyType: number; isSuperAdmin: boolean; publicKey: Hex };
export type KeyReader = (wallet: Address) => Promise<readonly AccountKey[]>;

const WEBAUTHN_P256 = 1;
/** P256 public key as 64 bytes x||y (accepts 0x04-prefixed SEC1 too). */
const flat = (h: string) => { const x = h.toLowerCase().replace(/^0x/, ""); return x.length === 130 && x.startsWith("04") ? x.slice(2) : x; };

export function passkeyChallenge(message: string): Hex { return keccak256(toHex(message)); }

export async function verifyPasskey(p: { wallet: Address; message: string; proof: PasskeyProof; rpId: string; origin: string[] }, keys: KeyReader) {
  const pk = flat(p.proof.publicKey);
  if (!/^[0-9a-f]{128}$/.test(pk)) return false;
  const held = (await keys(p.wallet)).some((k) => k.keyType === WEBAUTHN_P256 && k.expiry === 0 && flat(k.publicKey) === pk);
  if (!held) return false;
  try {
    return WebAuthnP256.verify({
      challenge: passkeyChallenge(p.message),
      publicKey: PublicKey.fromHex(`0x04${pk}`),
      signature: { r: BigInt(p.proof.r), s: BigInt(p.proof.s) },
      metadata: { authenticatorData: p.proof.authenticatorData, clientDataJSON: p.proof.clientDataJSON },
      rpId: p.rpId, origin: p.origin,
    });
  } catch { return false; }
}
