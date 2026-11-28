import type { TVersion } from '@/environment';

/** A row of the version graph: one version, or a run of versions by the same author folded into one */
export type TGraphRow =
	| { kind: 'version'; version: TVersion; isTip: boolean }
	| { kind: 'run'; versions: TVersion[]; by: string };

/**
 * The graph's rows, newest first. Versions saved one after another by the same author with no agent's suggestion,
 * such as versions saved after 2 min idle, fold into "12 versions by you" from `RUN_MIN` on, so many small
 * versions don't bury the others. The tip always shows on its own. `user` is the name your versions are saved under.
 */
export function graphRows(versions: TVersion[], user: string): TGraphRow[] {
	const rows: TGraphRow[] = [];
	let run: TVersion[] = [];
	const endRun = (): void => {
		const first = run[0];
		if (first != null && run.length >= RUN_MIN) {
			rows.push({ kind: 'run', versions: run, by: personName(first.author, user) });
		} else {
			rows.push(...run.map((version) => ({ kind: 'version' as const, version, isTip: false })));
		}
		run = [];
	};
	versions.forEach((version, i) => {
		if (i === 0) {
			rows.push({ kind: 'version', version, isTip: true });
			return;
		}
		const last = run.at(-1);
		const isSameRun = last != null && last.author === version.author && !version.agents.length;
		if (!isSameRun) {
			endRun();
		}
		if (version.agents.length > 0) {
			rows.push({ kind: 'version', version, isTip: false });
		} else {
			run.push(version);
		}
	});
	endRun();
	return rows;
}

/** Versions in a row from this many on fold into one */
export const RUN_MIN = 3;

/** Who made a version, short for the graph: the agents whose suggestions it kept, else you or the person */
export function versionWho(version: TVersion, user: string): string {
	return version.agents.length > 0 ? version.agents.join(', ') : personName(version.author, user);
}

function personName(author: string, user: string): string {
	return author === user ? 'you' : author;
}
