/**
 * Writes the benchmark's workspace, a made-up life planner the size of a real one: about 16,700 pages, of which 2,000
 * notes in three levels of folders, ten journal pages of about 400 blocks, a book draft of 2,000, and four databases
 * with relations, rollups, formulas and several views each: Tasks of 2,000 rows, Projects of 150, Contacts of 1,000 and
 * a Log of 1,500, an Archive of 10,000 rows, and a folder of photos. The output depends on nothing but this file, so
 * every run times the same workspace.
 *
 * It is a git repository with a long history, as a workspace used for years is: a first version of nearly everything,
 * as an import makes, the photos making it big, then thousands of versions, each of a few pages. Its objects are
 * loose, as Kioku's versions leave them until git's gc packs them. The journal
 * pages come after the first version, each made under another name and renamed halfway, and grow version by version,
 * as do some hundred notes, so a page's history, its last edit and a version made now read what grows with a history.
 *
 * ```sh
 * node tests/bench/workspace.ts <folder>
 * ```
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { capitalize, day, pad, pick, randomFrom, type TRandom } from '../made-up.ts';

export const TASKS = 2000;
export const CONTACTS = 1000;
export const ARCHIVE = 10000;
const PROJECTS = 150;
const LOG = 1500;
const AREAS = 8;
const TOPICS = 10;
const NOTES_PER_TOPIC = 25;
const JOURNAL = 10;
/** The notes and journal pages among the favorites, which the benchmark opens from the sidebar */
const FAVORITE_NOTES = 8;
const FAVORITE_JOURNALS = 2;
const JOURNAL_BLOCKS = 400;
export const BOOK_BLOCKS = 2000;

/** Bumped whenever the output changes, so a cached copy is made again */
export const BENCH_WORKSPACE_VERSION = 3;

/** The versions of the history, the first of nearly everything among them */
export const VERSIONS = 3000;
/** The notes that grow over the history, from the first */
const GROWN_NOTES = 300;
/** Photos of `PHOTO_BYTES` each, which no text names, for a big pack */
const PHOTOS = 160;
const PHOTO_BYTES = 512 * 1024;

/** The titles the benchmark opens, by what they are */
export const BENCH_PAGES = {
	dashboard: 'Dashboard',
	tasks: 'Tasks',
	projects: 'Projects',
	contacts: 'Contacts',
	archive: 'Archive',
	book: 'Book draft',
	/** The `n`th note, from 0, by its title */
	note: (n: number): string => noteTitle(n),
	/** The `n`th journal page, from 1 */
	journal: (n: number): string => `Journal ${pad(n, 2)}`
};

/** Every file of the workspace, by its path in it */
function benchFiles(): Map<string, string> {
	const files = new Map<string, string>();
	const random = randomFrom(20261209);
	files.set('kioku.yaml', workspaceYaml());
	files.set('Dashboard.md', DASHBOARD);

	files.set('Projects/database.yaml', PROJECTS_DATABASE);
	for (let n = 1; n <= PROJECTS; n++) {
		files.set(`Projects/${projectTitle(n)}.md`, projectRow(n, random));
	}
	files.set('Tasks/database.yaml', TASKS_DATABASE);
	for (let n = 1; n <= TASKS; n++) {
		files.set(`Tasks/${taskTitle(n)}.md`, taskRow(n, random));
	}
	files.set('Contacts/database.yaml', CONTACTS_DATABASE);
	for (let n = 1; n <= CONTACTS; n++) {
		files.set(`Contacts/${contactTitle(n)}.md`, contactRow(n, random));
	}
	files.set('Log/database.yaml', LOG_DATABASE);
	for (let n = 1; n <= LOG; n++) {
		const row = logRow(n, random);
		files.set(`Log/${row.title}.md`, row.text);
	}

	const notes = AREAS * TOPICS * NOTES_PER_TOPIC;
	for (let n = 0; n < notes; n++) {
		files.set(notePath(n), note(n, notes, random));
	}
	for (let n = 1; n <= JOURNAL; n++) {
		files.set(`Journal/${BENCH_PAGES.journal(n)}.md`, journalPage(random, JOURNAL_BLOCKS));
	}
	// Of their own numbers, so adding them left the pages above as they were
	const more = randomFrom(20261212);
	files.set(`${BENCH_PAGES.book}.md`, journalPage(more, BOOK_BLOCKS));
	files.set('Archive/database.yaml', ARCHIVE_DATABASE);
	for (let n = 1; n <= ARCHIVE; n++) {
		files.set(`Archive/${archiveTitle(n)}.md`, archiveRow(more));
	}
	return files;
}

