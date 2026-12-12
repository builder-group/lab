import { mergeProps } from '@base-ui/react/merge-props';
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';
import { useRender } from '@base-ui/react/use-render';
import {
	EmojiPicker as Picker,
	type EmojiData,
	type EmojiDataResolver,
	type EmojiPickerListComponents,
	type SkinTone
} from 'frimousse';
import React from 'react';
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
import { OVERLAY_LABEL, ToolbarRoot } from '../internal';
import { Tab, TabTrack } from '../layout/Tabs';
import { cn } from '../lib/cn';
import { focusOnMount, wholeRowsHeight } from '../lib/popup-scroll';
import { capitalize } from '../lib/text';
import { Tooltip } from '../overlay/Tooltip';
import {
	useLibrary,
	useStoredSetting,
	useStoredState,
	type TSettingSpec,
	type TStoredSpec
} from '../provider/LibraryProvider';
import { Button, IconButton } from './Button';
import { inputVariants } from './Input';

/**
 * Notion's emoji picker, one header wherever it opens: a row of tabs, Emoji, and Upload with `upload`, Base UI's tabs
 * on the library's track, one Tab stop whose arrows choose a tab, with Remove at its end when there is an icon to remove; then a filter field, the skin tone and a random pick, the emoji picked last
 * on this device, and the emoji by category, with Notion's bar of categories at the foot, which jumps to one and marks
 * the one in view. The emoji data ships with the app, so it works offline.
 */
export const EmojiPicker: React.FC<TEmojiPickerProps> = (props) => {
	const { onPick: onPickProp, onRemove, upload, className } = props;
	const { labels } = useLibrary();
	const [tab, setTab] = React.useState<TTab>('emoji');
	const [query, setQuery] = React.useState('');
	const [recentStored, setRecent] = useStoredState(RECENT_EMOJI);
	const recent = recentStored.slice(0, COLUMNS);
	const [skinTone, setSkinTone] = useStoredSetting(SKIN_TONE);
	const viewportRef = React.useRef<HTMLDivElement>(null);
	const slack = useWholeRowsSlack(viewportRef, tab === 'emoji' && query === '', recent.length > 0);
	const onPick = (emoji: string): void => {
		setRecent([emoji, ...recent.filter((item) => item !== emoji)].slice(0, COLUMNS));
		onPickProp(emoji);
	};
	const remove =
		onRemove != null ? (
			<Button variant="ghost" className="shrink-0" onClick={onRemove}>
				{labels.remove}
			</Button>
		) : null;
	const picker = (
		<Picker.Root
			className="flex min-h-0 flex-1 flex-col"
			columns={COLUMNS}
			skinTone={skinTone}
			resolveEmojiData={resolveEmojiData}
			onEmojiSelect={({ emoji }) => onPick(emoji)}
		>
			<Picker.SkinTone>
				{({ skinTone: tone }) => <RememberSkinTone tone={tone} onChange={setSkinTone} />}
			</Picker.SkinTone>
			<div className="flex items-center gap-1 p-1.5 pb-1">
				<Picker.Search
					// Focused without scrolling, so a picker drawn in a page, as on Settings › Components, doesn't move it
					ref={focusOnMount}
					placeholder={labels.emoji.filterPlaceholder}
					aria-label={labels.emoji.filter}
					onInput={(event) => setQuery(event.currentTarget.value)}
					className={cn(
						inputVariants({ variant: 'filter' }),
						'[&::-webkit-search-cancel-button]:hidden'
					)}
				/>
				<Tooltip content={labels.emoji.skinTone}>
					<Picker.SkinToneSelector
						aria-label={labels.emoji.skinTone}
						className="hover:bg-fill-hover flex size-(--field-h) shrink-0 items-center justify-center rounded text-base leading-none"
					/>
				</Tooltip>
				<Tooltip content={labels.emoji.random}>
					<Button
						variant="ghost"
						className="size-(--field-h) shrink-0 px-0"
						aria-label={labels.emoji.randomLabel}
						onClick={() => void randomEmoji().then(onPick)}
					>
						<ShuffleIcon />
					</Button>
				</Tooltip>
			</div>
			{query === '' && recent.length > 0 ? (
				<div role="group" aria-label={labels.emoji.recent} className="shrink-0">
					<div className={cn(OVERLAY_LABEL, 'px-2.5')}>{labels.emoji.recent}</div>
					<div className="flex px-1.5">
						{recent.map((emoji) => (
							<EmojiCell
								key={emoji}
								aria-label={emoji}
								onClick={() => onPick(emoji)}
								className={cn(GRID_CELL, 'list-row-hover')}
							>
								{emoji}
							</EmojiCell>
						))}
					</div>
				</div>
			) : null}
			<Picker.Viewport ref={viewportRef} className="relative min-h-0 flex-1 outline-none">
				<Picker.Loading className="text-subtle absolute inset-0 flex items-center justify-center text-sm">
					{labels.loading}…
				</Picker.Loading>
				<Picker.Empty className="text-subtle absolute inset-0 flex items-center justify-center text-sm">
					{labels.emoji.noResults}
				</Picker.Empty>
				<Picker.List className="pb-1.5 select-none" components={LIST_COMPONENTS} />
			</Picker.Viewport>
			{/* A search lists only what matches, so there is nothing to jump between */}
			{query === '' ? <CategoryBar viewportRef={viewportRef} /> : null}
		</Picker.Root>
	);
	const tabs = upload == null ? TABS.slice(0, 1) : TABS;
	return (
		<TabsPrimitive.Root
			value={tab}
			onValueChange={(value: TTab) => setTab(value)}
			className={cn('flex h-(--h-picker) w-(--w-picker) flex-col', className)}
			style={slack > 0 ? { height: `calc(var(--h-picker) - ${String(slack)}px)` } : undefined}
		>
			<div className="border-separator flex h-10 shrink-0 items-center gap-0.5 border-b-[0.5px] px-1.5">
				{/* A tab is chosen as the arrows reach it, as a Mac's tabs are */}
				<TabsPrimitive.List activateOnFocus render={<TabTrack />}>
					{tabs.map((value) => (
						<TabsPrimitive.Tab key={value} value={value} render={<Tab isCurrent={tab === value} />}>
							{value === 'emoji' ? labels.emoji.emojiTab : labels.emoji.uploadTab}
						</TabsPrimitive.Tab>
					))}
				</TabsPrimitive.List>
				<span className="flex-1" />
				{remove}
			</div>
			{/* A panel is no Tab stop of its own, as what it holds is: the filter field, or Upload's button */}
			<TabsPrimitive.Panel
				value="emoji"
				tabIndex={-1}
				className="flex min-h-0 flex-1 flex-col outline-none"
			>
				{picker}
			</TabsPrimitive.Panel>
			{upload != null ? (
				<TabsPrimitive.Panel
					value="upload"
					tabIndex={-1}
					className="flex min-h-0 flex-1 flex-col p-3 outline-none"
				>
					{upload}
				</TabsPrimitive.Panel>
			) : null}
		</TabsPrimitive.Root>
	);
};

