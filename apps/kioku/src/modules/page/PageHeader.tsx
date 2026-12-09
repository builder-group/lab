import React from 'react';
import {
	Button,
	EmojiPicker,
	ImageIcon,
	Input,
	Popover,
	PopoverContent,
	PopoverLabel,
	PopoverTrigger,
	randomEmoji,
	SmileIcon,
	Toolbar,
	UploadIcon
} from '@/components';
import { cn } from '@/lib';
import {
	COVERS,
	coverStyle,
	iconBase,
	IconGlyph,
	useWorkspace,
	type TPageIcon
} from '../workspace';
import { useImageUpload } from './image-upload';

/**
 * The top of a page as in Notion: an icon, and on hover "Add icon" and "Add cover". Both are frontmatter keys,
 * `icon:` and `cover:`, so they travel with the file. The cover itself is `PageCover`, placed above the page's
 * column since it spans the whole width. A page's icon, Notion's 78px, sits above its title and a database's 32px
 * icon beside it, so a database's table starts high, as in Notion. On a page the hover actions take a line of their
 * own above the title, under the icon when there is one, as tall whether shown or not, so they never push the title
 * down and leave Notion's room between the icon and the title. Add icon opens the picker on the emoji it picked.
 * They are the library's ghost buttons at the regular size, as every control in a page is, on the row Notion keeps.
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
		onSetIcon,
		children
	} = props;
	const top = isTight ? 'pt-2' : 'pt-4';
	const [isPickingIcon, setIsPickingIcon] = React.useState(false);
	// Each opening a fresh picker, with an empty filter and the recent emoji, also one reopened as it fades out
	const [pickerKey, setPickerKey] = React.useState(0);
	const showPicker = (isOpen: boolean): void => {
		if (isOpen && !isPickingIcon) {
			setPickerKey((key) => key + 1);
		}
		setIsPickingIcon(isOpen);
	};
	const hasIcon = icon != null;
	const isInline = layout === 'inline';
	const upload = useImageUpload(iconBase(owner), 'Upload icon', (value) => {
		onSetIcon({ value, isFile: true });
		setIsPickingIcon(false);
	});

	// Notion's Add icon: a random emoji at once, with the picker open on it to choose another
	const addIcon = (): void => {
		void randomEmoji().then((emoji) => {
			onSetIcon({ value: emoji, isFile: false });
			showPicker(true);
		});
	};

	const iconPicker = hasIcon ? (
		<Popover open={isPickingIcon} onOpenChange={showPicker}>
			<PopoverTrigger
				disabled={readOnly}
				aria-label="Change icon"
				className={cn(
					'hover:bg-fill-hover -ml-1 flex shrink-0 items-center justify-center rounded p-1 transition-colors duration-100 disabled:hover:bg-transparent'
				)}
			>
				<IconGlyph icon={icon} owner={owner} size={isInline ? 'title' : 'header'} />
			</PopoverTrigger>
			<PopoverContent className="p-0">
				<EmojiPicker
					key={pickerKey}
					onPick={(emoji) => {
						onSetIcon({ value: emoji, isFile: false });
						setIsPickingIcon(false);
					}}
					onRemove={() => {
						onSetIcon(null);
						setIsPickingIcon(false);
					}}
					upload={
						<div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
							<Button variant="solid" onClick={upload.pick}>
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
			<div
				// size: Notion's 28px line of Add icon and Add cover above the title
				className="flex h-(--h-row) items-center gap-0.5 opacity-0 transition-opacity duration-100 group-hover/header:opacity-100 focus-within:opacity-100"
			>
				{!hasIcon ? (
					<Button variant="ghost" onClick={addIcon}>
						<SmileIcon />
						Add icon
					</Button>
				) : null}
				{!hasCover ? (
					<Button
						variant="ghost"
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
			{hasIcon && isInline ? (
				<div className={cn('flex items-center gap-2', top)}>
					{iconPicker}
					<div className="min-w-0 flex-1">{children}</div>
					{actions}
				</div>
			) : (
				<>
					{hasIcon ? (
						// Over a cover's bottom edge, as in Notion: positioned, since the cover is, so it draws on top, and as
						// wide as the icon only, so the cover's controls beside it stay in reach
						<div className={cn('flex w-fit', hasCover ? 'relative z-[1] -mt-8' : top)}>
							{iconPicker}
						</div>
					) : null}
					{/* Add icon and Add cover take a line above the title, under the icon, as tall whether shown or not,
					    on a page and in the peek alike, as Notion's */}
					<div className={cn('-ml-2', hasIcon ? 'pt-2' : hasCover ? 'pt-3' : top)}>
						{actions ?? (
							<div
								// size: Notion's 28px line of Add icon and Add cover, kept while they hide
								className="h-(--h-row)"
							/>
						)}
					</div>
					{children}
				</>
			)}
		</div>
	);
};

