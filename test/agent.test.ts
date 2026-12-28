import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { getAgentByName } from "agents";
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
