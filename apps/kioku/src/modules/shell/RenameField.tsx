import type React from 'react';
import { tryOrTell } from '@/components';
import { cn } from '@/lib';
import { TypedLine } from '../links';
import { isBlankTitle, pageName, titleInput, useTitleLine, useWorkspace } from '../workspace';

/**
 * A page's name typed in place, in its sidebar row or under its crumb, see `TypedLine`. It renames the page, as
 * Notion's rename does; an emptied name keeps the title it had.
 */
export const RenameField: React.FC<TRenameFieldProps> = (props) => {
	const { path, onDone, className } = props;
	const workspace = useWorkspace();
	const line = useTitleLine(path);
	return (
		<div onClick={(e) => e.stopPropagation()} className={cn('min-w-0 text-sm', className)}>
			<TypedLine
				line={line}
				path={path}
				label="Name"
				placeholder={pageName('')}
				autoFocus="all"
				hasTab={false}
				lineClassName="kioku-line-single"
				onEnd={(typed) => {
					onDone();
					if (typed != null && !isBlankTitle(typed)) {
						// The new name shows at once, before the rename writes it, as a row's typed name does
						workspace.showTitle(path, typed);
						void tryOrTell("Couldn't rename the page", async () => {
							let renamed = path;
							try {
								renamed = await workspace.pages.rename(path, titleInput(typed));
							} finally {
								// A page that moved keeps the name at its old path until the list names its new one
								if (renamed === path) {
									workspace.showTitle(path, null);
								}
							}
						});
					}
				}}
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
