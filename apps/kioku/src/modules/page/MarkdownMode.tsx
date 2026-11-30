import React from 'react';
import { Button, Kbd } from '@/components';
import { MarkdownText, type TMarkdownTextHandle } from '../editor';

/**
 * A page's file as Markdown text, in place of its editor below the title: the whole file, frontmatter included,
 * under a bar with Done. The page view writes the typing 300 ms after it pauses and hands the file to its editor once
 * the mode is left, see `PageView` and `usePageReload`.
 */
export const MarkdownMode: React.FC<TMarkdownModeProps> = (props) => {
	const { initial, readOnly, autoFocus, caret, handleRef, onChange, onDone } = props;
	return (
		<section aria-label="Markdown" className="mt-3">
			<div className="border-base-content/9 flex h-8 items-center justify-between border-b-[0.5px]">
				<span className="text-subtle text-xs">Markdown</span>
				{/* The shortcut shows beside Done, so the way back and forth is learned */}
				<Button variant="soft" size="sm" onClick={onDone}>
					Done
					<Kbd aria-hidden>⇧⌘\</Kbd>
				</Button>
			</div>
			{/* Pulled into the page's padding by its line numbers, so the text lines up with the title */}
			<MarkdownText
				initial={initial}
				readOnly={readOnly}
				autoFocus={autoFocus}
				caret={caret}
				handleRef={handleRef}
				onChange={onChange}
				className="-ml-9"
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
	handleRef: React.RefObject<TMarkdownTextHandle | null>;
	onChange: (text: string) => void;
	onDone: () => void;
}