/**
 * Writes the workspace into `root`, an empty or missing folder, with its history, see the module: the files as they
 * are now on disk, and the versions that led to them built with `git fast-import`, the last one's files the same
 */
export function writeBenchWorkspace(root: string): number {
	const files = benchFiles();
	const photos = benchPhotos();
	for (const [file, text] of [...files, ...photos]) {
		const target = path.join(root, file);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, text);
	}
	const git = (args: string[], input?: Buffer): string =>
		execFileSync('git', ['-C', root, ...args], {
			input,
			encoding: 'utf8',
			maxBuffer: 64 * 1024 * 1024
		});
	git(['init', '-q', '-b', 'main']);
	git(['config', 'user.name', 'Kioku Bench']);
	git(['config', 'user.email', 'bench@kioku.localhost']);
	git(['fast-import', '--quiet'], historyStream(files, photos));
	// Loose, as the versions Kioku saves with git's plumbing leave their objects until git's gc packs them
	const packs = path.join(root, '.git', 'objects', 'pack');
	for (const name of fs.readdirSync(packs).filter((n) => n.endsWith('.pack'))) {
		const pack = path.join(packs, name);
		const bytes = fs.readFileSync(pack);
		for (const kind of ['.pack', '.idx', '.rev']) {
			fs.rmSync(pack.replace(/\.pack$/, kind), { force: true });
		}
		git(['unpack-objects', '-q'], bytes);
	}
	// Git's index as the last version, with the files' times
	git(['reset', '-q']);
	git(['update-index', '-q', '--refresh']);
	const left = git(['status', '--porcelain']);
	if (left !== '') {
		throw new Error(`The history's last version differs from the files:\n${left}`);
	}
	return files.size + photos.size;
}

/** The photos, bytes that don't compress, as a camera's */
function benchPhotos(): Map<string, Buffer> {
	const random = randomFrom(20261210);
	const photos = new Map<string, Buffer>();
	for (let n = 1; n <= PHOTOS; n++) {
		const bytes = Buffer.alloc(PHOTO_BYTES);
		for (let i = 0; i < bytes.length; i += 4) {
			bytes.writeUInt32LE(Math.floor(random() * 4294967296), i);
		}
		photos.set(`Photos/Photo ${pad(n)}.jpg`, bytes);
	}
	return photos;
}

/**
 * The history as `git fast-import` reads it: a first version of everything but the journal and with the grown notes
 * at their start, then one version after another, each a stage of one journal page or grown note, every tenth a
 * journal page's. A page's stages give it more of its text each time, the last one all of it; a journal page starts as
 * a draft and is renamed at its middle stage.
 */
function historyStream(files: Map<string, string>, photos: Map<string, Buffer>): Buffer {
	const journals = [...files.keys()].filter((file) => file.startsWith('Journal/'));
	const grown = Array.from({ length: GROWN_NOTES }, (_, n) => notePath(n));
	// Each version after the first, by the page it changes
	const plan: string[] = [];
	for (let step = 1; step < VERSIONS; step++) {
		const list = step % 10 === 0 ? journals : grown;
		plan.push(list[Math.floor(step / (list === journals ? 10 : 1)) % list.length] ?? '');
	}
	const stages = new Map<string, number>();
	for (const file of plan) {
		stages.set(file, (stages.get(file) ?? 0) + 1);
	}
	const draft = (file: string): string => file.replace('Journal/Journal ', 'Journal/Draft ');

	const chunks: Buffer[] = [];
	const line = (text: string): void => {
		chunks.push(Buffer.from(`${text}\n`));
	};
	const data = (bytes: Buffer): void => {
		line(`data ${String(bytes.length)}`);
		chunks.push(bytes, Buffer.from('\n'));
	};
	let time = Date.UTC(2023, 0, 2) / 1000;
	const commit = (message: string, changes: () => void): void => {
		time += 3600;
		line('commit refs/heads/main');
		line(`committer Kioku Bench <bench@kioku.localhost> ${String(time)} +0000`);
		data(Buffer.from(message));
		changes();
	};
	const put = (file: string, text: string | Buffer): void => {
		line(`M 100644 inline ${file}`);
		data(typeof text === 'string' ? Buffer.from(text) : text);
	};

	commit('Create workspace', () => {
		for (const [file, text] of files) {
			if (!file.startsWith('Journal/')) {
				put(file, stages.has(file) ? grownText(text, 0, stages.get(file) ?? 1) : text);
			}
		}
		for (const [file, bytes] of photos) {
			put(file, bytes);
		}
	});
	const done = new Map<string, number>();
	for (const file of plan) {
		const stage = (done.get(file) ?? 0) + 1;
		done.set(file, stage);
		const count = stages.get(file) ?? 1;
		const text = grownText(files.get(file) ?? '', stage, count);
		const isJournal = file.startsWith('Journal/');
		const middle = Math.ceil(count / 2);
		const at = isJournal && stage < middle ? draft(file) : file;
		const title = path.basename(at, '.md');
		if (isJournal && stage === 1) {
			commit(`Created ${title}`, () => put(at, text));
		} else if (isJournal && stage === middle) {
			commit(`Renamed ${path.basename(draft(file), '.md')} to ${title}`, () => {
				line(`D ${draft(file)}`);
				put(at, text);
			});
		} else {
			commit(`Edited ${title}`, () => put(at, text));
		}
	}
	return Buffer.concat(chunks);
}

