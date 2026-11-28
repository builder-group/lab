import { ImageIcon, Smile } from 'lucide-react';
import React from 'react';
import {
	Button,
	EmojiPicker,
	Popover,
	PopoverContent,
	PopoverLabel,
	PopoverTrigger,
	randomEmoji
} from '@/components';
import { cn } from '@/lib';
import { COVERS, coverStyle } from './icons';
import { imagePath } from './media-path';
import { useWorkspace } from './WorkspaceProvider';

/**
 * The top of a page as in Notion: a large icon, and on hover "Add icon" and "Add cover" above the title. Both
 * are frontmatter keys, `icon:` and `cover:`, so they travel with the file. The cover itself is `PageCover`,
 * placed above the page's column since it spans the whole width.
 */
export const PageHeader: React.FC<TPageHeaderProps> = (props) => {
	const { icon, hasCover, readOnly, onSet, children } = props;
	const [isPickingIcon, setIsPickingIcon] = React.useState(false);
	const hasIcon = icon != null;

	const addIcon = (): void => {
		void randomEmoji().then((emoji) => onSet('icon', emoji));
	};

	return (
		<div className="group/header">
			<div className={cn('relative', hasCover ? (hasIcon ? '-mt-[46px]' : 'pt-3') : 'pt-8')}>
				{hasIcon ? (
					<Popover open={isPickingIcon} onOpenChange={setIsPickingIcon}>
						<PopoverTrigger
							disabled={readOnly}
							aria-label="Change icon"
							className="hover:bg-secondary -ml-1 flex size-[86px] items-center justify-center rounded-lg text-[72px] leading-none transition-colors duration-100 disabled:hover:bg-transparent"
						>
							{icon}
						</PopoverTrigger>
						<PopoverContent className="p-0">
							<EmojiPicker
								onPick={(emoji) => {
									onSet('icon', emoji);
									setIsPickingIcon(false);
								}}
								onRemove={() => {
									onSet('icon', null);
									setIsPickingIcon(false);
								}}
							/>
						</PopoverContent>
					</Popover>
				) : null}
				{readOnly || (hasIcon && hasCover) ? (
					<div className="h-2" />
				) : (
					<div
						className={cn(
							'flex h-8 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover/header:opacity-100 focus-within:opacity-100',
							hasIcon ? 'mt-1' : '-ml-2'
						)}
					>
						{!hasIcon ? (
							<Button
								variant="ghost"
								size="sm"
								className="text-muted-foreground-2 text-sm"
								onClick={addIcon}
							>
								<Smile />
								Add icon
							</Button>
						) : null}
						{!hasCover ? (
							<Button
								variant="ghost"
								size="sm"
								className={cn('text-muted-foreground-2 text-sm', hasIcon && '-ml-2')}
								onClick={() =>
									onSet('cover', COVERS[Math.floor(Math.random() * COVERS.length)]?.name ?? null)
								}
							>
								<ImageIcon />
								Add cover
							</Button>
						) : null}
					</div>
				)}
			</div>
			{children}
		</div>
	);
};

interface TPageHeaderProps {
	icon: string | null;
	hasCover: boolean;
	readOnly: boolean;
	onSet: (name: 'icon' | 'cover', value: string | null) => void;
	/** The title and anything else under the icon */
	children: React.ReactNode;
}

/** A cover across the whole page, above its column, with Change cover and Remove on hover */
export const PageCover: React.FC<TPageCoverProps> = (props) => {
	const { path, cover, readOnly, onSet } = props;
	const workspace = useWorkspace();
	const file = imagePath(path, cover);
	const preset = coverStyle(cover);
	return (
		<div
			className="group/cover relative h-[30vh] max-h-[280px] min-h-[160px] w-full"
			style={preset ?? undefined}
		>
			{preset == null && file != null ? (
				<img
					src={workspace.mediaUrl(file)}
					alt=""
					className="size-full object-cover"
					draggable={false}
				/>
			) : null}
			{!readOnly ? (
				<div className="absolute right-12 bottom-3 flex gap-px opacity-0 transition-opacity duration-150 group-hover/cover:opacity-100 focus-within:opacity-100">
					<Popover>
						<PopoverTrigger
							render={<Button size="xs" variant="solid" className="rounded-r-none" />}
						>
							Change cover
						</PopoverTrigger>
						<PopoverContent align="end" className="w-[340px] p-2">
							<PopoverLabel className="px-1">Colors and gradients</PopoverLabel>
							<div className="grid grid-cols-4 gap-1.5 p-1">
								{COVERS.map((c) => (
									<button
										key={c.name}
										type="button"
										aria-label={c.label}
										onClick={() => onSet('cover', c.name)}
										className={cn(
											'h-12 rounded-md shadow-[inset_0_0_0_0.5px_var(--border-2)] transition-transform duration-100 active:scale-97',
											c.name === cover && 'ring-ring ring-2 ring-offset-1'
										)}
										style={{ background: c.background }}
									/>
								))}
							</div>
						</PopoverContent>
					</Popover>
					<Button
						size="xs"
						variant="solid"
						className="rounded-l-none"
						onClick={() => onSet('cover', null)}
					>
						Remove
					</Button>
				</div>
			) : null}
		</div>
	);
};

interface TPageCoverProps {
	path: string;
	cover: string;
	readOnly: boolean;
	onSet: TPageHeaderProps['onSet'];
}
