import { z } from "zod";

// A flat schema with optional fields is easier for Llama 3.3 to fill in than a
// discriminated union. For fields it doesn't use, the model sends null, "", or
// the string "null", and it sometimes sends numbers as strings ("60").
const notGiven = (value: unknown) =>
  value === "" || value === "null" ? null : value;

export const reminderSchema = z.object({
  text: z.string().describe("What to remind the user about"),
  inSeconds: z
    .preprocess(notGiven, z.coerce.number().nonnegative().nullish())
    .describe(
      'Delay in seconds for a relative time, e.g. 600 for "in 10 minutes"'
    ),
  at: z
    .preprocess(notGiven, z.string().nullish())
    .describe(
      "A specific time in ISO 8601 with UTC offset, e.g. 2026-12-28T09:00:00-08:00"
    ),
  cron: z
    .preprocess(notGiven, z.string().nullish())
    .describe('A repeating reminder as a UTC cron expression, e.g. "0 9 * * 1"')
});

export type ReminderWhen = Omit<z.infer<typeof reminderSchema>, "text">;

const ISO_WITH_OFFSET =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** Turns the model's reminder input into the argument `Agent.schedule()` expects. */
export function reminderTime(
  { inSeconds, at, cron }: ReminderWhen,
  now: Date
): number | Date | string {
  if (inSeconds) return inSeconds;
  if (at) {
    if (!ISO_WITH_OFFSET.test(at)) {
      throw new Error(`"${at}" must be ISO 8601 with a UTC offset`);
    }
    const date = new Date(at);
    if (date <= now) throw new Error(`${at} is in the past`);
    return date;
  }
  if (cron) return cron;
  throw new Error("Give one of inSeconds, at, or cron");
}
