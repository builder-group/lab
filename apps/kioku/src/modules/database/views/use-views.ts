import React from 'react';
import { tellError } from '@/components';
import { deviceRecord, isNullOr, isString, type DatabaseEdit, type ViewPatch } from '@/environment';
import { useWorkspace } from '../../workspace';
import { DEFAULT_VIEW, freeName, type TDatabaseSchema, type TView } from '../database';
import { layoutOf, type TLayout } from '../layouts';

// Typing a filter value would otherwise write database.yaml on every key
const SAVE_DELAY_MS = 400;

// The name of the view shown last, per workspace and database
const SHOWN_VIEW = deviceRecord<string | null>({
	name: 'view',
	version: 1,
	is: isNullOr(isString),
	fallback: null
});

/**
 * The views of a database and the one shown. Changes show at once and reach database.yaml shortly after, as edits
 * Rust makes (`DatabaseEdit`), so they are versioned and agents see them. The shown view is remembered per database
 * on this device.
 */
export function useViews(
	folder: string,
	schema: TDatabaseSchema | null,
	edit: (edit: DatabaseEdit) => Promise<unknown>
): TViewsState {
	const workspace = useWorkspace();
	const shownView = SHOWN_VIEW.at(`${workspace.root}:${folder}`);
	const [pending, setPending] = React.useState<TView[] | null>(null);
	const [activeName, setActiveName] = React.useState(shownView.read);
	// Edits waiting to be sent, in order, each naming a view as the file has it once those before it are made
	const queueRef = React.useRef<DatabaseEdit[]>([]);
	const timerRef = React.useRef<number | undefined>(undefined);
	const savingRef = React.useRef<Promise<void>>(Promise.resolve());

	const views = pending ?? schema?.views ?? [DEFAULT_VIEW];
	const activeIndex = Math.max(
		0,
		views.findIndex((v) => v.name === activeName)
	);

	const flush = React.useCallback((): Promise<void> => {
		window.clearTimeout(timerRef.current);
		const edits = queueRef.current;
		if (edits.length === 0) {
			return savingRef.current;
		}
		queueRef.current = [];
		// Saves run one after another, so an older one can never land after a newer one
		savingRef.current = savingRef.current.then(async () => {
			try {
				for (const next of edits) {
					await edit(next);
				}
			} catch (error) {
				// The file couldn't take the change, for example while it changed outside Kioku, so show what it holds
				tellError("Couldn't save the view", error);
				queueRef.current = [];
				setPending(null);
				return;
			}
			// Keep showing later changes made while these were saving
			if (queueRef.current.length === 0) {
				setPending(null);
			}
		});
		return savingRef.current;
	}, [edit]);

	// Leaving the database writes what is still waiting
	React.useEffect(() => () => void flush(), [flush]);

	const send = (next: TView[], change: DatabaseEdit): void => {
		setPending(next);
		queueRef.current = withEdit(queueRef.current, change);
		window.clearTimeout(timerRef.current);
		timerRef.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
	};

	const select = (name: string): void => {
		setActiveName(name);
		shownView.write(name);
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

	const view = views[activeIndex] ?? DEFAULT_VIEW;
	return {
		views,
		view,
		layout: layoutOf(view),
		activeIndex,
		select,
		flush,
		updateView: (change) => update(activeIndex, change),
		addView: (base, like) => {
			const taken = views.map((v) => v.name);
			const name = freeName(taken, base?.name ?? 'New view');
			const from = views.find((v) => v.name === like) ?? DEFAULT_VIEW;
			const added = { ...(base ?? DEFAULT_VIEW), name };
			const { name: _name, ...patch } = viewPatch(from, added);
			send([...views, added], { kind: 'addView', name, like: like ?? null, patch });
			select(name);
			return name;
		},
		renameView: (index, name) => {
			const view = views[index];
			const trimmed = name.trim();
			if (view == null || trimmed === '' || trimmed === view.name) {
				return;
			}
			const taken = views.map((v) => v.name);
			const unique = freeName(taken, trimmed);
			update(index, (v) => ({ ...v, name: unique }));
			if (index === activeIndex) {
				select(unique);
			}
		},
		removeView: (index) => {
			const removed = views[index];
			if (views.length <= 1 || removed == null) {
				return;
			}
			const next = views.filter((_v, i) => i !== index);
			send(next, { kind: 'removeView', name: removed.name });
			select(next[Math.min(index, next.length - 1)]?.name ?? DEFAULT_VIEW.name);
		}
	};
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
export function withEdit(queue: readonly DatabaseEdit[], change: DatabaseEdit): DatabaseEdit[] {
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

interface TViewsState {
	views: TView[];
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
	removeView: (index: number) => void;
}
