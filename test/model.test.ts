import { streamText, tool } from "ai";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { chatModel } from "../src/model";

// Trimmed from real Llama 3.3 responses recorded on Workers AI (Dec 2026).
const ARG_DELTAS = [
  '{"fact": "',
  "My",
  " favorite",
  " language",
  " is",
  ' Rust"}'
];

// The stream repeats every tool-call delta: once in the native `tool_calls`
// field and once in the OpenAI-style `choices[0].delta.tool_calls`.
const STREAM_EVENTS = [
  {
    choices: [{ index: 0, delta: { role: "assistant", content: "" } }],
    tool_calls: [],
    response: ""
  },
  {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            {
              id: "call-1",
              type: "function",
              index: 0,
              function: { name: "remember" }
            }
          ]
        }
      }
    ],
    tool_calls: [{ name: "remember" }]
  },
  ...ARG_DELTAS.map((args) => ({
    choices: [
      {
        index: 0,
        delta: { tool_calls: [{ index: 0, function: { arguments: args } }] }
      }
    ],
    tool_calls: [{ arguments: args }]
  })),
  {
    choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
    tool_calls: []
  }
];

const GENERATE_RESPONSE = {
  choices: [
    {
      index: 0,
      message: {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-1",
            type: "function",
            function: {
              name: "remember",
              arguments: '{"fact": "My favorite language is Rust"}'
            }
          }
        ]
      },
      finish_reason: "tool_calls"
    }
  ],
  tool_calls: [
    { name: "remember", arguments: { fact: "My favorite language is Rust" } }
  ],
  response: null,
  usage: { prompt_tokens: 241, completion_tokens: 26, total_tokens: 267 }
};

function sse(events: unknown[]): ReadableStream {
  const body =
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") +
    "data: [DONE]\n\n";
  return new Response(body).body!;
}

// Behaves like the Workers AI binding for Llama 3.3: a stream when asked for one, JSON otherwise.
const fakeWorkersAI = {
  run: async (_model: string, inputs: { stream?: boolean }) =>
    inputs.stream ? sse(STREAM_EVENTS) : GENERATE_RESPONSE
} as unknown as Ai;

describe("chatModel", () => {
  it("passes tool-call arguments through intact", async () => {
    const result = streamText({
      model: chatModel(fakeWorkersAI),
      prompt: "Remember that my favorite language is Rust",
      tools: { remember: tool({ inputSchema: z.object({ fact: z.string() }) }) }
    });
    await result.consumeStream();

    const calls = await result.toolCalls;

    expect(calls.map((call) => call.input)).toEqual([
      { fact: "My favorite language is Rust" }
    ]);
  });

  it("leaves tools out of the request when none are active", async () => {
    // Workers AI rejects `tools: []` with a 400, and the AI SDK sends an empty
    // list when a step turns every tool off.
    let sent: Record<string, unknown> = {};
    const recordingAI = {
      run: async (_model: string, inputs: Record<string, unknown>) => {
        sent = inputs;
        return { choices: [{ index: 0, message: { content: "Hi!" } }] };
      }
    } as unknown as Ai;

    const result = streamText({
      model: chatModel(recordingAI),
      prompt: "Hello",
      tools: {
        remember: tool({ inputSchema: z.object({ fact: z.string() }) })
      },
      toolChoice: "required",
      activeTools: []
    });
    await result.consumeStream();

    // The binding sends JSON, so an undefined field is left out.
    expect(sent.tools).toBeUndefined();
    expect(sent.tool_choice).toBeUndefined();
  });
});
