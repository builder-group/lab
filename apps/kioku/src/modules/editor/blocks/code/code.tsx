import type React from 'react';
import { CodeIcon, CopyIcon, WrapTextIcon } from '@/components';
import { defineBlock, type TBlockPartProps } from '../../spec';
import { CodeToolbar } from './CodeToolbar';

/** Notion's hover toolbar: the language, which opens a picker, then wrap, copy and the block menu */
const CodeToolbarPart: React.FC<TBlockPartProps> = (props) => {
	const { attrs, source, setAttrs, openMenu, host, pagePath, readOnly } = props;
	return (
		<CodeToolbar
			language={String(attrs['info'] ?? '')}
			getText={() => source}
			// A language that is a block of its own, such as Mermaid, turns the block into it
			onLanguageChange={(info) => setAttrs({ info })}
			onMore={openMenu}
			host={host}
			pagePath={pagePath}
			readOnly={readOnly}
		/>
	);
};

/**
 * Code: a fenced code block in any language no other block claims, in a card with Shiki's colors, which the
 * kernel adds as decorations, see `view/highlight.ts`
 */
export const code = defineBlock({
	id: 'code',
	label: 'Code',
	description: 'Code in any language, highlighted as that language reads.',
	examples: ['```ts\nconst total = 1 + 2;\n```\n'],
	icon: CodeIcon,
	markdown: { code: '*' },
	content: { code: true },
	attrs: { info: { type: 'string', default: '' } },
	slash: [{ id: 'code', label: 'Code', hint: '```', keywords: ['snippet', 'pre', 'fence'] }],
	shortcuts: [{ typed: ['```'], keys: 'Mod-Alt-8' }],
	actions: [
		{ id: 'copy-code', label: 'Copy code', icon: CopyIcon },
		{ id: 'wrap', label: 'Wrap code', icon: WrapTextIcon }
	],
	view: { className: 'kioku-code', header: CodeToolbarPart, handle: { top: ':scope' } }
});
