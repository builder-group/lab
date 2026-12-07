import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import {
	EmojiPicker as Picker,
	type EmojiData,
	type EmojiDataResolver,
	type EmojiPickerListComponents,
	type SkinTone
} from 'frimousse';
import React from 'react';
import { deviceRecord, isListOf, isOneOf, isString } from '@/environment';
import { capitalize, cn, focusOnMount } from '@/lib';
import {
	CarrotIcon,
	FlagIcon,
	HeartIcon,
	LeafIcon,
	LightbulbIcon,
	PlaneIcon,
	ShuffleIcon,
	SmileIcon,
	VolleyballIcon,
	type TIcon
} from '../display/icons';
import { Tooltip } from '../overlay';
import { Button, IconButton } from './Button';
import { inputVariants } from './Input';

/**
 * Notion's emoji picker: a filter field, a random pick, the skin tone and Remove on top, the emoji picked last on
 * this device, then the emoji by category, with Notion's bar of categories at the foot, which jumps to one and marks
 * the one in view. With `upload`, tabs for Emoji and Upload lead it, with Remove beside them. The emoji data ships
 * with the app, so it works offline.
 */
export const EmojiPicker: React.FC<TEmojiPickerProps> = (props) => {
	const { onPick: onPickProp, onRemove, upload, className } = props;
	const [tab, setTab] = React.useState<'emoji' | 'upload'>('emoji');
	const [query, setQuery] = React.useState('');
	// Live, so a picker reopened before it finished closing shows the emoji just picked
	const recent = useFeatureState($recentEmoji);
	const [skinTone] = React.useState(SKIN_TONE.read);
	const viewportRef = React.useRef<HTMLDivElement>(null);
	const onPick = (emoji: string): void => {
		rememberEmoji(emoji);
		onPickProp(emoji);
	};
	const remove =
		onRemove != null ? (
			<Button size="regular" variant="ghost" className="shrink-0" onClick={onRemove}>
				Remove
			</Button>
		) : null;
	const picker = (
		<Picker.Root
			className={cn('flex min-h-0 flex-1 flex-col', upload == null && className)}
			columns={COLUMNS}
			skinTone={skinTone}
			resolveEmojiData={resolveEmojiData}
			onEmojiSelect={({ emoji }) => onPick(emoji)}
		>
			<Picker.SkinTone>{({ skinTone: tone }) => <RememberSkinTone tone={tone} />}</Picker.SkinTone>
			<div className="flex items-center gap-1 p-1.5 pb-1">
				<Picker.Search
					// Focused without scrolling, so a picker drawn in a page, as on Settings › Components, doesn't move it
					ref={focusOnMount}
					placeholder="Filter…"
					aria-label="Filter emoji"
					onInput={(event) => setQuery(event.currentTarget.value)}
					className={cn(
						inputVariants({ size: 'large' }),
						'[&::-webkit-search-cancel-button]:hidden'
					)}
				/>
				<Tooltip content="Skin tone">
					<Picker.SkinToneSelector
						aria-label="Skin tone"
						className="hover:bg-fill-hover flex size-7 shrink-0 items-center justify-center rounded text-base leading-none"
					/>
				</Tooltip>
				<Tooltip content="Random">
					<Button
						size="regular"
						variant="ghost"
						className="size-7 shrink-0 px-0"
						aria-label="Random emoji"
						onClick={() => void randomEmoji().then(onPick)}
					>
						<ShuffleIcon />
					</Button>
				</Tooltip>
				{upload == null ? remove : null}
			</div>
			{query === '' && recent.length > 0 ? (
				<div role="group" aria-label="Recent" className="shrink-0">
					<div className="text-subtle flex h-(--h-row) items-center px-2.5 text-xs font-medium">
						Recent
					</div>
					<div className="flex px-1.5">
						{recent.map((emoji) => (
							<button
								key={emoji}
								type="button"
								aria-label={emoji}
								onClick={() => onPick(emoji)}
								className="hover:bg-fill-hover flex size-8 items-center justify-center rounded text-xl leading-none"
							>
								{emoji}
							</button>
						))}
					</div>
				</div>
			) : null}
			<Picker.Viewport ref={viewportRef} className="relative min-h-0 flex-1 outline-none">
				<Picker.Loading className="text-subtle absolute inset-0 flex items-center justify-center text-sm">
					Loading…
				</Picker.Loading>
				<Picker.Empty className="text-subtle absolute inset-0 flex items-center justify-center text-sm">
					No emoji found
				</Picker.Empty>
				<Picker.List className="pb-1.5 select-none" components={LIST_COMPONENTS} />
			</Picker.Viewport>
			{/* A search lists only what matches, so there is nothing to jump between */}
			{query === '' ? <CategoryBar viewportRef={viewportRef} /> : null}
		</Picker.Root>
	);
	if (upload == null) {
		return (
			<div className={cn('flex h-(--h-picker) w-(--w-picker) flex-col', className)}>{picker}</div>
		);
	}
	return (
		<div className={cn('flex h-(--h-picker) w-(--w-picker) flex-col', className)}>
			<div
				role="tablist"
				className="border-separator flex h-10 shrink-0 items-center gap-0.5 border-b-[0.5px] px-1.5"
			>
				{TABS.map(({ value, label }) => (
					<Button
						key={value}
						role="tab"
						size="regular"
						variant="ghost"
						aria-selected={tab === value}
						data-selected={tab === value ? '' : undefined}
						onClick={() => setTab(value)}
					>
						{label}
					</Button>
				))}
				<span className="flex-1" />
				{remove}
			</div>
			{tab === 'emoji' ? (
				picker
			) : (
				<div role="tabpanel" className="flex min-h-0 flex-1 flex-col p-3">
					{upload}
				</div>
			)}
		</div>
	);
};

