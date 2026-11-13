import { describe, expect, it } from 'vitest';
import { findCommandForKey, formatShortcut, matchesShortcut, shortcutsOf } from './commands';
import { COMMANDS, COMMANDS_BY_ID } from './commandList';
import { CANVAS_MENU, MENU_BAR, NODE_MENU, nodePills, WIRE_MENU, WIRE_PICKER_MENU, type MenuEntry } from './menus';

function key(value: string, modifiers: Partial<{ meta: boolean; ctrl: boolean; shift: boolean; alt: boolean; code: string }> = {}) {
	return {
		key: value,
		code: modifiers.code ?? '',
		metaKey: !!modifiers.meta,
		ctrlKey: !!modifiers.ctrl,
		shiftKey: !!modifiers.shift,
		altKey: !!modifiers.alt
	};
}

const commandFor = (event: ReturnType<typeof key>) => findCommandForKey(COMMANDS, event)?.id ?? null;

describe('shortcuts', () => {
	it('handles every key on the list', () => {
		const cases: [ReturnType<typeof key>, string][] = [
			[key('c', { meta: true }), 'edit.copy'],
			[key('x', { ctrl: true }), 'edit.cut'],
			[key('d', { meta: true }), 'edit.duplicate'],
			[key('a', { meta: true }), 'edit.select-all'],
			[key('Delete'), 'edit.delete'],
			[key('Backspace'), 'edit.delete'],
			[key('z', { meta: true }), 'edit.undo'],
			[key('z', { meta: true, shift: true }), 'edit.redo'],
			[key('g', { meta: true }), 'edit.group'],
			[key('g', { meta: true, shift: true }), 'edit.ungroup'],
			[key('˜', { meta: true, alt: true, code: 'KeyN' }), 'file.new'],
			[key('o', { meta: true }), 'file.open'],
			[key('s', { meta: true }), 'file.save'],
			[key('S', { meta: true, shift: true }), 'file.save-as'],
			[key('v'), 'tool.select'],
			[key('?', { shift: true }), 'tool.shortcuts'],
			[key('r'), 'transform.rotate'],
			[key('f'), 'transform.flip-h'],
			[key('F', { shift: true }), 'transform.flip-v'],
			[key('<', { shift: true }), 'transform.shrink'],
			[key('>', { shift: true }), 'transform.grow'],
			[key(']', { meta: true }), 'arrange.forward'],
			[key('[', { meta: true }), 'arrange.backward'],
			[key('}', { meta: true, shift: true, code: 'BracketRight' }), 'arrange.front'],
			[key('{', { meta: true, shift: true, code: 'BracketLeft' }), 'arrange.back'],
			[key('['), 'panels.left'],
			[key(']'), 'panels.right'],
			[key('“', { alt: true, code: 'BracketLeft' }), 'panels.prev-section'],
			[key('‘', { alt: true, code: 'BracketRight' }), 'panels.next-section'],
			[key('¡', { alt: true, code: 'Digit1' }), 'panels.jump-section'],
			[key('+', { shift: true }), 'zoom.in'],
			[key('='), 'zoom.in'],
			[key('-'), 'zoom.out'],
			[key('_', { shift: true }), 'zoom.out'],
			[key('1'), 'zoom.reset'],
			[key('0'), 'zoom.fit'],
			[key('Escape'), 'edit.deselect'],
			[key('Enter'), 'edit.rename'],
			[key('k'), 'edit.lock'],
			[key('p'), 'edit.reset-label'],
			[key('c'), 'view.name-labels'],
			[key('l'), 'view.wire-labels'],
			[key('m'), 'view.specs-labels'],
			[key('s'), 'view.snap'],
			[key('g'), 'view.sheet'],
			[key('a'), 'layout.route'],
			[key('t'), 'layout.auto'],
			[key('y'), 'layout.tidy'],
			[key('w'), 'sizing.wires'],
			[key('b'), 'sizing.fuses'],
			[key('ArrowLeft'), 'transform.nudge-left'],
			[key('ArrowUp', { shift: true }), 'transform.nudge-up']
		];
		for (const [event, id] of cases) expect(commandFor(event), `${event.key}`).toBe(id);
	});

	it('leaves paste to the paste event, and ignores keys it has no use for', () => {
		expect(commandFor(key('v', { meta: true }))).toBeNull();
		expect(commandFor(key('q'))).toBeNull();
		expect(commandFor(key('r', { meta: true }))).toBeNull();
	});

	it('scales further with alt', () => {
		expect(matchesShortcut('alt+<', key('≤', { alt: true, shift: true, code: 'Comma' }))).toBe(true);
		expect(commandFor(key('≥', { alt: true, shift: true, code: 'Period' }))).toBe('transform.grow');
	});

	it('writes shortcuts the way each platform does', () => {
		expect(formatShortcut('mod+shift+z', true)).toBe('⌘⇧Z');
		expect(formatShortcut('mod+shift+z', false)).toBe('Ctrl+Shift+Z');
		expect(formatShortcut('delete', true)).toBe('⌫');
		expect(formatShortcut('escape', false)).toBe('Esc');
		expect(formatShortcut('plus', false)).toBe('+');
	});
});

describe('the command list', () => {
	it('has unique ids and no shortcut claimed twice for the same keys', () => {
		expect(new Set(COMMANDS.map((command) => command.id)).size).toBe(COMMANDS.length);
		const all = COMMANDS.flatMap(shortcutsOf);
		expect(new Set(all).size).toBe(all.length);
	});

	it('only lists commands that exist in the menus', () => {
		const ids = (entries: MenuEntry[]): string[] =>
			entries.flatMap((entry) => (entry.type === 'command' ? [entry.id] : entry.type === 'submenu' ? ids(entry.items) : []));
		const listed = [...MENU_BAR.flatMap((menu) => ids(menu.items)), ...ids(NODE_MENU), ...ids(WIRE_MENU), ...ids(CANVAS_MENU), ...ids(WIRE_PICKER_MENU)];
		for (const id of listed) expect(COMMANDS_BY_ID.has(id), id).toBe(true);
	});

	it('has the menu bar menus in order', () => {
		expect(MENU_BAR.map((menu) => menu.label)).toEqual(['File', 'View', 'Tools', 'Documents', 'Calculators']);
	});

	it('offers a calculator from a component that has one', () => {
		const pills = (type: string) => nodePills({ type } as Parameters<typeof nodePills>[0]);
		expect(pills('inverter')).toHaveLength(1);
		expect(pills('load')).toEqual([]);
	});
});
