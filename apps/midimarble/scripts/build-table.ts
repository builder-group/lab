// The comparison table for Build Entire Track: notes on time, Problems, time, camera, how rests and repeats come out
// and how close the marbles stay to their lines, per song, Gravity and marble count. Run it on two commits and compare
// the rows; nothing here chooses for the app.
// The songs are Jingle Bells and reference-20 from `fixtures/` and Ode to Joy (`songs.ts`), tuned on nothing; no other
// song has two marbles.
// Usage: tsx scripts/build-table.ts <out.json> [songs, comma] [gravities, comma] [marbles, comma: 1,2] [save-dir] [settings, JSON]
// One marble keeps the first and hands the others' notes to Backing; two runs the fixture as it is, where it has two.
// With a save folder each built project is written there, for a film of it (`export-blender-fixture.ts`). Settings, such as
// '{"tolerance":0.05}', go to every build in place of `BUILD_DEFAULTS`' (`TBuildSettings`).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { assignNotesCommands, buildTrack, type TBuildProgress, type TBuildSettings, checkRun, lineDistance, localBuildDeps, NO_BLENDER_OBJECTS, problemSummary } from '../src/modules/building';
import { filmCamera } from '../src/modules/camera';
import { applyProjectCommands, BACKING_ID, tieOf, type TProject, type TProjectCommand } from '../src/modules/project';
import { parseProject, serializeProject } from '../src/modules/project/project-file';
import { createSimulator, type TSimulationResult } from '../src/modules/simulation';
import { repeatShape } from './repeat-shape';
import { odeToJoy } from './songs';

const [out = '', songsText = 'jingle-bells,reference-20,ode-to-joy',gravitiesText = '0.25,0.3,0.35,0.5', marblesText = '1,2', saveDir = '', settingsText = '{}'] = process.argv.slice(2);
const settings = JSON.parse(settingsText) as Partial<TBuildSettings>;

function applied(project: TProject, commands: TProjectCommand[]): TProject {
	if (!commands.length) return project;
	const [isOk, error, next] = applyProjectCommands(project, commands);
	if (!isOk) throw error;
	return next;
}

/** A fixture, or Ode to Joy (`songs.ts`), which has one marble */
function song(name: string): TProject {
	if (name === 'ode-to-joy') return odeToJoy();
	const [isOk, error, parsed] = parseProject(readFileSync(`fixtures/${name}.marble.json`, 'utf8'));
	if (!isOk) throw error;
	return parsed;
}

function bare(name: string, gravity: number, marbles: number): TProject | null {
	const parsed = song(name);
	if (parsed.marbles.length < marbles) return null;
	let project: TProject = { ...parsed, gravity, track: { ...parsed.track, pieces: [], groups: [] } };
	for (const marble of project.marbles.slice(marbles)) {
		project = applied(project, assignNotesCommands(project, null, marble.hits.map((hit) => hit.id), BACKING_ID));
		project = applied(project, [{ type: 'removeMarble', marbleId: marble.id }]);
	}
	return { ...project, marbles: project.marbles.map(({ handOvers: _handOvers, waitsFrom: _waitsFrom, ...marble }) => marble) };
}

/** Notes, Problems and the camera's median distance up to the last note played */
function standing(project: TProject, result: TSimulationResult): Record<string, unknown> {
	const played = result.hits.filter((hit) => hit.status === 'onTime' || hit.status === 'drifting');
	const last = Math.max(0, ...played.map((hit) => hit.targetTime));
	const distances = Array.from(filmCamera(project, result).track?.distance ?? []);
	const built = distances.slice(0, Math.max(1, Math.round((last / Math.max(1e-9, result.duration)) * distances.length))).sort((a, b) => a - b);
	const problems = problemSummary(checkRun(project, result, NO_BLENDER_OBJECTS)).problems;
	return { notes: `${played.length}/${result.hits.length}`, problems: problems.length, titles: problems.slice(0, 3).map((issue) => issue.title), camera: Number((built[Math.floor(built.length / 2)] ?? 0).toFixed(3)) };
}

