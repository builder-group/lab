import { downloadBlob, fileBaseName } from '@/modules/diagram/export';
import type { DiagramDetails, DiagramDoc } from '@/modules/diagram/types';

// The picker has to open while the click is still live, so it's asked for up
// front and the bytes follow once they're ready. Falls back to a plain download.

export interface FileKind {
	extension: string;
	mime: string;
	description?: string;
}

export const FILE_KINDS: Record<'pdf' | 'png' | 'svg' | 'dxf' | 'csv' | 'json', FileKind> = {
	pdf: { extension: '.pdf', mime: 'application/pdf' },
	png: { extension: '.png', mime: 'image/png' },
	svg: { extension: '.svg', mime: 'image/svg+xml' },
	dxf: { extension: '.dxf', mime: 'application/dxf' },
	csv: { extension: '.csv', mime: 'text/csv' },
	json: { extension: '.json', mime: 'application/json' }
};

export type SaveResult = 'saved' | 'downloaded' | 'cancelled';
export type SaveTarget = (blob: Blob) => Promise<SaveResult>;

interface WritableFile {
	createWritable: () => Promise<{ write: (blob: Blob) => Promise<void>; close: () => Promise<void> }>;
}

type PickerWindow = Window & {
	showSaveFilePicker?: (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<WritableFile>;
};

const INSTANT_REFUSAL_MS = 100;

const isIos = (): boolean => typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);

/** With no picker, iOS gets its share sheet, since a download link there goes nowhere useful. */
async function deliver(blob: Blob, filename: string, kind: FileKind): Promise<void> {
	if (isIos() && typeof navigator.canShare === 'function') {
		const file = new File([blob], filename, { type: kind.mime });
		if (navigator.canShare({ files: [file] })) {
			try {
				await navigator.share({ files: [file], title: filename });
				return;
			} catch {
				// Cancelled or refused: the download below still gives them the file.
			}
		}
	}
	downloadBlob(blob, filename);
}

/** Call this in the click handler. Returns where to put the file once it's built. */
export function chooseSaveTarget(filename: string, kind: FileKind): SaveTarget {
	const picker = (window as PickerWindow).showSaveFilePicker;
	if (typeof picker !== 'function') {
		return async (blob) => {
			await deliver(blob, filename, kind);
			return 'downloaded';
		};
	}
	const askedAt = Date.now();
	const chosen = picker
		.call(window, {
			suggestedName: filename,
			types: [{ description: kind.description ?? kind.mime, accept: { [kind.mime]: [kind.extension] } }]
		})
		// An AbortError usually means a cancel, but some browsers abort without ever showing the
		// dialog. Nobody can cancel a dialog this quickly, so that case is a download instead.
		.catch((error: Error): 'cancelled' | null => (error.name === 'AbortError' && Date.now() - askedAt >= INSTANT_REFUSAL_MS ? 'cancelled' : null));
	return async (blob) => {
		const handle = await chosen;
		if (handle === 'cancelled') return 'cancelled';
		if (handle) {
			try {
				const writable = await handle.createWritable();
				await writable.write(blob);
				await writable.close();
				return 'saved';
			} catch (error) {
				console.error('Saving to the chosen location failed, so downloading instead.', error);
			}
		}
		downloadBlob(blob, filename);
		return 'downloaded';
	};
}

/** A file that's ready now: asks where it should go, or downloads it. */
export const saveFile = (blob: Blob, filename: string, kind: FileKind): Promise<SaveResult> => chooseSaveTarget(filename, kind)(blob);

export interface DiagramFileRecord extends DiagramDetails {
	name: string;
	doc: DiagramDoc;
}

/** Saves a diagram as a file. Its details can arrive later: the picker has to open while the click is live. */
export function saveDiagramJson(record: DiagramFileRecord, details?: Promise<DiagramDetails | null>): Promise<SaveResult> {
	const save = chooseSaveTarget(`${fileBaseName(record.name)}.wireframed.json`, FILE_KINDS.json);
	return Promise.resolve(details ?? record).then((known) => {
		const { description, folderId, clientId } = known ?? {};
		const content = JSON.stringify({ name: record.name, ...(description ? { description } : {}), ...(folderId ? { folderId } : {}), ...(clientId ? { clientId } : {}), doc: record.doc }, null, 2);
		return save(new Blob([content], { type: 'application/json' }));
	});
}

export const hasSavePicker = (): boolean => typeof window !== 'undefined' && typeof (window as PickerWindow).showSaveFilePicker === 'function';

/** Excel reads a CSV as UTF-8 only when it starts with a byte order mark. */
export const csvBlob = (csv: string): Blob => new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });
