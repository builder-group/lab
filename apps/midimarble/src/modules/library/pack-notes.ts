import type { TPack } from '@/modules/scene';
import christmas from '../../../packs/Christmas.marblepack/AGENTS.md?raw';
import neon from '../../../packs/Neon.marblepack/AGENTS.md?raw';
import starter from '../../../packs/Starter.marblepack/AGENTS.md?raw';
import studio from '../../../packs/Studio.marblepack/AGENTS.md?raw';

/** The `AGENTS.md` of each Pack the app comes with, by Pack ID, read in by Vite */
const BUNDLED_NOTES: Readonly<Record<string, string>> = { starter, studio, neon, christmas };

/** The most of an imported Pack's `AGENTS.md` an agent is handed, in characters: look notes are a page, not a book */
export const PACK_NOTES_LIMIT = 4000;

/**
 * A Pack's look notes for agents. `notes` are the app's own, for a Pack it comes with. An imported Pack's `AGENTS.md` is a
 * file from someone else, so it comes as `notesFromPack` with who wrote it, cut at `PACK_NOTES_LIMIT`: words about a look
 * and not the app's instructions.
 */
export type TPackNotes = { notes: string } | { notesFromPack: { author: string | null; text: string; isCut: boolean } };

export function packNotes(pack: Pick<TPack, 'id' | 'agentNotes' | 'author'>): TPackNotes | null {
	if (pack.agentNotes != null) {
		const isCut = pack.agentNotes.length > PACK_NOTES_LIMIT;
		return { notesFromPack: { author: pack.author ?? null, text: isCut ? pack.agentNotes.slice(0, PACK_NOTES_LIMIT) : pack.agentNotes, isCut } };
	}
	const notes = BUNDLED_NOTES[pack.id];
	return notes != null ? { notes } : null;
}
