import type { TPack } from '@/modules/scene';
import christmas from '../../../packs/Christmas.marblepack/AGENTS.md?raw';
import neon from '../../../packs/Neon.marblepack/AGENTS.md?raw';
import starter from '../../../packs/Starter.marblepack/AGENTS.md?raw';
import studio from '../../../packs/Studio.marblepack/AGENTS.md?raw';

/** The `AGENTS.md` of each Pack the app comes with, by Pack ID, read in by Vite */
const BUNDLED_NOTES: Readonly<Record<string, string>> = { starter, studio, neon, christmas };

/** A Pack's look notes for agents: an imported Pack's `AGENTS.md`, else the app's own for a Pack it comes with */
export function packNotes(pack: Pick<TPack, 'id' | 'agentNotes'>): string | null {
	return pack.agentNotes ?? BUNDLED_NOTES[pack.id] ?? null;
}
