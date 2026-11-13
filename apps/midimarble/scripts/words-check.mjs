// Checks what people and agents read against docs/words.md: a word from a "Not" column in shown text, in the meaning
// words.md bans it for. Exits 1 when it finds one. From the app folder: pnpm words:check
//
// Shown text is string literals and JSX text in `src` (not identifiers, object keys, import paths, class names, type
// literals, comparisons, logs, ⌘K search words or tests), string literals in `src-tauri/src` outside tests, and the MCP
// guides outside code spans and their word table. Which Not words are checked where:
// - A Not word that is also a **Word** in words.md ("track", "run", "Build") is right in that other meaning, so it is
//   checked only where `CONTEXT` gives a phrase that carries the banned meaning ("MIDI track")
// - `CONTEXT` does the same for a Not word with an everyday meaning ("gap", "copy", "Instrument"), so it is flagged only
//   in the use its row names ("Rest" as the bar's label, "Duplicate" as the command's name); null skips it
// - A Not word marked "(in the UI)" may appear in what only agents read: the guides, tool descriptions and replies
// - A Piece settings Not word ("Hub") is checked as a whole field label only
// `--every-meaning` ignores all of that and lists every Not word in shown text, for a review by hand.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import ts from 'typescript';

/** Not words with a meaning that is right, keyed by word and the start of its concept: the phrase that carries the banned meaning */
const CONTEXT = {
	'track|The music': /\b(music|audio) tracks?\b|\bimport (a |the |this |another )?tracks?\b/i,
	'track|A thing with its own row': /\btracks? (row|header|lane|list)s?\b|\btimeline tracks?\b|\badd track\b/i,
	'run|Everything built for the marbles': /\bmarble[- ]runs? (piece|kit)|\b(build|builds|built|dresses|behind) the run\b|\bonly the run\b|\brun pieces?\b/i,
	'gap|A long silence': /\bgaps? ·|^Gap$/i,
	'silence|A long silence': /\bsilence ·|^Silence$/i,
	'label|Words in the film': /\b(wall|text) labels?\b|\blabels? on the wall\b/i,
	'sign|Words in the film': /\bsigns? on the wall\b/i,
	'length|A camera change': /\bshot'?s? length\b|\blength of (the|a|this) shot\b/i,
	'Length row|How long a film is': null,
	'group|What a marble': /\bsong group\b|\bgroup(ed)? with (the |its )?song\b/i,
	'look|The film': /\b(custom|preset) looks?\b/i,
	'Look|The inspector': /\bLook (section|tab)\b/,
	'Look|The two workspaces': /\bLook (tab|workspace)\b|\bin Look\b/,
	'Build|The two workspaces': /\bBuild (tab|workspace)\b|\b(in|to) Build( and| or|,|$)/,
	'preview|What the bar would do': /\b(dashed|hint) preview\b|\bpreview (platform|piece|of the (platform|piece))\b/i,
	'outline|What the bar would do': /\b(dashed|hint) outline\b/i,
	'suggestion|What the bar would do': /\bsuggestions? on the wall\b/i,
	'bar|The piece that plays a note': /\b(gold|zigzag'?s?|staircase'?s?|platform) bars?\b|\bbars? (centers|apart|tilt|may tilt)\b|\bbetween bars\b|\ba bar may\b/i,
	'pad|The piece that plays a note': /\b(platform|bounce) pads?\b/i,
	'peg|The piece that plays a note': null,
	'asset|Everything built for the marbles': /\btrack assets?\b/i,
	'asset|A piece': /\bskin assets?\b|\bassets? for (a|the|this) (piece|marble)\b|\b(adding|add|import) an asset\b/i,
	'assets|What you place on the wall': /\bassets (panel|tab|menu|picker)\b/i,
	'Instrument|What a marble': /^Instrument$|\bInstrument:/,
	'tint|Colors on layers': /\btint (wells?|colors?)\b|^Tint$/i,
	'source|The music':/\b(audio|midi|music) source\b|\bsource (file|song|music)\b/i,
	'music|The music': /\b(the|a|your|this) music file\b|\bimport music\b/i,
	'Use|More content': /^Use$/,
	'more|Settings most people never need': /^(Show )?More$|\bmore (settings|options)\b/i,
	'details|Settings most people never need': /\b(more|advanced) details\b/i,
	'pegboard|Where pieces sit': /\bthe pegboard\b|\bon (the|a) pegboard\b/i,
	'shape|How a Rail gets its paths': /\brail shapes?\b|\b(rail'?s?|its) shape (Curve|C|Chain|Switchback|Drawn)\b/i,
	'Style|How a Rail gets its paths': /\brail style\b/i,
	'preset|How a Rail gets its paths': /\brail presets?\b/i,
	'default|The Pack every Mac has': /\bdefault (pack|skins?|themes?|decor)\b/i,
	'Default|No skin of its own': /\bDefault (Skin|Look)\b/,
	'Plain|No skin of its own': /\bPlain Skin\b/,
	'copy|A copy of pieces': /^(Copy|Clone) (Platform|Piece|Rail|Tunnel|Windmill|Bowl)s?$/,
	'part|One of them': /\b(track|marble[- ]run) parts?\b|\bparts? of the track\b/i,
	// A split recording's Part is a Word (Give Part a Marble, a part note's Part row); only naming a marble's Sound Part is banned
	'Part|What a marble': /\bPart\b.{0,12}\b(sound|program)\b|\b(sound|program)\b.{0,12}\bPart\b/i,
	'Zoom|A camera change': /\bZoom (shot|framing)\b|\bShot\b.*\bZoom\b/,
	'Project|The film as a whole': /\bProject (inspector|settings)\b/i,
	'Detach|Keeping a Pattern': /\bDetach (Zigzag|Staircase|Pattern|Curved Rail|Switchback)\b/,
	'Apply|Keeping a Pattern': /\bApply (Zigzag|Staircase|Pattern)\b/,
	'left out|Notes no marble plays': /\bnotes? (are |is )?left out\b|\bleft out notes?\b/i,
	'object|Everything built': /\b(track|scene) objects?\b|\bobjects? on the wall\b/i,
	'object|One of them': /\b(track|scene) objects?\b|\bobjects? on the wall\b/i,
	'Starts|Where the film opens': /\bfilm starts\b|^Starts$/i,
	'Start|When a song begins': /^Start$|\bsong start\b/i,
	'Start|When a marble is released': /^Start( Position| X| Y)?$|\bmarble'?s? start\b|\bstart (time|of the marble)\b/i,
	'duration|When something shows or starts': /\b(title|text)'?s? duration\b|^Duration$/i,
	'None|A note without a pitch': /\bPitch:? None\b|\bNone pitch\b/i,
	'Blocked|Decor over a run': /\b(decor|text|particles)\b.*\bblocked\b/i,
	'Size|A piece': null,
	'Bounce|A Group': /\b(zigzag|staircase|group|pattern)'?s? bounce\b|\bWidth or Bounce\b|\bhigher Bounce\b|\bnot Bounce\b/i,
	'worker|Blender': /\bblender worker\b|\bworker (is )?(ready|starting|not installed)\b/i,
	'bridge|Blender': /\bblender bridge\b/i,
	'fill|A light added': /\bfill light\b(?! and reflections)/i,
	'Lights|Decor in Insert': /\b(Decor|Insert)\b[^.;:]{0,30}\bLights\b/,
	'Cancel|Ending an agent': /\bCancel\b.*\bagent\b|\bagent\b.*\bCancel\b/i,
	'style|The film': /\b(film|scene|whole) style\b/i,
	'Reset|A person': /^Reset$|\bReset to Opened\b/,
	'element|One of them': /\b(track|scene) elements?\b/i,
	'event|One musical event': /\b(midi|note|musical) events?\b/i,
	'MIDI note|One musical event': /\bMIDI Note\b|\bMIDI notes? \d/,
	'Quick|How Next': /\bQuick (Build|build)\b|^Quick$/,
	'Quality|How Next': /\bBuild Quality\b/i,
	'render|The output': /^Render( Film)?…?$|\bExport (Render|Video)\b/,
	'video|The output': /^Video$|\bExport Video\b/i,
	'cache|The preview': /\b(preview|frame) cache\b|\bcached frames\b/i,
	'Follow|The wall keeping': /\bFollow (Marble|Playhead)\b(?!s)/,
	'Follows|A piece tied': /\bFollows (Marble|Melody|Bass)\b(?!s)/,
	'Follows|Decor that moves': /^Follows$|\bFollows (Platform|Rail|the Camera|Camera)\b/,
	'Fill|How a library skin': /^Fill$|\bFit: Fill\b/,
	'Aspect|How a library skin': /\bAspect (Fit|Fill)\b/i,
	'canvas|Where pieces sit': /\bthe canvas\b/i,
	'session|The document': /\b(save|open|close) (the |this )?session\b/i,
	'session|Who is connected': /\bsession connected\b/i,
	'client|Who is connected': /\bclients? connected\b|\bno clients?\b/i,
	'keyframe|A camera change': /\b(camera|shot) keyframes?\b/i,
	'frames|How long a film is': /\b\d+ frames long\b|\blength in frames\b/i,
	'Custom|A layer': /\bCustom (Color|Label)\b/,
	'Pitch|The camera': /\bCamera Pitch\b|\bPitch\b.*\b(camera|shot)\b/i,
	'Repeat|Decor arranged': /\bRepeat (Decor|Items)\b/,
	'marker|An event found': /\b(beat|onset) markers?\b/i,
	'marker|Where a marble': /\b(note|landing) markers?\b/i,
	'marker|A camera change': /\b(camera|shot) markers?\b/i,
	'Moved|A platform tied': /\bMoved Note\b/,
	'Hit|One musical event': /\b(a|the|this|each|every|\d+) Hits?\b(?! (the|a|it|its))/,
	'applied|An item the project uses': /^Applied$/,
	'local|An item the project uses': /^Local$/,
	'fallback|The in-app stand-in': /\bfallback (preview|look)\b/i,
	'Home|Framing the wall': /\bZoom Home\b|\bHome View\b/,
	'model|A piece': /\b(piece|marble) models?\b/i,
	'material|How a piece behaves': /\b(physics|bounce) material\b/i,
	'material|The film': /\b(film|theme) materials?\b/i,
	'Link|What a marble': /\bLink to Song\b|\bUnlink from Song\b/,
	'Orbit|Track': /\bOrbit View\b/i,
	'animation|What a skin does': /\bhit animations?\b/i,
	'built-in|The Pack every Mac has': /\bbuilt-in (pack|skin|theme|decor)s?\b/i,
	'lock|The wall keeping': /\block (to|on) (the )?marble\b/i,
	'overlay|Decor of the frame': /\bparticle overlay\b/i,
	'overlay|Words in the film': /\b(text|title) overlay\b/i,
	'override|Colors on layers': /\b(color|theme) overrides?\b|\boverrides? (on|of) (the )?(theme|layer)\b/i,
	'Frame|The shape of the film': /^Frame$/,
	'Offset|When a song begins': /^Offset$|\bsong offset\b/i,
	'Offset|A Group': /^Offset$/,
	'Offset|Where the film opens': /\bfilm offset\b/i,
	// A song's Trim Start and Trim End are Words; trimming the film's opening is what's banned
	'Trim|Where the film opens': /\bTrim (the )?(Film|Opening)\b/i,
	'Fall|When a marble is released': /^Fall$|\bFall (Time|At)\b/,
	'goal|The piece that collects': /\bgoal (piece|cup)\b|\bin the goal\b/i,
	'server|The connection': /\b(mcp )?server\b(?! name)/i,
	'Installed|More content': /^Installed$|\bPack installed\b/i,
	'Install|Connecting an agent app': /\bInstall (in|for|to) (Claude|ChatGPT|Codex)\b/,
	'World|The layer of the wall': /^World$/,
	'World|The film as a whole': /^World$/,
	'World|Inspector with nothing': /^World$/,
	'Settings|The film as a whole': /^(Scene |Project )?Settings$/,
	'Settings|Inspector with nothing': /^(Scene |Project )?Settings$/,
	'wobble|The camera': /\bcamera wobble\b/i,
};
/** Text that is right in spite of a Not word: the copied command's notice may name MCP, as words.md allows */
const ALLOWED = [/\bas a local stdio MCP server\b/];

/** `--every-meaning` ignores `CONTEXT`, the bold Words and field labels: every Not word in shown text, for a review by hand */
const everyMeaning = process.argv.includes('--every-meaning');

const words = readFileSync('docs/words.md', 'utf8');
/** The bold Words, lowercased: a Not word among them has another meaning that is right */
const boldWords = new Set([...words.matchAll(/\*\*([^*]+)\*\*/g)].map((match) => match[1].trim().toLowerCase()));
const usedContext = new Set();

const banned = [];
let table = null;
for (const line of words.split('\n')) {
	if (!line.startsWith('|')) {
		table = null;
		continue;
	}
	const cells = line.split('|').map((cell) => cell.trim());
	if (table == null) {
		const notColumn = cells.indexOf('Not');
		// The concept tables name a concept first; Piece settings name a piece and its field
		table = notColumn === -1 ? { notColumn } : { notColumn, isField: cells.includes('Field') };
		continue;
	}
	if (table.notColumn === -1 || line.startsWith('| ---')) continue;
	const concept = table.isField ? `${cells[1]} ${cells[2]}` : cells[1];
	const not = cells[table.notColumn];
	if (!not) continue;
	for (const raw of not.split(/,(?![^(]*\))/)) {
		const uiOnly = /\(in the UI\)/.test(raw);
		const term = raw.replace(/\([^)]*\)/g, '').replace(/[*"`]/g, '').trim();
		if (term.length < 3 || /^(except|no |never)/i.test(term)) continue;
		const key = Object.keys(CONTEXT).find((candidate) => {
			const [word, conceptStart] = candidate.split('|');
			return word === term && concept.startsWith(conceptStart);
		});
		if (key != null) usedContext.add(key);
		let context = key == null ? undefined : CONTEXT[key];
		if (everyMeaning) context = undefined;
		else if (context === null || (context === undefined && boldWords.has(term.toLowerCase()))) continue;
		else if (context === undefined && table.isField) context = new RegExp(`^${escape(term)}$`, 'i');
		banned.push({ term, concept: concept.replace(/\*\*/g, ''), uiOnly, context, pattern: wordPattern(term) });
	}
}
const unusedContext = Object.keys(CONTEXT).filter((key) => !usedContext.has(key));

function escape(text) {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The word on its own, or plural */
function wordPattern(term) {
	return new RegExp(`(^|[^A-Za-z])${escape(term)}s?([^A-Za-z]|$)`, /[A-Z]/.test(term) ? '' : 'i');
}

function walk(dir, test, out = []) {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) walk(path, test, out);
		else if (test(path)) out.push(path);
	}
	return out;
}

const NOT_SHOWN_FILE = /\.test\.|\.e2e\.|\.gen\.|test-helpers|fixture|mock/i;
const tsFiles = walk('src', (path) => /\.tsx?$/.test(path) && !NOT_SHOWN_FILE.test(path));
const rustFiles = walk('src-tauri/src', (path) => path.endsWith('.rs') && !/tests?\.rs$/.test(path));
const guideDir = 'src-tauri/src/modules/mcp/guides';
const guideFiles = readdirSync(guideDir).map((name) => join(guideDir, name));

/** A string a person could read: words with a space, or a capitalized word; not an identifier, key, path, class list or shader */
function looksShown(value) {
	const text = value.trim();
	if (!/\s/.test(text)) return /^[A-Z][a-z]{2,}(…|\.\.\.)?$/.test(text);
	if (!/[a-z]{3}/.test(text)) return false;
	if (/^[@./#~]|^https?:|^[a-z-]+:[a-z-]|^[\w~.-]+(\/[\w .-]+)+$|\b(vec[234]|uniform|attribute|varying|gl_\w+)\b.*;/.test(text)) return false;
	const tokens = text.split(/\s+/);
	return !(tokens.every((token) => /^[!a-z0-9:[\]\-/._%#()&>~=+,'"*]+$/.test(token)) && tokens.filter((token) => /[-:[/]/.test(token)).length * 2 >= tokens.length);
}

/** Attributes that never show: on an HTML element, and on a component, whose own props such as `name` may be its tooltip */
const SKIP_HTML_ATTRIBUTES = /^(className|key|id|style|type|role|name|href|src|value|data-.*|htmlFor|form|tabIndex|autoComplete|inputMode)$/;
const SKIP_COMPONENT_ATTRIBUTES = /^(className|key|id|style|icon|as|kind|variant|size|mode|side|align|shortcut|keys|data-.*|testId)$/;
function isSkippedAttribute(attribute, source) {
	const tag = attribute.parent.parent.tagName.getText(source);
	return (/^[a-z]/.test(tag) ? SKIP_HTML_ATTRIBUTES : SKIP_COMPONENT_ATTRIBUTES).test(attribute.name.getText(source));
}
const SKIP_CALLS = /^(console\.\w+|require|cn|clsx|classNames|querySelector(All)?|getElementById|invoke|listen|emit|addEventListener|removeEventListener|setAttribute|matchMedia|localStorage\.\w+|\w+\.(startsWith|endsWith|includes|indexOf|split|replace|replaceAll|match|test|has|get|delete|join))$/;
const COMPARISONS = [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.InKeyword];

function tsShownText(path) {
	const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
	const out = [];
	const lineOf = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
	/** This file's functions by name, with their parameter names, to skip what a `keywords` parameter takes */
	const parameters = new Map();
	(function collect(node) {
		if (ts.isFunctionDeclaration(node) && node.name != null) parameters.set(node.name.text, node.parameters.map((parameter) => parameter.name.getText(source)));
		ts.forEachChild(node, collect);
	})(source);
	function isShown(node) {
		const parent = node.parent;
		if (ts.isCallExpression(parent) && ts.isIdentifier(parent.expression) && parameters.get(parent.expression.text)?.[parent.arguments.indexOf(node)] === 'keywords') return false;
		if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent) || ts.isLiteralTypeNode(parent)) return false;
		if ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent) || ts.isEnumMember(parent)) && parent.name === node) return false;
		// ⌘K's search words list Not words on purpose, so the palette finds a thing by any name
		if (ts.isPropertyAssignment(parent) && parent.name.getText(source) === 'keywords') return false;
		if (ts.isComputedPropertyName(parent) || (ts.isElementAccessExpression(parent) && parent.argumentExpression === node)) return false;
		if (ts.isCaseClause(parent) || ts.isTaggedTemplateExpression(parent)) return false;
		if (ts.isBinaryExpression(parent) && COMPARISONS.includes(parent.operatorToken.kind)) return false;
		if (ts.isJsxAttribute(parent) && isSkippedAttribute(parent, source)) return false;
		if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent) && isSkippedAttribute(parent.parent, source)) return false;
		return !(ts.isCallExpression(parent) && parent.expression !== node && SKIP_CALLS.test(parent.expression.getText(source)));
	}
	function visit(node) {
		if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
			if (isShown(node) && looksShown(node.text)) out.push({ line: lineOf(node), text: node.text });
		} else if (ts.isTemplateExpression(node)) {
			const text = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('{}');
			if (isShown(node) && looksShown(text.replaceAll('{}', 'X'))) out.push({ line: lineOf(node), text });
		} else if (ts.isJsxText(node)) {
			const text = node.text.trim();
			if (/[a-z]{3}/i.test(text)) out.push({ line: lineOf(node), text });
		}
		ts.forEachChild(node, visit);
	}
	visit(source);
	return out;
}