/** A page's text at `stage` of `stages`: its frontmatter and that share of its body's lines, all of them at the last */
function grownText(text: string, stage: number, stages: number): string {
	const end = text.startsWith('---\n') ? text.indexOf('\n---\n', 4) + 5 : 0;
	const lines = text.slice(end).split('\n');
	const kept = Math.ceil((lines.length * (stage + 1)) / (stages + 1));
	return text.slice(0, end) + lines.slice(0, kept).join('\n') + (kept < lines.length ? '\n' : '');
}

// MARK: - Workspace and Dashboard

/** The workspace's settings, with the pages the benchmark opens from the sidebar among the favorites */
function workspaceYaml(): string {
	const favorites = [
		...Array.from({ length: FAVORITE_NOTES }, (_, n) => notePath(n)),
		...Array.from(
			{ length: FAVORITE_JOURNALS },
			(_, n) => `Journal/${BENCH_PAGES.journal(n + 1)}.md`
		),
		`${BENCH_PAGES.book}.md`
	];
	return `format: 1
# Generated by tests/bench/workspace.ts
favorites:
${favorites.map((file) => `  - ${JSON.stringify(file.replace(/\.md$/, ''))}`).join('\n')}
order:
  - Dashboard
  - Tasks
  - Projects
  - Contacts
  - Log
  - Archive
  - Journal
  - Notes
`;
}

const DASHBOARD = `---
icon: 🏠
---
Everything for this week, from the databases below.

## Open tasks

\`\`\`kioku.view@1
views:
  - name: Open
    database: Tasks
    filter:
      - property: Status
        is_not: Done
    sort:
      - property: Due
        direction: ascending
    columns: [Status, Priority, Due, Project]
\`\`\`

## Projects

\`\`\`kioku.view@1
views:
  - name: Active
    database: Projects
    filter:
      - property: Stage
        is: Active
    sort:
      - property: Started
        direction: descending
\`\`\`
`;

// MARK: - Databases

const AREA_NAMES = ['Health', 'House', 'Work', 'Money', 'Learning', 'Friends', 'Travel', 'Garden'];

const PROJECTS_DATABASE = `title: Projects
icon: 🗂️
# Generated by tests/bench/workspace.ts
properties:
  - name: Area
    type: select
    options: [${AREA_NAMES.join(', ')}]
  - name: Stage
    type: status
    options:
      - { name: Idea, group: todo }
      - { name: Active, group: doing }
      - { name: Paused, group: doing, color: gray }
      - { name: Finished, group: done }
  - name: Owner
    type: text
  - name: Started
    type: date
  - name: Budget
    type: number
    format: currency
    currency: EUR
  - name: Task count
    type: rollup
    relation: Tasks
    property: title
    function: count
  - name: Estimate
    type: rollup
    relation: Tasks
    property: Estimate
    function: sum
  - name: Monthly
    type: formula
    formula: prop("Budget") / 12

views:
  - name: All projects
    columns: [Area, Stage, Owner, Started, Budget, Task count, Estimate, Monthly]
  - name: Active
    filter:
      - property: Stage
        is: Active
    sort:
      - property: Started
        direction: descending
    columns: [Area, Stage, Task count]
  - name: By area
    type: board
    group_by: Area
    columns: [Stage, Task count]
`;

