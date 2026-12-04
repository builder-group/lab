import { QuoteIcon } from '@/components';
import { defineBlock } from '../../spec';

export const quote = defineBlock({
	id: 'quote',
	label: 'Quote',
	description: 'A quote, which holds the blocks nested under it.',
	examples: ['> Measure twice, cut once.\n'],
	icon: QuoteIcon,
	markdown: { native: 'quote' },
	content: { line: 'richText', holds: 'blocks' },
	colors: true,
	slash: [
		{ id: 'quote', label: 'Quote', hint: '"', keywords: ['blockquote', 'citation'], suggested: 1 }
	],
	// “ too, since a smart quote curls the " before the space arrives
	shortcuts: [{ typed: ['" ', '“ ', '| '] }],
	placeholder: 'Empty quote',
	traits: { exitsWhenEmpty: true },
	view: { className: 'kk-quote' }
});
