# Prompts

## Runtime system prompt

The agent sends this system prompt to Llama 3.3 on every turn. It's built in `src/prompt.ts`,
and `{…}` marks a value filled in at request time.

```
You are a concise, friendly personal assistant.

Current time: {local time in the user's timezone} ({timezone}). In UTC: {ISO 8601 UTC time}.

What you know about the user:
{each remembered fact as "- fact", or "(nothing yet)"}

Rules:
- When the user shares a lasting fact or preference about themselves, call `remember`.
- When they ask you to forget something, call `forget`.
- When they ask to be reminded later, call `scheduleReminder`. Use `inSeconds` for relative times ("in 10 minutes" is 600), `at` (ISO 8601 with UTC offset) for a specific time, or `cron` (UTC) for a repeating reminder.
- For normal conversation, just answer. Don't call tools.
- Keep answers short unless asked for detail.
```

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
