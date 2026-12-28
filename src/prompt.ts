import type { UIMessage } from "ai";

type PromptInput = {
  facts: string[];
  now: Date;
  /** IANA timezone from the browser, e.g. "Europe/Lisbon". Untrusted, so any value is accepted. */
  timeZone?: unknown;
};

/** What both steps of a turn know: who the assistant is, the time, and the user's facts. */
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
${known}`;
}

/**
 * Step 1 of a turn: choose one action for the latest message. Earlier turns are
 * given as text, because Llama 3.3 re-runs old requests it sees as messages.
 */
export function actionPrompt(base: string, earlier: UIMessage[]): string {
  const lines = earlier.flatMap((message) => {
    const text = message.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join(" ")
      .trim();
    return text ? [`${message.role === "user" ? "User" : "You"}: ${text}`] : [];
  });
  const transcript = lines.length
    ? `\n\nEarlier in this conversation (already handled, don't act on it again):\n${lines.join("\n")}`
    : "";

  return `${base}${transcript}

Choose the action for the user's latest message only:
- \`remember\`: it tells you a new, lasting fact or preference about the user.
- \`forget\`: it asks you to forget something about the user.
- \`scheduleReminder\`: it asks to be reminded later. Use \`inSeconds\` for relative times ("in 10 minutes" is 600), \`at\` (ISO 8601 with UTC offset) for a specific time, or \`cron\` (UTC) for a repeating reminder.
- \`reply\`: anything else. Questions, greetings, small talk, jokes, and questions about what you know need no action.`;
}

/** Step 2 of a turn: answer the user, with no tools offered. */
export function replyPrompt(base: string, done: string[]): string {
  const actions = done.length
    ? `\n\nFor the user's latest message, you just did this. Tell them the outcome:\n${done.map((item) => `- ${item}`).join("\n")}`
    : "";

  return `${base}${actions}

Reply to the user's latest message in plain, natural language. Keep answers short unless asked for detail.`;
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
