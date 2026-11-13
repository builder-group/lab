import { describe, expect, it } from 'vitest';
import { createBrowserHost } from '@/environment/host/browser';
import { ProjectCx, type TCommandCall } from '@/modules/project';
import { ShellCx } from '@/modules/shell/ShellCx';
import { typedPartDefinition, type TPartColumn } from './parts-model';
import { PartsListCx, type TKeyPress } from './PartsListCx';

const COLUMNS: TPartColumn[] = ['name', 'status', 'quantity', 'each', 'total', 'placed'];

function press(key: string, modifiers: Partial<TKeyPress> = {}): TKeyPress {
	return { key, code: '', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...modifiers };
}

function setUp(extra: TCommandCall[] = []) {
	const project = new ProjectCx(createBrowserHost({ fetch: () => Promise.reject(new Error('no network')), storage: null }));
	const shell = new ShellCx();
	shell.showPartsList();
	const add = (id: string, name: string): TCommandCall => ({ name: 'part.add', input: { id, definition: typedPartDefinition(id, name, null), extraQuantity: 1 } });
	const [isOk, error] = project.runAll([add('a', 'Alpha'), add('b', 'Beta'), add('c', 'Gamma'), ...extra]);
	if (!isOk) {
		throw new Error(JSON.stringify(error));
	}
	const cx = new PartsListCx(project, shell);
	cx.setGroup('none');
	return { project, shell, cx };
}

function part(project: ProjectCx, id: string) {
	const entry = project.$document.value.parts[id];
	if (entry == null) {
		throw new Error(`No part ${id}`);
	}
	return entry;
}

