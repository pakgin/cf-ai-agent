import {
  simulateStreamingMiddleware,
  wrapLanguageModel,
  type LanguageModelMiddleware
} from "ai";
import { createWorkersAI } from "workers-ai-provider";

export const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

// Workers AI rejects `tools: []` with a 400, but the AI SDK sends an empty list
// when a step turns every tool off.
const omitEmptyTools: LanguageModelMiddleware = {
  specificationVersion: "v3",
  transformParams: async ({ params }) =>
    params.tools?.length === 0
      ? { ...params, tools: undefined, toolChoice: undefined }
      : params
};

/**
 * Llama 3.3 on Workers AI, called without streaming.
 *
 * Its stream repeats every tool-call delta in two fields, and
 * workers-ai-provider 3.x appends both, so streamed tool arguments arrive
 * doubled ("MyMy favorite favorite ..."). The non-streaming response parses
 * correctly, so we request that and let the AI SDK replay it as a stream.
 * Replies then appear all at once instead of token by token.
 */
export function chatModel(ai: Ai, sessionAffinity?: string) {
  const workersai = createWorkersAI({ binding: ai });
  return wrapLanguageModel({
    model: workersai(MODEL, { sessionAffinity }),
    middleware: [omitEmptyTools, simulateStreamingMiddleware()]
  });
}
