# Personal Agent on Cloudflare

A small personal assistant you can chat with. It remembers facts about you and can
send you reminders. It runs entirely on Cloudflare: one Worker plus one Durable Object.

**Strategy:** start from Cloudflare's official `agents-starter` template. It already
includes the chat UI, WebSocket streaming, message persistence, and a scheduling tool.
Your two hours go into the LLM swap, memory, and deploying. You don't build plumbing.

---

## 1. Components

| Requirement | Choice | Lives in |
|---|---|---|
| **LLM** | Llama 3.3 70B (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) on Workers AI, called through `workers-ai-provider` and the AI SDK `streamText`. No API keys needed. | `src/server.ts` |
| **Coordination** | An `AIChatAgent` Durable Object (one stateful instance per user) that runs the tool loop, plus `this.schedule()` for reminders. Stretch goal: an `AgentWorkflow` for background jobs. | `src/server.ts` |
| **Input** | The starter's React chat UI (`useAgentChat` over WebSocket), served as Worker static assets. Stretch goal: voice through the browser's Web Speech API. | `src/app.tsx` |
| **Memory** | (a) Chat history, saved automatically to the Durable Object's SQLite. (b) Long-term facts kept in agent state (`setState`), which syncs to a "Memory" panel in the UI. | `src/server.ts`, `src/app.tsx` |

> On Pages: the starter serves the UI from the same Worker using static assets, which
> is what Cloudflare now recommends for new full-stack apps. If you need Pages
> specifically, you can split the frontend out later. That isn't needed for a working bot.

## 2. Architecture

```
 Browser (React chat UI, useAgentChat / useAgent)
    │  WebSocket (streaming tokens + state sync)
    ▼
 Worker  ── routeAgentRequest() ──►  Durable Object "Chat" (AIChatAgent), instance "me"
                                       ├─ SQLite: full message history (automatic)
                                       ├─ state: { facts: string[] } ──sync──► UI memory panel
                                       ├─ schedule(): reminders → posts back into the chat
                                       └─ Workers AI: Llama 3.3 70B
                                            tools: remember, forget, scheduleReminder
```

Each turn: the user's message arrives over the WebSocket, and `onChatMessage()` builds a system
prompt that includes the remembered facts. It sends the last ~20 messages to Llama 3.3, which may
call `remember`, `forget`, or `scheduleReminder`. The reply streams back to the UI.

---

## 3. Timeline (about 2 hours)

### Phase 0: Scaffold and run (0:00–0:15)
```bash
npx create-cloudflare@latest cf_ai_personal_agent --template cloudflare/agents-starter
cd cf_ai_personal_agent
npx wrangler login          # dev uses a *remote* Workers AI binding, so you must log in
npm run dev
```
- [ ] Open the local URL and send "hello". The reply should stream back.
- [ ] Skim `src/server.ts`, `src/app.tsx`, and `wrangler.jsonc` (look for the `ai` binding and the Durable Object binding).

**Checkpoint:** stock chat works locally.

### Phase 1: LLM and persona (0:15–0:35)
- [ ] Set the model to `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (find the `workersai("…")` call in `server.ts`).
- [ ] Write the system prompt (see §5). Include today's date.
- [ ] Send only the last ~20 messages to the model. Llama 3.3 on Workers AI has a **24k-token context window**.
- [ ] Remove starter demo tools you don't want (weather and similar). Keep the scheduling tool.

**Checkpoint:** answers come from Llama 3.3 and match your persona.

### Phase 2: Memory (0:35–1:10)
- [ ] Add `type Memory = { facts: string[] }` and `initialState = { facts: [] }` on the agent.
- [ ] Add two tools: `remember(fact)` and `forget(text)`, which update `this.setState(...)`. Keep at most 50 facts.
- [ ] Put the facts into the system prompt on every turn.
- [ ] UI: pin the agent instance with `useAgent({ agent: "chat", name: "me", onStateUpdate })` and render a small
      "Memory" sidebar that lists the facts, with a **Clear** button.

**Checkpoint:** say "my favorite language is Rust", open a **new tab**, and ask "what's my favorite
language?". It should answer correctly. Restart `npm run dev` and it should still remember.

### Phase 3: Coordination and reminders (1:10–1:30)
- [ ] Adapt the starter's scheduling tool into `scheduleReminder(text, when)` using `this.schedule(delaySeconds | Date | cron, "sendReminder", { text })`.
- [ ] `sendReminder` posts a message into the chat with `saveMessages`, so it shows up live, or the next time you open the app.
- [ ] Test it: "remind me in 1 minute to stretch."

**Checkpoint:** the reminder fires on its own, with no user message.
*If you're behind schedule, cut this phase. The starter's existing scheduling tool already counts as coordination.*

### Phase 4: Deploy (1:30–1:45)
```bash
npm run deploy
npx wrangler tail   # live logs while you test
```
- [ ] Repeat the Phase 2 and Phase 3 checks on the `*.workers.dev` URL.

### Phase 5: Docs (1:45–2:00)
- [ ] `README.md`: what it does, the architecture diagram, how to run locally and deploy, and the deployed URL.
- [ ] `PROMPTS.md`: the system prompt, plus any AI prompts you used while building (required if this is for Cloudflare's AI app assignment).

---

## 4. Server sketch

The starter is the source of truth for exact imports and the `onChatMessage` signature. Keep
whatever it wraps around `streamText`, and change only the model, system prompt, message slice, and tools.

```ts
// src/server.ts — sketch
import { AIChatAgent } from "@cloudflare/ai-chat";
import { createWorkersAI } from "workers-ai-provider";
import { streamText, convertToModelMessages, tool, stepCountIs } from "ai";
import { z } from "zod";

