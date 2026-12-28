type PromptInput = {
  facts: string[];
  now: Date;
  /** IANA timezone from the browser, e.g. "Europe/Lisbon". Untrusted, so any value is accepted. */
  timeZone?: unknown;
};

export function systemPrompt({ facts, now, timeZone }: PromptInput): string {
  const zone = validTimeZone(timeZone);
  const localTime = now.toLocaleString("en-US", {
    timeZone: zone,
    dateStyle: "full",
    timeStyle: "short"
  });
  const known = facts.length
    ? facts.map((fact) => `- ${fact}`).join("\n")
    : "(nothing yet)";

  return `You are a concise, friendly personal assistant. Reply in plain, natural language.

Current time: ${localTime} (${zone}). In UTC: ${now.toISOString()}.

What you know about the user:
${known}

You can use three tools, but only when the user's latest message clearly asks for one:
- \`remember\`: the user tells you a new, lasting fact or preference about themselves.
- \`forget\`: the user asks you to forget something about them.
- \`scheduleReminder\`: the user asks to be reminded later. Use \`inSeconds\` for relative times ("in 10 minutes" is 600), \`at\` (ISO 8601 with UTC offset) for a specific time, or \`cron\` (UTC) for a repeating reminder.

Most messages need no tool: questions, greetings, small talk, jokes, and questions about the facts above. Answer those yourself. Never mention tools or functions to the user.
Keep answers short unless asked for detail.`;
}

function validTimeZone(timeZone: unknown): string {
  if (typeof timeZone !== "string" || !timeZone) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return timeZone;
  } catch {
    return "UTC";
  }
}
