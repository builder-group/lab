import { TEMPLATE_FOLDER } from './templates';

const DAILY_TEMPLATE = `## Grateful for

## What happened

## Tomorrow
`;

const WEEKLY_TEMPLATE = `## Wins

## What drained me

## What I learned

## Next week, I will
`;

const AGENTS = `# Workspace guide for agents

This folder is a Kioku workspace: plain Markdown and YAML in a git repository. The person reads and edits it in the Kioku app.

## Changing pages

- Use Kioku's MCP tools (\`kioku mcp\`; connect it from "Connect an agent" in the app): read with \`read_page\`, \`search\` and \`query_database\`, and change pages with \`edit_page\`, \`create_page\`, \`create_from_template\`, \`rename_page\` and \`delete_page\`.
- Each write changes the files at once and shows in Kioku's Changes under your name, with your reason, until it is in a version. The person can discard it there.
- If you edit files directly instead, Kioku shows those edits as changed outside Kioku, without your name or reasons, waiting for review.
- Do not commit: Kioku saves versions, and your changes become a version of their own.

## Layout

- \`Journal/YYYY-MM-DD.md\`: one page per day, made each day from \`Templates/Journal/Daily.md\`
- \`Reviews/YYYY-Www.md\`: weekly reviews with ISO week numbers, made each Monday from \`Templates/Reviews/Weekly review.md\`
- A database's templates are pages in \`Templates/<database name>/\`. \`templates:\` in its \`database.yaml\` names the default one and the ones that repeat. \`create_from_template\` makes a row from one, such as today's daily page.
- A folder with a \`database.yaml\` is a database. Each \`.md\` file in it is a row. Row properties live in YAML frontmatter and use the names and types declared in \`database.yaml\` (text, number, select, date, checkbox). Views in \`database.yaml\` save filters (\`is\`, \`is_not\`, \`contains\`, \`above\`, \`below\`, \`after\`, \`before\`, \`on_or_after\`, \`on_or_before\`, \`within\`, \`in_group\`, \`is_empty\`; dates also take \`today\`, \`yesterday\` and \`tomorrow\`), sorts (\`order: ascending\` or \`descending\`), \`group_by\` and \`columns\`; \`Name\` is the page title. \`get_guide\` has the full syntax, also for \`\`\`kioku-view blocks.
- Any other \`.md\` file is a page. Folders group pages.

## Conventions

- Keep edits small and focused, so each change is easy to follow
- Preserve existing wording and formatting you were not asked to change
- Template variables: \`{{date}}\`, \`{{date:iso}}\`, \`{{weekday}}\`, \`{{week}}\`, \`{{month}}\`, \`{{quarter}}\`, \`{{year}}\`, \`{{title}}\`
- A date in text is a mention: \`@2026-12-02\`, \`@2026-12-02T09:30\` or \`@2026-11-23/2026-11-29\`, and \`@{{date:iso}}\` in a template. Write the date, not "today".
`;

const WELCOME = `Everything here is a plain file in a folder you own. Kioku saves as you type, keeps versions with git, and syncs when you are online.

- **⌘J** opens your journal page for the day, made each day from a template you can change from New in *Journal*
- **Changes** shows what changed since your last version, by you or by agents, with Discard for anything you don't want
- **History** on any page lets you see and restore earlier versions

Try connecting an agent such as Claude Code from the workspace menu and asking it to tidy a page. Its edits show up under Changes with its name.
`;

const READING_SCHEMA = `kioku: database@1
properties:
  - name: Status
    type: select
    options: [To read, Reading, Done]
  - name: Author
    type: text
  - name: Rating
    type: number
  - name: Finished
    type: date

views:
  - name: All books
    sort:
      - property: Status
        order: ascending
  - name: Finished
    filter:
      - property: Status
        is: Done
    sort:
      - property: Rating
        order: descending
`;

// A page a day and a review each Monday, made by their repeating templates
const JOURNAL_SCHEMA = `kioku: database@1
properties:
  - name: Date
    type: date

templates:
  default: Daily
  repeat:
    - template: Daily
      every: day
`;

const REVIEWS_SCHEMA = `kioku: database@1
properties:
  - name: Date
    type: date

templates:
  default: Weekly review
  repeat:
    - template: Weekly review
      every: week
      on: [monday]
`;

/**
 * Files for a new workspace, so it opens with a journal and weekly reviews from repeating templates and an
 * example database. Today's journal page is made by its repeat as the workspace opens.
 */
export function seedFiles(): Record<string, string> {
	return {
		'AGENTS.md': AGENTS,
		'Welcome to Kioku.md': WELCOME,
		'.gitignore': '.DS_Store\n',
		'Journal/database.yaml': JOURNAL_SCHEMA,
		'Reviews/database.yaml': REVIEWS_SCHEMA,
		[`${TEMPLATE_FOLDER}/Journal/Daily.md`]: DAILY_TEMPLATE,
		[`${TEMPLATE_FOLDER}/Reviews/Weekly review.md`]: WEEKLY_TEMPLATE,
		'Reading list/database.yaml': READING_SCHEMA,
		'Reading list/The Dispossessed.md':
			'---\nStatus: Reading\nAuthor: Ursula K. Le Guin\n---\nThe ansible chapter is the one to reread.\n',
		'Reading list/Piranesi.md':
			'---\nStatus: Done\nAuthor: Susanna Clarke\nRating: 5\nFinished: 2026-10-12\n---\n',
		'Reading list/Four Thousand Weeks.md': '---\nStatus: To read\nAuthor: Oliver Burkeman\n---\n'
	};
}