type Memory = { facts: string[] };
const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

export class Chat extends AIChatAgent<Env, Memory> {
  initialState: Memory = { facts: [] };

  async onChatMessage(onFinish) {
    const workersai = createWorkersAI({ binding: this.env.AI });

    const result = streamText({
      model: workersai(MODEL),
      system: systemPrompt(this.state.facts),
      messages: await convertToModelMessages(this.messages.slice(-20)),
      tools: {
        remember: tool({
          description: "Save a lasting fact or preference the user shared about themselves.",
          inputSchema: z.object({ fact: z.string() }),
          execute: async ({ fact }) => {
            // read this.state inside execute so two calls in one turn don't overwrite each other
            this.setState({ facts: [...this.state.facts, fact].slice(-50) });
            return `Saved: ${fact}`;
          },
        }),
        forget: tool({
          description: "Delete remembered facts that contain the given text.",
          inputSchema: z.object({ text: z.string() }),
          execute: async ({ text }) => {
            const t = text.toLowerCase();
            this.setState({ facts: this.state.facts.filter((f) => !f.toLowerCase().includes(t)) });
            return `Forgot facts matching "${text}"`;
          },
        }),
        // scheduleReminder: adapt the starter's schedule tool → this.schedule(when, "sendReminder", { text })
      },
      stopWhen: stepCountIs(5),
      onFinish,
    });

    return result.toUIMessageStreamResponse();
  }
}
```

## 5. System prompt (v1)

```
You are a concise, friendly personal assistant. Today is {date}.

What you know about the user:
{facts as "- fact" lines, or "(nothing yet)"}

Rules:
- When the user shares a lasting fact or preference about themselves, call `remember`.
- When they ask you to forget something, call `forget`.
- When they ask to be reminded later, call `scheduleReminder`.
- For normal conversation, just answer. Don't call tools.
- Keep answers short unless asked for detail.
```

---

## 6. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Llama 3.3 tool calling is flaky: it skips tools, passes bad arguments, or prints the tool-call JSON as text | Keep it to 3 tools with clear descriptions and set `stopWhen: stepCountIs(5)`. **Fallback:** parse a `/remember …` command on the server before the LLM runs, or switch to a stronger tool-calling model on Workers AI. |
| 24k context limit | Send only the last ~20 messages and keep at most 50 facts. Full history stays in SQLite either way. |
| `npm run dev` needs a Cloudflare login, because AI runs remotely | Run `wrangler login` in Phase 0. Light personal use should fit the Workers AI free daily allowance (check current pricing). |
| The deployed URL is public, so anyone with it can chat with your agent and read its memory | Don't store secrets in memory. Put **Cloudflare Access** (Zero Trust, free tier) in front of the `workers.dev` route. That takes about 10 minutes and is the first stretch item. |
| SDK API drift (packages and signatures change often) | Copy signatures from the scaffolded `src/server.ts` and from developers.cloudflare.com/agents, not from old blog posts. |

## 7. Stretch goals (after the first 2 hours, in priority order)

1. **Lock it down** with Cloudflare Access (about 10 min).
2. **Voice input** (about 15 min): add a mic button that uses the browser `SpeechRecognition` API and fills the input box. No backend changes.
   If you need it to work in every browser, record audio and send it to a Worker route that calls Whisper on Workers AI.
3. **Memory consolidation Workflow** (about 45 min): an `AgentWorkflow` (from `agents/workflows`) that runs nightly
   or every N messages. Steps: read the transcript, have the LLM extract and deduplicate facts, then write them back to the
   agent's state. Each step retries on its own. Use this if you want a real Cloudflare Workflow in the project.
4. **Semantic memory**: once you have more than ~100 facts, embed them with a Workers AI embedding model, store them in
   Vectorize, and retrieve the top-k for each turn instead of putting all of them in the prompt.
5. **Daily briefing**: `this.schedule("0 8 * * *", "morningBrief")` posts a summary of your reminders and notes every morning.
6. **Realtime voice** (Cloudflare Realtime): only if a two-way voice conversation is the point. It's a multi-hour job.

## 8. Definition of done (v1)

- [ ] Deployed on `*.workers.dev`, and chat streams replies from Llama 3.3.
- [ ] Facts persist across tabs, reloads, and redeploys, and the Memory panel shows them.
- [ ] A scheduled reminder fires without user input.
- [ ] README covers how to run and deploy. PROMPTS.md is included if needed.
