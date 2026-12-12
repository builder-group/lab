import { commands } from '@/environment';
import type { WorkspaceCx } from '../workspace';
import type { TDatabaseSchema } from './database';
import { recallSchema, rememberSchema } from './last-shown';
import { firstWindow } from './rows/use-view-rows';
import { rememberRowPage, VIEW_BLOCK_ROWS } from './use-database';
import { shownView } from './views/shown-view';
import { viewNamed } from './views/use-views';
import { rememberShownViews, shownViews, viewRequest } from './views/view-query';

/**
 * Reads the database at `folder` before it shows, such as as the pointer goes down on its sidebar row, or as Database -
 * Inline makes it: its schema, what its shown view shows, then that view's first rows, one call after the other without
 * the window drawing in between. Each is kept as what the database showed last, see `last-shown`, so its page or block
 * shows them at once and reads them again behind. Nothing when its schema is known already, which its page reads again
 * as it shows. `place` is where it will show: on its page, or in a view block in the page `thisPath`.
 */
export function readDatabaseAhead(
	workspace: WorkspaceCx,
	folder: string,
	place: TDatabasePlace = { kind: 'page' }
): void {
	let reading = readsAhead.get(workspace);
	if (reading == null) {
		reading = new Set();
		readsAhead.set(workspace, reading);
	}
	if (reading.has(folder) || recallSchema(workspace, folder) != null) {
		return;
	}
	reading.add(folder);
	void readAhead(workspace, folder, place)
		.catch(() => undefined)
		.finally(() => reading.delete(folder));
}

/** Where a database shows: on its own page, or in a view block in the page `thisPath` */
export type TDatabasePlace = { kind: 'page' } | { kind: 'block'; thisPath: string };

// The databases being read ahead, by workspace, so a second press doesn't read one again meanwhile
const readsAhead = new WeakMap<WorkspaceCx, Set<string>>();

async function readAhead(
	workspace: WorkspaceCx,
	folder: string,
	place: TDatabasePlace
): Promise<void> {
	const schema: TDatabaseSchema = await commands.readDatabase(workspace.root, folder);
	// A read of the page's own that landed meanwhile is as new
	if (recallSchema(workspace, folder) == null) {
		rememberSchema(workspace, folder, schema);
	}
	// The view and the rows as the page's `DatabaseBody` or the block's `DatabaseBlock` ask for them first
	const { view } = viewNamed(schema.views, shownView(workspace.root, folder));
	const thisPath = place.kind === 'block' ? place.thisPath : null;
	const requests = [viewRequest(folder, schema, { kind: 'shown', view }, thisPath)];
	const [shown] = await shownViews(requests);
	if (shown == null) {
		return;
	}
	rememberShownViews(workspace, requests, [shown]);
	const cap = view.limit ?? (place.kind === 'block' ? VIEW_BLOCK_ROWS : null);
	const query = { ...shown.query, ...firstWindow(shown.view, cap) };
	rememberRowPage(workspace, query, await commands.queryRows(workspace.root, query));
}
