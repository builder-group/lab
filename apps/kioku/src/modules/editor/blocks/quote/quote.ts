import { Quote } from 'lucide-react';
import { defineBlock } from '../../spec/types';

export const quote = defineBlock({
	id: 'quote',
	label: 'Quote',
	icon: Quote,
	markdown: { native: 'quote' },
	content: { line: 'richText', holds: 'blocks' },
	colors: true,
	slash: [{ id: 'quote', label: 'Quote', hint: '"', keywords: ['blockquote', 'citation'] }],
	shortcuts: [{ typed: ['" '] }],
	placeholder: 'Empty quote',
	traits: { exitsWhenEmpty: true },
	view: { className: 'kk-quote' }
});
