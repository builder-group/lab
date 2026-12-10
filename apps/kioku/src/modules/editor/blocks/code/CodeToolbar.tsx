import React from 'react';
import {
	CheckIcon,
	CopyIcon,
	copyText,
	Picker,
	ToolbarButton,
	ToolbarMenuButton
} from '@/components';
import { useBlockAction, type TPortalContext } from '../../spec';
import { BlockToolbar } from '../media/BlockToolbar';
import { CODE_LANGUAGES } from './languages';

/**
 * A code block's tools, Notion's hover toolbar in the card's top-right corner: the language, which opens a picker,
 * then copy and the block menu. The card shows only the code at rest; on hover they sit on the block toolbar's plate
 * with muted glyphs, as Notion's, measured: a white plate with a hairline and a soft shadow over the code. The block
 * menu's Copy code comes here too.
 */
export const CodeToolbar: React.FC<TCodeToolbarProps> = (props) => {
	const { language, readOnly, onLanguageChange, getText, onMore } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const [isCopied, setIsCopied] = React.useState(false);
	const options = React.useMemo(() => {
		const labels = CODE_LANGUAGES.map((option) => option.label);
		return languageLabel(language) == null ? [language, ...labels] : labels;
	}, [language]);

	React.useEffect(() => {
		if (!isCopied) {
			return;
		}
		const timer = window.setTimeout(() => setIsCopied(false), 2000);
		return () => window.clearTimeout(timer);
	}, [isCopied]);

	const copy = (): void => {
		void copyText(getText()).then(setIsCopied);
	};

	useBlockAction(ref, (id) => {
		if (id === 'copy-code') {
			copy();
			return true;
		}
		return false;
	});

	return (
		<div ref={ref} className="contents">
			<BlockToolbar variant="quiet" onMore={readOnly ? undefined : onMore}>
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
				<ToolbarButton label={isCopied ? 'Copied' : 'Copy code'} onClick={copy}>
					{isCopied ? <CheckIcon /> : <CopyIcon />}
				</ToolbarButton>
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
