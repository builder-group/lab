import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { Check, Copy, WrapText } from 'lucide-react';
import React from 'react';
import { IconButton, Picker } from '@/components';
import type { TPortalContext } from '../../view/BlockPortals';
import { CODE_LANGUAGES } from './languages';

/**
 * A code block's header, Capy's: the language, which opens a picker, then wrap and copy. Always shown, since a
 * page is read more than it is hovered.
 */
export const CodeHeader: React.FC<TCodeHeaderProps> = (props) => {
	const { language, readOnly, onLanguageChange, getText } = props;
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

	return (
		<>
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
						{language === '' ? 'text' : language}
					</button>
				}
			/>
			<div className="flex items-center">
				<IconButton
					label="Wrap lines"
					size="xs"
					aria-pressed={isWrapped}
					data-selected={isWrapped ? '' : undefined}
					onClick={toggleCodeWrap}
				>
					<WrapText />
				</IconButton>
				<IconButton label={isCopied ? 'Copied' : 'Copy code'} size="xs" onClick={copy}>
					{isCopied ? <Check /> : <Copy />}
				</IconButton>
			</div>
		</>
	);
};

interface TCodeHeaderProps extends TPortalContext {
	/** The fence name as written, empty for none */
	language: string;
	onLanguageChange: (language: string) => void;
	getText: () => string;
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
