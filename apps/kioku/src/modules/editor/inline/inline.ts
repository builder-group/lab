import {
	CalendarDaysIcon,
	FileSymlinkIcon,
	FileTextIcon,
	RadicalIcon,
	Table2Icon
} from '@/components';
import { APP_BLOCK_GROUP } from '../spec/host';
import { defineInline } from '../spec/types';

/*
 * What the `/` menu inserts into text. Their editor nodes, `wiki_link`, `date` and `math_inline`, are in the kernel's
 * schema with views in `view/inline-views.ts`; typing `[[` or `@` opens the page search and the mention menu. Page
 * makes a page inside this one and links it, and Database - Full page a database, through
 * `TBlockChromeHost.createSubPage`.
 */

// Notion's Page: a page inside this one, linked as a line of its own
export const subPage = defineInline({
	id: 'page',
	label: 'Page',
	icon: FileTextIcon,
	keywords: ['sub-page', 'subpage', 'new page', 'child'],
	insert: { subPage: 'page' }
});

// Notion's "Database - Full page": a database inside this one, linked as a line of its own like a page
export const subDatabase = defineInline({
	id: 'database-page',
	label: 'Database - Full page',
	icon: Table2Icon,
	group: APP_BLOCK_GROUP,
	keywords: ['database', 'full page', 'new database', 'table'],
	insert: { subPage: 'database' }
});

export const pageLink = defineInline({
	id: 'page-link',
	label: 'Link to page',
	icon: FileSymlinkIcon,
	group: APP_BLOCK_GROUP,
	hint: '[[',
	keywords: ['wikilink', 'mention', 'page'],
	insert: { text: '[[' }
});

export const dateMention = defineInline({
	id: 'date-mention',
	label: 'Date',
	icon: CalendarDaysIcon,
	group: APP_BLOCK_GROUP,
	hint: '@',
	keywords: ['today', 'mention', 'reminder', 'day'],
	insert: { text: '@' }
});

export const inlineMath = defineInline({
	id: 'inline-math',
	label: 'Inline equation',
	icon: RadicalIcon,
	keywords: ['math', 'latex', 'katex', 'formula', 'tex'],
	insert: { node: 'math_inline' }
});

/** The inline entries the kernel's `/` menu offers, after the blocks */
export const BUILT_IN_INLINES = [subPage, subDatabase, pageLink, dateMention, inlineMath];
