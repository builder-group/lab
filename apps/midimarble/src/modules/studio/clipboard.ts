import { pasteDecorCommands } from '@/modules/scene';
import type { TDecor, TPiece, TProject, TProjectCommand } from '@/modules/project';

/** What ⌘C kept: free pieces from Track, Decor from Film */
export interface TClipboard {
	pieces: TPiece[];
	decor: TDecor[];
}

/** Commands of one Paste in Film, and the copies, for selecting them and for the next Paste to step on from */
export function pasteFilmCommands(project: TProject, kept: Pick<TClipboard, 'decor'>): { commands: TProjectCommand[]; decor: TDecor[] } {
	const decor = pasteDecorCommands(project, kept.decor);
	const pasted = decor.commands.flatMap((command) => (command.type === 'updateFilm' ? (command.film.decor ?? []) : [])).filter((item) => decor.decorIds.includes(item.id));
	return { commands: decor.commands, decor: pasted };
}
