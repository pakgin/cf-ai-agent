# Personal Agent on Cloudflare

A small personal assistant you chat with in the browser. It remembers facts about
you and can remind you about things later. It runs on Cloudflare as one Worker and
one Durable Object.

Built from [`cloudflare/agents-starter`](https://github.com/cloudflare/agents-starter)
(MIT). See [ROADMAP.md](ROADMAP.md) for the original plan.

## How it covers the four parts

| Part                    | What this project uses                                                                                                                                | Code                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| LLM                     | Llama 3.3 70B (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) on Workers AI. No API keys.                                                                | `src/model.ts`, `src/prompt.ts`     |
| Workflow / coordination | A Durable Object (`ChatAgent`, an `AIChatAgent`) runs each turn in two steps. `this.schedule()` fires reminders later, even when no one is connected. | `src/server.ts`, `src/reminders.ts` |
| User input              | A React chat UI served from the same Worker as static assets, talking to the agent over a WebSocket.                                                  | `src/app.tsx`                       |
| Memory / state          | Chat history is saved to the Durable Object's SQLite automatically. Long-term facts live in agent state and sync live to the Memory sidebar.          | `src/memory.ts`, `src/server.ts`    |

```
 Browser (React chat UI)
    │  WebSocket: streamed replies + state sync
    ▼
 Worker ── routeAgentRequest() ──► Durable Object "ChatAgent", instance "me"
                                     ├─ SQLite: chat history (last 100 messages)
                                     ├─ state: { facts } ──► Memory sidebar
                                     ├─ schedule(): reminders → posted into the chat
                                     └─ Workers AI: Llama 3.3 70B
                                          step 1: remember | forget | scheduleReminder | reply
                                          step 2: write the answer, no tools
```

Every turn, the agent builds a system prompt with the remembered facts and your local
time, and uses the last 20 messages (Llama 3.3 has a 24k-token context window). Each turn
then makes two model calls:

1. **Act.** Llama sees only your latest message, with earlier turns as a transcript marked
   "already handled", and must call exactly one tool. `reply` means no action.
2. **Answer.** Llama sees the whole conversation and what step 1 did, with no tools offered,
   and writes the reply.

The tools:

- `remember(fact)` saves a fact. Duplicates and blanks are ignored, and only the newest 50 are kept.
- `forget(text)` deletes the facts that contain the text.
- `scheduleReminder(text, inSeconds | at | cron)` schedules a reminder. When it fires, the
  reminder is added to the chat history and shown in any open tab, without starting a model turn.

The UI always connects to the same agent instance (`me`), so every tab and device shares one
history and one memory.

## Run it locally

You need Node.js 22 or later and a Cloudflare account. The free plan is enough.

```bash
npm install
npx wrangler login   # Workers AI has no local simulator, so dev calls it remotely
npm run dev
```

Your account needs a `workers.dev` subdomain (Workers & Pages → Account details), even for
local dev. A newly registered one can take a minute or two before its certificate works, and
until then every model call fails.

Open the URL Vite prints, then try:

1. "Remember that my favorite language is Rust." The fact should appear in the Memory sidebar.
2. Open a new tab and ask "What's my favorite language?"
3. "Remind me in 1 minute to stretch." The reminder should appear in the chat a minute later.

## Test

```bash
npm test        # Vitest inside the Workers runtime, fully offline
npm run check   # formatting, lint, and type-check
```

The tests run against the real Durable Object in a local `workerd`. They cover memory rules,
memory surviving a restart, reminder parsing, scheduling, reminder delivery, and what each
step of a turn sends to the model. A fake AI binding stands in for Llama, so the tests never
call the LLM and need no Cloudflare login.

## Deploy

```bash
npm run deploy
npx wrangler tail   # live logs
```

The app is served at `https://cf-ai-personal-agent.<your-subdomain>.workers.dev`.

> **The deployed URL is public.** Anyone who has it can chat with your agent and read its
> memory. Put [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)
> in front of it before you tell it anything private.

## Changes from the starter

- Switched the model to Llama 3.3. Llama is text-only, so image upload was removed.
- Removed the demo tools (weather, calculator, timezone) and the MCP panel, so the model has only three tools to choose from.
- Fixed two scheduling bugs in the starter:
  - Its schedule prompt produced dates like `"tomorrow at 14:00"`, which `schedule()` treats as a cron
    string. Reminders now take `inSeconds`, an ISO 8601 `at` with a UTC offset, or `cron`, and
    anything else is rejected with an error the model can recover from.
  - It scheduled with `idempotent: true`, which dedupes on callback plus payload, so a second
    reminder with the same text was silently dropped.
- Added an error banner. Without it, a failed model call (quota used up, model retired) showed nothing.

### Found in live testing

- **Streamed tool arguments arrive doubled.** Llama 3.3's stream on Workers AI repeats every
  tool-call delta in two fields, and `workers-ai-provider` 3.x appends both, so `remember` got
  `MyMy favorite favorite language ...`. `src/model.ts` now calls the model without streaming,
  using the AI SDK's `simulateStreamingMiddleware`, so replies appear all at once instead of
  token by token. `test/model.test.ts` replays the recorded stream to guard against regressions.
  You can drop the middleware once a provider release fixes it. 4.x needs AI SDK 7, which the
  Agents SDK used here doesn't support yet.
- **Numbers sent as strings.** Llama sent `"inSeconds": "60"`, and `"at": "null"` for unused
  fields, so the reminder schema converts both.
- **Old requests run again.** After "Remember that my favorite language is Rust", Llama called
  `remember` again for "What date is it today", and three turns later it saved "The user is
  asking about the United States president" as a fact. Replaying that chat showed the cause:
  with tools on, Llama acts on any earlier user message it can see, and it can't tell which
  message is current. The server had already removed the old tool calls, so this wasn't it
  copying them. With tools on, its plain replies also talked about "functions" or refused,
  for example jokes. That is why each turn now has two steps (see the diagram near the top).
  Before, 3 of 3 runs re-ran the old request. Now 16 of 16 live turns are right: questions,
  jokes and follow-ups take no action, and remember, remind and forget each run once.
- **`tools: []` is rejected.** Workers AI returns a 400 for an empty tool list, which the AI SDK
  sends when a step turns all tools off. `src/model.ts` leaves the field out instead.

## Known limits

- Each turn makes two model calls, so it costs about twice the Workers AI usage and takes a
  little longer than one call.
- The action step picks one action per message. "I live in Lisbon, remind me at 9 to call
  mom" may save the fact and skip the reminder.
- If a tool fails, for example a reminder time in the past, the reply says so, but there's no
  automatic retry.
- Replies appear all at once, not token by token (see above).
- The Memory sidebar is hidden on narrow screens.
- There are no user accounts. It's one shared agent for one person.
