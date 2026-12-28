import { describe, expect, it } from "vitest";
import { systemPrompt } from "../src/prompt";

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
