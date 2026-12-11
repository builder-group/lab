import React from 'react';
import { Picker, ToolbarMenuButton } from '@/components';
import { useBlockAction, type TPortalContext } from '../../spec';
import { BlockToolbar } from '../media/BlockToolbar';
import { CopyCodeButton, useCopyCode } from '../media/copy-code';
import { CODE_LANGUAGES } from './languages';

/**
 * A code block's tools, Notion's hover toolbar in the card's top-right corner: the language, which opens a picker,
 * then copy and the block menu. The card shows only the code at rest. The block menu's Copy code comes here too.
 */
export const CodeToolbar: React.FC<TCodeToolbarProps> = (props) => {
	const { language, readOnly, onLanguageChange, getText, onMore } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const copyCode = useCopyCode(getText);
	const options = React.useMemo(() => {
		const labels = CODE_LANGUAGES.map((option) => option.label);
		return languageLabel(language) == null ? [language, ...labels] : labels;
	}, [language]);

	useBlockAction(ref, (id) => {
		if (id === 'copy-code') {
			copyCode.copy();
			return true;
		}
		return false;
	});

	return (
		<div ref={ref} className="contents">
			<BlockToolbar onMore={readOnly ? undefined : onMore}>
				<Picker
					options={options}
					value={languageLabel(language) ?? language}
					placeholder="Search languages…"
					isDisabled={readOnly}
					onValueChange={(label) => {
						if (label != null) {
							onLanguageChange(languageId(label));
						}
					}}
					trigger={
						// The toolbar's menu button, as Turn into is over selected text, at the block toolbar's size
						<ToolbarMenuButton aria-label="Language">
							{languageLabel(language) ?? (language === '' ? 'Plain text' : language)}
						</ToolbarMenuButton>
					}
				/>
				<CopyCodeButton {...copyCode} />
			</BlockToolbar>
		</div>
	);
};

interface TCodeToolbarProps extends TPortalContext {
	/** The fence name as written, empty for none */
	language: string;
	onLanguageChange: (language: string) => void;
	getText: () => string;
	/** The block menu, from ⋯ */
	onMore: (anchor: HTMLElement) => void;
}

function languageLabel(language: string): string | null {
	const lower = language.toLowerCase();
	return (
		CODE_LANGUAGES.find((option) => option.id === lower || option.aliases?.includes(lower) === true)
			?.label ?? null
	);
}

function languageId(label: string): string {
	return CODE_LANGUAGES.find((option) => option.label === label)?.id ?? label;
}
