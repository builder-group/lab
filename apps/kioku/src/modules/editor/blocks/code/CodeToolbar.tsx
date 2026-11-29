import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { Check, ChevronDown, Copy, WrapText } from 'lucide-react';
import React from 'react';
import { Picker } from '@/components';
import { useBlockAction } from '../../spec/actions';
import type { TPortalContext } from '../../view/BlockPortals';
import { BlockToolbar, ToolbarButton } from '../media/BlockToolbar';
import { CODE_LANGUAGES } from './languages';

/**
 * A code block's tools, Notion's hover toolbar in the card's top-right corner: the language, which opens a picker,
 * then wrap, copy and the block menu. The card shows only the code at rest. The block menu's Copy code and Wrap code
 * come here too.
 */
export const CodeToolbar: React.FC<TCodeToolbarProps> = (props) => {
	const { language, readOnly, onLanguageChange, getText, onMore } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const isWrapped = useFeatureState($codeWrap);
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
		void navigator.clipboard.writeText(getText()).then(() => setIsCopied(true));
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
					placeholder="Search languages"
					disabled={readOnly}
					onValueChange={(label) => {
						if (label != null) {
							onLanguageChange(languageId(label));
						}
					}}
					trigger={
						<button type="button" className="kioku-code-language" aria-label="Language">
							{languageLabel(language) ?? (language === '' ? 'Plain text' : language)}
							{!readOnly ? <ChevronDown aria-hidden /> : null}
						</button>
					}
				/>
				<ToolbarButton
					label="Wrap lines"
					aria-pressed={isWrapped}
					data-selected={isWrapped ? '' : undefined}
					onClick={toggleCodeWrap}
				>
					<WrapText />
				</ToolbarButton>
				<ToolbarButton label={isCopied ? 'Copied' : 'Copy code'} onClick={copy}>
					{isCopied ? <Check /> : <Copy />}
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

/** Whether code blocks wrap long lines, one setting for every block like Capy's, kept on this device */
export const $codeWrap = createState(readCodeWrap());

function toggleCodeWrap(): void {
	const next = !$codeWrap.get();
	$codeWrap.set(next);
	try {
		localStorage.setItem(CODE_WRAP_KEY, next ? 'true' : 'false');
	} catch {
		// Not kept when storage is unavailable
	}
}

function readCodeWrap(): boolean {
	try {
		return localStorage.getItem(CODE_WRAP_KEY) === 'true';
	} catch {
		return false;
	}
}

const CODE_WRAP_KEY = 'kioku:code-wrap';

function languageLabel(language: string): string | null {
	const lower = language.toLowerCase();
	return CODE_LANGUAGES.find((option) => option.id === lower)?.label ?? null;
}

function languageId(label: string): string {
	return CODE_LANGUAGES.find((option) => option.label === label)?.id ?? label;
}
