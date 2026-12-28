import { createWorkersAI } from "workers-ai-provider";
import { routeAgentRequest } from "agents";
import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import {
  convertToModelMessages,
  pruneMessages,
  stepCountIs,
  streamText,
  tool
} from "ai";
import { z } from "zod";
import { addFact, forgetFacts, type Memory } from "./memory";
import { systemPrompt } from "./prompt";
import { reminderSchema, reminderTime } from "./reminders";

const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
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

  async onChatMessage(_onFinish: unknown, options?: OnChatMessageOptions) {
    const workersai = createWorkersAI({ binding: this.env.AI });
    const timeZone = options?.body?.timeZone;

    const result = streamText({
      model: workersai(MODEL, { sessionAffinity: this.sessionAffinity }),
      system: systemPrompt({
        facts: this.state.facts,
        now: new Date(),
        timeZone: typeof timeZone === "string" ? timeZone : undefined
      }),
      messages: pruneMessages({
        messages: await convertToModelMessages(
          this.messages.slice(-RECENT_MESSAGES)
        ),
        toolCalls: "before-last-2-messages"
      }),
      tools: {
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
          // Errors (e.g. a time in the past) go back to the model so it can retry.
          execute: async (input) => {
            await this.scheduleReminder(input);
            return `Reminder set: ${input.text}`;
          }
        })
      },
      stopWhen: stepCountIs(5),
      abortSignal: options?.abortSignal
    });

    return result.toUIMessageStreamResponse();
  }
}

export default {
  async fetch(request: Request, env: Env) {
    return (
      (await routeAgentRequest(request, env)) ||
      new Response("Not found", { status: 404 })
    );
  }
} satisfies ExportedHandler<Env>;