/**
 * One emoji of a grid or a row of emoji, the picker's and the `:` menu's in a page: a button by default, highlighted
 * as a list's row is, by `data-highlighted` where the keys move a highlight, or under the pointer with `list-row-hover`
 */
export const EmojiCell: React.FC<useRender.ComponentProps<'button'>> = (props) => {
	const { render, className, ...rest } = props;
	return useRender({
		defaultTagName: 'button',
		render,
		props: mergeProps<'button'>(
			{
				type: render == null ? 'button' : undefined,
				className: cn(
					'list-row flex size-8 shrink-0 items-center justify-center rounded text-xl leading-none',
					className
				)
			},
			rest
		)
	});
};

export interface TEmojiPickerProps {
	onPick: (emoji: string) => void;
	/** Shows Remove, for clearing an icon that is set */
	onRemove?: () => void;
	/** The Upload tab's content, such as a button that picks an image */
	upload?: React.ReactNode;
	className?: string;
}

const TABS = ['emoji', 'upload'] as const;
type TTab = (typeof TABS)[number];

const COLUMNS = 10;

// A cell of the picker's grid takes its share of the row, so the grid ends as far from either side of the picker
const GRID_CELL = 'w-1/10';

// The emoji picked last on this device and the skin tone chosen, kept through the library's storage
const RECENT_EMOJI: TStoredSpec<string[]> = {
	name: 'recent-emoji',
	version: 1,
	is: (value): value is string[] =>
		Array.isArray(value) && value.every((item) => typeof item === 'string'),
	fallback: []
};
const SKIN_TONES: readonly SkinTone[] = [
	'none',
	'light',
	'medium-light',
	'medium',
	'medium-dark',
	'dark'
];
const SKIN_TONE: TSettingSpec<SkinTone> = {
	name: 'emojiSkinTone',
	is: (value): value is SkinTone => SKIN_TONES.includes(value as SkinTone),
	fallback: 'none'
};

/**
 * How much shorter the picker is than `--h-picker`, so its grid ends on a whole row of emoji above the bar of
 * categories, as every list in a popup ends: measured once the rows show, again as the recent emoji come or go, and
 * kept while a search filters the list or the Upload tab shows, so the picker's height stays put while it is open
 */
