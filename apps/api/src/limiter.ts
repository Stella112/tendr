// Fixed-window request limiter, per client address (C10). Replaces @fastify/rate-limit, which never applied here:
// it was registered without await, after which no route received its hook (found 6 Dec, see D55).

export type Limited = { ok: boolean; limit: number; remaining: number; resetMs: number };

export function rateLimiter(o: { max: number; windowMs: number; now?: () => number }) {
  const hits = new Map<string, { start: number; n: number }>();
  const now = o.now ?? Date.now;
  return function hit(key: string, max = o.max): Limited {
    const t = now();
    let h = hits.get(key);
    if (!h || t - h.start >= o.windowMs) {
      if (hits.size > 50_000) for (const [k, v] of hits) if (t - v.start >= o.windowMs) hits.delete(k);
      h = { start: t, n: 0 }; hits.set(key, h);
    }
    h.n++;
    return { ok: h.n <= max, limit: max, remaining: Math.max(0, max - h.n), resetMs: h.start + o.windowMs - t };
  };
}
