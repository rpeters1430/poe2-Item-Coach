/**
 * ai-providers.js — Sends one question to Gemini, OpenAI or Claude and returns
 * JSON that follows the question's schema. Knows nothing about the game.
 */
"use strict";

const https = require("node:https");

const DEFAULT_MODELS = {
  gemini: "gemini-3.8-flash",
  openai: "gpt-6.1-terra",
  claude: "claude-haiku-5-5",
};

// Former defaults that are retired, being retired, or replaced by a better one.
const REPLACED_MODELS = {
  "gemini-2.5-flash": "gemini-3.8-flash",
  "gpt-5.4-nano": "gpt-6-luna",
  "claude-haiku-4-5-20251001": "claude-haiku-5-5",
};

const currentModel = (provider, model) => REPLACED_MODELS[model] || model || DEFAULT_MODELS[provider];

const TIMEOUT_MS = 120000;
// Thinking counts towards this limit, so it is far above the size of an answer.
const MAX_OUTPUT_TOKENS = 16000;

function postJson(url, { headers, body, signal }) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, signal }, res => {
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { raw += chunk; });
      res.on("error", reject);
      res.on("end", () => {
        let parsed = null;
        try { parsed = JSON.parse(raw); } catch (_err) { /* reported below */ }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`${parsed?.error?.message || parsed?.message || "The AI provider returned an error."} (HTTP ${res.statusCode})`));
        } else if (!parsed) reject(new Error("The AI provider returned an unreadable response."));
        else resolve(parsed);
      });
    });
    req.on("error", reject);
    req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error("AI request timed out.")));
    req.end(JSON.stringify(body));
  });
}

const PROVIDERS = {
  gemini: {
    request: (model, apiKey, { system, user, schema }) => ({
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      headers: { "x-goog-api-key": apiKey },
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema, maxOutputTokens: MAX_OUTPUT_TOKENS },
      },
    }),
    read: res => {
      const candidate = res.candidates?.[0];
      return {
        text: (candidate?.content?.parts || []).filter(part => !part.thought).map(part => part.text || "").join(""),
        stopped: candidate?.finishReason === "STOP" ? "" : candidate?.finishReason || res.promptFeedback?.blockReason || "no answer",
        tokens: res.usageMetadata?.totalTokenCount || null,
      };
    },
  },
  openai: {
    request: (model, apiKey, { system, user, schema }) => ({
      url: "https://api.openai.com/v1/responses",
      headers: { authorization: `Bearer ${apiKey}` },
      body: {
        model,
        instructions: system,
        input: user,
        max_output_tokens: MAX_OUTPUT_TOKENS,
        // Models before GPT-5 reject the reasoning setting.
        ...(/^gpt-[34]/.test(model) ? {} : { reasoning: { effort: "low" } }),
        text: { format: { type: "json_schema", name: "coach_answer", strict: true, schema } },
      },
    }),
    read: res => {
      const content = (res.output || []).flatMap(item => item.content || []);
      return {
        text: content.filter(part => part.type === "output_text").map(part => part.text).join(""),
        stopped: content.some(part => part.type === "refusal") ? "refusal"
          : res.status === "completed" ? "" : res.incomplete_details?.reason || res.status || "no answer",
        tokens: res.usage?.total_tokens || null,
      };
    },
  },
  claude: {
    request: (model, apiKey, { system, user, schema }) => ({
      url: "https://api.anthropic.com/v1/messages",
      headers: { "x-api-key": apiKey, "anthropic-version": "2026-10-21" },
      body: {
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system,
        messages: [{ role: "user", content: user }],
        output_config: { format: { type: "json_schema", schema } },
      },
    }),
    read: res => ({
      text: (res.content || []).filter(block => block.type === "text").map(block => block.text).join(""),
      stopped: res.stop_reason === "end_turn" ? "" : res.stop_reason || "no answer",
      tokens: res.usage ? res.usage.input_tokens + res.usage.output_tokens : null,
    }),
  },
};

/** Asks one question. Rejects unless the provider finished a complete answer. */
async function askProvider({ provider, model, apiKey }, question, { signal, post = postJson } = {}) {
  const api = PROVIDERS[provider];
  if (!api) throw new Error(`Unknown AI provider: ${provider}`);
  const name = currentModel(provider, model);
  const { url, headers, body } = api.request(name, apiKey, question);
  const startTime = Date.now();
  const { text, stopped, tokens } = api.read(await post(url, { headers, body, signal }));
  if (stopped) throw new Error(`The AI stopped before finishing its answer (${stopped}).`);
  let answer;
  try {
    answer = JSON.parse(text);
  } catch (_err) {
    throw new Error("The AI returned an answer the app could not read.");
  }
  return { answer, provider, model: name, tokens, durationSec: ((Date.now() - startTime) / 1000).toFixed(1) };
}

module.exports = { DEFAULT_MODELS, PROVIDERS, currentModel, askProvider };
