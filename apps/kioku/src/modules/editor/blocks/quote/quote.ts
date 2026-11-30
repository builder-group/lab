import { QuoteIcon } from '@/components';
import { defineBlock } from '../../spec';

export const quote = defineBlock({
	id: 'quote',
	label: 'Quote',
	icon: QuoteIcon,
	markdown: { native: 'quote' },
	content: { line: 'richText', holds: 'blocks' },
	colors: true,
	slash: [{ id: 'quote', label: 'Quote', hint: '"', keywords: ['blockquote', 'citation'] }],
	shortcuts: [{ typed: ['" ', '| '] }],
	placeholder: 'Empty quote',
	traits: { exitsWhenEmpty: true },
	view: { className: 'kk-quote' }
});
