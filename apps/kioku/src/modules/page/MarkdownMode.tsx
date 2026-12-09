import React from 'react';
import { MarkdownText, type TMarkdownTextHandle } from '../editor';

/**
 * A page's file as Markdown text, in place of the page: the whole file, frontmatter included, as a code editor across
 * the content area's whole width, as VS Code and Tolaria show a file, its line numbers at the area's left edge and long
 * lines wrapping. The page's ⋯ says "Edit as page" to go back, as ⇧⌘\ does; the page's bar shows no switch. The page view
 * writes the typing 300 ms after it pauses, through the one write pipeline as the page's editor does, and hands the
 * file to its editor once the mode is left, see `PageView` and `PageCx`.
 */
export const MarkdownMode: React.FC<TMarkdownModeProps> = (props) => {
	const { initial, readOnly, autoFocus, caret, onReady, onChange } = props;
	return (
		<section aria-label="Markdown" className="mt-3 pb-24">
			<MarkdownText
				initial={initial}
				readOnly={readOnly}
				autoFocus={autoFocus}
				caret={caret}
				onReady={onReady}
				onChange={onChange}
			/>
		</section>
	);
};

interface TMarkdownModeProps {
	initial: string;
	readOnly: boolean;
	autoFocus: boolean;
	/** Where `autoFocus` puts the caret in `initial`, see `markdownCaret` */
	caret: number;
	onReady: (handle: TMarkdownTextHandle | null) => void;
	onChange: (text: string) => void;
}
