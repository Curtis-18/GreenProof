import Anthropic from "@anthropic-ai/sdk";
import type { ActionType } from "../types.ts";
import { VISION_TIMEOUT_MS } from "./config.ts";

export interface PhotoCheck {
  score: number; // 0 to 1
  reason: string; // one sentence
}

const CLAIMS: Record<ActionType, string> = {
  "Tree planted": "a tree or seedling that has been planted in the ground",
  "Cycled to TechX": "a bicycle, or a person with or riding a bicycle",
  "Plastic collected":
    "plastic waste such as bottles or bags that has been picked up and gathered, for example in a sack, bag, bin or a pile ready for collection",
};

export const photoPrompt = (actionType: ActionType) =>
  `A member of a community green group submitted this photo as proof of the action "${actionType}". ` +
  `Does this photo show ${CLAIMS[actionType]}? ` +
  `Answer with a score from 0 to 1 and one sentence why. 1 means the photo clearly shows it, 0 means it does not. ` +
  `Score low if the photo looks like a picture of a screen or of a printed photo. ` +
  `Reply only with JSON: {"score": number, "reason": "one sentence"}.`;

const SCHEMA = {
  type: "object",
  properties: { score: { type: "number" }, reason: { type: "string" } },
  required: ["score", "reason"],
  additionalProperties: false,
};

// Reads {"score", "reason"} from a model reply, tolerating text around the JSON.
export const parsePhotoCheck = (reply: string): PhotoCheck => {
  const json = /\{[\s\S]*\}/.exec(reply)?.[0];
  if (!json) throw new Error(`no JSON in the model reply: ${reply.slice(0, 200)}`);
  const data = JSON.parse(json) as { score?: unknown; reason?: unknown };
  const score = Number(data.score);
  if (typeof data.score !== "number" && typeof data.score !== "string") throw new Error("the reply has no score");
  if (!Number.isFinite(score)) throw new Error(`the score is not a number: ${String(data.score)}`);
  const reason = typeof data.reason === "string" ? data.reason.trim().replace(/\s+/g, " ") : "";
  return { score: Math.min(1, Math.max(0, score)), reason: reason.slice(0, 500) || "The model gave no reason." };
};

type Ask = (args: { image: string; prompt: string; model: string; apiKey: string; signal: AbortSignal }) => Promise<string>;

// Models that accept server-side refusal fallbacks.
const FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);

const askClaude: Ask = async ({ image, prompt, model, apiKey, signal }) => {
  const client = new Anthropic({ apiKey });
  const fallback = FALLBACK_MODELS.has(model);
  const response = await client.beta.messages.create(
    {
      model,
      max_tokens: 4000,
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
            { type: "text", text: prompt },
          ],
        },
      ],
    },
    { signal },
  );
  if (response.stop_reason === "refusal") throw new Error("the model declined to check this photo");
  return response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
};

const askOpenAI: Ask = async ({ image, prompt, model, apiKey, signal }) => {
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    signal,
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: prompt },
            { type: "input_image", image_url: `data:image/jpeg;base64,${image}` },
          ],
        },
      ],
      text: { format: { type: "json_schema", name: "photo_check", schema: SCHEMA, strict: true } },
    }),
  });
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { output?: { content?: { type: string; text?: string }[] }[] };
  return (data.output ?? []).flatMap((o) => o.content ?? []).flatMap((c) => (c.type === "output_text" ? [c.text ?? ""] : [])).join("");
};

const askGemini: Ask = async ({ image, prompt, model, apiKey, signal }) => {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    signal,
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ inline_data: { mime_type: "image/jpeg", data: image } }, { text: prompt }] }],
      generationConfig: {
        // A yes/no photo check needs little reasoning; default thinking took ~10 s on gemini-3.5-flash.
        thinkingConfig: { thinkingLevel: "low" },
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: { score: { type: "NUMBER" }, reason: { type: "STRING" } },
          required: ["score", "reason"],
        },
      },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
};

// VISION_MODEL picks the provider: gemini-… for Google, gpt-… or o… for OpenAI, anything else for Claude.
export const visionProvider = (model: string): { name: string; ask: Ask } => {
  if (/^gemini/i.test(model)) return { name: "Gemini", ask: askGemini };
  if (/^(gpt|o\d)/i.test(model)) return { name: "OpenAI", ask: askOpenAI };
  return { name: "Claude", ask: askClaude };
};

// VISION_MODEL may list several models, comma-separated. They are tried in order until one answers.
export const visionModels = (setting = process.env.VISION_MODEL) => {
  const models = (setting ?? "").split(",").map((m) => m.trim()).filter(Boolean);
  return models.length > 0 ? models : ["claude-opus-5-5"];
};

const MIN_ATTEMPT_MS = 1_500; // no point starting a model with less time than this left

const brief = (error: unknown) =>
  (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).replace(/\s+/g, " ").slice(0, 200);

// Never throws. Without a key, or when every model fails within VISION_TIMEOUT_MS, the score is 0,
// which sends the action to a reviewer.
export const checkPhoto = async (jpeg: Buffer, actionType: ActionType): Promise<PhotoCheck> => {
  const apiKey = process.env.VISION_API_KEY;
  if (!apiKey) return { score: 0, reason: "No photo check is configured yet, so a reviewer will look at this photo." };

  const image = jpeg.toString("base64");
  const prompt = photoPrompt(actionType);
  const deadline = Date.now() + VISION_TIMEOUT_MS;
  for (const model of visionModels()) {
    const remaining = deadline - Date.now();
    if (remaining < MIN_ATTEMPT_MS) break;
    const { name, ask } = visionProvider(model);
    try {
      const reply = await ask({ image, prompt, model, apiKey, signal: AbortSignal.timeout(remaining) });
      return parsePhotoCheck(reply);
    } catch (error) {
      console.error(`Photo check with ${name} (${model}) failed: ${brief(error)}`);
    }
  }
  return { score: 0, reason: "The photo check could not run, so a reviewer will look at this photo." };
};
