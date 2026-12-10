import { useCompute, useEventCallback } from 'feature-react/state';
import React from 'react';
import type { Row } from '@/environment';
import { cn } from '@/lib';
import { useWorkspace } from '../../../workspace';

/**
 * A row's name typed in its place, in its table cell or its list line. Enter, Escape, Tab and leaving it save what was
 * typed, as Notion's do, and so does its going away, such as its row scrolling out of view; an emptied name keeps the
 * title there was.
 */
export const NameEditor: React.FC<TNameEditorProps> = (props) => {
	const { row, initialText = null, placeholder, onLeave, onRename, className } = props;
	const { $titles } = useWorkspace();
	// The one it is still being renamed to, such as by the Enter just before, rather than the one read
	const title = useCompute($titles, (titles) => titles[row.path], [row.path]) ?? row.title;
	const inputRef = React.useRef<HTMLInputElement>(null);
	const [draft, setDraft] = React.useState(initialText ?? title);
	const doneRef = React.useRef(false);
	const end = useEventCallback((by: TNameEnding | null): void => {
		if (doneRef.current) {
			return;
		}
		doneRef.current = true;
		const next = draft.trim();
		if (by != null) {
			onLeave(by);
		}
		if (next !== '' && next !== title) {
			onRename(next);
		}
	});
	React.useEffect(() => {
		const input = inputRef.current;
		return () =>
			// Only a field that is gone, as an effect's cleanup also runs where React runs it again
			queueMicrotask(() => {
				if (input?.isConnected !== true) {
					end(null);
				}
			});
	}, [end]);
	return (
		<input
			ref={inputRef}
			autoFocus
			value={draft}
			placeholder={placeholder}
			aria-label="Page title"
			onChange={(e) => setDraft(e.target.value)}
			// The caret after the text, as Notion's editors open, so a click and a key add to the value
			onFocus={(e) => {
				const { length } = e.currentTarget.value;
				e.currentTarget.setSelectionRange(length, length);
			}}
			onBlur={() => end('blur')}
			onKeyDown={(e) => {
				e.stopPropagation();
				if (e.nativeEvent.isComposing || !ENDING_KEYS.has(e.key)) {
					return;
				}
				e.preventDefault();
				end('key');
			}}
			className={cn(
				'text-base-content placeholder:text-faint min-w-0 bg-transparent font-medium outline-none',
				className
			)}
		/>
	);
};

/** What ends it: a key, or the focus going elsewhere */
type TNameEnding = 'key' | 'blur';

const ENDING_KEYS = new Set(['Enter', 'Escape', 'Tab']);

interface TNameEditorProps {
	row: Row;
	/** What replaces the title, such as the key that started the editing */
	initialText?: string | null;
	placeholder: string;
	/** Called as it ends, before the name is saved, but not when it just went away */
	onLeave: (by: TNameEnding) => void;
	onRename: (title: string) => void;
	className?: string;
}
