import { Err, Ok, type TResult } from 'tuple-result';
import { host } from '@/environment';
import { createId, parseProject, type TProject } from '@/modules/project';

// The shipped examples, apart from the tests' fixtures; they load on demand so the start screen stays light
const projects = import.meta.glob<unknown>('../../../examples/*.marble.json', { import: 'default' });
// Song files an example ships next to its JSON, named like the file name in the song's package path
const songFiles = import.meta.glob<string>(['../../../examples/*.mid', '../../../examples/*.wav'], {
	query: '?url',
	import: 'default'
});

/**
 * The examples in the order they teach the app, each a finished project to play and pull apart like Logic's demo songs:
 * small playgrounds that each show one thing, then one finished film
 */
export const examples: TExample[] = [
	{ id: 'first-notes', title: 'First Notes', detail: 'The first line of Jingle Bells, built: select a note to see what the bar offers there' },
	{ id: 'zigzag', title: 'Zigzag', detail: 'Select the Zigzag to change its Width, or Flatten it' },
	{ id: 'rest', title: 'A Rest', detail: 'A Curved Rail carries the marble through a rest' },
	{ id: 'two-marbles', title: 'Two Marbles', detail: 'Melody and Bass, a marble each, in Studio: the Theme row in Film swaps the look' },
	{ id: 'recording', title: 'From a Recording', detail: 'A recording with its suggested notes, built: tap along with T to add your own' },
	{ id: 'christmas', title: 'Christmas', detail: 'Jingle Bells, built and dressed for the film' }
].filter((example) => projects[projectPath(example.id)] != null);

export interface TExample {
	id: string;
	title: string;
	detail: string;
}

export interface TLoadedExample {
	project: TProject;
	/** Song files to copy into the new package before the project opens */
	files: TExampleFile[];
}

export interface TExampleFile {
	// Package-relative path the project's song points at, such as `audio/jingle-bells.mid`
	path: string;
	url: string;
}

/** A fresh, independent copy of an example with the song files it ships, ready to open as an unsaved project */
export async function loadExample(example: TExample): Promise<TResult<TLoadedExample, Error>> {
	const load = projects[projectPath(example.id)];
	if (load == null) return Err(new Error(`${example.title} isn't included in this build. Choose another example.`));
	const [isProjectOk, projectErr, project] = parseProject(JSON.stringify(await load()));
	if (!isProjectOk) return Err(projectErr);
	const files: TExampleFile[] = [];
	for (const song of project.songs) {
		if (song.path == null) continue;
		const loadUrl = songFiles[`../../../examples/${song.path.split('/').pop() ?? ''}`];
		if (loadUrl == null) return Err(new Error(`${example.title} is missing its song, ${song.name}. Choose another example.`));
		files.push({ path: song.path, url: await loadUrl() });
	}
	return Ok({ project: { ...project, id: createId('project'), title: example.title, revision: 0 }, files });
}

/** Copies an example's song files into its new package, so the package is complete like an imported one */
export async function copyExampleFiles(packagePath: string, files: TExampleFile[]): Promise<TResult<void, Error>> {
	for (const file of files) {
		const [isCopiedOk, copiedErr] = await host.addPackageFile(packagePath, file.path, file.url);
		if (!isCopiedOk) return Err(new Error(`${file.path.split('/').pop()} couldn't be copied into the project: ${copiedErr.message}. The project opens without its song.`));
	}
	return Ok(undefined);
}

function projectPath(id: string): string {
	return `../../../examples/${id}.marble.json`;
}
