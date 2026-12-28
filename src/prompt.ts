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

  return `You are a concise, friendly personal assistant.

Current time: ${localTime} (${zone}). In UTC: ${now.toISOString()}.

What you know about the user:
${known}

Rules:
- When the user shares a lasting fact or preference about themselves, call \`remember\`.
- When they ask you to forget something, call \`forget\`.
- When they ask to be reminded later, call \`scheduleReminder\`. Use \`inSeconds\` for relative times ("in 10 minutes" is 600), \`at\` (ISO 8601 with UTC offset) for a specific time, or \`cron\` (UTC) for a repeating reminder.
- For normal conversation, just answer. Don't call tools.
- Keep answers short unless asked for detail.`;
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