interface TPageHeaderProps {
	/** The page's path, or a database's folder, which an image icon is relative to */
	owner: string;
	icon: TPageIcon | null;
	hasCover: boolean;
	readOnly: boolean;
	/** `inline` puts the icon beside the title, as on a database's page */
	layout?: 'stacked' | 'inline';
	/** Less room above, as in the peek and on a database's page, whose titles sit close under their bar as in Notion's */
	isTight?: boolean;
	/** Sets the cover or where it is cut */
	onSet: (name: THeaderKey, value: string | number | null) => void;
	/** Sets the icon: an emoji picked, a file just uploaded, or none */
	onSetIcon: (icon: TPageIcon | null) => void;
	/** The title and anything else under the icon */
	children: React.ReactNode;
}

/**
 * A cover across the whole page, above its column, with Change cover, Reposition for an image and Remove on hover, on
 * a toolbar as an image's tools are.
 * Reposition drags the image up or down inside the cover, or moves it with ↑ and ↓, until Save position;
 * `cover_position` keeps where, from 0 for the image's top to 1 for its bottom. Change cover offers the built-in
 * colors, an upload and an image's web address, which must be `https:` to load under the window's content security
 * policy. In dark mode the cover is dimmed, so a bright image doesn't glare above the dark page.
 */
export const PageCover: React.FC<TPageCoverProps> = (props) => {
	const { path, cover, position = null, readOnly, isInPeek = false, onSet } = props;
	const workspace = useWorkspace();
	const [isOpen, setIsOpen] = React.useState(false);
	// While repositioning, the position shown, which Save position keeps
	const [draft, setDraft] = React.useState<number | null>(null);
	const imageRef = React.useRef<HTMLImageElement>(null);
	const dragRef = React.useRef<{ y: number; from: number } | null>(null);
	const preset = coverStyle(cover);
	const src = preset != null ? null : (workspace.media.url(path, cover) ?? webImage(cover));
	const isRepositioning = draft != null;
	const shown = draft ?? position ?? 0.5;
	const upload = useImageUpload(path, 'Upload cover', (value) => {
		onSet('cover', value);
		setIsOpen(false);
	});

	const save = (): void => {
		if (draft != null) {
			onSet('cover_position', Math.round(draft * 1000) / 1000);
		}
		setDraft(null);
	};
	// How far the image reaches past the cover's top and bottom, which a drag moves through
	const overflow = (): number => {
		const image = imageRef.current;
		if (image == null || image.naturalWidth === 0) {
			return 0;
		}
		const height = (image.clientWidth * image.naturalHeight) / image.naturalWidth;
		return Math.max(0, height - image.clientHeight);
	};

	return (
		// Notion's cover: 30% of the window, between 160 and 280px, and 190px in a peek, so its properties stay in view
		<div
			data-page-cover=""
			className={cn(
				'group/cover relative w-full',
				// size: Notion's cover heights, in the peek and on a page
				// eslint-disable-next-line design/no-raw-px -- Notion's sizes, above
				isInPeek ? 'h-[190px]' : 'h-[30vh] max-h-[280px] min-h-[160px]'
			)}
		>
			{upload.input}
			<div
				className={cn(
					"absolute inset-0 overflow-hidden dark:brightness-[0.85] dark:after:absolute dark:after:inset-0 dark:after:bg-black/10 dark:after:content-['']",
					isRepositioning && 'cursor-move touch-none'
				)}
				style={preset ?? undefined}
				onPointerDown={(event) => {
					if (!isRepositioning) {
						return;
					}
					event.currentTarget.setPointerCapture(event.pointerId);
					dragRef.current = { y: event.clientY, from: shown };
				}}
				onPointerMove={(event) => {
					const start = dragRef.current;
					const room = overflow();
					if (start == null || room === 0) {
						return;
					}
					setDraft(clamp01(start.from - (event.clientY - start.y) / room));
				}}
				onPointerUp={() => {
					dragRef.current = null;
				}}
			>
				{src != null ? (
					<img
						ref={imageRef}
						src={src}
						alt=""
						className="size-full object-cover select-none"
						style={{ objectPosition: `50% ${shown * 100}%` }}
						draggable={false}
					/>
				) : null}
				{isRepositioning ? (
					<div className="pointer-events-none absolute inset-0 flex items-center justify-center">
						<span className="rounded bg-black/50 px-2 py-1 text-xs font-medium text-white">
							Drag image to reposition
						</span>
					</div>
				) : null}
			</div>
			{readOnly ? null : isRepositioning ? (
				<Toolbar aria-label="Cover" className={COVER_TOOLS}>
					<Button
						variant="ghost"
						autoFocus
						onClick={save}
						onKeyDown={(event) => {
							if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
								event.preventDefault();
								setDraft(clamp01(shown + (event.key === 'ArrowUp' ? 0.05 : -0.05)));
							}
							if (event.key === 'Escape') {
								event.stopPropagation();
								setDraft(null);
							}
						}}
					>
						Save position
					</Button>
					<Button variant="ghost" onClick={() => setDraft(null)}>
						Cancel
					</Button>
				</Toolbar>
			) : (
				<Toolbar
					aria-label="Cover"
					className={cn(
						COVER_TOOLS,
						'opacity-0 transition-opacity duration-100 group-hover/cover:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100'
					)}
				>
					<Popover open={isOpen} onOpenChange={setIsOpen}>
						<PopoverTrigger render={<Button variant="ghost" />}>Change cover</PopoverTrigger>
						<PopoverContent align="end" className="w-(--w-picker) p-(--popover-inset)">
							<div className="flex items-center justify-between gap-2 pr-0.5">
								<PopoverLabel className="px-1">Colors and gradients</PopoverLabel>
								<Button variant="ghost" onClick={upload.pick}>
									<UploadIcon />
									Upload…
								</Button>
							</div>
							<div className="grid grid-cols-4 gap-1.5 p-1">
								{COVERS.map((c) => (
									<Button
										key={c.name}
										variant="bare"
										size="auto"
										aria-label={c.label}
										onClick={() => onSet('cover', c.name)}
										// As wide as its cell of the grid
										className={cn(
											// size: a cover's preview tile, Notion's, no control
											'h-12 w-auto shadow-[inset_0_0_0_0.5px_var(--separator)] transition-transform active:scale-97',
											c.name === cover && 'ring-primary ring-2 ring-offset-1'
										)}
										style={{ background: c.background }}
									/>
								))}
							</div>
							<CoverLink
								onPick={(url) => {
									onSet('cover', url);
									setIsOpen(false);
								}}
							/>
						</PopoverContent>
					</Popover>
					{src != null ? (
						<Button variant="ghost" onClick={() => setDraft(shown)}>
							Reposition
						</Button>
					) : null}
					<Button variant="ghost" onClick={() => onSet('cover', null)}>
						Remove
					</Button>
				</Toolbar>
			)}
		</div>
	);
};

