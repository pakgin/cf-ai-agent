import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { getAgentByName } from "agents";
import type { UIMessage } from "ai";
import { describe, expect, it, vi } from "vitest";
import type { ChatAgent } from "../src/server";

// waitUntilStable is protected on AIChatAgent; this type lets a test stub it.
type Busy = { waitUntilStable: () => Promise<boolean> };

// Each test uses its own agent instance name, so tests don't share storage.
function agentNamed(name: string) {
  return getAgentByName(env.ChatAgent, name);
}

describe("ChatAgent memory", () => {
  it("starts with no facts", async () => {
    const stub = await agentNamed("empty");

    const facts = await runInDurableObject(
      stub,
      (agent: ChatAgent) => agent.state.facts
    );

    expect(facts).toEqual([]);
  });

  it("keeps remembered facts after the agent restarts", async () => {
    const stub = await agentNamed("restart");
    await runInDurableObject(stub, (agent: ChatAgent) =>
      agent.remember("likes Rust")
    );

    await evictDurableObject(stub);
    const facts = await runInDurableObject(
      stub,
      (agent: ChatAgent) => agent.state.facts
    );

    expect(facts).toEqual(["likes Rust"]);
  });

  it("forgets matching facts and reports how many it removed", async () => {
    const stub = await agentNamed("forget");

    const { removed, facts } = await runInDurableObject(
      stub,
      (agent: ChatAgent) => {
        agent.remember("likes Rust");
        agent.remember("lives in Lisbon");
        return { removed: agent.forget("rust"), facts: agent.state.facts };
      }
    );

    expect(removed).toBe(1);
    expect(facts).toEqual(["lives in Lisbon"]);
  });
});

describe("ChatAgent reminders", () => {
  it("schedules sendReminder with the reminder text", async () => {
    const stub = await agentNamed("schedule");

    const schedules = await runInDurableObject(
      stub,
      async (agent: ChatAgent) => {
        await agent.scheduleReminder({ text: "stretch", inSeconds: 60 });
        return agent.getSchedules();
      }
    );

    expect(schedules).toEqual([
      expect.objectContaining({ callback: "sendReminder", payload: "stretch" })
    ]);
  });

  it("keeps two reminders with the same text", async () => {
    // The starter scheduled with { idempotent: true }, which dedupes on callback + payload
    // and would silently drop the second "drink water" reminder.
    const stub = await agentNamed("same-text");

    const schedules = await runInDurableObject(
      stub,
      async (agent: ChatAgent) => {
        await agent.scheduleReminder({ text: "drink water", inSeconds: 600 });
        await agent.scheduleReminder({ text: "drink water", inSeconds: 3600 });
        return agent.getSchedules();
      }
    );

    expect(schedules).toHaveLength(2);
  });

  it("retries a minute later if a reply is still streaming", async () => {
    const stub = await agentNamed("busy");

    const { messages, schedules } = await runInDurableObject(
      stub,
      async (agent: ChatAgent) => {
        // Simulate a reply that is still streaming past the wait timeout.
        vi.spyOn(agent as unknown as Busy, "waitUntilStable").mockResolvedValue(
          false
        );
        await agent.sendReminder("stretch");
        return { messages: agent.messages, schedules: agent.getSchedules() };
      }
    );

    expect(messages).toEqual([]);
    expect(schedules).toEqual([
      expect.objectContaining({
        callback: "sendReminder",
        payload: "stretch",
        delayInSeconds: 60
      })
    ]);
  });

  it("posts the reminder into chat history without starting an LLM turn", async () => {
    const stub = await agentNamed("deliver");

    const { messages, modelCalls } = await runInDurableObject(
      stub,
      async (agent: ChatAgent) => {
        const onChatMessage = vi.spyOn(agent, "onChatMessage");
        await agent.sendReminder("stretch");
        return {
          messages: agent.messages,
          modelCalls: onChatMessage.mock.calls.length
        };
      }
    );

    // Tests have no Workers AI, so a model turn would fail quietly. Check it never started.
    expect(modelCalls).toBe(0);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      role: "assistant",
      parts: [{ type: "text", text: "⏰ Reminder: stretch" }]
    });
  });
});

type LlamaRequest = {
  messages: { role: string; content: unknown }[];
  tools?: { function: { name: string } }[];
  tool_choice?: unknown;
};