const TASKS_DATABASE = `title: Tasks
icon: ✅
# Generated by tests/bench/workspace.ts
properties:
  - name: Status
    type: status
    options:
      - { name: To do, group: todo }
      - { name: Waiting, group: todo, color: yellow }
      - { name: In progress, group: doing }
      - { name: Done, group: done }
  - name: Priority
    type: select
    options:
      - { name: High, color: red }
      - { name: Medium, color: yellow }
      - { name: Low, color: gray }
  - name: Due
    type: date
  - name: Estimate
    type: number
  - name: Tags
    type: multi_select
    options: [Errand, Call, Email, Deep work, Shopping, Admin, Repair]
  - name: Flagged
    type: checkbox
  - name: Notes
    type: text
  - name: Project
    type: relation
    database: Projects
    reverse: Tasks
  - name: Area
    type: rollup
    relation: Project
    property: Area
    function: show
  - name: Points
    type: formula
    formula: prop("Estimate") * 3

views:
  - name: All tasks
    columns: [Status, Priority, Due, Estimate, Tags, Flagged, Notes, Project, Area, Points]
  - name: By status
    type: board
    group_by: Status
    columns: [Priority, Due, Project]
  - name: Open
    filter:
      - property: Status
        is_not: Done
    sort:
      - property: Due
        direction: ascending
    columns: [Status, Priority, Due, Project]
  - name: By priority
    type: list
    group_by:
      property: Priority
    columns: [Status, Due]
  - name: Cards
    type: gallery
    preview: none
    card_size: small
    columns: [Status, Project]
`;

const COMPANIES = Array.from({ length: 20 }, (_, i) => `Company ${String.fromCharCode(65 + i)}`);

const CONTACTS_DATABASE = `title: Contacts
icon: 👥
# Generated by tests/bench/workspace.ts
properties:
  - name: Company
    type: select
    options: [${COMPANIES.join(', ')}]
  - name: Role
    type: text
  - name: Email
    type: email
  - name: Phone
    type: phone
  - name: Last met
    type: date
  - name: Close
    type: checkbox
  - name: Score
    type: number
  - name: Rank
    type: formula
    formula: prop("Score") * 10

views:
  - name: Everyone
    sort:
      - property: Last met
        direction: descending
    columns: [Company, Role, Email, Phone, Last met, Close, Score, Rank]
  - name: By company
    type: board
    group_by: Company
    columns: [Role]
  - name: Cards
    type: gallery
    preview: none
    columns: [Company, Role]
`;

const MOODS = ['Great', 'Good', 'Okay', 'Low'];
const HABITS = ['Run', 'Read', 'Stretch', 'Meditate', 'Cook', 'Walk'];

const LOG_DATABASE = `title: Log
icon: 📓
# Generated by tests/bench/workspace.ts
properties:
  - name: Date
    type: date
  - name: Mood
    type: select
    options: [${MOODS.join(', ')}]
  - name: Sleep
    type: number
  - name: Energy
    type: number
  - name: Habits
    type: multi_select
    options: [${HABITS.join(', ')}]
  - name: Rested
    type: formula
    formula: prop("Sleep") >= 7

views:
  - name: Days
    sort:
      - property: Date
        direction: descending
    columns: [Date, Mood, Sleep, Energy, Habits, Rested]
  - name: By mood
    type: board
    group_by: Mood
    columns: [Date, Energy]
`;

// A database as big as a few years' saved articles or a long import, with no relations, so its time is its rows'
const ARCHIVE_DATABASE = `title: Archive
icon: 🗄️
# Generated by tests/bench/workspace.ts
properties:
  - name: Kind
    type: select
    options: [Article, Book, Video, Podcast, Paper]
  - name: Status
    type: status
    options:
      - { name: Saved, group: todo }
      - { name: Reading, group: doing }
      - { name: Read, group: done }
  - name: Added
    type: date
  - name: Rating
    type: number
  - name: Topics
    type: multi_select
    options: [${AREA_NAMES.join(', ')}]
  - name: Summary
    type: text
  - name: Stars
    type: formula
    formula: prop("Rating") * 2

views:
  - name: Everything
    columns: [Kind, Status, Added, Rating, Topics, Summary, Stars]
`;

