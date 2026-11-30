import React from 'react';
import {
	Button,
	EmojiPicker,
	ImageIcon,
	Popover,
	PopoverContent,
	PopoverLabel,
	PopoverTrigger,
	randomEmoji,
	SmileIcon,
	UploadIcon
} from '@/components';
import { cn } from '@/lib';
import { COVERS, coverStyle, iconBase, IconGlyph, imagePath, useWorkspace } from '../workspace';
import { useImageUpload } from './image-upload';

/**
 * The top of a page as in Notion: an icon, and on hover "Add icon" and "Add cover". Both are frontmatter keys,
 * `icon:` and `cover:`, so they travel with the file. The cover itself is `PageCover`, placed above the page's
 * column since it spans the whole width. A page's 56px icon sits above its title and a database's 32px icon
 * beside it, so a page's text and a database's table start high, as in Notion. The hover actions sit beside an
 * icon rather than above it, so they never push the title down.
 */
export const PageHeader: React.FC<TPageHeaderProps> = (props) => {
	const {
		owner,
		icon,
		hasCover,
		readOnly,
		layout = 'stacked',
		isTight = false,
		onSet,
		children
	} = props;
	const top = isTight ? 'pt-2' : 'pt-4';
	const [isPickingIcon, setIsPickingIcon] = React.useState(false);
	const hasIcon = icon != null;
	const isInline = layout === 'inline';
	const upload = useImageUpload(iconBase(owner), 'Upload icon', (value) => {
		onSet('icon', value);
		setIsPickingIcon(false);
	});

	const addIcon = (): void => {
		void randomEmoji().then((emoji) => onSet('icon', emoji));
	};

	const iconPicker = hasIcon ? (
		<Popover open={isPickingIcon} onOpenChange={setIsPickingIcon}>
			<PopoverTrigger
				disabled={readOnly}
				aria-label="Change icon"
				className={cn(
					'hover:bg-base-content/7 flex shrink-0 items-center justify-center rounded-lg transition-colors duration-100 disabled:hover:bg-transparent',
					isInline ? '-ml-1 size-10' : '-ml-1 size-16'
				)}
			>
				<IconGlyph icon={icon} owner={owner} size={isInline ? 'title' : 'header'} />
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
								<UploadIcon />
								Upload an image
							</Button>
							<p className="text-subtle max-w-60 text-xs">
								PNG, JPG, GIF, SVG or WebP. Square images of 280 by 280 pixels look best.
							</p>
						</div>
					}
				/>
			</PopoverContent>
		</Popover>
	) : null;

	const actions =
		readOnly || (hasIcon && hasCover) ? null : (
			<div className="flex h-7 items-center gap-0.5 opacity-0 transition-opacity duration-100 group-hover/header:opacity-100 focus-within:opacity-100">
				{!hasIcon ? (
					<Button variant="ghost" size="sm" className="text-subtle text-sm" onClick={addIcon}>
						<SmileIcon />
						Add icon
					</Button>
				) : null}
				{!hasCover ? (
					<Button
						variant="ghost"
						size="sm"
						className="text-subtle text-sm"
						onClick={() =>
							onSet('cover', COVERS[Math.floor(Math.random() * COVERS.length)]?.name ?? null)
						}
					>
						<ImageIcon />
						Add cover
					</Button>
				) : null}
			</div>
		);

	return (
		<div className="group/header">
			{upload.input}
			{/* Without an icon, Add icon and Add cover take a line above the title, as tall whether shown or not; in the
			    peek they show on hover at the title's right instead, so the title sits close under the peek's bar */}
			{!hasIcon && isTight && !hasCover ? (
				<div className="relative">
					<div className="absolute top-1 right-0 z-[1]">{actions}</div>
				</div>
			) : !hasIcon ? (
				<div className={cn('-ml-2', hasCover ? 'pt-3' : top)}>
					{actions ?? <div className="h-7" />}
				</div>
			) : null}
			{hasIcon && isInline ? (
				<div className={cn('flex items-center gap-2', top)}>
					{iconPicker}
					<div className="min-w-0 flex-1">{children}</div>
					{actions}
				</div>
			) : (
				<>
					{hasIcon ? (
						// Over a cover's bottom edge, as in Notion: positioned, since the cover is, so it draws on top
						<div className={cn('flex items-end gap-2', hasCover ? 'relative z-[1] -mt-8' : top)}>
							{iconPicker}
							{actions}
						</div>
					) : null}
					<div className={cn(hasIcon && 'mt-1')}>{children}</div>
				</>
			)}
		</div>
	);
};

interface TPageHeaderProps {
	/** The page's path, or a database's folder, which an image icon is relative to */
	owner: string;
	icon: string | null;
	hasCover: boolean;
	readOnly: boolean;
	/** `inline` puts the icon beside the title, as on a database's page */
	layout?: 'stacked' | 'inline';
	/** Less room above, as in the peek, whose title sits close under its bar as in Notion's */
	isTight?: boolean;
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
		// eslint-disable-next-line design/no-raw-px -- Notion's cover: 30% of the window, between 160 and 280px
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
						<PopoverContent align="end" className="w-(--w-picker) p-2">
							<div className="flex items-center justify-between gap-2 pr-0.5">
								<PopoverLabel className="px-1">Colors and gradients</PopoverLabel>
								<Button variant="ghost" size="xs" onClick={upload.pick}>
									<UploadIcon />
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
											'h-12 rounded shadow-[inset_0_0_0_0.5px_color-mix(in_oklab,var(--base-content)_13%,transparent)] transition-transform duration-100 active:scale-97',
											c.name === cover && 'ring-primary ring-2 ring-offset-1'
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
