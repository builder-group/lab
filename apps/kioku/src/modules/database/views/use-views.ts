import { useCompute } from 'feature-react/state';
import React from 'react';
import { tellError } from '@/components';
import {
	deviceRecord,
	isNullOr,
	isString,
	type ViewBlockEdit,
	type ViewPatch
} from '@/environment';
import { watchBusy } from '@/lib';
import { useWorkspace } from '../../workspace';
import { DEFAULT_VIEW, freeName, type TView } from '../database';
import { layoutOf, type TLayout } from '../layouts';
import { $shownViews, shownView, showView } from './shown-view';

/**
 * The views of a database and the one shown, for its page and for a block that is the database in a page. The shown
 * view is remembered per database on this device, and follows a view picked in the sidebar (`showView`).
 */
export function useDatabaseViews(
	folder: string,
	saved: readonly TView[] | null,
	edit: (edit: TViewEdit) => Promise<unknown>
): TViewsState {
	const { root } = useWorkspace();
	const listed = useSavedViews({ saved, edit, of: folder, delay: SAVE_DELAY_MS });
	const shown = useCompute($shownViews, () => shownView(root, folder), [root, folder]);
	return viewsState(listed, shown, (name) => showView(root, folder, name));
}

// Typing a filter value would otherwise write database.yaml on every key
const SAVE_DELAY_MS = 400;

/**
 * The views of a linked view in the page `pagePath` and the one shown, which is remembered on this device by the page
 * and the views' names
 */
