import { keysLabel, type TShortcutGroup, type TShortcutRow } from '@/lib';
import { BUILT_IN_REGISTRY } from './built-in';
import { BLOCK_KEYS } from './chrome/block/BlockKeys';
import { LINK_KEYS } from './chrome/SelectionToolbarCx';
import { TOGGLE_AND_CHECK_KEYS } from './ops/keys';
import { LAST_COLOR_KEYS, MARK_KEYS } from './ops/marks';
import { CAPTION_ACTION } from './spec/actions';
import type { BlockRegistry } from './spec/registry';
import type { TBlockAttrs, TBlockDefinition } from './spec/types';

/**
 * The editor's shortcuts as Settings › Shortcuts lists them, read from the tables its keys run from: formatting, the
 * block menu's rows, toggles and to-dos, a caption, and the blocks' own keys and Markdown for Turn into
 */
export function editorShortcuts(registry: BlockRegistry = BUILT_IN_REGISTRY): TShortcutGroup[] {
	const text: TShortcutRow[] = [
		...MARK_KEYS.map((key) => ({ label: key.label, keys: [keysLabel(key.keys)] })),
		{ label: 'Link', keys: [keysLabel(LINK_KEYS)] },
		{ label: 'Last used color', keys: [keysLabel(LAST_COLOR_KEYS)] }
	];
	const blocks = [
		...Object.values(BLOCK_KEYS),
		...Object.values(TOGGLE_AND_CHECK_KEYS),
		CAPTION_ACTION
	].map((key) => ({ label: key.label, keys: [keysLabel(key.keys)] }));
	const turnInto = registry.specs.flatMap((spec: TBlockDefinition) =>
		(spec.shortcuts ?? []).map((shortcut): TShortcutRow => ({
			label: entryLabel(spec, shortcut.attrs ?? {}),
			keys: shortcut.keys != null ? [keysLabel(shortcut.keys)] : [],
			typed: shortcut.typed?.[0]?.trim()
		}))
	);
	return [
		{ title: 'Text', rows: text },
		{ title: 'Blocks', rows: blocks },
		{ title: 'Turn into', rows: turnInto }
	];
}

/** The `/` menu's name for the block a shortcut makes, such as Heading 2, else the block's */
function entryLabel(spec: TBlockDefinition, attrs: TBlockAttrs): string {
	const entry = spec.slash?.find((item) =>
		Object.entries(attrs).every(([key, value]) => item.attrs?.[key] === value)
	);
	return entry?.label ?? spec.label;
}
