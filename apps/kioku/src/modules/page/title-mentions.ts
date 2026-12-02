import { createState } from 'feature-state';
import { TEMPLATE_TODAY } from '@/environment';
import { isoDay, nearDay } from '@/lib';
import { contentBounds, MENTION_QUERY, type TLinkQuery, type TLinkSearch } from '../editor';

/**
 * The mention menu in a page's title, as `@` opens it in the text. The title is the page's file name, so a pick
 * types text into it: a date as `YYYY-MM-DD`, which the title shows as Today, Tomorrow or Yesterday while it is
 * one (`titleLabel`), and a page as its title. The popup is the text's, `LinkSearchPopup`.
 */
export class TitleMentions implements TLinkSearch {
	readonly $query = createState<TLinkQuery | null>(null);
	private onKey: ((key: string) => boolean) | null = null;
	private input: HTMLInputElement | null = null;
	private onEdit: ((text: string, caret: number) => void) | null = null;

	/** `titleOf` gives the title of the page a picked link names */
	constructor(private readonly titleOf: (link: string) => string) {}

	/** Takes the title's text and caret after a pick; returns how to stop */
	listen(onEdit: (text: string, caret: number) => void): () => void {
		this.onEdit = onEdit;
		return () => {
			if (this.onEdit === onEdit) {
				this.onEdit = null;
			}
		};
	}

	handleKeys(onKey: (key: string) => boolean): () => void {
		this.onKey = onKey;
		return () => {
			if (this.onKey === onKey) {
				this.onKey = null;
			}
		};
	}

	/** Reads the `@` query before the input's caret, after typing or a move of the caret */
	update(input: HTMLInputElement): void {
		this.input = input;
		const caret = input.selectionStart;
		const match =
			caret != null && caret === input.selectionEnd
				? MENTION_QUERY.exec(input.value.slice(0, caret))
				: null;
		if (match == null || caret == null) {
			this.close();
			return;
		}
		const from = caret - (match[0].length - match[0].indexOf('@'));
		const box = input.getBoundingClientRect();
		const left = box.left + textWidth(input, input.value.slice(0, from)) - input.scrollLeft;
		this.$query.set({
			trigger: '@',
			query: match[1] ?? '',
			from,
			to: caret,
			left,
			top: box.top,
			bottom: box.bottom,
			bounds: contentBounds(input)
		});
	}

	/** A key in the title while the menu shows: `true` when the menu took it */
	key(key: string): boolean {
		return this.$query.get() != null && this.onKey?.(key) === true;
	}

	pick(node: 'wiki_link' | 'date_mention', value: string | null): void {
		const query = this.$query.get();
		const input = this.input;
		if (query == null || input == null) {
			return;
		}
		// A template's Today in its title is the variable of the day a page is made for
		const text = node === 'date_mention' ? (value ?? TEMPLATE_TODAY) : this.titleOf(value ?? '');
		const before = input.value.slice(0, query.from);
		const after = input.value.slice(query.to);
		const spaced = after.startsWith(' ') || after === '' ? text : `${text} `;
		this.close();
		this.onEdit?.(before + spaced + after, before.length + spaced.length);
	}

	close(): void {
		if (this.$query.get() != null) {
			this.$query.set(null);
		}
	}
}

/**
 * A title as it shows: dates in it read Today, Tomorrow or Yesterday while they are one, as Notion's mentions do,
 * and other dates as written
 */
export function titleLabel(title: string, today = isoDay(new Date())): string {
	return title.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (day) => nearDay(day, today) ?? day);
}

let canvas: HTMLCanvasElement | null = null;

/** How wide text is in the input's font */
function textWidth(input: HTMLInputElement, text: string): number {
	canvas ??= document.createElement('canvas');
	const context = canvas.getContext('2d');
	if (context == null) {
		return 0;
	}
	const style = getComputedStyle(input);
	context.font = style.font;
	return context.measureText(text).width + parseFloat(style.paddingLeft || '0');
}
