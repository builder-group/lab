import type { Version } from '@/environment';
import { isoDay, recentDay } from '@/lib';
import { versionActivity } from '../authors';

/** A day of History: its versions newest first, as rows, under a header such as "Today · 3 versions" */
export interface THistoryDay {
	/**
	 * The local date, `2026-10-17`, stable while the day gets versions. A date that shows again, for versions out of
	 * date order such as a rebase leaves, gets `#2` and so on.
	 */
	key: string;
	/** "Today", "Yesterday", "Oct 17", or "Oct 17, 2025" in another year */
	label: string;
	/** How many versions the day has, also those folded into runs */
	count: number;
	rows: THistoryRow[];
}

/** A row of History: one version, or a run of versions by the same person folded into one */
export type THistoryRow =
	| { kind: 'version'; version: Version; isNewest: boolean }
	| { kind: 'run'; versions: Version[]; by: string };

/**
 * Versions grouped by the local day they were made, newest first. Within a day, versions saved one after another by the
 * same person with no agent's writes, such as versions saved after a pause, fold into "4 versions by you" from
 * `RUN_MIN` on, so many small versions don't bury the others. A version someone named shows on its own, its name being
 * what it is found by, and so does the newest, since it carries the branch. `user` is the name your versions are saved
 * under.
 */
export function historyDays(versions: Version[], user: string, now = Date.now()): THistoryDay[] {
	const days: THistoryDay[] = [];
	let day: Version[] = [];
	const endDay = (): void => {
		const first = day[0];
		if (first != null) {
			const date = dayKey(first.time * 1000);
			const seen = days.filter((d) => d.key.split('#')[0] === date).length;
			days.push({
				key: seen > 0 ? `${date}#${seen + 1}` : date,
				label: recentDay(first.time * 1000, now),
				count: day.length,
				rows: dayRows(day, user, days.length === 0)
			});
		}
		day = [];
	};
	for (const version of versions) {
		const last = day.at(-1);
		if (last != null && dayKey(last.time * 1000) !== dayKey(version.time * 1000)) {
			endDay();
		}
		day.push(version);
	}
	endDay();
	return days;
}

/** Versions in a row from this many on fold into one */
const RUN_MIN = 3;

function dayRows(versions: Version[], user: string, hasNewest: boolean): THistoryRow[] {
	const rows: THistoryRow[] = [];
	let run: Version[] = [];
	const endRun = (): void => {
		const first = run[0];
		if (first != null && run.length >= RUN_MIN) {
			rows.push({ kind: 'run', versions: run, by: personName(first.author, user) });
		} else {
			rows.push(...run.map((version) => ({ kind: 'version' as const, version, isNewest: false })));
		}
		run = [];
	};
	versions.forEach((version, i) => {
		if (hasNewest && i === 0) {
			rows.push({ kind: 'version', version, isNewest: true });
			return;
		}
		const last = run.at(-1);
		const isOnItsOwn =
			version.agents.length > 0 ||
			version.outside.length > 0 ||
			versionActivity(version, user).did == null;
		const isSameRun = last != null && last.author === version.author && !isOnItsOwn;
		if (!isSameRun) {
			endRun();
		}
		if (isOnItsOwn) {
			rows.push({ kind: 'version', version, isNewest: false });
		} else {
			run.push(version);
		}
	});
	endRun();
	return rows;
}

/**
 * The earliest and latest time of a run's versions, in seconds. History lists versions in git's order, by commit time,
 * while each shows its author time, which a rebase or an amend can leave out of order, so neither end of the list is
 * sure to be the earliest.
 */
export function runTimes(versions: Version[]): { from: number; to: number } | null {
	if (!versions.length) {
		return null;
	}
	const times = versions.map((version) => version.time);
	return { from: Math.min(...times), to: Math.max(...times) };
}

function dayKey(ms: number): string {
	return isoDay(new Date(ms));
}

function personName(author: string, user: string): string {
	return author === user ? 'you' : author;
}
