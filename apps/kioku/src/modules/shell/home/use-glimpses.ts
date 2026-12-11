import React from 'react';
import {
	commands,
	deviceRecord,
	isBoolean,
	isFiniteNumber,
	isListOf,
	isNullOr,
	isObject,
	isString,
	type Icon,
	type PageCard,
	type WorkspaceGlimpse
} from '@/environment';
import { isoDay } from '@/lib';
import { recentPagesIn } from '../../workspace';
import type { TGlimpseState } from './home-view';

/**
 * What Home shows of each of `workspaces`, read from their files as Home shows, so it is as fresh as the folders:
 * each with the pages visited last there on this device. Until a read answers, each shows as Home showed it last
 * today, kept in the window's storage, so Home shows at once and its cards change only where the files did; a
 * workspace Home hasn't read today is loading. `beforeRead` runs first, such as writing the open pages' typing, so
 * the open workspace reads as it shows.
 */
export function useGlimpses(
	workspaces: readonly string[],
	beforeRead?: () => Promise<void>
): Record<string, TGlimpseState> {
	const [glimpses, setGlimpses] = React.useState<Record<string, TGlimpseState>>(shownLast);
	const key = workspaces.join('\n');
	const beforeReadRef = React.useRef(beforeRead);
	React.useEffect(() => {
		let isCurrent = true;
		const read = async (): Promise<void> => {
			await beforeReadRef.current?.().catch(() => undefined);
			const today = isoDay(new Date());
			const listed = key.split('\n').filter(Boolean);
			await Promise.all(
				listed.map(async (workspace) => {
					const pages = recentPagesIn(workspace).slice(0, PAGES_PER_WORKSPACE);
					const state: TGlimpseState = await commands
						.workspaceGlimpse(workspace, pages, today)
						.then((glimpse) => ({ status: 'ready' as const, glimpse }))
						.catch(() => ({ status: 'gone' as const }));
					remember(workspace, state, today, listed);
					if (isCurrent) {
						setGlimpses((current) => ({ ...current, [workspace]: state }));
					}
				})
			);
		};
		void read();
		return () => {
			isCurrent = false;
		};
	}, [key]);
	// Only the workspaces asked for now, so one removed from Home is let go with its pages
	return React.useMemo(() => {
		const listed = new Set(key.split('\n'));
		return Object.fromEntries(
			Object.entries(glimpses).filter(([workspace]) => listed.has(workspace))
		);
	}, [glimpses, key]);
}

// A workspace's pages Home reads, enough to fill Recent from one workspace
const PAGES_PER_WORKSPACE = 12;

// MARK: - What Home showed last

/**
 * What Home showed last of each workspace, `null` for a folder that wasn't there, on `day`, since its titles are in
 * words for that day, such as a daily's "Today". Device state in the window's storage, never a workspace's, see
 * docs/decisions/personal-state-stays-on-the-device.md.
 */
interface TShownLast {
	day: string;
	glimpses: Record<string, WorkspaceGlimpse | null>;
}

/** What Home showed last today, for its first frame */
function shownLast(): Record<string, TGlimpseState> {
	const { day, glimpses } = SHOWN_LAST.read();
	if (day !== isoDay(new Date())) {
		return {};
	}
	return Object.fromEntries(
		Object.entries(glimpses).map(([workspace, glimpse]) => [
			workspace,
			glimpse == null ? { status: 'gone' } : { status: 'ready', glimpse, isShownLast: true }
		])
	);
}

/** Keeps what Home shows of `workspace` on `day`, among the workspaces it lists, so one removed is let go */
function remember(
	workspace: string,
	state: TGlimpseState,
	day: string,
	listed: readonly string[]
): void {
	if (state.status === 'loading') {
		return;
	}
	const shown = SHOWN_LAST.read();
	const kept = shown.day === day ? shown.glimpses : {};
	SHOWN_LAST.write({
		day,
		glimpses: {
			...Object.fromEntries(Object.entries(kept).filter(([path]) => listed.includes(path))),
			[workspace]: state.status === 'ready' ? state.glimpse : null
		}
	});
}

const isPageCard = (value: unknown): value is PageCard =>
	isObject(value) &&
	isString(value['path']) &&
	isBoolean(value['isDatabase']) &&
	isString(value['title']) &&
	isNullOr(
		(icon): icon is Icon => isObject(icon) && isString(icon['value']) && isBoolean(icon['isFile'])
	)(value['icon']) &&
	isListOf(isString)(value['crumbs']) &&
	isNullOr(isFiniteNumber)(value['edited']);

const isGlimpse = (value: unknown): value is WorkspaceGlimpse =>
	isObject(value) &&
	isString(value['name']) &&
	isNullOr(isFiniteNumber)(value['edited']) &&
	isListOf(isPageCard)(value['pages']) &&
	isNullOr(isPageCard)(value['latest']);

const SHOWN_LAST = deviceRecord<TShownLast>({
	name: 'home-shown-last',
	version: 1,
	is: (value): value is TShownLast =>
		isObject(value) &&
		isString(value['day']) &&
		isObject(value['glimpses']) &&
		Object.values(value['glimpses']).every(isNullOr(isGlimpse)),
	fallback: { day: '', glimpses: {} }
});
