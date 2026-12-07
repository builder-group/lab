import React from 'react';
import {
	Button,
	CheckIcon,
	ChevronDownIcon,
	CopyIcon,
	copyText,
	Picker,
	ToolbarButton,
	WrapTextIcon
} from '@/components';
import { useBlockAction, useCodeWrap, type TPortalContext } from '../../spec';
import { BlockToolbar } from '../media/BlockToolbar';
import { CODE_LANGUAGES } from './languages';

/**
 * A code block's tools, Notion's hover toolbar in the card's top-right corner: the language, which opens a picker,
 * then wrap, copy and the block menu. The card shows only the code at rest. The block menu's Copy code and Wrap code
 * come here too.
 */
export const CodeToolbar: React.FC<TCodeToolbarProps> = (props) => {
	const { language, readOnly, onLanguageChange, getText, onMore } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const { isWrapped, toggle: toggleCodeWrap } = useCodeWrap();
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
		if (id === 'wrap') {
			toggleCodeWrap();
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
					disabled={readOnly}
					onValueChange={(label) => {
						if (label != null) {
							onLanguageChange(languageId(label));
						}
					}}
					trigger={
						<Button
							variant="bare"
							size="auto"
							// code.css draws the button
							className="kioku-code-language border-0"
							aria-label="Language"
						>
							{languageLabel(language) ?? (language === '' ? 'Plain text' : language)}
							{!readOnly ? <ChevronDownIcon aria-hidden /> : null}
						</Button>
					}
				/>
				<ToolbarButton
					label="Wrap lines"
					aria-pressed={isWrapped}
					data-selected={isWrapped ? '' : undefined}
					onClick={toggleCodeWrap}
				>
					<WrapTextIcon />
				</ToolbarButton>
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
