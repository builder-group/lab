import { Code } from 'lucide-react';
import type React from 'react';
import { CodeHeader } from '../../../blocks';
import { defineBlock, type TBlockPartProps } from '../../spec/types';

/** Capy's header: the language, which opens a picker, then wrap and copy */
const CodeHeaderPart: React.FC<TBlockPartProps> = (props) => {
	const { attrs, source, setAttrs, host, pagePath, readOnly } = props;
	return (
		<CodeHeader
			language={String(attrs['info'] ?? '')}
			getText={() => source}
			// A language that is a block of its own, such as Mermaid, turns the block into it
			onLanguageChange={(info) => setAttrs({ info })}
			host={host}
			pagePath={pagePath}
			readOnly={readOnly}
		/>
	);
};

/**
 * Code: a fenced code block in any language no other block claims, in Capy's card with Shiki's colours, which the
 * kernel adds as decorations, see `view/highlight.ts`
 */
export const code = defineBlock({
	id: 'code',
	label: 'Code',
	icon: Code,
	markdown: { code: '*' },
	content: { code: true },
	attrs: { info: { type: 'string', default: '' } },
	slash: [{ id: 'code', label: 'Code', hint: '```', keywords: ['snippet', 'pre', 'fence'] }],
	shortcuts: [{ keys: 'Mod-Alt-8' }],
	view: { className: 'kioku-code', header: CodeHeaderPart }
});
