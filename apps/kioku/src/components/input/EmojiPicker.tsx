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
import { cn } from '@/lib';
import { Tooltip } from '../display';
import { ShuffleIcon } from '../display/icons';
import { Button } from './Button';
import { inputVariants } from './Input';

/**
 * Notion's emoji picker: a filter field, a random pick, the skin tone and Remove on top, the emoji picked last on
 * this device, then the emoji by category. With `upload`, tabs for Emoji and Upload lead it, with Remove beside them.
 * The emoji data ships with the app, so it works offline.
 */
export const EmojiPicker: React.FC<TEmojiPickerProps> = (props) => {
	const { onPick: onPickProp, onRemove, upload, className } = props;
	const [tab, setTab] = React.useState<'emoji' | 'upload'>('emoji');
	const [query, setQuery] = React.useState('');
	// Live, so a picker reopened before it finished closing shows the emoji just picked
	const recent = useFeatureState($recentEmoji);
	const [skinTone] = React.useState(readSkinTone);
	const onPick = (emoji: string): void => {
		rememberEmoji(emoji);
		onPickProp(emoji);
	};
	const remove =
		onRemove != null ? (
			<Button size="sm" variant="ghost" className="shrink-0" onClick={onRemove}>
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
					autoFocus
					placeholder="Filter…"
					aria-label="Filter emoji"
					onInput={(event) => setQuery(event.currentTarget.value)}
					className={cn(inputVariants({ size: 'sm' }), '[&::-webkit-search-cancel-button]:hidden')}
				/>
				<Tooltip content="Skin tone">
					<Picker.SkinToneSelector
						aria-label="Skin tone"
						className="hover:bg-base-content/7 flex size-7 shrink-0 items-center justify-center rounded text-base leading-none"
					/>
				</Tooltip>
				<Tooltip content="Random">
					<Button
						size="sm"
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
					<div className="text-subtle flex h-7 items-center px-2.5 text-xs font-medium">Recent</div>
					<div className="flex px-1.5">
						{recent.map((emoji) => (
							<button
								key={emoji}
								type="button"
								aria-label={emoji}
								onClick={() => onPick(emoji)}
								className="hover:bg-base-content/6 flex size-8 items-center justify-center rounded text-xl leading-none"
							>
								{emoji}
							</button>
						))}
					</div>
				</div>
			) : null}
			<Picker.Viewport className="relative min-h-0 flex-1 outline-none">
				<Picker.Loading className="text-subtle absolute inset-0 flex items-center justify-center text-sm">
					Loading…
				</Picker.Loading>
				<Picker.Empty className="text-subtle absolute inset-0 flex items-center justify-center text-sm">
					No emoji found
				</Picker.Empty>
				<Picker.List className="pb-1.5 select-none" components={LIST_COMPONENTS} />
			</Picker.Viewport>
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
				className="border-base-content/9 flex h-10 shrink-0 items-center gap-0.5 border-b-[0.5px] px-1.5"
			>
				{TABS.map(({ value, label }) => (
					<Button
						key={value}
						role="tab"
						size="sm"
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
const RECENT_KEY = 'kioku:recent-emoji';
const SKIN_TONE_KEY = 'kioku:emoji-skin-tone';
const SKIN_TONES: readonly SkinTone[] = [
	'none',
	'light',
	'medium-light',
	'medium',
	'medium-dark',
	'dark'
];

function readRecentEmoji(): string[] {
	try {
		const list: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
		return Array.isArray(list)
			? list.filter((item): item is string => typeof item === 'string').slice(0, COLUMNS)
			: [];
	} catch {
		return [];
	}
}

const $recentEmoji = createState<readonly string[]>(readRecentEmoji());

function rememberEmoji(emoji: string): void {
	const next = [emoji, ...$recentEmoji.get().filter((item) => item !== emoji)].slice(0, COLUMNS);
	$recentEmoji.set(next);
	try {
		localStorage.setItem(RECENT_KEY, JSON.stringify(next));
	} catch {
		// Not kept when storage is unavailable
	}
}

function readSkinTone(): SkinTone {
	try {
		const stored = localStorage.getItem(SKIN_TONE_KEY);
		return SKIN_TONES.find((tone) => tone === stored) ?? 'none';
	} catch {
		return 'none';
	}
}

/** Keeps the skin tone the selector cycles to, for the next time the picker opens */
const RememberSkinTone: React.FC<{ tone: SkinTone }> = (props) => {
	const { tone } = props;
	React.useEffect(() => {
		try {
			localStorage.setItem(SKIN_TONE_KEY, tone);
		} catch {
			// Not kept when storage is unavailable
		}
	}, [tone]);
	return null;
};

const LIST_COMPONENTS: EmojiPickerListComponents = {
	CategoryHeader: ({ category, ...rest }) => (
		<div
			className="bg-overlay text-subtle flex h-7 items-center px-2.5 text-xs font-medium"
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
			className="data-active:bg-base-content/6 flex size-8 items-center justify-center rounded text-xl leading-none"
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
			categories: messages.groups
				.filter((group) => group.key !== 'component')
				.map((group) => ({ index: group.order, label: capitalize(group.message) })),
			skinTones: Object.fromEntries(
				messages.skinTones.map((tone) => [tone.key, capitalize(tone.message)])
			) as EmojiData['skinTones'],
			emojis: emojis
				.filter((e) => e.group != null && e.group !== 2 && e.version <= MAX_EMOJI_VERSION)
				.map((e) => ({
					emoji: e.emoji,
					category: e.group ?? 0,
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

function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}