/** How far the marbles stay from their lines from their first note to their last, in cm (`lineDistance`), on average */
function fromLine(project: TProject, result: TSimulationResult): number | null {
	const distances = project.marbles.flatMap((marble) => {
		const [first, last] = [marble.hits[0]?.time, marble.hits.at(-1)?.time];
		const distance = first != null && last != null ? lineDistance(project, result, marble.id, first, last) : null;
		return distance != null ? [distance] : [];
	});
	return distances.length ? Number(((distances.reduce((sum, value) => sum + value, 0) / distances.length) * 100).toFixed(1)) : null;
}

/** The live Patterns the build placed, by kind */
function patterns(project: TProject): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const group of project.track.groups) if (group.pattern != null) counts[group.pattern.kind] = (counts[group.pattern.kind] ?? 0) + 1;
	return counts;
}

/** What fills each rest: a Switchback or Chain is a hook cluster, a path rail one stroke */
function rests(project: TProject): Record<string, number> {
	const counts: Record<string, number> = { stroke: 0, hooks: 0, legs: 0, tunnel: 0 };
	for (const piece of project.track.pieces) {
		const tie = tieOf(piece);
		if (tie == null || tie.kind === 'plays' || (piece.type !== 'rail' && piece.type !== 'tunnel')) continue;
		if (piece.type === 'tunnel') counts['tunnel'] = (counts['tunnel'] ?? 0) + 1;
		else if (piece.layout === 'switchback' || piece.layout === 'chain') {
			counts['hooks'] = (counts['hooks'] ?? 0) + 1;
			counts['legs'] = (counts['legs'] ?? 0) + (piece.params['turns'] ?? 1);
		} else counts['stroke'] = (counts['stroke'] ?? 0) + 1;
	}
	return counts;
}

const rows: unknown[] = [];
for (const song of songsText.split(',')) {
	for (const marbles of marblesText.split(',').map(Number)) {
		for (const gravity of gravitiesText.split(',').map(Number)) {
			const project = bare(song, gravity, marbles);
			if (project == null) continue;
			const sim = await createSimulator();
			const started = performance.now();
			// A progress line on stderr every 10 s, and the longest wait for a new note
			const wait = { done: -1, since: started, longest: 0, shownAt: started };
			const onProgress = (progress: TBuildProgress): void => {
				const now = performance.now();
				if (progress.done > wait.done) {
					wait.longest = Math.max(wait.longest, now - wait.since);
					wait.since = now;
				}
				wait.done = progress.done;
				if (now - wait.shownAt < 10000) return;
				wait.shownAt = now;
				console.error(`${song} ${marbles} ${gravity}: ${progress.done} of ${progress.total} notes, at ${progress.at.toFixed(1)} s, ${progress.restarts} restarts, ${((now - started) / 1000).toFixed(0)} s`);
			};
			const outcome = await buildTrack(project, { ...localBuildDeps(sim), onProgress }, { settings });
			const line = { song, marbles, gravity, ...standing(outcome.project, outcome.result), seconds: Number(((performance.now() - started) / 1000).toFixed(1)), longestWait: Number((wait.longest / 1000).toFixed(1)), ...(outcome.stall != null ? { stall: `${outcome.stall.hitId} at ${outcome.stall.time.toFixed(2)} s: ${outcome.stall.why}` } : {}), attempts: outcome.attempts, rests: rests(outcome.project), patterns: patterns(outcome.project), lineCm: fromLine(outcome.project, outcome.result), repeats: repeatShape(outcome.project, outcome.result), counts: Object.fromEntries(Object.entries(outcome.counts).filter(([, count]) => count > 0)) };
			sim.dispose();
			rows.push(line);
			console.log(JSON.stringify(line));
			if (out !== '') writeFileSync(out, JSON.stringify(rows, null, '\t'));
			if (saveDir !== '') {
				mkdirSync(saveDir, { recursive: true });
				// A song given by its path, such as `../.local/perf/long`, saves under its own name
				writeFileSync(`${saveDir}/${basename(song)}-${marbles}-${gravity}.marble.json`, serializeProject(outcome.project));
			}
		}
	}
}
