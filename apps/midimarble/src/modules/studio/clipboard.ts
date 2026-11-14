import { pasteDecorCommands, type TKeptDecorTimes } from '@/modules/scene';
import { isTimeAnchor, resolveTime, type TDecor, type TPiece, type TProject, type TProjectCommand, type TSkin } from '@/modules/project';

/** What ⌘C kept: free pieces from Track with their own skins by piece ID, Decor from Film with the seconds its anchored times stood at */
export interface TClipboard {
	pieces: TPiece[];
	skins: Record<string, TSkin>;
	decor: TDecor[];
	decorTimes: TKeptDecorTimes;
}

/** The seconds the anchored In and Out of these Decor stand at now, which a Paste falls back to when the note or Marker is gone */
export function keptDecorTimes(project: TProject, decor: readonly TDecor[]): TKeptDecorTimes {
	return Object.fromEntries(decor.map((item) => {
		const at = (time: TDecor['in']): number | null => (isTimeAnchor(time) ? resolveTime(project, time) : null);
		const start = at(item.in);
		const end = at(item.out);
		return [item.id, { ...(start != null ? { in: Math.max(0, start) } : {}), ...(end != null ? { out: Math.max(0, end) } : {}) }];
	}));
}

/**
 * Commands of one Paste in Film, the copies, for selecting them and for the next Paste to step on from, and the names of
 * the copies that lost what they pointed at
 */
export function pasteFilmCommands(project: TProject, kept: Pick<TClipboard, 'decor' | 'decorTimes'>): { commands: TProjectCommand[]; decor: TDecor[]; changed: string[] } {
	const decor = pasteDecorCommands(project, kept.decor, kept.decorTimes);
	const pasted = decor.commands.flatMap((command) => (command.type === 'updateFilm' ? (command.film.decor ?? []) : [])).filter((item) => decor.decorIds.includes(item.id));
	return { commands: decor.commands, decor: pasted, changed: decor.changed };
}
