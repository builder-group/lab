import { useEventCallback } from 'feature-react/state';
import React from 'react';
import type { Row } from '@/environment';
import { cn } from '@/lib';
import type { TLineEdit } from '../../../editor';
import { LineField } from '../../../links';
import { isBlankTitle, useTitleLine, type TTypedTitle } from '../../../workspace';

/**
 * A row's name typed in its place, in its table cell, on its card or its list line, with the `@` and `[[` menu a
 * page's title has. Enter, Escape, Tab and leaving it save what was typed, as Notion's do, and so does its going away,
 * such as its row scrolling out of view; an emptied name keeps the title there was.
 */
export const NameEditor: React.FC<TNameEditorProps> = (props) => {
	const {
		row,
		initialText = null,
		placeholder,
		isWrapped = false,
		onLeave,
		onRename,
		className
	} = props;
	const line = useTitleLine(row.path);
	const rootRef = React.useRef<HTMLSpanElement>(null);
	// What was typed since it opened
	const typedRef = React.useRef<TLineEdit | null>(null);
	const doneRef = React.useRef(false);
	const end = useEventCallback((by: TNameEnding | null): void => {
		if (doneRef.current) {
			return;
		}
		doneRef.current = true;
		const typed = typedRef.current;
		if (by != null) {
			onLeave(by);
		}
		if (typed?.isChanged === true && !isBlankTitle(typed)) {
			onRename({ text: typed.text?.trim() ?? null, content: typed.content });
		}
	});
	React.useEffect(() => {
		const root = rootRef.current;
		return () =>
			// Only a field that is gone, as an effect's cleanup also runs where React runs it again
			queueMicrotask(() => {
				if (root?.isConnected !== true) {
					end(null);
				}
			});
	}, [end]);
	return (
		<span
			ref={rootRef}
			// The line's keys are its own, not its row's or card's
			onKeyDown={(e) => {
				if (e.currentTarget.contains(e.target as Node)) {
					e.stopPropagation();
				}
			}}
			className={cn('text-base-content block min-w-0 cursor-text font-medium', className)}
		>
			<LineField
				line={line}
				path={row.path}
				placeholder={placeholder}
				label="Page title"
				// The caret after the text, as Notion's editors open, so a click and a key add to the value
				autoFocus="end"
				initialText={initialText}
				className={isWrapped ? undefined : 'kioku-line-single'}
				onChange={(edit) => {
					typedRef.current = edit;
				}}
				onLeave={() => end('blur')}
				onEnter={() => end('key')}
				onEscape={() => end('key')}
				onTab={() => end('key')}
			/>
		</span>
	);
};

/** What ends it: a key, or the focus going elsewhere */
type TNameEnding = 'key' | 'blur';

interface TNameEditorProps {
	row: Row;
	/** What replaces the title, such as the key that started the editing */
	initialText?: string | null;
	placeholder: string;
	/** Whether a long name wraps, as on a card, rather than scroll on one line */
	isWrapped?: boolean;
	/** Called as it ends, before the name is saved, but not when it just went away */
	onLeave: (by: TNameEnding) => void;
	onRename: (title: TTypedTitle) => void;
	className?: string;
}
