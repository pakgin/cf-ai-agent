import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { actionPrompt, replyPrompt, systemPrompt } from "../src/prompt";

const now = new Date("2026-12-27T17:30:00Z");

describe("systemPrompt", () => {
  it("lists each remembered fact", () => {
    const prompt = systemPrompt({
      facts: ["likes Rust", "lives in Lisbon"],
      now
    });

    expect(prompt).toContain("- likes Rust\n- lives in Lisbon");
  });

  it("says nothing is known yet when memory is empty", () => {
    expect(systemPrompt({ facts: [], now })).toContain("(nothing yet)");
  });

  it("gives the current time in UTC and in the user's timezone", () => {
    const prompt = systemPrompt({ facts: [], now, timeZone: "Asia/Tokyo" });

    expect(prompt).toContain("2026-12-27T17:30:00.000Z");
    expect(prompt).toContain("December 28, 2026"); // already tomorrow in Tokyo
    expect(prompt).toContain("Asia/Tokyo");
  });

  it("uses UTC when no timezone is given", () => {
    const prompt = systemPrompt({ facts: [], now });

    expect(prompt).toContain("December 27, 2026");
    expect(prompt).toContain("(UTC)");
  });

  it("falls back to UTC instead of throwing on an invalid timezone", () => {
    // The timezone comes from the browser, so treat it as untrusted input.
    const prompt = systemPrompt({ facts: [], now, timeZone: "Not/AZone" });

    expect(prompt).toContain("(UTC)");
  });

  it("falls back to UTC when the timezone is not a string", () => {
    const prompt = systemPrompt({ facts: [], now, timeZone: { zone: "x" } });

    expect(prompt).toContain("(UTC)");
  });
});

describe("actionPrompt", () => {
  const earlier: UIMessage[] = [
    {
      id: "u1",
      role: "user",
      parts: [
        { type: "text", text: "Remember that my favorite language is Rust" }
      ]
    },
    {
      id: "a1",
      role: "assistant",
      parts: [
        {
          type: "tool-remember",
          toolCallId: "c1",
          state: "output-available",
          input: { fact: "likes Rust" },
          output: "Remembered: likes Rust"
        },
        { type: "text", text: "Noted, you like Rust." }
      ]
    }
  ];

  it("shows earlier turns as a transcript that is already handled", () => {
    const prompt = actionPrompt("BASE", earlier);

    expect(prompt).toContain(
      "User: Remember that my favorite language is Rust\nYou: Noted, you like Rust."
    );
    expect(prompt).toContain("already handled");
  });

  it("leaves tool calls out of the transcript", () => {
    expect(actionPrompt("BASE", earlier)).not.toContain(
      "Remembered: likes Rust"
    );
  });

  it("has no transcript for the first message", () => {
    expect(actionPrompt("BASE", [])).not.toContain(
      "Earlier in this conversation"
    );
  });
});

describe("replyPrompt", () => {
  it("tells the model what it just did", () => {
    const prompt = replyPrompt("BASE", ["Reminder set: stretch"]);

    expect(prompt).toContain("- Reminder set: stretch");
  });

  it("says nothing about actions when none were taken", () => {
    expect(replyPrompt("BASE", [])).not.toContain("you just did");
  });
});
