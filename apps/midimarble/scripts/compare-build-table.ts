// Compares a build table (`scripts/build-table.ts`) with the last good one, row by row: a row regresses when fewer notes play
// on time or there are more Problems. Time is reported, not judged, as runs vary. Exits 1 on a regression, so a release
// gate can stop on it.
// Usage: tsx scripts/compare-build-table.ts <baseline.json> <now.json>
import { readFileSync } from 'node:fs';

interface TRow {
	song: string;
	marbles: number;
	gravity: number;
	notes: string;
	problems: number;
	seconds: number;
}

const [baselinePath, nowPath] = process.argv.slice(2);
if (baselinePath == null || nowPath == null) throw new Error('Usage: tsx scripts/compare-build-table.ts <baseline.json> <now.json>');
const read = (path: string): TRow[] => JSON.parse(readFileSync(path, 'utf8')) as TRow[];
const key = (row: TRow): string => `${row.song} · ${row.marbles} marble${row.marbles === 1 ? '' : 's'} · ${row.gravity}`;
const playing = (row: TRow): number => Number(row.notes.split('/')[0]);

const baseline = new Map(read(baselinePath).map((row) => [key(row), row]));
let regressions = 0;
let before = 0;
let after = 0;
for (const row of read(nowPath)) {
	const was = baseline.get(key(row));
	if (was == null) {
		console.log(`new   ${key(row)}: ${row.notes}, ${row.problems} Problems, ${row.seconds} s`);
		continue;
	}
	before += was.seconds;
	after += row.seconds;
	const isWorse = playing(row) < playing(was) || row.problems > was.problems;
	if (isWorse) regressions++;
	console.log(`${isWorse ? 'WORSE' : 'ok   '} ${key(row)}: ${was.notes} → ${row.notes}, Problems ${was.problems} → ${row.problems}, ${was.seconds} → ${row.seconds} s`);
}
console.log(`${regressions} row(s) worse; total time ${before.toFixed(0)} → ${after.toFixed(0)} s`);
process.exitCode = regressions > 0 ? 1 : 0;
