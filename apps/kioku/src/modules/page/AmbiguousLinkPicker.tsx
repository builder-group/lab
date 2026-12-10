import type React from 'react';
import { Popover, PopoverContent, PopoverItem, PopoverLabel } from '@/components';
import { PageIcon, parentPath, useWorkspace } from '../workspace';

/**
 * The pages a `[[link]]` that more than one page fits may mean, opened from its chip: each with its icon and
 * folder, quiet like Notion's pickers. Picking one writes the link with its folder, `[[Folder/Title]]`.
 */
export const AmbiguousLinkPicker: React.FC<TAmbiguousLinkPickerProps> = (props) => {
	const { anchor, paths, onPick, onClose } = props;
	const workspace = useWorkspace();
	return (
		<Popover
			open
			opener={anchor}
			onOpenChange={(isOpen) => {
				if (!isOpen) {
					onClose();
				}
			}}
		>
			<PopoverContent
				anchor={anchor}
				className="w-(--w-menu-lg) p-(--menu-inset)"
				aria-label="Pages this link may mean"
			>
				<PopoverLabel>Which page does this link mean?</PopoverLabel>
				{paths.map((path) => (
					<PopoverItem key={path} onClick={() => onPick(path)}>
						<PageIcon path={path} />
						<span className="min-w-0 truncate">{workspace.tree.pageTitle(path)}</span>
						<span className="text-muted ml-auto min-w-0 shrink truncate text-xs">
							{parentPath(path) === '' ? 'Top level' : parentPath(path)}
						</span>
					</PopoverItem>
				))}
			</PopoverContent>
		</Popover>
	);
};

interface TAmbiguousLinkPickerProps {
	/** The link the picker opens from */
	anchor: HTMLElement;
	paths: string[];
	onPick: (path: string) => void;
	onClose: () => void;
}
