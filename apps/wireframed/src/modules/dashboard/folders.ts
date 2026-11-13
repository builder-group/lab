import type { DiagramFolder, DiagramRecord } from '@/modules/diagram/types';

export const MAX_FOLDER_NAME = 60;

export type FolderFilter = { kind: 'all' } | { kind: 'unfiled' } | { kind: 'folder'; id: string };

export const ALL_DIAGRAMS: FolderFilter = { kind: 'all' };

export const cleanFolderName = (name: string): string => name.trim().replace(/\s+/g, ' ').slice(0, MAX_FOLDER_NAME);

/** A usable name, or the reason it can't be used. */
export function checkFolderName(
	folders: DiagramFolder[],
	name: string,
	ownId?: string
): { name: string; error: null } | { name: null; error: string } {
	const cleaned = cleanFolderName(name);
	if (!cleaned) return { name: null, error: 'Give the folder a name' };
	const lower = cleaned.toLowerCase();
	const clash = folders.some((folder) => folder.id !== ownId && folder.name.trim().toLowerCase() === lower);
	return clash ? { name: null, error: `You already have a folder called "${cleaned}"` } : { name: cleaned, error: null };
}

export function filterByFolder(diagrams: DiagramRecord[], filter: FolderFilter): DiagramRecord[] {
	switch (filter.kind) {
		case 'all':
			return diagrams;
		case 'unfiled':
			return diagrams.filter((diagram) => !diagram.folderId);
		case 'folder':
			return diagrams.filter((diagram) => diagram.folderId === filter.id);
	}
}

export function folderCounts(diagrams: DiagramRecord[]): { byFolder: Map<string, number>; unfiled: number; total: number } {
	const byFolder = new Map<string, number>();
	let unfiled = 0;
	for (const diagram of diagrams) {
		if (diagram.folderId) byFolder.set(diagram.folderId, (byFolder.get(diagram.folderId) ?? 0) + 1);
		else unfiled += 1;
	}
	return { byFolder, unfiled, total: diagrams.length };
}

/** Matches on name or description, ignoring case. */
export function searchDiagrams(diagrams: DiagramRecord[], query: string): DiagramRecord[] {
	const lower = query.toLowerCase();
	return diagrams.filter(
		(diagram) => diagram.name.toLowerCase().includes(lower) || diagram.description?.toLowerCase().includes(lower)
	);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const relativeFormat = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

export function relativeTime(when: number, now: number = Date.now()): string {
	const age = now - when;
	if (age < MINUTE) return 'just now';
	if (age < HOUR) return relativeFormat.format(-Math.floor(age / MINUTE), 'minute');
	if (age < DAY) return relativeFormat.format(-Math.floor(age / HOUR), 'hour');
	if (age < 30 * DAY) return relativeFormat.format(-Math.floor(age / DAY), 'day');
	if (age < 365 * DAY) return relativeFormat.format(-Math.floor(age / (30 * DAY)), 'month');
	return relativeFormat.format(-Math.floor(age / (365 * DAY)), 'year');
}
