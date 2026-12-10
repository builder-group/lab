import React from 'react';
import { tryOrTell } from '@/components';
import { cn } from '@/lib';
import type { TLineEdit } from '../editor';
import { LineField } from '../links';
import { isBlankTitle, pageName, titleInput, useTitleLine, useWorkspace } from '../workspace';

/**
 * A page's name typed in place, in its sidebar row or under its crumb, with the `@` and `[[` menu its title has.
 * Enter, Escape and leaving it rename the page, as Notion's rename does; an emptied name keeps the title it had.
 */
export const RenameField: React.FC<TRenameFieldProps> = (props) => {
	const { path, onDone, className } = props;
	const workspace = useWorkspace();
	const line = useTitleLine(path);
	const typedRef = React.useRef<TLineEdit | null>(null);
	const isDoneRef = React.useRef(false);
	const done = (): void => {
		if (isDoneRef.current) {
			return;
		}
		isDoneRef.current = true;
		const typed = typedRef.current;
		onDone();
		if (typed?.isChanged === true && !isBlankTitle(typed)) {
			void tryOrTell("Couldn't rename the page", () =>
				workspace.pages.rename(path, titleInput(typed))
			);
		}
	};
	return (
		<div
			onClick={(e) => e.stopPropagation()}
			// The line's keys are its own, not its row's
			onKeyDown={(e) => {
				if (e.currentTarget.contains(e.target as Node)) {
					e.stopPropagation();
				}
			}}
			className={cn('text-base-content min-w-0 cursor-text text-sm', className)}
		>
			<LineField
				line={line}
				path={path}
				label="Name"
				placeholder={pageName('')}
				autoFocus="all"
				className="kioku-line-single"
				onChange={(edit) => {
					typedRef.current = edit;
				}}
				onLeave={done}
				onEnter={done}
				onEscape={done}
			/>
		</div>
	);
};

interface TRenameFieldProps {
	path: string;
	/** The field is done, renamed or not */
	onDone: () => void;
	className?: string;
}
