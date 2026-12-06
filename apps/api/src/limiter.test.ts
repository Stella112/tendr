import { describe, expect, it } from "vitest";
import { buildServer } from "./server";
import { openDb } from "./db";
import { rateLimiter } from "./limiter";

const srv = (rateLimit?: number) => buildServer({ db: openDb(":memory:"), c1: "0x103fe41ce2f630dccd1703a2e8b9d0878db9bf78", code: "x", master: `0x${"11".repeat(32)}`, pc: {} as any, agent: {} as any, rateLimit }).app;

describe("rate limit (C10, D55)", () => {
  it("refuses the 121st API request in a minute from one visitor, with a plain message", async () => {
    const app = srv(); const codes: number[] = [];
    for (let i = 0; i < 121; i++) codes.push((await app.inject({ method: "GET", url: "/api/health" })).statusCode);
    expect(codes.filter((c) => c === 429)).toHaveLength(1);
    const r = await app.inject({ method: "GET", url: "/api/health" });
    expect(r.statusCode).toBe(429); expect(r.json().error).toMatch(/Too many requests/); expect(Number(r.headers["retry-after"])).toBeGreaterThan(0);
  });
  it("counts each visitor behind the proxy separately", async () => {
    const app = srv(2);
    for (const ip of ["41.58.1.1", "41.58.1.1", "102.89.2.2"]) expect((await app.inject({ method: "GET", url: "/api/health", headers: { "x-forwarded-for": ip } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/health", headers: { "x-forwarded-for": "41.58.1.1" } })).statusCode).toBe(429);
    expect((await app.inject({ method: "GET", url: "/api/health", headers: { "x-forwarded-for": "102.89.2.2" } })).statusCode).toBe(200);
  });
  it("does not limit the web app's own files", async () => {
    const app = srv(1);
    for (let i = 0; i < 3; i++) expect((await app.inject({ method: "GET", url: "/" })).statusCode).not.toBe(429);
  });
  it("opens a new window after a minute", () => {
    let t = 0; const hit = rateLimiter({ max: 1, windowMs: 60_000, now: () => t });
    expect(hit("a").ok).toBe(true); expect(hit("a").ok).toBe(false); t = 60_000; expect(hit("a").ok).toBe(true);
  });
});
