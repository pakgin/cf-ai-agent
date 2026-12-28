import { routeAgentRequest } from "agents";
import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import {
  convertToModelMessages,
  pruneMessages,
  stepCountIs,
  streamText,
  tool,
  type StepResult,
  type ToolSet
} from "ai";
import { z } from "zod";
import { addFact, forgetFacts, type Memory } from "./memory";
import { chatModel } from "./model";
import { actionPrompt, replyPrompt, systemPrompt } from "./prompt";
import { reminderSchema, reminderTime } from "./reminders";

// Llama 3.3 on Workers AI has a 24k-token context window, so only recent turns
// go to the model. The full history stays in SQLite.
const RECENT_MESSAGES = 20;

export class ChatAgent extends AIChatAgent<Env, Memory> {
  initialState: Memory = { facts: [] };
  maxPersistedMessages = 100;
  chatRecovery = true;

  remember(fact: string) {
    this.setState({ facts: addFact(this.state.facts, fact) });
  }

  /** Returns how many facts were removed. */
  forget(text: string): number {
    const before = this.state.facts;
    const after = forgetFacts(before, text);
    this.setState({ facts: after });
    return before.length - after.length;
  }

  async scheduleReminder({ text, ...when }: z.infer<typeof reminderSchema>) {
    await this.schedule(reminderTime(when, new Date()), "sendReminder", text);
  }

  async sendReminder(text: string) {
    // Don't write into the conversation while a reply is still streaming.
    if (!(await this.waitUntilStable({ timeout: 30_000 }))) {
      await this.schedule(60, "sendReminder", text);
      return;
    }
    // persistMessages stores and broadcasts without starting an LLM turn.
    await this.persistMessages([
      ...this.messages,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        parts: [{ type: "text", text: `⏰ Reminder: ${text}` }]
      }
    ]);
  }

  // A turn has two steps, because Llama 3.3 is unreliable at deciding whether to
  // call a tool. Shown old requests as messages, it runs them again, and with
  // tools on, its replies talk about "functions" or refuse.
  // 1. The latest message alone, with earlier turns as text: Llama must call
  //    exactly one tool. `reply` is the "no action" choice.
  // 2. The whole conversation with no tools: Llama writes the answer.
  async onChatMessage(_onFinish: unknown, options?: OnChatMessageOptions) {
    const recent = this.messages.slice(-RECENT_MESSAGES);
    // Both steps see the facts from before this turn. The reply step learns what
    // changed from its action list. Listing a new fact as known made Llama
    // answer "I already knew that".
    const base = systemPrompt({
      facts: this.state.facts,
      now: new Date(),
      timeZone: options?.body?.timeZone
    });
    const conversation = pruneMessages({
      messages: await convertToModelMessages(recent),
      toolCalls: "all"
    });

    const result = streamText({
      model: chatModel(this.env.AI, this.sessionAffinity),
      system: actionPrompt(base, recent.slice(0, -1)),
      messages: await convertToModelMessages(recent.slice(-1)),
      tools: {
        reply: tool({
          description: "Take no action, just reply to the user.",
          inputSchema: z.object({}),
          execute: async () => "No action needed."
        }),
        remember: tool({
          description:
            "Save a lasting fact or preference the user shared about themselves.",
          inputSchema: z.object({ fact: z.string() }),
          execute: async ({ fact }) => {
            this.remember(fact);
            return `Remembered: ${fact}`;
          }
        }),
        forget: tool({
          description: "Delete remembered facts that contain the given text.",
          inputSchema: z.object({ text: z.string() }),
          execute: async ({ text }) =>
            `Forgot ${this.forget(text)} fact(s) matching "${text}"`
        }),
        scheduleReminder: tool({
          description: "Remind the user about something at a later time.",
          inputSchema: reminderSchema,
          // Errors (e.g. a time in the past) reach the reply step, which tells the user.
          execute: async (input) => {
            await this.scheduleReminder(input);
            return `Reminder set: ${input.text}`;
          }
        })
      },
      toolChoice: "required",
      prepareStep: ({ steps }) =>
        steps[0] && {
          system: replyPrompt(base, actionsTaken(steps[0])),
          messages: conversation,
          activeTools: []
        },
      stopWhen: stepCountIs(2),
      abortSignal: options?.abortSignal
    });

    return result.toUIMessageStreamResponse();
  }
}

/** What the action step did, as lines for the reply step's prompt. */
function actionsTaken<T extends ToolSet>(step: StepResult<T>): string[] {
  return step.content.flatMap((part) => {
    if (part.type === "tool-result" && part.toolName !== "reply") {
      return [String(part.output)];
    }
    if (part.type === "tool-error") {
      const reason =
        part.error instanceof Error ? part.error.message : String(part.error);
      return [`Tried \`${part.toolName}\` but it failed: ${reason}`];
    }
    return [];
  });
}

export default {
  async fetch(request: Request, env: Env) {
    return (
      (await routeAgentRequest(request, env)) ||
      new Response("Not found", { status: 404 })
    );
  }
} satisfies ExportedHandler<Env>;
