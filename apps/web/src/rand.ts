import type { Hex } from "viem";
export function randomBytesHex(n: number): Hex { const b = new Uint8Array(n); crypto.getRandomValues(b); return `0x${[...b].map((x) => x.toString(16).padStart(2, "0")).join("")}`; }
