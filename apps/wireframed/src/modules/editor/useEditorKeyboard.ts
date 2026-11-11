import React from 'react';
import { parseParts, storedParts } from '@/modules/diagram';
import { findCommandForKey, isCommandEnabled, type CommandContext } from './commands';
import { COMMANDS } from './commandList';
import { imageFromClipboard, imageFromUrlText } from './images';

const TEXT_FIELDS = 'input, select, textarea';
const ACTIVATES_WITH_KEY = new Set(['Enter', ' ']);

function isTypingIn(target: EventTarget | null): boolean {
	return target instanceof HTMLElement && (target.matches(TEXT_FIELDS) || target.isContentEditable);
}

const hasOpenLayer = (): boolean => document.querySelector('dialog[open], [role="menu"]') !== null;

/** Sends keys to the command list, and pastes to the diagram. `getContext` is read as each key arrives. */
export function useEditorKeyboard(getContext: () => CommandContext) {
	React.useEffect(() => {
		const handleKey = (event: KeyboardEvent) => {
			if (isTypingIn(event.target) || hasOpenLayer() || event.defaultPrevented) return;
			if (ACTIVATES_WITH_KEY.has(event.key) && event.target instanceof Element && event.target.closest('button, a')) return;
			if ((event.metaKey || event.ctrlKey) && (event.key === 'c' || event.key === 'x')) {
				const text = window.getSelection?.();
				if (text && !text.isCollapsed && text.toString().length > 0) return;
			}
			const command = findCommandForKey(COMMANDS, event);
			if (!command) return;
			const context = { ...getContext(), event };
			if (context.ui.isSimulating && !command.whileSimulating) return;
			if (context.ui.isBoardLayout && !command.whileBoardLayout) return;
			if (!isCommandEnabled(command, context)) return;
			event.preventDefault();
			command.run(context);
		};
		const handlePaste = (event: ClipboardEvent) => {
			if (isTypingIn(document.activeElement) || hasOpenLayer() || !event.clipboardData) return;
			const { ui } = getContext();
			if (ui.isSimulating || ui.isBoardLayout) return;
			const copied = parseParts(event.clipboardData.getData('text/plain'));
			if (copied) {
				event.preventDefault();
				ui.pasteParts(copied);
				return;
			}
			const image = imageFromClipboard(event.clipboardData);
			if (image) {
				event.preventDefault();
				image.then(ui.pasteImage).catch((cause: Error) => ui.notify(cause.message));
				return;
			}
			const fromUrl = imageFromUrlText(event.clipboardData.getData('text/plain'));
			if (fromUrl) {
				event.preventDefault();
				fromUrl.then(ui.pasteImage).catch((cause: Error) => ui.notify(cause.message));
				return;
			}
			if (event.clipboardData.getData('text/plain')) return;
			const stored = storedParts();
			if (stored) {
				event.preventDefault();
				ui.pasteParts(stored);
			}
		};
		window.addEventListener('keydown', handleKey);
		window.addEventListener('paste', handlePaste);
		return () => {
			window.removeEventListener('keydown', handleKey);
			window.removeEventListener('paste', handlePaste);
		};
	}, [getContext]);
}
