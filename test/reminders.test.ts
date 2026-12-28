import { describe, expect, it } from "vitest";
import { reminderSchema, reminderTime } from "../src/reminders";

const now = new Date("2026-12-27T17:30:00Z");

describe("reminderSchema", () => {
  it("accepts inSeconds sent as a string", () => {
    // In a live test Llama 3.3 sent {"inSeconds": "60"} for "in 1 minute".
    const input = reminderSchema.parse({ text: "stretch", inSeconds: "60" });

    expect(reminderTime(input, now)).toBe(60);
  });

  it('treats the string "null" as not given', () => {
    // In a live test Llama 3.3 sent {"at": "null", "cron": "null"} next to inSeconds.
    const input = reminderSchema.parse({
      text: "stand-up",
      inSeconds: "null",
      at: "null",
      cron: "0 9 * * 1"
    });

    expect(reminderTime(input, now)).toBe("0 9 * * 1");
  });

  it("treats an empty inSeconds as not given", () => {
    const input = reminderSchema.parse({
      text: "stand-up",
      inSeconds: "",
      cron: "0 9 * * 1"
    });

    expect(reminderTime(input, now)).toBe("0 9 * * 1");
  });
});

describe("reminderTime", () => {
  it("uses inSeconds for a relative reminder", () => {
    expect(reminderTime({ inSeconds: 600 }, now)).toBe(600);
  });

  it("turns `at` into a Date", () => {
    const when = reminderTime({ at: "2026-12-28T09:00:00+09:00" }, now);

    expect(when).toEqual(new Date("2026-12-28T00:00:00Z"));
  });

  it("uses cron for a repeating reminder", () => {
    expect(reminderTime({ cron: "0 9 * * 1" }, now)).toBe("0 9 * * 1");
  });

  it("ignores the empty fields the model fills in", () => {
    expect(reminderTime({ inSeconds: 300, at: "", cron: "" }, now)).toBe(300);
  });

  it("rejects a time it cannot parse", () => {
    // The starter passed strings like this straight to schedule(), which read them as cron.
    expect(() => reminderTime({ at: "tomorrow at 14:00" }, now)).toThrow(
      /ISO 8601/
    );
  });

  it("rejects a time without a UTC offset", () => {
    // Without an offset the server would read 09:00 as UTC, not the user's 09:00.
    expect(() => reminderTime({ at: "2026-12-28T09:00:00" }, now)).toThrow(
      /ISO 8601/
    );
  });

  it("rejects a time in the past", () => {
    expect(() => reminderTime({ at: "2026-12-27T17:00:00Z" }, now)).toThrow(
      /past/
    );
  });

  it("requires inSeconds, at, or cron", () => {
    expect(() => reminderTime({ inSeconds: null, at: null }, now)).toThrow(
      /inSeconds, at, or cron/
    );
  });
});