function rustShownText(path) {
	const text = readFileSync(path, 'utf8').split(/^#\[cfg\(test\)\]/m)[0];
	const out = [];
	text.split('\n').forEach((line, index) => {
		if (/^\s*(\/\/|#\[)/.test(line)) return;
		for (const match of line.matchAll(/"((?:[^"\\]|\\.)*)"/g)) if (looksShown(match[1])) out.push({ line: index + 1, text: match[1] });
	});
	return out;
}

/** A guide's lines outside code, without its word table, which names the Not words on purpose as docs/words.md does */
function guideShownText(path) {
	let fenced = false;
	let isWordTable = false;
	const out = [];
	readFileSync(path, 'utf8')
		.split('\n')
		.forEach((line, index) => {
			if (line.startsWith('```')) fenced = !fenced;
			if (!line.startsWith('|')) isWordTable = false;
			else if (/^\| *[^|]+ *\| *Not *\|/.test(line)) isWordTable = true;
			if (fenced || isWordTable || line.startsWith('```')) return;
			out.push({ line: index + 1, text: line.replace(/`[^`]*`/g, '`…`').replace(/\]\([^)]*\)/g, ']') });
		});
	return out;
}

/** Text only agents read, where a Not word marked "(in the UI)" is allowed */
const AGENT_TEXT = /src-tauri\/src\/modules\/mcp\/|src\/modules\/mcp\/(mcp-tools|project-commands|mcp-state)\.ts$/;
const shown = [
	...tsFiles.flatMap((path) => tsShownText(path).map((item) => ({ ...item, path }))),
	...rustFiles.flatMap((path) => rustShownText(path).map((item) => ({ ...item, path }))),
	...guideFiles.flatMap((path) => guideShownText(path).map((item) => ({ ...item, path })))
].map((item) => ({ ...item, isAgent: AGENT_TEXT.test(item.path) }));

const hits = new Map();
for (const item of shown) {
	if (ALLOWED.some((allowed) => allowed.test(item.text))) continue;
	for (const { term, concept, uiOnly, context, pattern } of banned) {
		if ((uiOnly && item.isAgent) || !pattern.test(item.text) || (context != null && !context.test(item.text))) continue;
		const key = `${term}  (${concept})`;
		if (!hits.has(key)) hits.set(key, []);
		hits.get(key).push(`${item.path}:${item.line}  ${item.text.trim().slice(0, 160)}`);
	}
}

for (const [key, list] of [...hits].sort((a, b) => b[1].length - a[1].length)) {
	console.log(`\n${key}: ${list.length}`);
	for (const entry of list) console.log(`  ${entry}`);
}
if (unusedContext.length > 0 && !everyMeaning) console.log(`\nCONTEXT entries that match no Not word in words.md: ${unusedContext.join(', ')}`);
const contextual = banned.filter((item) => item.context != null).length;
console.log(`\n${banned.length} Not words checked (${contextual} only in context) in ${shown.length} shown strings: ${hits.size === 0 ? 'no slips' : `${hits.size} found`}`);
process.exitCode = hits.size === 0 && (unusedContext.length === 0 || everyMeaning) ? 0 : 1;
