import { describe, expect, it } from "vitest";
import { addFact, forgetFacts, MAX_FACTS } from "../src/memory";

describe("addFact", () => {
  it("appends a trimmed fact", () => {
    expect(addFact([], "  likes Rust  ")).toEqual(["likes Rust"]);
  });

  it("ignores blank facts", () => {
    expect(addFact(["likes Rust"], "   ")).toEqual(["likes Rust"]);
  });

  it("ignores a duplicate regardless of case", () => {
    expect(addFact(["likes Rust"], "Likes rust")).toEqual(["likes Rust"]);
  });

  it(`keeps only the newest ${MAX_FACTS} facts`, () => {
    const full = Array.from({ length: MAX_FACTS }, (_, i) => `fact ${i}`);

    const facts = addFact(full, "newest");

    expect(facts).toHaveLength(MAX_FACTS);
    expect(facts[0]).toBe("fact 1");
    expect(facts.at(-1)).toBe("newest");
  });
});

describe("forgetFacts", () => {
  it("removes every fact containing the text, ignoring case", () => {
    const facts = ["likes Rust", "uses rust at work", "lives in Lisbon"];

    expect(forgetFacts(facts, "RUST")).toEqual(["lives in Lisbon"]);
  });

  it("keeps everything when nothing matches", () => {
    expect(forgetFacts(["likes Rust"], "python")).toEqual(["likes Rust"]);
  });

  it("refuses to wipe memory when given blank text", () => {
    // "" is a substring of every string, so a naive filter would delete all facts.
    expect(forgetFacts(["likes Rust"], "  ")).toEqual(["likes Rust"]);
  });
});