export function useLinkedViews(
	pagePath: string,
	saved: readonly TView[],
	edit: (edit: TViewEdit) => Promise<unknown>
): TViewsState {
	const { root } = useWorkspace();
	// The page's editor gathers typing itself, so the block changes at once
	const listed = useSavedViews({ saved, edit, of: pagePath, delay: 0 });
	const names = listed.views.map((view) => view.name);
	const key = `${root}:${pagePath}:${names.join('\u0000')}`;
	const [picked, setPicked] = React.useState<string | null>(null);
	const shown = picked != null && names.includes(picked) ? picked : LINKED_VIEW.at(key).read();
	React.useEffect(() => {
		if (picked != null && names.includes(picked)) {
			LINKED_VIEW.at(key).write(picked);
		}
		// Note: `names` are in `key`
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [key, picked]);
	return viewsState(listed, shown, setPicked);
}

// The name of the view a linked view shows, per workspace, page and the block's view names
const LINKED_VIEW = deviceRecord<string | null>({
	name: 'linked-view',
	version: 1,
	is: isNullOr(isString),
	fallback: null
});

/** The views listed, with the one named `shown`, else the first, shown, and `select` to show another */
function viewsState(
	listed: TSavedViews,
	shown: string | null,
	select: (name: string) => void
): TViewsState {
	const { views } = listed;
	const { index: activeIndex, view } = viewNamed(views, shown);
	return {
		views,
		view,
		layout: layoutOf(view),
		activeIndex,
		select,
		flush: listed.flush,
		updateView: (change) => listed.update(activeIndex, change),
		addView: (base, like) => {
			const name = listed.add(base, like);
			select(name);
			return name;
		},
		renameView: (index, name) => {
			const renamed = listed.rename(index, name);
			if (renamed != null && index === activeIndex) {
				select(renamed);
			}
		},
		moveView: (index, before) => {
			// The shown view stays shown, also one shown only for being the first
			select(view.name);
			listed.move(index, before);
		},
		removeView: (index) => {
			const next = listed.remove(index);
			if (next != null) {
				select(next.name);
			}
		}
	};
}

/** The view of `views` named `name`, else the first, and where it is among them */
export function viewNamed(
	views: readonly TView[],
	name: string | null
): { index: number; view: TView } {
	const index = Math.max(
		0,
		views.findIndex((v) => v.name === name)
	);
	return { index, view: views[index] ?? DEFAULT_VIEW };
}

/**
 * A list of views and what changes them, a database's in its database.yaml or a linked view's in its block. Changes
 * show at once and are written right after, a view's settings `delay` later, as edits Rust makes, so they are versioned
 * and agents see them.
 */
function useSavedViews(list: TViewList): TSavedViews {
	const { saved, edit, of, delay } = list;
	const [pending, setPending] = React.useState<TView[] | null>(null);
	// Edits waiting to be sent, in order, each naming a view as the file has it once those before it are made
	const queueRef = React.useRef<TViewEdit[]>([]);
	const timerRef = React.useRef<number | undefined>(undefined);
	const savingRef = React.useRef<Promise<void>>(Promise.resolve());

	const views = pending ?? saved ?? [DEFAULT_VIEW];

	const flush = React.useCallback((): Promise<void> => {
		window.clearTimeout(timerRef.current);
		const edits = queueRef.current;
		if (edits.length === 0) {
			return savingRef.current;
		}
		queueRef.current = [];
		// Saves run one after another, so an older one can never land after a newer one
		const saving = savingRef.current.then(async () => {
			try {
				for (const next of edits) {
					await edit(next);
				}
			} catch (error) {
				// The file couldn't take the change, for example while its YAML doesn't read, so show what it holds
				tellError("Couldn't save the view", error);
				queueRef.current = [];
				setPending(null);
				return;
			}
			// Keep showing later changes made while these were saving
			if (queueRef.current.length === 0 && savingRef.current === saving) {
				setPending(null);
			}
		});
		savingRef.current = saving;
		return saving;
	}, [edit]);

	// Edits waiting for the delay count as a write on its way, for the e2e tests' `whenIdle`
	React.useEffect(() => watchBusy(`the views of ${of}`, () => queueRef.current.length > 0), [of]);

	// Leaving the views writes what is still waiting
	React.useEffect(() => () => void flush(), [flush]);

	const send = (next: TView[], change: TViewEdit): void => {
		setPending(next);
		queueRef.current = withEdit(queueRef.current, change);
		window.clearTimeout(timerRef.current);
		// Only a view's settings are typed, so a view added, moved or removed is written at once, for ⌘Z right after
		timerRef.current = window.setTimeout(() => void flush(), change.kind === 'setView' ? delay : 0);
	};

	const update = (index: number, change: (view: TView) => TView): void => {
		const before = views[index];
		if (before == null) {
			return;
		}
		const after = change(before);
		const patch = viewPatch(before, after);
		if (Object.keys(patch).length === 0) {
			return;
		}
		send(
			views.map((v, i) => (i === index ? after : v)),
			{ kind: 'setView', name: before.name, patch }
		);
	};

	return {
		views,
		flush,
		update,
		add: (base, like) => {
			const taken = views.map((v) => v.name);
			const name = freeName(taken, base?.name ?? 'New view');
			const from = views.find((v) => v.name === like) ?? DEFAULT_VIEW;
			const added = { ...(base ?? DEFAULT_VIEW), name };
			const { name: _name, ...patch } = viewPatch(from, added);
			send([...views, added], { kind: 'addView', name, like: like ?? null, patch });
			return name;
		},
		rename: (index, name) => {
			const view = views[index];
			const trimmed = name.trim();
			if (view == null || trimmed === '' || trimmed === view.name) {
				return null;
			}
			const taken = views.map((v) => v.name);
			const unique = freeName(taken, trimmed);
			update(index, (v) => ({ ...v, name: unique }));
			return unique;
		},
		move: (index, before) => {
			const moved = views[index];
			if (moved == null || before === index) {
				return;
			}
			const next = [...views];
			next.splice(before, 0, moved);
			next.splice(before < index ? index + 1 : index, 1);
			send(next, { kind: 'moveView', name: moved.name, before: views[before]?.name ?? null });
		},
		remove: (index) => {
			const removed = views[index];
			if (views.length <= 1 || removed == null) {
				return null;
			}
			const next = views.filter((_v, i) => i !== index);
			send(next, { kind: 'removeView', name: removed.name });
			return next[Math.min(index, next.length - 1)] ?? null;
		}
	};
}

interface TViewList {
	/** The views as the file has them, `null` until it is read */
	saved: readonly TView[] | null;
	/** Writes an edit, resolving once `saved` has it */
	edit: (edit: TViewEdit) => Promise<unknown>;
	/** Whose views they are, for what says the app is busy */
	of: string;
	delay: number;
}

/** A change of a list of views, the same one of a database's and of a linked view's */
export type TViewEdit = Extract<
	ViewBlockEdit,
	{ kind: 'addView' | 'setView' | 'moveView' | 'removeView' }
>;

interface TSavedViews {
	views: readonly TView[];
	/** Sends the changes still waiting, resolving once they are written */
	flush: () => Promise<void>;
	update: (index: number, change: (view: TView) => TView) => void;
	/** Adds a view, `base` or a copy of the view `like`, and returns its name */
	add: (base?: TView, like?: string) => string;
	/** Renames a view, and returns the name it got, `null` when it keeps its own */
	rename: (index: number, name: string) => string | null;
	/** Puts a view before the one at `before`, or at the end past the last */
	move: (index: number, before: number) => void;
	/** Removes a view but the last one, and returns the one to show in its place */
	remove: (index: number) => TView | null;
}

/** The settings `after` changes from `before`, a setting it has none of as `null`, which takes it out */
export function viewPatch(before: TView, after: TView): ViewPatch {
	const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof TView>;
	return Object.fromEntries(
		[...keys]
			.filter((key) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null))
			.map((key) => [key, after[key] ?? null])
	) as ViewPatch;
}

/** `queue` with `change`, which joins a change of the same view right before it, so typing sends one edit */
export function withEdit(queue: readonly TViewEdit[], change: TViewEdit): TViewEdit[] {
	const last = queue.at(-1);
	if (
		change.kind === 'setView' &&
		last?.kind === 'setView' &&
		(last.patch.name ?? last.name) === change.name
	) {
		return [...queue.slice(0, -1), { ...last, patch: { ...last.patch, ...change.patch } }];
	}
	return [...queue, change];
}

export interface TViewsState {
	views: readonly TView[];
	view: TView;
	/** The shown view's layout, which the view menu and a table's column menus ask what differs by layout */
	layout: TLayout;
	activeIndex: number;
	select: (name: string) => void;
	/** Sends the changes still waiting, resolving once they are written */
	flush: () => Promise<void>;
	updateView: (update: (view: TView) => TView) => void;
	/** Adds a view, `base` or a copy of the view `like`, shows it and returns its name */
	addView: (base?: TView, like?: string) => string;
	renameView: (index: number, name: string) => void;
	/** Puts a view before the one at `before`, or at the end past the last */
	moveView: (index: number, before: number) => void;
	removeView: (index: number) => void;
}