function archiveTitle(n: number): string {
	return `${capitalize(WORDS[(n * 3) % WORDS.length] ?? '')} ${WORDS[(n * 13 + 5) % WORDS.length] ?? ''} ${pad(n, 5)}`;
}

function archiveRow(random: TRandom): string {
	const topics = [pick(random, AREA_NAMES), pick(random, AREA_NAMES)].filter(
		(topic, i, all) => all.indexOf(topic) === i
	);
	return `---
Kind: ${pick(random, ['Article', 'Article', 'Book', 'Video', 'Podcast', 'Paper'])}
Status: ${pick(random, ['Saved', 'Saved', 'Reading', 'Read', 'Read'])}
Added: ${day(random, 2020 + Math.floor(random() * 7))}
Rating: ${String(1 + Math.floor(random() * 5))}
Topics: [${topics.join(', ')}]
Summary: ${capitalize(words(random, 6))}
---
`;
}

function projectTitle(n: number): string {
	return `Project ${pad(n, 3)} ${PROJECT_WORDS[n % PROJECT_WORDS.length] ?? ''}`;
}

function taskTitle(n: number): string {
	return `${capitalize(TASK_VERBS[n % TASK_VERBS.length] ?? '')} ${WORDS[(n * 7) % WORDS.length] ?? ''} ${pad(n)}`;
}

function contactTitle(n: number): string {
	return `${FIRST_NAMES[n % FIRST_NAMES.length] ?? ''} ${LAST_NAMES[(n * 3) % LAST_NAMES.length] ?? ''} ${pad(n)}`;
}

function notePath(n: number): string {
	const area = AREA_NAMES[n % AREAS] ?? '';
	return `Notes/${area}/${area} topic ${String(Math.floor(n / AREAS) % TOPICS)}/${noteTitle(n)}.md`;
}

function noteTitle(n: number): string {
	return `${capitalize(WORDS[(n * 5) % WORDS.length] ?? '')} ${WORDS[(n * 11 + 3) % WORDS.length] ?? ''} note ${pad(n)}`;
}

function projectRow(n: number, random: TRandom): string {
	const stage = pick(random, ['Idea', 'Active', 'Active', 'Paused', 'Finished']);
	return `---
Area: ${AREA_NAMES[n % AREA_NAMES.length] ?? ''}
Stage: ${stage}
Owner: ${pick(random, FIRST_NAMES)}
Started: ${day(random, 2025)}
Budget: ${String(Math.floor(random() * 50) * 100)}
---
${paragraph(random)}

- [ ] ${sentence(random)}
- [x] ${sentence(random)}
`;
}

function taskRow(n: number, random: TRandom): string {
	const status = pick(random, ['To do', 'To do', 'Waiting', 'In progress', 'Done', 'Done']);
	const tags = [pick(random, TAGS), pick(random, TAGS)].filter(
		(tag, i, all) => all.indexOf(tag) === i
	);
	const project = projectTitle(1 + Math.floor(random() * PROJECTS));
	const body = n % 4 === 0 ? `\n${paragraph(random)}\n` : '';
	return `---
Status: ${status}
Priority: ${pick(random, ['High', 'Medium', 'Medium', 'Low'])}
Due: ${day(random, 2026)}
Estimate: ${String(1 + Math.floor(random() * 8))}
Tags: [${tags.join(', ')}]
Flagged: ${String(random() < 0.2)}
Notes: ${capitalize(words(random, 4))}
Project: "[[${project}]]"
---
${body}`;
}

function contactRow(n: number, random: TRandom): string {
	return `---
Company: ${COMPANIES[n % COMPANIES.length] ?? ''}
Role: ${capitalize(words(random, 2))}
Email: person${pad(n)}@example.com
Phone: "+1 555 01${pad(n % 100, 2)}"
Last met: ${day(random, 2026)}
Close: ${String(random() < 0.3)}
Score: ${String(Math.floor(random() * 10))}
---
`;
}

function logRow(n: number, random: TRandom): { title: string; text: string } {
	// One row a day, counting back from the end of 2026
	const date = new Date(Date.UTC(2026, 11, 31 - n));
	const iso = date.toISOString().slice(0, 10);
	const habits = HABITS.filter(() => random() < 0.4);
	return {
		title: `Day ${iso}`,
		text: `---
Date: ${iso}
Mood: ${pick(random, MOODS)}
Sleep: ${String(5 + Math.floor(random() * 5))}
Energy: ${String(1 + Math.floor(random() * 5))}
Habits: [${habits.join(', ')}]
---
${n % 3 === 0 ? `${paragraph(random)}\n` : ''}`
	};
}

