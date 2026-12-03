import { createState } from 'feature-state';
import { deviceRecord, isNullOr, isString } from '@/environment';

// The name of the view shown last, per workspace and database
const SHOWN_VIEW = deviceRecord<string | null>({
	name: 'view',
	version: 1,
	is: isNullOr(isString),
	fallback: null
});

/**
 * The view each database shows on this device, by `<workspace>:<folder>`, as its view bar or the sidebar picked it
 * this session. One picked before comes from the device's storage, see `shownView`. A database's page and its views
 * in the sidebar follow this one state, so a view picked in either shows in both.
 */
export const $shownViews = createState<Readonly<Record<string, string>>>({});

/** The name of the view the database at `folder` shows, `null` while none was picked on this device */
export function shownView(root: string, folder: string): string | null {
	const key = `${root}:${folder}`;
	return $shownViews.get()[key] ?? SHOWN_VIEW.at(key).read();
}

/** Shows the view `name` of the database at `folder`, kept on this device */
export function showView(root: string, folder: string, name: string): void {
	const key = `${root}:${folder}`;
	SHOWN_VIEW.at(key).write(name);
	$shownViews.set({ ...$shownViews.get(), [key]: name });
}
