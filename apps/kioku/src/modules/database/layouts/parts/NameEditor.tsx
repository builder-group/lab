import type React from 'react';
import type { Row } from '@/environment';
import { cn } from '@/lib';
import { TypedLine, type TLineEnding } from '../../../links';
import { isBlankTitle, useTitleLine, type TTypedTitle } from '../../../workspace';

/**
 * A row's name typed in its place, in its table cell, on its card or its list line, see `TypedLine`; an emptied name
 * keeps the title there was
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
	return (
		<TypedLine
			line={line}
			path={row.path}
			placeholder={placeholder}
			label="Page title"
			initialText={initialText}
			className={cn('kioku-name font-medium', className)}
			lineClassName={isWrapped ? undefined : 'kioku-line-single'}
			onEnd={(typed, by) => {
				if (by != null) {
					onLeave(by);
				}
				if (typed != null && !isBlankTitle(typed)) {
					onRename({ text: typed.text?.trim() ?? null, content: typed.content });
				}
			}}
		/>
	);
};

interface TNameEditorProps {
	row: Row;
	/** What replaces the title, such as the key that started the editing */
	initialText?: string | null;
	placeholder: string;
	/** Whether a long name wraps, as on a card, rather than scroll on one line */
	isWrapped?: boolean;
	/** Called as it ends, before the name is saved, but not when it just went away */
	onLeave: (by: TLineEnding) => void;
	onRename: (title: TTypedTitle) => void;
	className?: string;
}
