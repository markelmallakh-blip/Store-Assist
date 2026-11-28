import type { Language } from "./types";

/**
 * Real search phrases people type, from Google's public search suggestions (Egypt).
 * Used to ground blog keywords and the Q&A section in what customers actually ask.
 */

async function suggest(q: string, lang: Language): Promise<string[]> {
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&gl=eg&hl=${lang}&q=${encodeURIComponent(q)}`;
  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return [];
    const json = (await res.json()) as [string, string[]];
    return Array.isArray(json[1]) ? json[1] : [];
  } catch {
    return [];
  }
}

const QUESTION_WORDS: Record<Language, string[]> = {
  en: ["what is", "how to", "best", "is", "which", "vs"],
  ar: ["ما هو", "ازاي", "افضل", "سعر", "هل"],
};

/** Suggestions for each seed, plus question forms ("what is …", "best …"). Max ~60 unique phrases. */
export async function searchPhrases(seeds: string[], lang: Language): Promise<string[]> {
  const queries = seeds.slice(0, 4).flatMap((s) => [s, ...QUESTION_WORDS[lang].slice(0, 3).map((w) => `${w} ${s}`)]);
  const results = await Promise.all(queries.map((q) => suggest(q, lang)));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of results) {
    for (const p of list) {
      const k = p.toLowerCase().trim();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(p.trim());
      }
    }
  }
  return out.slice(0, 60);
}