export interface TEmojiPickerProps {
	onPick: (emoji: string) => void;
	/** Shows Remove, for clearing an icon that is set */
	onRemove?: () => void;
	/** The Upload tab's content, such as a button that picks an image */
	upload?: React.ReactNode;
	className?: string;
}

const TABS = [
	{ value: 'emoji', label: 'Emoji' },
	{ value: 'upload', label: 'Upload' }
] as const;

const COLUMNS = 10;

// The emoji picked last on this device and the skin tone chosen, never written to a workspace
const RECENT_EMOJI = deviceRecord<string[]>({
	name: 'recent-emoji',
	version: 1,
	is: isListOf(isString),
	fallback: []
});
const SKIN_TONE = deviceRecord<SkinTone>({
	name: 'emoji-skin-tone',
	version: 1,
	is: isOneOf(['none', 'light', 'medium-light', 'medium', 'medium-dark', 'dark']),
	fallback: 'none'
});

const $recentEmoji = createState<readonly string[]>(RECENT_EMOJI.read().slice(0, COLUMNS));

function rememberEmoji(emoji: string): void {
	const next = [emoji, ...$recentEmoji.get().filter((item) => item !== emoji)].slice(0, COLUMNS);
	$recentEmoji.set(next);
	RECENT_EMOJI.write(next);
}

/** Keeps the skin tone the selector cycles to, for the next time the picker opens */
const RememberSkinTone: React.FC<{ tone: SkinTone }> = (props) => {
	const { tone } = props;
	React.useEffect(() => SKIN_TONE.write(tone), [tone]);
	return null;
};

/**
 * The list's categories in Notion's order and words, each from emojibase's groups: People holds the smileys too, as
 * Notion's does, and the skin tone components show in no category
 */
