import { ImageIcon, Smile, Upload } from 'lucide-react';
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
import { COVERS, coverStyle, iconBase, IconGlyph } from './icons';
import { useImageUpload } from './image-upload';
import { imagePath } from './media-path';
import { useWorkspace } from './WorkspaceProvider';

/**
 * The top of a page as in Notion: a large icon, and on hover "Add icon" and "Add cover" above the title. Both
 * are frontmatter keys, `icon:` and `cover:`, so they travel with the file. The cover itself is `PageCover`,
 * placed above the page's column since it spans the whole width. Without a cover the title sits 48px below the
 * top bar, or an icon 80px, like Notion's.
 */
export const PageHeader: React.FC<TPageHeaderProps> = (props) => {
	const { owner, icon, hasCover, readOnly, onSet, children } = props;
	const [isPickingIcon, setIsPickingIcon] = React.useState(false);
	const hasIcon = icon != null;
	const upload = useImageUpload(iconBase(owner), 'Upload icon', (value) => {
		onSet('icon', value);
		setIsPickingIcon(false);
	});

	const addIcon = (): void => {
		void randomEmoji().then((emoji) => onSet('icon', emoji));
	};

	return (
		<div className="group/header">
			{upload.input}
			<div
				className={cn(
					'relative',
					hasCover ? (hasIcon ? '-mt-[46px]' : 'pt-3') : hasIcon && 'pt-16'
				)}
			>
				{hasIcon ? (
					<Popover open={isPickingIcon} onOpenChange={setIsPickingIcon}>
						<PopoverTrigger
							disabled={readOnly}
							aria-label="Change icon"
							className="hover:bg-secondary -ml-1 flex size-[86px] items-center justify-center rounded-lg transition-colors duration-100 disabled:hover:bg-transparent"
						>
							<IconGlyph icon={icon} owner={owner} className="size-[72px] text-[72px]" />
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
								upload={
									<div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
										<Button variant="solid" size="base" onClick={upload.pick}>
											<Upload />
											Upload an image
										</Button>
										<p className="text-muted-foreground-2 max-w-60 text-xs">
											PNG, JPG, GIF, SVG or WebP. Square images of 280 by 280 pixels look best.
										</p>
									</div>
								}
							/>
						</PopoverContent>
					</Popover>
				) : null}
				{hasIcon && hasCover ? (
					<div className="h-2" />
				) : readOnly ? (
					// As tall as Add icon and Add cover, so the title stays put when the page turns read-only
					<div className={cn('h-8', hasIcon && 'mt-1')} />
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
	/** The page's path, or a database's folder, which an image icon is relative to */
	owner: string;
	icon: string | null;
	hasCover: boolean;
	readOnly: boolean;
	onSet: (name: 'icon' | 'cover', value: string | null) => void;
	/** The title and anything else under the icon */
	children: React.ReactNode;
}

/**
 * A cover across the whole page, above its column, with Change cover and Remove on hover. In dark mode it is
 * dimmed, so a bright image doesn't glare above the dark page.
 */
export const PageCover: React.FC<TPageCoverProps> = (props) => {
	const { path, cover, readOnly, onSet } = props;
	const workspace = useWorkspace();
	const [isOpen, setIsOpen] = React.useState(false);
	const file = imagePath(path, cover);
	const preset = coverStyle(cover);
	const upload = useImageUpload(path, 'Upload cover', (value) => {
		onSet('cover', value);
		setIsOpen(false);
	});
	return (
		<div className="group/cover relative h-[30vh] max-h-[280px] min-h-[160px] w-full">
			{upload.input}
			<div
				className="absolute inset-0 dark:brightness-[0.85] dark:after:absolute dark:after:inset-0 dark:after:bg-black/10 dark:after:content-['']"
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
			</div>
			{!readOnly ? (
				<div className="absolute right-12 bottom-3 flex gap-px opacity-0 transition-opacity duration-150 group-hover/cover:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100">
					<Popover open={isOpen} onOpenChange={setIsOpen}>
						<PopoverTrigger
							render={<Button size="xs" variant="solid" className="rounded-r-none" />}
						>
							Change cover
						</PopoverTrigger>
						<PopoverContent align="end" className="w-[340px] p-2">
							<div className="flex items-center justify-between gap-2 pr-0.5">
								<PopoverLabel className="px-1">Colors and gradients</PopoverLabel>
								<Button variant="ghost" size="xs" onClick={upload.pick}>
									<Upload />
									Upload…
								</Button>
							</div>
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
	/** The page's file, or a database's `database.yaml`, which an image cover is relative to */
	path: string;
	cover: string;
	readOnly: boolean;
	onSet: TPageHeaderProps['onSet'];
}
