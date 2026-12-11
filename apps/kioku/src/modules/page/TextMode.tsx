import React from 'react';
import { FloatingBar, FloatingBarLead, TriangleAlertIcon } from '@/components';
import { BAR_PRIORITY } from '@/lib';
import { FileText, type TFileTextHandle, type TFileTextLanguage } from '../editor';

/**
 * A page's file as Markdown text, or a database's as YAML, in place of it: the whole file, a page's frontmatter
 * included, as a code editor across the content area's whole width, as VS Code and Tolaria show a file, its line
 * numbers at the area's left edge and long lines wrapping. The ⋯ says "Edit as page" to go back, as ⇧⌘\ does; the bar
 * shows no switch. `PageCx` writes the typing 300 ms after it pauses, through the one write pipeline as the page's editor
 * does; a page's view hands the file to its editor once the mode is left, see `PageView`. What keeps the typing out of
 * its file, YAML that doesn't read, shows in the floating bar until it reads.
 */
export const TextMode: React.FC<TTextModeProps> = (props) => {
	const {
		initial,
		language,
		problem = null,
		readOnly,
		autoFocus,
		caret,
		onReady,
		onChange
	} = props;
	return (
		<section aria-label={language === 'yaml' ? 'YAML' : 'Markdown'} className="mt-3 pb-24">
			<FileText
				initial={initial}
				language={language}
				readOnly={readOnly}
				autoFocus={autoFocus}
				caret={caret}
				onReady={onReady}
				onChange={onChange}
			/>
			{problem != null ? (
				<FloatingBar label="Not saved" priority={BAR_PRIORITY.problem}>
					<FloatingBarLead title={problem}>
						<TriangleAlertIcon className="text-accent size-icon-base shrink-0" />
						<span role="alert" className="truncate">
							{problem}
						</span>
					</FloatingBarLead>
				</FloatingBar>
			) : null}
		</section>
	);
};

interface TTextModeProps {
	initial: string;
	language: TFileTextLanguage;
	/** Why the text as typed isn't in its file, `null` while it is */
	problem?: string | null;
	readOnly: boolean;
	autoFocus: boolean;
	/** Where `autoFocus` puts the caret in `initial`, for a page's see `textCaret` */
	caret: number;
	onReady: (handle: TFileTextHandle | null) => void;
	onChange: (text: string) => void;
}
