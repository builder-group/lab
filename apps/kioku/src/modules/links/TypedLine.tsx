import { useEventCallback } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import type { TLineEdit } from '../editor';
import { LineField, type TLineFieldProps } from './LineField';

/**
 * A line typed where it otherwise only shows, such as a name or a text property in a table's cell, with the `@` and
 * `[[` menu a page's title has. Enter, Escape, Tab and leaving it end it and keep what was typed, as Notion's do, and
 * so does its going away, such as its row scrolling out of view.
 */
export const TypedLine: React.FC<TTypedLineProps> = (props) => {
	const { onEnd, hasTab = true, autoFocus = 'end', className, lineClassName, ...line } = props;
	const rootRef = React.useRef<HTMLSpanElement>(null);
	// What was typed since it opened
	const typedRef = React.useRef<TLineEdit | null>(null);
	const doneRef = React.useRef(false);
	const end = useEventCallback((by: TLineEnding | null): void => {
		if (doneRef.current) {
			return;
		}
		doneRef.current = true;
		const typed = typedRef.current;
		onEnd(typed?.isChanged === true ? typed : null, by);
	});
	React.useEffect(() => {
		const root = rootRef.current;
		return () =>
			// Only a line that is gone, as an effect's cleanup also runs where React runs it again
			queueMicrotask(() => {
				if (root?.isConnected !== true) {
					end(null);
				}
			});
	}, [end]);
	return (
		<span
			ref={rootRef}
			// The line's keys are its own, not those of the row or card it is in
			onKeyDown={(e) => {
				if (e.currentTarget.contains(e.target as Node)) {
					e.stopPropagation();
				}
			}}
			className={cn('text-base-content block min-w-0 cursor-text', className)}
		>
			<LineField
				{...line}
				autoFocus={autoFocus}
				className={lineClassName}
				onChange={(edit) => {
					typedRef.current = edit;
				}}
				onLeave={() => end('blur')}
				onEnter={() => end('key')}
				onEscape={() => end('key')}
				onTab={hasTab ? () => end('key') : undefined}
			/>
		</span>
	);
};

/** What ends a line: a key, or the focus going elsewhere */
export type TLineEnding = 'key' | 'blur';

interface TTypedLineProps extends Pick<
	TLineFieldProps,
	'line' | 'path' | 'label' | 'placeholder' | 'initialText' | 'autoFocus' | 'hasLineBreaks'
> {
	/** It ended, with what was typed, `null` for nothing new, and by what, `null` as it just went away */
	onEnd: (typed: TLineEdit | null, by: TLineEnding | null) => void;
	/** Whether Tab ends it, rather than only go on to the next field */
	hasTab?: boolean;
	className?: string;
	lineClassName?: string;
}
