import { describe, expect, it } from "vitest";
import { askJson, llmConfig } from "./llm";
import { modelUnderstander, toSentence, type Intent } from "./understand";
import { modelReader } from "./drafts";

const FT = { LLM_BASE_URL: "https://api.fortytwo.network/v1/", LLM_API_KEY: "sk-test", LLM_MODEL: "qwen/qwen3.8-27b" };
function fakeFetch(answer: unknown, status = 200) {
  const seen: { url: string; init: any }[] = [];
  const f = (async (url: string, init: any) => { seen.push({ url, init }); return new Response(JSON.stringify({ choices: [{ message: { content: typeof answer === "string" ? answer : JSON.stringify(answer) } }] }), { status }); }) as any;
  return { f, seen };
}

describe("model provider (llm.ts)", () => {
  it("picks an OpenAI-compatible provider from .env, else Anthropic, else none", () => {
    expect(llmConfig(FT)).toEqual({ kind: "openai", baseUrl: "https://api.fortytwo.network/v1", apiKey: "sk-test", model: "qwen/qwen3.8-27b" });
    expect(llmConfig({ ANTHROPIC_API_KEY: "a" })).toMatchObject({ kind: "anthropic" });
    expect(llmConfig({})).toBeNull();
  });
  it("refuses free models (they may train on owners' messages), plain http and half a config", () => {
    expect(llmConfig({ ...FT, LLM_MODEL: "deepseek/deepseek-v4.1-flash-1017:free" })).toBeNull();
    expect(llmConfig({ ...FT, LLM_BASE_URL: "http://api.example.com/v1" })).toBeNull();
    expect(llmConfig({ LLM_BASE_URL: FT.LLM_BASE_URL, LLM_MODEL: FT.LLM_MODEL })).toBeNull();
  });
  it("sends a strict JSON-schema chat completion with a bearer key and parses the answer", async () => {
    const { f, seen } = fakeFetch("```json\n{\"a\":1}\n```");
    const out = await askJson<{ a: number }>(llmConfig(FT)!, { system: "sys", text: "hi", schema: { type: "object" }, name: "x" }, f);
    expect(out).toEqual({ a: 1 });
    expect(seen[0].url).toBe("https://api.fortytwo.network/v1/chat/completions");
    expect(seen[0].init.headers.Authorization).toBe("Bearer sk-test");
    const body = JSON.parse(seen[0].init.body);
    expect(body).toMatchObject({ model: "qwen/qwen3.8-27b", temperature: 0, messages: [{ role: "system", content: "sys" }, { role: "user", content: "hi" }],
      response_format: { type: "json_schema", json_schema: { name: "x", strict: true, schema: { type: "object" } } } });
  });
  it("throws on an API error so Guardian falls back to its fixed rules", async () => {
    await expect(askJson(llmConfig(FT)!, { system: "", text: "", schema: {}, name: "x" }, fakeFetch({}, 429).f)).rejects.toThrow(/429/);
  });
  it("sends invoice photos as an image data URL to the same provider", async () => {
    const { f, seen } = fakeFetch({ payee_name: "Mama Bisi", invoice_number: "12", total: "15000", currency: "NGN", line_items: [] });
    expect((await modelReader(llmConfig(FT)!, f)("QUJD", "image/png")).payee_name).toBe("Mama Bisi");
    expect(JSON.parse(seen[0].init.body).messages[1].content[1]).toEqual({ type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } });
  });
  it("gives the model the owner's lists and the conversation so far, with Pidgin examples", async () => {
    const { f, seen } = fakeFetch({ intent: "owing" });
    await modelUnderstander(llmConfig(FT)!, f)("15k", { payees: ["Mama Bisi Stores"], items: [], wallets: [], projects: ["Mum's house"], assets: ["Keke 003"], history: ["Owner: pay Mama Bisi", "Guardian: How much should I pay Mama Bisi Stores?"] });
    const body = JSON.parse(seen[0].init.body);
    expect(body.messages[0].content).toMatch(/Pidgin/);
    expect(body.messages[1].content).toMatch(/Projects: Mum's house\nHire assets: Keke 003\n\nConversation so far:\nOwner: pay Mama Bisi\nGuardian: How much should I pay Mama Bisi Stores\?\n\nLatest message: 15k/);
  });
});

describe("model readings become plain sentences for all three modes", () => {
  const base = { payee: null, amount: null, invoice: null, item: null, qty: null, unit_price: null, total_price: null, unit: null, restock_at: null, supplier: null, period: null,
    mode: null, operator: null, payees: [], per_payment: null, period_cap: null, name: null, address: null, wallet_name: null } as unknown as Intent;
  const C = "0x" + "c".repeat(40), V = "0x" + "d".repeat(40);
  it("diaspora", () => {
    const i = { ...base, intent: "project", name: "Mum's house", contractor: C, verifier: V, stages: ["2,400,000", "3000000"] } as Intent;
    expect(toSentence(i, `build mum's house, contractor ${C} verifier ${V}`)).toBe(`create project Mum's house: contractor ${C}, verifier ${V}, stages 2400000, 3000000`);
    expect(toSentence(i, "build mum's house")).toBeNull(); // addresses not said by the owner
    expect(toSentence({ ...base, intent: "hold", project: "Mum's house" } as Intent, "stop money for the house")).toBe("hold Mum's house");
    expect(toSentence({ ...base, intent: "project_status", project: "Mum's house" } as Intent, "how the house dey")).toBe("how far Mum's house");
    expect(toSentence({ ...base, intent: "fund", usdt: "50" } as Intent, "change 50 dollar")).toBe("convert 50 dollars to naira");
  });
  it("hire and money questions", () => {
    expect(toSentence({ ...base, intent: "paylink", label: "Keke 003", amount: "9500", every: "day" } as Intent, "x")).toBe("create daily pay link for Keke 003, 9500");
    expect(toSentence({ ...base, intent: "owing" } as Intent, "who never remit")).toBe("who owes");
    expect(toSentence({ ...base, intent: "agreement_status", asset: "Keke 003" } as Intent, "segun don pay reach how far")).toBe("how far Keke 003");
    expect(toSentence({ ...base, intent: "surplus" } as Intent, "how much I fit comot")).toBe("how much can I withdraw");
  });
});