describe('PartsListCx class', () => {
	describe('moving', () => {
		it('should move down from the first row, and not past the ends', () => {
			const { cx } = setUp();
			cx.key(press('ArrowDown'), COLUMNS);
			expect(cx.$cursor.value?.key).toBe('part:a');
			cx.key(press('ArrowUp'), COLUMNS);
			expect(cx.$cursor.value?.key).toBe('part:a');
			cx.key(press('ArrowDown', { metaKey: true }), COLUMNS);
			expect(cx.$cursor.value?.key).toBe('add:');
		});

		it('should move across editable columns only, and Tab wraps to the next row', () => {
			const { cx } = setUp();
			cx.setCursor({ key: 'part:a', column: 'name' });
			cx.key(press('ArrowRight'), COLUMNS);
			expect(cx.$cursor.value?.column).toBe('status');
			for (let index = 0; index < 5; index += 1) {
				cx.key(press('ArrowRight'), COLUMNS);
			}
			expect(cx.$cursor.value).toEqual({ key: 'part:a', column: 'total' });
			cx.key(press('Tab'), COLUMNS);
			expect(cx.$cursor.value).toEqual({ key: 'part:b', column: 'name' });
			cx.key(press('Tab', { shiftKey: true }), COLUMNS);
			expect(cx.$cursor.value).toEqual({ key: 'part:a', column: 'total' });
		});

		it('should follow with an open peek', () => {
			const { cx, shell } = setUp();
			cx.setCursor({ key: 'part:a', column: 'name' });
			cx.key(press('Enter'), COLUMNS);
			expect(shell.$rightPanel.value).toEqual({ kind: 'peek', partId: 'a' });
			cx.key(press('ArrowDown'), COLUMNS);
			expect(shell.$rightPanel.value).toEqual({ kind: 'peek', partId: 'b' });
		});

		it('should step Escape back: selection, then peek, then cursor', () => {
			const { cx, shell } = setUp();
			cx.setCursor({ key: 'part:a', column: 'name' });
			cx.key(press('Enter'), COLUMNS);
			cx.toggleSelected('b');
			cx.key(press('Escape'), COLUMNS);
			expect(cx.$selected.value.size).toBe(0);
			expect(shell.$rightPanel.value?.kind).toBe('peek');
			cx.key(press('Escape'), COLUMNS);
			expect(shell.$rightPanel.value).toBeNull();
			cx.key(press('Escape'), COLUMNS);
			expect(cx.$cursor.value).toBeNull();
			expect(cx.key(press('Escape'), COLUMNS)).toBe(false);
		});
	});

	describe('group heads', () => {
		function grouped() {
			const set = setUp();
			set.cx.setGroup('status');
			return set;
		}

		it('should pass over an open head, both ways', () => {
			const { cx } = grouped();
			const parts = cx.$view.value.filter((row) => row.type === 'part').map((row) => row.key);
			cx.key(press('ArrowDown'), COLUMNS);
			expect(cx.$cursor.value?.key).toBe(parts[0]);
			cx.key(press('ArrowDown'), COLUMNS);
			expect(cx.$cursor.value?.key).toBe(parts[1]);
			cx.key(press('Home'), COLUMNS);
			expect(cx.$cursor.value?.key).toBe(parts[0]);
		});

		it('should stop on a folded head, which is the one way in', () => {
			const { cx } = grouped();
			const head = cx.$view.value.find((row) => row.type === 'group');
			cx.key(press('ArrowDown'), COLUMNS);
			cx.key(press('ArrowLeft'), COLUMNS);
			expect(cx.$cursor.value?.key).toBe(head?.key);
			expect(cx.$view.value.find((row) => row.type === 'group')).toMatchObject({ group: { isCollapsed: true } });
			cx.key(press('ArrowRight'), COLUMNS);
			expect(cx.$view.value.find((row) => row.type === 'group')).toMatchObject({ group: { isCollapsed: false } });
		});

		it('should lose nothing typed on a folded head', () => {
			const { cx } = grouped();
			cx.key(press('ArrowDown'), COLUMNS);
			cx.key(press('ArrowLeft'), COLUMNS);
			expect(cx.key(press('2'), COLUMNS)).toBe(true);
			expect(cx.$hint.value).toContain('folded');
			expect(cx.key(press('z'), COLUMNS)).toBe(true);
			expect(cx.$hint.value).toContain('No part starts with');
		});
	});

	describe('typing on a name', () => {
		it('should find a part with letters from a value, keep to the column, and write nothing', () => {
			const { cx, project } = setUp();
			const before = project.$document.value;
			cx.setCursor({ key: 'part:a', column: 'each' });
			cx.key(press('g'), COLUMNS);
			expect(cx.$editing.value).toBeNull();
			expect(cx.$cursor.value).toEqual({ key: 'part:c', column: 'each' });
			expect(project.$document.value).toBe(before);
		});

		it('should still start an edit on a digit in a value', () => {
			const { cx } = setUp();
			cx.setCursor({ key: 'part:a', column: 'each' });
			cx.key(press('1'), COLUMNS);
			expect(cx.$editing.value).toMatchObject({ column: 'each', seed: '1' });
		});

		it('should never open the name, and find the part that starts with the letters', () => {
			const { cx, project } = setUp();
			cx.setCursor({ key: 'part:a', column: 'name' });
			cx.key(press('z'), COLUMNS);
			expect(cx.$editing.value).toBeNull();
			expect(Object.values(project.$document.value.parts).map((part) => part.definition.name)).not.toContain('z');
		});

		it('should send a digit to the quantity', () => {
			const { cx } = setUp();
			cx.setCursor({ key: 'part:a', column: 'name' });
			cx.key(press('3'), COLUMNS);
			expect(cx.$editing.value).toMatchObject({ column: 'quantity', seed: '3' });
		});
	});

	describe('editing', () => {
		it('should start with the typed character, commit on Tab and go to the next cell', () => {
			const { cx, project } = setUp();
			cx.setCursor({ key: 'part:a', column: 'quantity' });
			cx.key(press('7'), COLUMNS);
			expect(cx.$editing.value).toEqual({ partId: 'a', column: 'quantity', seed: '7' });
			expect(cx.commitEdit('7', 'tab', COLUMNS)).toBe(true);
			expect(part(project, 'a').extraQuantity).toBe(7);
			expect(cx.$cursor.value).toEqual({ key: 'part:a', column: 'each' });
		});

		it('should go down on Enter, as in a spreadsheet', () => {
			const { cx } = setUp();
			cx.setCursor({ key: 'part:a', column: 'quantity' });
			cx.startEdit(null);
			cx.commitEdit('2', 'enter', COLUMNS);
			expect(cx.$cursor.value).toEqual({ key: 'part:b', column: 'quantity' });
		});

		it('should keep the cell open and say why for what it cannot read', () => {
			const { cx, project } = setUp();
			cx.setCursor({ key: 'part:a', column: 'quantity' });
			cx.startEdit(null);
			expect(cx.commitEdit('lots', 'tab', COLUMNS)).toBe(false);
			expect(cx.$editing.value).not.toBeNull();
			expect(cx.$hint.value).toContain('number');
			expect(cx.commitEdit('1.5', 'tab', COLUMNS)).toBe(false);
			expect(cx.$hint.value).toContain('whole');
			expect(part(project, 'a').extraQuantity).toBe(1);
		});

		it('should not take a quantity below what the canvas uses', () => {
			const { cx, project } = setUp();
			const canvasId = project.$document.value.canvases[0]?.id;
			project.runAll([
				{ name: 'placement.add', input: { id: 'p1', canvasId, partId: 'a', x: 0, y: 0 } },
				{ name: 'placement.add', input: { id: 'p2', canvasId, partId: 'a', x: 0, y: 0 } }
			]);
			cx.setCursor({ key: 'part:a', column: 'quantity' });
			cx.startEdit(null);
			expect(cx.commitEdit('1', 'none', COLUMNS)).toBe(true);
			expect(cx.$hint.value).toContain('2 are in use');
			expect(part(project, 'a').extraQuantity).toBe(0);
		});

		it('should set a price in the usual currency, and clear it when emptied', () => {
			const { cx, project } = setUp();
			cx.setCursor({ key: 'part:a', column: 'each' });
			cx.startEdit('1');
			cx.commitEdit('12,50', 'none', COLUMNS);
			expect(part(project, 'a').definition.price).toMatchObject({ amount: 12.5, currency: 'EUR' });
			cx.startEdit(null);
			cx.commitEdit('$9', 'none', COLUMNS);
			expect(part(project, 'a').definition.price).toMatchObject({ amount: 9, currency: 'USD' });
			cx.startEdit(null);
			cx.commitEdit('', 'none', COLUMNS);
			expect(part(project, 'a').definition.price).toBeNull();
		});

		it('should only take what was paid once a line is bought', () => {
			const { cx, project } = setUp();
			cx.setCursor({ key: 'part:a', column: 'total' });
			cx.key(press('5'), COLUMNS);
			expect(cx.$editing.value).toBeNull();
			expect(cx.$hint.value).toContain('bought');
			cx.key(press('1', { altKey: true, code: 'Digit3' }), COLUMNS);
			cx.key(press('5'), COLUMNS);
			cx.commitEdit('55', 'none', COLUMNS);
			expect(part(project, 'a').purchase.pricePaid).toEqual({ amount: 55, currency: 'EUR' });
		});

		it('should rename from the name cell and refuse an empty name', () => {
			const { cx, project } = setUp();
			cx.setCursor({ key: 'part:a', column: 'name' });
			cx.key(press('F2'), COLUMNS);
			expect(cx.$editing.value?.column).toBe('name');
			expect(cx.commitEdit('  ', 'none', COLUMNS)).toBe(false);
			expect(cx.commitEdit('Zeta', 'none', COLUMNS)).toBe(true);
			expect(part(project, 'a').definition.name).toBe('Zeta');
		});
	});

	describe('status', () => {
		it('should set from the status cell by number or first letter', () => {
			const { cx, project } = setUp();
			cx.setCursor({ key: 'part:a', column: 'status' });
			cx.key(press('2'), COLUMNS);
			expect(part(project, 'a').purchase.status).toBe('ordered');
			cx.key(press('b'), COLUMNS);
			expect(part(project, 'a').purchase.status).toBe('bought');
		});

		it('should open the menu with Space on the status cell', () => {
			const { cx } = setUp();
			cx.setCursor({ key: 'part:a', column: 'status' });
			cx.key(press(' '), COLUMNS);
			expect(cx.$editing.value).toEqual({ partId: 'a', column: 'status', seed: null });
		});

		it('should set from any cell with Option and a number, for the whole selection in one Undo step', () => {
			const { cx, project } = setUp();
			cx.setCursor({ key: 'part:a', column: 'name' });
			cx.key(press('ArrowDown', { shiftKey: true }), COLUMNS);
			expect([...cx.$selected.value]).toEqual(['a', 'b']);
			cx.key(press('¡', { altKey: true, code: 'Digit3' }), COLUMNS);
			expect(part(project, 'a').purchase.status).toBe('bought');
			expect(part(project, 'b').purchase.status).toBe('bought');
			cx.key(press('z', { metaKey: true }), COLUMNS);
			expect(part(project, 'a').purchase.status).toBe('needed');
			expect(part(project, 'b').purchase.status).toBe('needed');
			cx.key(press('z', { metaKey: true, shiftKey: true }), COLUMNS);
			expect(part(project, 'a').purchase.status).toBe('bought');
		});
	});

	describe('selection', () => {
		it('should toggle with Cmd and extend with Shift on a click', () => {
			const { cx } = setUp();
			cx.clickRow('part:a', 'name', { shiftKey: false, metaKey: false });
			cx.clickRow('part:c', 'name', { shiftKey: true, metaKey: false });
			expect([...cx.$selected.value]).toEqual(['a', 'b', 'c']);
			cx.clickRow('part:b', 'name', { shiftKey: false, metaKey: true });
			expect([...cx.$selected.value]).toEqual(['a', 'c']);
			cx.clickRow('part:b', 'name', { shiftKey: false, metaKey: true });
			expect([...cx.$selected.value]).toEqual(['a', 'c', 'b']);
			cx.clickRow('part:b', 'name', { shiftKey: false, metaKey: false });
			expect(cx.$selected.value.size).toBe(0);
		});

		it('should select all shown with Cmd+A', () => {
			const { cx } = setUp();
			cx.setFilter({ text: 'a' });
			cx.key(press('a', { metaKey: true }), COLUMNS);
			expect([...cx.$selected.value].sort()).toEqual(['a', 'b', 'c']);
			cx.setFilter({ text: 'gamma' });
			cx.key(press('a', { metaKey: true }), COLUMNS);
			expect([...cx.$selected.value]).toEqual(['c']);
		});
	});

	describe('removing', () => {
		it('should remove what is not on a canvas, say why for the rest, and undo in one step', () => {
			const { cx, project } = setUp();
			const canvasId = project.$document.value.canvases[0]?.id;
			project.run('placement.add', { id: 'p1', canvasId, partId: 'b', x: 0, y: 0 });
			cx.toggleSelected('a');
			cx.toggleSelected('b');
			cx.key(press('Backspace'), COLUMNS);
			expect(project.$document.value.parts['a']).toBeUndefined();
			expect(project.$document.value.parts['b']).toBeDefined();
			expect(cx.$hint.value).toContain('on a canvas');
			project.undo();
			expect(project.$document.value.parts['a']).toBeDefined();
		});
	});

	describe('adding', () => {
		it('should add a typed name with its group, not placed and wanted once', () => {
			const { cx, project } = setUp();
			const id = cx.addTyped(' Cable gland ', 'ordered', 'fittings');
			expect(id).toBe('cable-gland');
			const added = part(project, 'cable-gland');
			expect(added.definition.category).toBe('fittings');
			expect(added.purchase.status).toBe('ordered');
			expect(added.extraQuantity).toBe(1);
			expect(Object.keys(project.$document.value.placements)).toEqual([]);
			expect(cx.$cursor.value?.key).toBe('part:cable-gland');
			project.undo();
			expect(project.$document.value.parts['cable-gland']).toBeUndefined();
		});

		it('should add nothing for an empty name', () => {
			const { cx } = setUp();
			expect(cx.addTyped('  ', 'needed', null)).toBeNull();
		});
	});

	describe('view', () => {
		it('should cycle a column through ascending, descending and none', () => {
			const { cx } = setUp();
			cx.cycleSort('total');
			expect(cx.$sort.value).toEqual({ column: 'total', isDescending: false });
			cx.cycleSort('total');
			expect(cx.$sort.value).toEqual({ column: 'total', isDescending: true });
			cx.cycleSort('total');
			expect(cx.$sort.value).toBeNull();
		});

		it('should fold a group with Left and open it with Right', () => {
			const { cx } = setUp();
			cx.setGroup('status');
			cx.setCursor({ key: 'group:needed', column: 'name' });
			cx.key(press('ArrowLeft'), COLUMNS);
			expect(cx.$collapsed.value.has('needed')).toBe(true);
			cx.key(press('ArrowLeft'), COLUMNS);
			expect(cx.$collapsed.value.has('needed')).toBe(true);
			cx.key(press('ArrowRight'), COLUMNS);
			expect(cx.$collapsed.value.has('needed')).toBe(false);
		});
	});
});
