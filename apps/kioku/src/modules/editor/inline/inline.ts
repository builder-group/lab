import { CalendarDays, FileSymlink, Radical } from 'lucide-react';
import { defineInline } from '../spec/types';

/*
 * What the `/` menu inserts into text. Their editor nodes, `wiki_link`, `date` and `math_inline`, are in the kernel's
 * schema with views in `view/inline-views.ts`; typing `[[` or `@` opens the page search and the mention menu.
 */

export const pageLink = defineInline({
	id: 'page-link',
	label: 'Link to page',
	icon: FileSymlink,
	group: 'Kioku',
	hint: '[[',
	keywords: ['wikilink', 'mention', 'page'],
	insert: { text: '[[' }
});

export const dateMention = defineInline({
	id: 'date-mention',
	label: 'Date',
	icon: CalendarDays,
	group: 'Kioku',
	hint: '@',
	keywords: ['today', 'mention', 'reminder', 'day'],
	insert: { text: '@' }
});

export const inlineMath = defineInline({
	id: 'inline-math',
	label: 'Inline equation',
	icon: Radical,
	keywords: ['math', 'latex', 'katex', 'formula', 'tex'],
	insert: { node: 'math_inline' }
});

/** The inline entries the kernel's `/` menu offers, after the blocks */
export const BUILT_IN_INLINES = [pageLink, dateMention, inlineMath];
