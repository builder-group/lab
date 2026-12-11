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
const subPage = defineInline({
	id: 'page',
	label: 'Page',
	icon: FileTextIcon,
	about: 'A new page inside this page.',
	keywords: ['sub-page', 'subpage', 'new page', 'child'],
	insert: { subPage: 'page' }
});

// Notion's "Database - Full page": a database inside this one, linked as a line of its own like a page
const subDatabase = defineInline({
	id: 'database-page',
	label: 'Database - Full page',
	icon: Table2Icon,
	about: 'A new database as its own page.',
	group: APP_BLOCK_GROUP,
	keywords: ['database', 'full page', 'new database', 'table'],
	insert: { subPage: 'database' }
});

const pageLink = defineInline({
	id: 'page-link',
	label: 'Link to page',
	icon: FileSymlinkIcon,
	about: 'A link to another page.',
	group: APP_BLOCK_GROUP,
	hint: '[[',
	keywords: ['wikilink', 'mention', 'page'],
	insert: { text: '[[' }
});

const dateMention = defineInline({
	id: 'date-mention',
	label: 'Date',
	icon: CalendarDaysIcon,
	about: 'A day in the text, such as today.',
	group: APP_BLOCK_GROUP,
	hint: '@',
	keywords: ['today', 'mention', 'reminder', 'day'],
	insert: { text: '@' }
});

const inlineMath = defineInline({
	id: 'inline-math',
	label: 'Inline equation',
	icon: RadicalIcon,
	about: 'A formula in a line of text.',
	keywords: ['math', 'latex', 'katex', 'formula', 'tex'],
	insert: { node: 'math_inline' }
});

/** The inline entries the kernel's `/` menu offers, after the blocks */
export const BUILT_IN_INLINES = [subPage, subDatabase, pageLink, dateMention, inlineMath];
