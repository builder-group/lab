import { describe, expect, it } from 'vitest';
import { keysLabel, modKeys } from './keys';

describe('keys', () => {
	it('should write keys as macOS menus do, modifiers in their order before the key', () => {
		expect(keysLabel('Mod-b')).toBe('⌘B');
		expect(keysLabel('Mod-Shift-s')).toBe('⇧⌘S');
		expect(keysLabel('Mod-Alt-1')).toBe('⌥⌘1');
		expect(keysLabel('Shift-Mod-ArrowUp')).toBe('⇧⌘↑');
		expect(keysLabel('Mod-/')).toBe('⌘/');
		expect(keysLabel('Mod--')).toBe('⌘-');
	});

	it('should name a key by its code as the app menu gives it', () => {
		expect(keysLabel(modKeys('KeyN'))).toBe('⌘N');
		expect(keysLabel(modKeys('KeyG', true))).toBe('⇧⌘G');
		expect(keysLabel(modKeys('Comma'))).toBe('⌘,');
		expect(keysLabel(modKeys('Backslash', true))).toBe('⇧⌘\\');
		expect(keysLabel(modKeys('BracketLeft'))).toBe('⌘[');
		expect(keysLabel(modKeys('Digit1'))).toBe('⌘1');
		expect(keysLabel(modKeys('Minus'))).toBe('⌘-');
	});
});
