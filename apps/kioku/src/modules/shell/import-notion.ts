import { open } from '@tauri-apps/plugin-dialog';
import { toasts } from '@/components';
import { onImportProgress, type ImportSummary } from '@/environment';
import { errorMessage } from '@/lib';
import type { WorkspaceCx } from '../workspace';

/**
 * Asks for a Notion export (Settings → Export → Markdown & CSV, with subpages) and imports it, showing
 * progress in a toast. The report page opens when it is done.
 */
export async function importFromNotion(workspace: WorkspaceCx): Promise<void> {
	const source = await open({
		title: 'Choose your Notion export',
		filters: [{ name: 'Notion export', extensions: ['zip'] }]
	});
	if (typeof source !== 'string') {
		return;
	}
	const id = toasts.add({ title: 'Importing from Notion…', type: 'loading', timeout: 0 });
	const stop = onImportProgress((progress) => {
		const counted = progress.total > 0 ? `: ${progress.done} of ${progress.total}` : '';
		toasts.update(id, { description: `${progress.phase}${counted}` });
	});
	try {
		const summary = await workspace.importNotion(source);
		toasts.update(id, {
			title: 'Imported from Notion',
			type: 'success',
			description: importedCounts(summary),
			timeout: 6000
		});
	} catch (e) {
		toasts.update(id, {
			title: "Couldn't import from Notion",
			type: 'error',
			description: errorMessage(e),
			timeout: 10000
		});
	} finally {
		stop();
	}
}

/** What an import made, as its dialog and toasts say it: "552 pages, 222 databases and 6,942 rows" */
export function importedCounts(summary: ImportSummary): string {
	const count = (n: number, one: string, many: string): string =>
		`${COUNT.format(n)} ${n === 1 ? one : many}`;
	return `${count(summary.pages, 'page', 'pages')}, ${count(summary.databases, 'database', 'databases')} and ${count(summary.rows, 'row', 'rows')}`;
}

const COUNT = new Intl.NumberFormat('en-US');