// Stands in for Llama 3.3 on the AI binding. The first call (the action step)
// calls `action`, the second (the reply step) answers with `reply`.
function fakeLlama(
  action: { name: string; arguments: Record<string, unknown> },
  reply: string
) {
  const requests: LlamaRequest[] = [];
  const run = async (_model: string, inputs: LlamaRequest) => {
    requests.push(structuredClone(inputs));
    const message =
      requests.length === 1
        ? {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call-1",
                type: "function",
                function: {
                  name: action.name,
                  arguments: JSON.stringify(action.arguments)
                }
              }
            ]
          }
        : { role: "assistant", content: reply };
    return { choices: [{ index: 0, message }] };
  };
  return { ai: { run } as unknown as Ai, requests };
}

async function takeTurn(name: string, history: UIMessage[], ai: Ai) {
  const stub = await agentNamed(name);
  return runInDurableObject(stub, async (agent: ChatAgent) => {
    const withFakeAI = agent as unknown as { env: Env };
    withFakeAI.env = { ...withFakeAI.env, AI: ai };
    await agent.persistMessages(history);
    const response = await agent.onChatMessage(() => {}, undefined);
    await response.text();
    return agent.state.facts;
  });
}

const userTexts = (request: LlamaRequest) =>
  request.messages
    .filter((message) => message.role === "user")
    .map((message) => message.content);

const text = (id: string, role: "user" | "assistant", value: string) =>
  ({ id, role, parts: [{ type: "text", text: value }] }) as UIMessage;

// The conversation from a bug report: Llama re-ran the old `remember` request
// when asked for the date.
const afterRemembering: UIMessage[] = [
  text("u1", "user", "Remember that my favorite language is Rust"),
  {
    id: "a1",
    role: "assistant",
    parts: [
      {
        type: "tool-remember",
        toolCallId: "c1",
        state: "output-available",
        input: { fact: "My favorite language is Rust" },
        output: "Remembered: My favorite language is Rust"
      },
      {
        type: "text",
        text: "I have remembered that your favorite language is Rust."
      }
    ]
  } as UIMessage,
  text("u2", "user", "What date is it today")
];

describe("ChatAgent turns", () => {
  it("chooses an action from the latest message alone", async () => {
    const llama = fakeLlama({ name: "reply", arguments: {} }, "It's Sunday.");

    await takeTurn("action-step", afterRemembering, llama.ai);
    const [actionStep] = llama.requests;

    expect(actionStep.tool_choice).toBe("required");
    expect(userTexts(actionStep)).toEqual(["What date is it today"]);
  });

  it("writes the reply with no tools, from the whole conversation", async () => {
    const llama = fakeLlama({ name: "reply", arguments: {} }, "It's Sunday.");

    await takeTurn("reply-step", afterRemembering, llama.ai);
    const [, replyStep] = llama.requests;

    expect(replyStep.tools).toBeUndefined();
    expect(replyStep.tool_choice).toBeUndefined();
    expect(userTexts(replyStep)).toEqual([
      "Remember that my favorite language is Rust",
      "What date is it today"
    ]);
  });

  it("runs the chosen action and tells the reply step about it", async () => {
    const llama = fakeLlama(
      { name: "remember", arguments: { fact: "lives in Lisbon" } },
      "Got it."
    );

    const facts = await takeTurn(
      "act-then-reply",
      [text("u1", "user", "I live in Lisbon")],
      llama.ai
    );
    const [, replyStep] = llama.requests;

    expect(facts).toEqual(["lives in Lisbon"]);
    expect(replyStep.messages[0].content).toContain(
      "Remembered: lives in Lisbon"
    );
    // Listing it as already known made Llama reply "I already knew that".
    expect(replyStep.messages[0].content).not.toContain("- lives in Lisbon");
  });

  it("tells the reply step when the action fails", async () => {
    const llama = fakeLlama(
      {
        name: "scheduleReminder",
        arguments: { text: "stretch", at: "2020-01-01T09:00:00Z" }
      },
      "That time has passed."
    );

    await takeTurn(
      "failed-action",
      [text("u1", "user", "Remind me on Jan 1 2020 to stretch")],
      llama.ai
    );
    const [, replyStep] = llama.requests;

    expect(replyStep.messages[0].content).toContain(
      "Tried `scheduleReminder` but it failed:"
    );
    expect(replyStep.messages[0].content).toContain("is in the past");
  });
});
