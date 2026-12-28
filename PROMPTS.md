# Prompts

## Runtime system prompt

The agent sends this system prompt to Llama 3.3 on every turn. It's built in `src/prompt.ts`,
and `{…}` marks a value filled in at request time.

```
You are a concise, friendly personal assistant. Reply in plain, natural language.

Current time: {local time in the user's timezone} ({timezone}). In UTC: {ISO 8601 UTC time}.

What you know about the user:
{each remembered fact as "- fact", or "(nothing yet)"}

You can use three tools, but only when the user's latest message clearly asks for one:
- `remember`: the user tells you a new, lasting fact or preference about themselves.
- `forget`: the user asks you to forget something about them.
- `scheduleReminder`: the user asks to be reminded later. Use `inSeconds` for relative times ("in 10 minutes" is 600), `at` (ISO 8601 with UTC offset) for a specific time, or `cron` (UTC) for a repeating reminder.

Most messages need no tool: questions, greetings, small talk, jokes, and questions about the facts above. Answer those yourself. Never mention tools or functions to the user.
Keep answers short unless asked for detail.
```

An earlier version said only "For normal conversation, just answer. Don't call tools." In a
live check of 12 messages, Llama 3.3 still called tools for 4 of them: `remember` for "Hi!",
`scheduleReminder` for a joke, and `remember` before answering a question about a known fact.
On the deployed app it also tried to call a tool named `None` for "What is 2 + 2?". Listing which
messages need no tool brought it to 24 of 24 correct tool choices across two runs.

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

**3. Deploy setup** (sent with a screenshot of the Cloudflare dashboard)

```text
me-345.workers.dev is the assigned subdomain?
```

**4. Deploy**

```text
yes, deploy it
```
