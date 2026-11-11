import { describe, expect, it } from 'vitest';
import { distributeItems } from '@/modules/board-layout/actions';
import { withPlainColours } from '@/modules/exports/svg-writer';
import { answeredCount, sessionOf, startSession, withSession } from '@/modules/generator/questions/session';
import { firstUseHint } from '@/modules/editor/hints';
import { connectorChoices, labelFromEditor, parseDiagramFile, type DiagramDoc } from '@/modules/diagram';
import { migrateDoc } from './storage';

const item = (id: string, xMm: number, widthMm = 100) => ({ id, xMm, yMm: 0, widthMm, heightMm: 10 });

describe('spacing out parts that have no room', () => {
	it('sets them side by side rather than running back off the board', () => {
		const spaced = distributeItems([item('a', 0), item('b', 0), item('c', 0)], 'x', 1000);
		expect(spaced.map((part) => part.xMm)).toEqual([0, 100, 200]);
	});

	it('moves back only as far as the board needs', () => {
		const spaced = distributeItems([item('a', 900), item('b', 900), item('c', 900)], 'x', 1000);
		expect(spaced.map((part) => part.xMm)).toEqual([700, 800, 900]);
	});

	it('still leaves the outermost two where they are when there is room', () => {
		const spaced = distributeItems([item('a', 0, 10), item('b', 15, 20), item('c', 100, 10)], 'x', 1000);
		expect(spaced.map((part) => part.xMm)).toEqual([0, 45, 100]);
	});
});

describe('connector lists', () => {
	it('keep what the part came with, so it reads MC4 and not No connector', () => {
		expect(connectorChoices('mc4')[0]).toBe('mc4');
		expect(connectorChoices('lug')).not.toContain('mc4');
	});
});

describe('the on-canvas text editor', () => {
	it('saves a text box with its formatting and drops anything else', () => {
		expect(labelFromEditor('<b>Main</b> <script>x</script>bus<br>two', false)).toBe('<b>Main</b> xbus<br>two');
	});

	it('saves a zone name as one plain line', () => {
		expect(labelFromEditor('<b>Engine</b>&nbsp;bay<br>', true)).toBe('Engine bay');
		expect(labelFromEditor('A &amp; B', true)).toBe('A & B');
	});
});

describe('colours in an SVG file', () => {
	it('are hex, with alpha as its own attribute', () => {
		const svg = '<svg><path fill="hsl(0 0% 100%)" stroke="hsl(0 0% 100% / 0.85)"/><text fill="hsl(0 0% 20%)">hsl(0 0% 20%)</text></svg>';
		expect(withPlainColours(svg)).toBe('<svg><path fill="#ffffff" stroke="#ffffff" stroke-opacity="0.85"/><text fill="#333333">hsl(0 0% 20%)</text></svg>');
	});

	it('leaves hex and names alone, and never writes an attribute twice', () => {
		const svg = '<path fill="#fff" stroke="red"/><path fill="hsl(0 0% 0% / 0.5)" fill-opacity="0.2"/>';
		expect(withPlainColours(svg)).toBe('<path fill="#fff" stroke="red"/><path fill="#000000" fill-opacity="0.2"/>');
	});
});

describe('the port hint on a touch screen', () => {
	it('says tap', () => {
		const storage = new Map<string, string>();
		const original = globalThis.window;
		Object.assign(globalThis, {
			window: { matchMedia: () => ({ matches: true }), localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) } }
		});
		try {
			expect(firstUseHint('first-port-click')).toMatch(/Now tap another/);
		} finally {
			Object.assign(globalThis, { window: original });
		}
	});
});

describe('Design Questions on the diagram', () => {
	const doc: DiagramDoc = { version: 1, nodes: [], wires: [] };
	const session = startSession('s1', { kind: 'build', buildType: 'van' as never }, 230);

	it('keeps the session in the document, through JSON and opening again', () => {
		const onDoc = withSession(doc, session);
		expect(sessionOf(onDoc)?.id).toBe('s1');
		const reopened = parseDiagramFile(JSON.stringify({ version: 1, doc: { version: 1, nodes: [], wires: [], designSession: session } }));
		expect(sessionOf(reopened.doc)?.id).toBe('s1');
		expect(sessionOf(migrateDoc(onDoc))?.id).toBe('s1');
	});

	it('takes it off again', () => {
		expect('designSession' in withSession(withSession(doc, session), null)).toBe(false);
	});

	it('leaves old diagrams without one, and ignores junk', () => {
		expect('designSession' in migrateDoc(doc)).toBe(false);
		expect(sessionOf({ ...doc, designSession: { nothing: true } })).toBeNull();
	});

	it('counts a build type chosen before the questions started', () => {
		expect(answeredCount(session)).toBe(1);
		expect(answeredCount({ ...session, answered: ['appliances', 'charging', 'sizing'] })).toBe(4);
	});
});
