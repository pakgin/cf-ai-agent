// Long-term memory: a short list of facts about the user, kept in agent state
// and put into the system prompt on every turn. The cap keeps the prompt well
// inside Llama 3.3's 24k-token context window.
export const MAX_FACTS = 50;

export type Memory = { facts: string[] };

export function addFact(facts: string[], fact: string): string[] {
  const trimmed = fact.trim();
  const isDuplicate = facts.some(
    (existing) => existing.toLowerCase() === trimmed.toLowerCase()
  );
  if (!trimmed || isDuplicate) return facts;
  return [...facts, trimmed].slice(-MAX_FACTS);
}

export function forgetFacts(facts: string[], text: string): string[] {
  const needle = text.trim().toLowerCase();
  if (!needle) return facts;
  return facts.filter((fact) => !fact.toLowerCase().includes(needle));
}