// MARK: - Pages

/** A note of a heading and a dozen blocks, linking a task and the note before it */
function note(n: number, count: number, random: TRandom): string {
	const parts = [
		`## ${capitalize(words(random, 3))}`,
		paragraph(random),
		`- ${sentence(random)}\n- ${sentence(random)}\n- ${sentence(random)}`,
		`See [[${taskTitle(1 + (n % TASKS))}]] and [[${noteTitle((n + count - 1) % count)}]].`,
		paragraph(random),
		`- [ ] ${sentence(random)}\n- [x] ${sentence(random)}`,
		`> ${sentence(random)}`,
		paragraph(random)
	];
	return `${parts.join('\n\n')}\n`;
}

/** A long journal page: a table of contents, then sections of the common blocks, `count` top-level blocks */
function journalPage(random: TRandom, count: number): string {
	const blocks: string[] = ['```kioku.contents@1\n```'];
	for (let i = 1; blocks.length < count; i++) {
		switch (i % 12) {
			case 1:
				blocks.push(`## ${capitalize(words(random, 3))} ${String(i)}`);
				break;
			case 4:
				blocks.push(`- [ ] ${sentence(random)}`);
				break;
			case 6:
				blocks.push(`- ${sentence(random)} with **bold** words`);
				break;
			case 8:
				blocks.push(`> ${sentence(random)}`);
				break;
			case 10:
				blocks.push(`See [[${taskTitle(1 + (i % TASKS))}]] on @2026-12-0${String(1 + (i % 9))}.`);
				break;
			case 11:
				blocks.push(
					i % 48 === 11 ? '```ts\nconst total = items.length;\n```' : `1. ${sentence(random)}`
				);
				break;
			default:
				blocks.push(paragraph(random));
		}
	}
	return `---\nicon: 📔\n---\n${blocks.join('\n\n')}\n`;
}

// MARK: - Words

const WORDS = [
	'garden',
	'kettle',
	'harbor',
	'lantern',
	'meadow',
	'pebble',
	'window',
	'ladder',
	'orchard',
	'compass',
	'notebook',
	'river',
	'valley',
	'thread',
	'basket',
	'candle',
	'bicycle',
	'feather',
	'market',
	'tunnel',
	'island',
	'mirror',
	'stone',
	'paper',
	'cloud',
	'morning',
	'balcony',
	'whistle',
	'quiet',
	'kitchen',
	'budget',
	'review'
];
const TASK_VERBS = [
	'call',
	'fix',
	'buy',
	'plan',
	'write',
	'clean',
	'book',
	'order',
	'check',
	'send'
];
const PROJECT_WORDS = [
	'Garden shed',
	'Tax return',
	'Kitchen',
	'Trip',
	'Course',
	'Website',
	'Bike',
	'Move'
];
const TAGS = ['Errand', 'Call', 'Email', 'Deep work', 'Shopping', 'Admin', 'Repair'];
const FIRST_NAMES = [
	'Ada',
	'Ben',
	'Cleo',
	'Dan',
	'Eva',
	'Finn',
	'Gia',
	'Hugo',
	'Ines',
	'Jon',
	'Kai',
	'Lea'
];
const LAST_NAMES = [
	'Arden',
	'Brook',
	'Carver',
	'Dale',
	'Ellis',
	'Frost',
	'Gray',
	'Hale',
	'Ives',
	'Lane'
];

function paragraph(random: TRandom): string {
	return Array.from({ length: 2 + Math.floor(random() * 3) }, () => sentence(random)).join(' ');
}

function sentence(random: TRandom): string {
	return `${capitalize(words(random, 6 + Math.floor(random() * 8)))}.`;
}

function words(random: TRandom, count: number): string {
	return Array.from({ length: count }, () => pick(random, WORDS)).join(' ');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const root = process.argv[2];
	if (root == null) {
		process.stderr.write('Usage: node tests/bench/workspace.ts <folder>\n');
		process.exit(1);
	}
	const count = writeBenchWorkspace(path.resolve(root));
	process.stdout.write(`Wrote ${String(count)} files into ${root}\n`);
}
