/*
 * A search hit's text around its match, as the line under its result. The index holds plain text and marks the words
 * found, see `SearchHit`.
 */

const MATCH_START = '\u0002';
const MATCH_END = '\u0003';

// About the first half of the line in ⌘K's list, so the words found are never past its end
const LEAD_LENGTH = 32;

/**
 * The snippet on one line, in runs of text with whether each is a match: its blocks, such as a callout's title and
 * body, joined by " · ", and what stands before the first match cut to its last words, so the match shows in a short
 * line too. `null` for an empty one, a match in the title alone.
 */
export function snippetRuns(snippet: string): TSnippetRun[] | null {
	const line = snippet
		.split('\n')
		.map((part) => part.replace(/\s+/g, ' ').trim())
		.filter((part) => part !== '')
		.join(' · ');
	const runs = line
		.split(MATCH_END)
		.flatMap((chunk): TSnippetRun[] => {
			const [before = '', match = ''] = chunk.split(MATCH_START);
			return [
				{ text: before, isMatch: false },
				{ text: match, isMatch: true }
			];
		})
		.filter((run) => run.text !== '');
	if (runs.length === 0) {
		return null;
	}
	const [first, ...rest] = runs;
	return first == null || first.isMatch ? runs : [{ ...first, text: lead(first.text) }, ...rest];
}

export interface TSnippetRun {
	text: string;
	isMatch: boolean;
}

/** The last words of `text`, after an ellipsis when some are left out */
function lead(text: string): string {
	if (text.length <= LEAD_LENGTH) {
		return text;
	}
	const end = text.slice(-LEAD_LENGTH);
	return `…${end.slice(end.indexOf(' ') + 1)}`;
}
