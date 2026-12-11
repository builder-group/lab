import React from 'react';
import { cn } from '@/lib';

/**
 * A page's or a database's file as text in CodeMirror 6, for its text mode: the whole file, a page's frontmatter
 * included, with Markdown and YAML in the code blocks' colors, line numbers, soft wrap, CodeMirror's own undo and its search on
 * ⌘F. The text is the file byte for byte: nothing is parsed or written on the way in or out. CodeMirror loads with
 * the first text mode, and until then the text shows plain.
 */
export const FileText: React.FC<TFileTextProps> = (props) => {
	const { initial, className } = props;
	return (
		<React.Suspense
			fallback={
				<pre
					className={cn(
						'text-code-block py-2 pr-2 pl-11 font-mono leading-[1.6] whitespace-pre-wrap',
						className
					)}
				>
					{initial}
				</pre>
			}
		>
			<LazyFileTextView {...props} />
		</React.Suspense>
	);
};

export interface TFileTextProps {
	/** The file's text when the editor is made; later text comes through the handle's `receive` */
	initial: string;
	/** What the text is, whose syntax it shows; a page's Markdown when left out */
	language?: TFileTextLanguage;
	readOnly?: boolean;
	/** Puts the caret at `caret` once the editor is made, scrolled into view */
	autoFocus?: boolean;
	/** Where `autoFocus` puts the caret, an offset into `initial`; the text's start without one */
	caret?: number;
	/** Gets the text's handle once the editor is made, and `null` once it is gone */
	onReady?: (handle: TFileTextHandle | null) => void;
	/** The whole text after each change the person made, never after `receive` */
	onChange: (text: string) => void;
	className?: string;
}

/** A page's file, Markdown under YAML frontmatter, or a database's, YAML */
export type TFileTextLanguage = 'markdown' | 'yaml';

/** What the page asks of its Markdown text */
export interface TFileTextHandle {
	text: () => string;
	/**
	 * Takes the file's text as it is on disk now, such as after an agent's write, as the difference to the text
	 * shown, line by line, outside the undo history. The selection stays where it was, unless its own lines changed.
	 */
	receive: (text: string) => void;
}

const LazyFileTextView = React.lazy(() =>
	import('./FileTextView').then((module) => ({ default: module.FileTextView }))
);
