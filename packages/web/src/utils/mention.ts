// "@" mentions in the chat input: typing "@" (at the start or after a space)
// at the end of the text opens a list of candidates, filtered by what follows.
// The same candidates can also be searched in a dialog opened from a button.

export type MentionCandidate = {
  id: string;
  label: string;
  // Searched along with the label and shown under it in the dialog
  description?: string;
  // Where the candidate comes from, shown beside it (e.g. My agents)
  tags?: string[];
};

// "@" or the full-width at sign (U+FF20) that a Japanese input method types
const MENTION_AT_END = /(^|\s)[@\uFF20]([^\s@\uFF20]*)$/;

// Candidates shown at once in the list above the input; typing more narrows it
export const MAX_MENTION_CANDIDATES = 8;

/** The text after "@" when the input ends with a mention being typed, else null. */
export const mentionQuery = (text: string): string | null => {
  const match = MENTION_AT_END.exec(text);
  return match ? match[2] : null;
};

/** The input without the mention being typed, once a candidate is chosen. */
export const removeMentionQuery = (text: string): string =>
  text.replace(MENTION_AT_END, '$1');

/**
 * Folds the differences a search should ignore: full-width and half-width
 * forms (NFKC), case, and katakana and hiragana.
 */
export const normalizeForSearch = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u30A1-\u30F6]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0x60)
    );

/** Every candidate whose label or description contains the query. */
export const searchMentionCandidates = (
  candidates: MentionCandidate[],
  query: string
): MentionCandidate[] => {
  const q = normalizeForSearch(query.trim());
  if (q === '') return candidates;
  return candidates.filter((candidate) =>
    normalizeForSearch(
      `${candidate.label}\n${candidate.description ?? ''}`
    ).includes(q)
  );
};

/** The candidates for the list above the input. */
export const filterMentionCandidates = (
  candidates: MentionCandidate[],
  query: string
): MentionCandidate[] =>
  searchMentionCandidates(candidates, query).slice(0, MAX_MENTION_CANDIDATES);
