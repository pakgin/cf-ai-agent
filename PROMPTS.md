# Prompts

## Runtime system prompts

Each turn makes two calls to Llama 3.3, and each call has its own system prompt. Both are
built in `src/prompt.ts`, and `{…}` marks a value filled in at request time. They start with
the same base:

```
You are a concise, friendly personal assistant.

Current time: {local time in the user's timezone} ({timezone}). In UTC: {ISO 8601 UTC time}.

What you know about the user:
{each remembered fact as "- fact", or "(nothing yet)"}
```

**Step 1, act.** This call gets the base, then the following text, then only the user's latest
message. Llama must call exactly one tool.

```
Earlier in this conversation (already handled, don't act on it again):
{each earlier turn as "User: …" or "You: …", text only}

Choose the action for the user's latest message only:
- `remember`: it tells you a new, lasting fact or preference about the user.
- `forget`: it asks you to forget something about the user.
- `scheduleReminder`: it asks to be reminded later. Use `inSeconds` for relative times ("in 10 minutes" is 600), `at` (ISO 8601 with UTC offset) for a specific time, or `cron` (UTC) for a repeating reminder.
- `reply`: anything else. Questions, greetings, small talk, jokes, and questions about what you know need no action.
```

**Step 2, answer.** This call gets the base, then the following text, then the whole
conversation. No tools are offered.

```
For the user's latest message, you just did this. Tell them the outcome:
{each result from step 1, e.g. "- Remembered: …"; this part is left out when step 1 chose `reply`}

Reply to the user's latest message in plain, natural language. Keep answers short unless asked for detail.
```

How it got here:

1. A single prompt that said "For normal conversation, just answer. Don't call tools." In a
   check of 12 single messages, Llama 3.3 still called a tool for 4.
2. Listing which messages need no tool fixed single messages (24 of 24). In a real chat it
   didn't: after "Remember that my favorite language is Rust", Llama called `remember` again for
   "What date is it today". Replaying the chat showed that, with tools on, it acts on any earlier
   user message it can see, and its plain replies talked about "functions" or refused.
3. The two-step turn above. In a replay of 8 cases, 2 runs each against the real model, all
   16 turns were right.
4. The reply step originally saw the new fact already in the fact list and answered "I already
   knew that". It now gets the fact list from before the turn.

The tool descriptions in `src/server.ts` and the field descriptions in `src/reminders.ts` are
also part of what the model sees.

## Prompts used to build the project

This project was planned and built with Claude Code (Claude Opus 5.5). These are the prompts it
was given, verbatim.

**1. Plan**

```text
I want to build a simple personal agent/bot on Cloudflare. which should include the following components:
1) LLM (recommend using Llama 3.3 on Workers AI), or an external LLM of your choice
2) Workflow / coordination (recommend using Workflows, Workers or Durable Objects)
3) User input via chat or voice (recommend using Pages or Realtime)
4) Memory or state

spec out a roadmap plan for this, aim for quick dev (ideally within 2 hours, can be real simple/minimal)
```

The result is [ROADMAP.md](ROADMAP.md).

**2. Build**

```text
good. let's get started. /test-driven-development use this skill to make sure code/components are working as expected. /code-simplification make sure code are simplified enough for readibility and efficiency. go ahead start implementing as ROADMAP defined, lmk if there's any blockers that need my attention
```

**3. Deploy setup** (sent with a screenshot of the Cloudflare dashboard; the account's
`workers.dev` subdomain is replaced with `<subdomain>`)

```text
<subdomain>.workers.dev is the assigned subdomain?
```

**4. Deploy**

```text
yes, deploy it
```

**5. Bug report** (sent with a screenshot of a chat where `remember` ran for "What date is it today")

```text
the second message, why the agent called remember skill?
```
