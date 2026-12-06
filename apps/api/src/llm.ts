// One place that talks to a language model, for the two jobs a model may do in tendr: reading an owner's loose
// wording (understand.ts) and reading an invoice photo (drafts.ts). In both, the model only fills in fields; fixed
// rules, the engine and the C1 contract decide (CLAUDE.md rule 10). Never in the money path.
//
// Provider, from the server's .env (never hardcoded to one vendor):
//   LLM_BASE_URL + LLM_API_KEY + LLM_MODEL  -> any OpenAI-compatible /chat/completions API
//                                             (for example Fortytwo: https://api.fortytwo.network/v1, docs/VERIFIED.md V18)
//   ANTHROPIC_API_KEY                      -> Anthropic Messages API
//   neither                                -> no model: Guardian uses its fixed rules only
import Anthropic from "@anthropic-ai/sdk";

export type LlmConfig =
  | { kind: "openai"; baseUrl: string; apiKey: string; model: string }
  | { kind: "anthropic"; apiKey: string; model: string };
export type Ask = { system: string; text: string; image?: { data: string; mediaType: string }; schema: object; name: string; maxTokens?: number };

export function llmConfig(env: Record<string, string | undefined> = process.env): LlmConfig | null {
  const { LLM_BASE_URL: url, LLM_API_KEY: key, LLM_MODEL: model } = env;
  if (url || key || model) {
    if (!url || !key || !model) { console.error("LLM_BASE_URL, LLM_API_KEY and LLM_MODEL must all be set; model features are off."); return null; }
    if (!/^https:\/\//.test(url)) { console.error("LLM_BASE_URL must be https; model features are off."); return null; }
    // Free tiers may keep requests for training (Fortytwo's docs say so for ":free" models). Owners' messages are user data.
    if (/:free$/i.test(model)) { console.error("LLM_MODEL is a free model that may train on requests; model features are off."); return null; }
    return { kind: "openai", baseUrl: url.replace(/\/+$/, ""), apiKey: key, model };
  }
  if (env.ANTHROPIC_API_KEY) return { kind: "anthropic", apiKey: env.ANTHROPIC_API_KEY, model: "claude-opus-5-5" };
  return null;
}

/** Ask the model to fill a JSON object matching `schema`. Throws on any failure; callers fall back to fixed rules. */
export async function askJson<T>(cfg: LlmConfig, q: Ask, fetchImpl: typeof fetch = fetch): Promise<T> {
  if (cfg.kind === "anthropic") {
    const client = new Anthropic({ apiKey: cfg.apiKey, timeout: 90_000, maxRetries: 1 });
    const content: any[] = q.image ? [{ type: "image", source: { type: "base64", media_type: q.image.mediaType, data: q.image.data } }, { type: "text", text: q.text }] : [{ type: "text", text: q.text }];
    const res: any = await client.messages.create({ model: cfg.model, max_tokens: q.maxTokens ?? 2000, system: q.system,
      output_config: { effort: "low", format: { type: "json_schema", schema: q.schema } }, messages: [{ role: "user", content }] } as any);
    if (res.stop_reason === "refusal") throw new Error("the model declined");
    const block = res.content.find((b: any) => b.type === "text");
    if (!block) throw new Error("no answer from the model");
    return JSON.parse(block.text) as T;
  }
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 90_000);
  try {
    const content: any = q.image ? [{ type: "text", text: q.text }, { type: "image_url", image_url: { url: `data:${q.image.mediaType};base64,${q.image.data}` } }] : q.text;
    const res = await fetchImpl(`${cfg.baseUrl}/chat/completions`, {
      method: "POST", signal: ctl.signal,
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: cfg.model, temperature: 0, max_tokens: q.maxTokens ?? 2000,
        messages: [{ role: "system", content: q.system }, { role: "user", content }],
        response_format: { type: "json_schema", json_schema: { name: q.name, strict: true, schema: q.schema } } }),
    });
    if (!res.ok) throw new Error(`model API answered ${res.status}`);
    const body: any = await res.json();
    const text = body?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) throw new Error("no answer from the model");
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as T;
  } finally { clearTimeout(timer); }
}

export const modelName = (cfg: LlmConfig | null) => (cfg ? cfg.model : null);