function useWholeRowsSlack(
	viewportRef: React.RefObject<HTMLDivElement | null>,
	isMeasuring: boolean,
	hasRecent: boolean
): number {
	const [slack, setSlack] = React.useState(0);
	React.useLayoutEffect(() => {
		const viewport = viewportRef.current;
		if (viewport == null || !isMeasuring) {
			return;
		}
		const measure = (): void => {
			// Once the emoji have loaded and the grid is laid out at its top, the rows the picker opens on; the first row
			// is the one frimousse sizes rows by
			if (
				viewport.clientHeight === 0 ||
				viewport.scrollTop !== 0 ||
				viewport.querySelectorAll(EMOJI_ROWS).length < 2
			) {
				return;
			}
			// From the room the grid has at the picker's full height
			setSlack((current) => {
				const room = viewport.clientHeight + current;
				return Math.max(0, room - wholeRowsHeight(viewport, room, EMOJI_ROWS));
			});
		};
		measure();
		const mutations = new MutationObserver(measure);
		mutations.observe(viewport, { childList: true, subtree: true });
		const resizes = new ResizeObserver(measure);
		resizes.observe(viewport);
		return () => {
			mutations.disconnect();
			resizes.disconnect();
		};
	}, [viewportRef, isMeasuring, hasRecent]);
	return slack;
}

const EMOJI_ROWS = '[frimousse-row]';

/** Keeps the skin tone the selector cycles to, for the next time the picker opens */
const RememberSkinTone: React.FC<{ tone: SkinTone; onChange: (tone: SkinTone) => void }> = (
	props
) => {
	const { tone, onChange } = props;
	React.useEffect(() => onChange(tone), [tone, onChange]);
	return null;
};

/**
 * The list's categories in Notion's order and words, each from emojibase's groups: People holds the smileys too, as
 * Notion's does, and the skin tone components show in no category
 */
const CATEGORIES: readonly { id: string; icon: TIcon; groups: readonly number[] }[] = [
	{ id: 'people', icon: SmileIcon, groups: [0, 1] },
	{ id: 'nature', icon: LeafIcon, groups: [3] },
	{ id: 'food', icon: CarrotIcon, groups: [4] },
	{ id: 'activities', icon: VolleyballIcon, groups: [6] },
	{ id: 'travel', icon: PlaneIcon, groups: [5] },
	{ id: 'objects', icon: LightbulbIcon, groups: [7] },
	{ id: 'symbols', icon: HeartIcon, groups: [8] },
	{ id: 'flags', icon: FlagIcon, groups: [9] }
];

/**
 * Notion's bar of categories under the list: a click jumps the list to a category, and the category at the list's
 * top is marked as it scrolls. A toolbar, `ToolbarRoot`, so Tab stops once on it, on the marked one as the picker opens,
 * and ← and → move between them. Recent has no button, since Kioku's recent emoji stay in view above the list.
 */
const CategoryBar: React.FC<{ viewportRef: React.RefObject<HTMLDivElement | null> }> = (props) => {
	const { viewportRef } = props;
	const { labels } = useLibrary();
	const [current, setCurrent] = React.useState(0);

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

	return (
		<ToolbarRoot
			aria-label={labels.emoji.categories}
			className="border-separator flex shrink-0 items-center justify-between border-t-[0.5px] px-1.5 py-1"
		>
			{CATEGORIES.map((category, index) => (
				<IconButton
					key={category.id}
					label={labels.emoji.groups[index] ?? category.id}
					aria-current={index === current ? 'true' : undefined}
					isCurrent={index === current}
					onClick={() => jump(index)}
				>
					<category.icon />
				</IconButton>
			))}
		</ToolbarRoot>
	);
};

/** The list's part of each category, by its place in `CATEGORIES`, from the labels its headers carry */
function categoryParts(viewport: HTMLElement): { index: number; element: HTMLElement }[] {
	return [...viewport.querySelectorAll<HTMLElement>('[data-emoji-category]')].flatMap((header) => {
		const index = CATEGORIES.findIndex((c) => c.id === header.dataset['emojiCategory']);
		// The header is sticky inside its category's part, which keeps its place in the list
		const element = header.closest<HTMLElement>('[frimousse-category]');
		return index >= 0 && element != null ? [{ index, element }] : [];
	});
}

/** A category's name from the library's labels, by its id */
const CategoryName: React.FC<{ id: string }> = (props) => {
	const { labels } = useLibrary();
	const index = CATEGORIES.findIndex((category) => category.id === props.id);
	return labels.emoji.groups[index] ?? props.id;
};

const LIST_COMPONENTS: EmojiPickerListComponents = {
	CategoryHeader: ({ category, ...rest }) => (
		<div
			data-emoji-category={category.label}
			className={cn(OVERLAY_LABEL, 'bg-overlay px-2.5')}
			{...rest}
		>
			<CategoryName id={category.label} />
		</div>
	),
	Row: ({ children, ...rest }) => (
		<div className="scroll-my-1.5 px-1.5" {...rest}>
			{children}
		</div>
	),
	Emoji: ({ emoji, ...rest }) => (
		<EmojiCell className={cn(GRID_CELL, 'data-active:bg-fill-hover')} {...rest}>
			{emoji.emoji}
		</EmojiCell>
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
			// Each category by its id, which the list's header names from the labels
			categories: CATEGORIES.map((category, index) => ({ index, label: category.id })),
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
