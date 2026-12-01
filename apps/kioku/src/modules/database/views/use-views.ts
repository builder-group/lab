import React from 'react';
import { tellError } from '@/components';
import { deviceRecord, isNullOr, isString } from '@/environment';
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
 * The views of a database and the one shown. Changes show at once and reach database.yaml shortly after, so they
 * are versioned and agents see them. The shown view is remembered per database on this device.
 */
export function useViews(
	folder: string,
	schema: TDatabaseSchema | null,
	saveViews: (views: TView[]) => Promise<void>
): TViewsState {
	const workspace = useWorkspace();
	const shownView = SHOWN_VIEW.at(`${workspace.root}:${folder}`);
	const [pending, setPending] = React.useState<TView[] | null>(null);
	const [activeName, setActiveName] = React.useState(shownView.read);
	const unsavedRef = React.useRef<TView[] | null>(null);
	const timerRef = React.useRef<number | undefined>(undefined);
	const savingRef = React.useRef<Promise<void>>(Promise.resolve());

	const views = pending ?? schema?.views ?? [DEFAULT_VIEW];
	const activeIndex = Math.max(
		0,
		views.findIndex((v) => v.name === activeName)
	);

	const flush = React.useCallback((): Promise<void> => {
		window.clearTimeout(timerRef.current);
		const next = unsavedRef.current;
		if (next == null) {
			return savingRef.current;
		}
		unsavedRef.current = null;
		// Saves run one after another, so an older one can never land after a newer one
		savingRef.current = savingRef.current.then(async () => {
			try {
				await saveViews(next);
			} catch (error) {
				// The file couldn't take the change, for example while it has a syntax error or changed outside
				// Kioku, so show what it holds
				tellError("Couldn't save the view", error);
				setPending((current) => (current === next ? null : current));
				return;
			}
			// Keep showing later changes made while this one was saving
			setPending((current) => (current === next ? null : current));
		});
		return savingRef.current;
	}, [saveViews]);

	// Leaving the database writes what is still waiting
	React.useEffect(() => () => void flush(), [flush]);

	const change = (next: TView[]): void => {
		setPending(next);
		unsavedRef.current = next;
		window.clearTimeout(timerRef.current);
		timerRef.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
	};

	const select = (name: string): void => {
		setActiveName(name);
		shownView.write(name);
	};

	const view = views[activeIndex] ?? DEFAULT_VIEW;
	return {
		views,
		view,
		layout: layoutOf(view),
		activeIndex,
		select,
		change,
		updateView: (update) => change(views.map((v, i) => (i === activeIndex ? update(v) : v))),
		addView: (base) => {
			const taken = views.map((v) => v.name);
			const name = freeName(taken, base?.name ?? 'New view');
			change([...views, { ...(base ?? DEFAULT_VIEW), name }]);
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
			change(views.map((v, i) => (i === index ? { ...v, name: unique } : v)));
			if (index === activeIndex) {
				select(unique);
			}
		},
		removeView: (index) => {
			if (views.length <= 1) {
				return;
			}
			const next = views.filter((_v, i) => i !== index);
			change(next);
			select(next[Math.min(index, next.length - 1)]?.name ?? DEFAULT_VIEW.name);
		}
	};
}

interface TViewsState {
	views: TView[];
	view: TView;
	/** The shown view's layout, which the view menu and a table's column menus ask what differs by layout */
	layout: TLayout;
	activeIndex: number;
	select: (name: string) => void;
	change: (views: TView[]) => void;
	updateView: (update: (view: TView) => TView) => void;
	/** Adds a view, a copy of `base` when given, shows it and returns its name */
	addView: (base?: TView) => string;
	renameView: (index: number, name: string) => void;
	removeView: (index: number) => void;
}