const CATEGORIES: readonly { label: string; icon: TIcon; groups: readonly number[] }[] = [
	{ label: 'People', icon: SmileIcon, groups: [0, 1] },
	{ label: 'Animals & nature', icon: LeafIcon, groups: [3] },
	{ label: 'Food & drink', icon: CarrotIcon, groups: [4] },
	{ label: 'Activities', icon: VolleyballIcon, groups: [6] },
	{ label: 'Travel & places', icon: PlaneIcon, groups: [5] },
	{ label: 'Objects', icon: LightbulbIcon, groups: [7] },
	{ label: 'Symbols', icon: HeartIcon, groups: [8] },
	{ label: 'Flags', icon: FlagIcon, groups: [9] }
];

/**
 * Notion's bar of categories under the list: a click jumps the list to a category, and the category at the list's
 * top is marked as it scrolls. A toolbar, so Tab stops once on the marked one and ← and → move between them. Recent
 * has no button, since Kioku's recent emoji stay in view above the list.
 */
const CategoryBar: React.FC<{ viewportRef: React.RefObject<HTMLDivElement | null> }> = (props) => {
	const { viewportRef } = props;
	const [current, setCurrent] = React.useState(0);
	const buttonsRef = React.useRef<(HTMLButtonElement | null)[]>([]);

	// The category whose part of the list holds the viewport's top line
	React.useEffect(() => {
		const viewport = viewportRef.current;
		if (viewport == null) {
			return;
		}
		let frame = 0;
		const onScroll = (): void => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				const top = viewport.getBoundingClientRect().top;
				let index = 0;
				for (const part of categoryParts(viewport)) {
					if (part.element.getBoundingClientRect().top - top <= 1) {
						index = Math.max(index, part.index);
					}
				}
				setCurrent(index);
			});
		};
		viewport.addEventListener('scroll', onScroll, { passive: true });
		return () => {
			cancelAnimationFrame(frame);
			viewport.removeEventListener('scroll', onScroll);
		};
	}, [viewportRef]);

	const jump = (index: number): void => {
		const viewport = viewportRef.current;
		const part = viewport != null ? categoryParts(viewport).find((p) => p.index === index) : null;
		if (viewport == null || part == null) {
			return;
		}
		viewport.scrollTop +=
			part.element.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
		setCurrent(index);
	};

	const onKeyDown = (event: React.KeyboardEvent): void => {
		const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
		const focused = buttonsRef.current.findIndex((button) => button === document.activeElement);
		if (step === 0 || focused < 0) {
			return;
		}
		event.preventDefault();
		buttonsRef.current[(focused + step + CATEGORIES.length) % CATEGORIES.length]?.focus();
	};

	return (
		<div
			role="toolbar"
			aria-label="Emoji categories"
			onKeyDown={onKeyDown}
			className="border-separator flex shrink-0 items-center justify-between border-t-[0.5px] px-1.5 py-1"
		>
			{CATEGORIES.map((category, index) => (
				<IconButton
					key={category.label}
					ref={(button) => {
						buttonsRef.current[index] = button;
					}}
					label={category.label}
					size="regular"
					tabIndex={index === current ? 0 : -1}
					aria-current={index === current ? 'true' : undefined}
					data-selected={index === current ? '' : undefined}
					onClick={() => jump(index)}
				>
					<category.icon />
				</IconButton>
			))}
		</div>
	);
};

/** The list's part of each category, by its place in `CATEGORIES`, from the labels its headers carry */
function categoryParts(viewport: HTMLElement): { index: number; element: HTMLElement }[] {
	return [...viewport.querySelectorAll<HTMLElement>('[data-emoji-category]')].flatMap((header) => {
		const index = CATEGORIES.findIndex((c) => c.label === header.dataset['emojiCategory']);
		// The header is sticky inside its category's part, which keeps its place in the list
		const element = header.closest<HTMLElement>('[frimousse-category]');
		return index >= 0 && element != null ? [{ index, element }] : [];
	});
}