interface TPageCoverProps {
	/** The page's file, or a database's `database.yaml`, which an image cover is relative to */
	path: string;
	cover: string;
	/** `cover_position`, from 0 for the image's top to 1 for its bottom; the middle without one */
	position?: number | null;
	readOnly: boolean;
	/** In a peek, where it is Notion's 190px so the row's properties show under it */
	isInPeek?: boolean;
	onSet: TPageHeaderProps['onSet'];
}

/*
 * The cover's actions, a toolbar of the library's over the cover's bottom-right corner, as an image's tools sit over
 * the image: the overlay's surface reads on any cover, light or dark, where a push button's see-through fill wouldn't
 */
const COVER_TOOLS = 'absolute right-12 bottom-3';

/** The keys of a page's or database's header: its icon, its cover and where the cover's image is cut */
export type THeaderKey = 'cover' | 'cover_position';

/** An image's web address as a cover: `https:` only, which the window's content security policy loads */
const CoverLink: React.FC<{ onPick: (url: string) => void }> = (props) => {
	const { onPick } = props;
	const [text, setText] = React.useState('');
	const [isRefused, setIsRefused] = React.useState(false);
	const submit = (): void => {
		const url = webImage(text.trim());
		setIsRefused(url == null);
		if (url != null) {
			onPick(url);
		}
	};
	return (
		<form
			className="flex flex-col gap-1 px-1 pt-1.5"
			onSubmit={(event) => {
				event.preventDefault();
				submit();
			}}
		>
			<PopoverLabel className="px-0">Link</PopoverLabel>
			<div className="flex gap-1.5">
				<Input
					value={text}
					placeholder="Paste an image link…"
					aria-label="Image link"
					aria-invalid={isRefused || undefined}
					onChange={(event) => {
						setText(event.currentTarget.value);
						setIsRefused(false);
					}}
				/>
				<Button type="submit" disabled={text.trim() === ''}>
					Add
				</Button>
			</div>
			{isRefused ? (
				<p className="text-error-ink text-xs">Use a link that starts with https://</p>
			) : null}
		</form>
	);
};

/** `text` when it is an `https:` address, the only web images the window loads */
function webImage(text: string): string | null {
	try {
		return new URL(text).protocol === 'https:' ? text : null;
	} catch {
		return null;
	}
}

/** A page's `cover_position`, `null` when it isn't a number */
export function coverPosition(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? clamp01(value) : null;
}

function clamp01(value: number): number {
	return Math.min(1, Math.max(0, value));
}