const LIST_COMPONENTS: EmojiPickerListComponents = {
	CategoryHeader: ({ category, ...rest }) => (
		<div
			data-emoji-category={category.label}
			className="bg-overlay text-subtle flex h-(--h-row) items-center px-2.5 text-xs font-medium"
			{...rest}
		>
			{category.label}
		</div>
	),
	Row: ({ children, ...rest }) => (
		<div className="scroll-my-1.5 px-1.5" {...rest}>
			{children}
		</div>
	),
	Emoji: ({ emoji, ...rest }) => (
		<button
			className="data-active:bg-fill-selected flex size-8 items-center justify-center rounded text-xl leading-none"
			{...rest}
		>
			{emoji.emoji}
		</button>
	)
};

// Emoji newer than this may not render on the macOS versions Kioku runs on
const MAX_EMOJI_VERSION = 16;

let loading: Promise<EmojiData> | null = null;

/** Builds frimousse's data from the bundled emojibase files, loaded on first use, in the shape its CDN loader makes */
const resolveEmojiData: EmojiDataResolver = () => {
	loading ??= (async () => {
		const [{ default: emojis }, { default: messages }] = await Promise.all([
			import('emojibase-data/en/data.json'),
			import('emojibase-data/en/messages.json')
		]);
		const flags = messages.subgroups.find((s) => s.key === 'country-flag')?.order;
		const toneNames = ['light', 'medium-light', 'medium', 'medium-dark', 'dark'] as const;
		return {
			locale: 'en',
			categories: CATEGORIES.map((category, index) => ({ index, label: category.label })),
			skinTones: Object.fromEntries(
				messages.skinTones.map((tone) => [tone.key, capitalize(tone.message)])
			) as EmojiData['skinTones'],
			emojis: emojis
				.flatMap((e) => {
					const category = CATEGORIES.findIndex(
						(c) => e.group != null && c.groups.includes(e.group)
					);
					return category >= 0 && e.version <= MAX_EMOJI_VERSION ? [{ e, category }] : [];
				})
				.map(({ e, category }) => ({
					emoji: e.emoji,
					category,
					label: capitalize(e.label),
					version: e.version,
					tags: e.tags ?? [],
					countryFlag: flags != null && e.subgroup === flags ? true : undefined,
					skins: skinsOf(e.skins, toneNames)
				}))
		};
	})();
	return loading;
};

/**
 * The emoji whose name or tags match `query`, from the picker's own data, best first: a name starting with it, then
 * a word of the name, then a tag. For the editor's `:` suggestions, as Notion's `:smi` shows.
 */
export async function matchEmoji(
	query: string,
	limit: number
): Promise<{ emoji: string; label: string }[]> {
	const needle = query.trim().toLowerCase();
	if (needle === '') {
		return [];
	}
	const data = await resolveEmojiData('en', {});
	const scored = data.emojis.flatMap((e) => {
		const label = e.label.toLowerCase();
		const score = label.startsWith(needle)
			? 3
			: label.split(/[\s-]+/).some((word) => word.startsWith(needle))
				? 2
				: e.tags.some((tag) => tag.startsWith(needle))
					? 1
					: 0;
		return score > 0 ? [{ emoji: e.emoji, label: e.label, score }] : [];
	});
	// Stable, so emoji that score alike keep the picker's order
	return scored
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map(({ emoji, label }) => ({ emoji, label }));
}

/** Any emoji, as Notion's "Add icon" picks one */
export async function randomEmoji(): Promise<string> {
	const data = await resolveEmojiData('en', {});
	return data.emojis[Math.floor(Math.random() * data.emojis.length)]?.emoji ?? '📄';
}

function skinsOf(
	skins: { emoji: string; tone?: number | number[] }[] | undefined,
	names: readonly (keyof EmojiData['skinTones'])[]
): EmojiData['skinTones'] | undefined {
	const single = skins?.filter((s) => typeof s.tone === 'number');
	if (single == null || single.length === 0) {
		return undefined;
	}
	return Object.fromEntries(
		single.map((s) => [names[(s.tone as number) - 1], s.emoji])
	) as EmojiData['skinTones'];
}
