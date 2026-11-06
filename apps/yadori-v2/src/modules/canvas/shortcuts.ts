import { isTextField } from '@/modules/shell';
import type { CanvasCx } from './CanvasCx';
import { parseClip } from './clipboard';

/** Every shortcut, for the keys and for the list a person can read. Follows Figma and Paper, so nothing needs learning. */
export const SHORTCUTS: { group: string; items: { keys: string; action: string }[] }[] = [
	{
		group: 'Tools',
		items: [
			{ keys: 'A', action: 'Add a part' },
			{ keys: 'V', action: 'Select' },
			{ keys: 'H, or hold Space', action: 'Pan' },
			{ keys: 'F', action: 'Frame' },
			{ keys: 'T', action: 'Note' },
			{ keys: 'R', action: 'Pick up the last roll' },
			{ keys: 'M', action: 'Choose a material' },
			{ keys: 'Esc', action: 'Close or cancel what’s on top, then deselect' }
		]
	},
	{
		group: 'Edit',
		items: [
			{ keys: '⌘A', action: 'Select all' },
			{ keys: '⌘D, ⌥ drag', action: 'Duplicate' },
			{ keys: '⌘C ⌘X ⌘V', action: 'Copy, cut, paste' },
			{ keys: '⌘Z ⇧⌘Z', action: 'Undo, redo' },
			{ keys: 'Arrows, ⇧ arrows', action: 'Nudge 1 mm, 10 mm' },
			{ keys: '⇧R ⇧⌘R', action: 'Rotate a quarter turn' },
			{ keys: '⌥A ⌥H ⌥D', action: 'Align left, centres, right' },
			{ keys: '⌥W ⌥V ⌥S', action: 'Align top, centres, bottom' },
			{ keys: '⌃⌥H ⌃⌥V', action: 'Distribute across, down' },
			{ keys: '⌘ while dragging', action: 'Free of the grid, to 1 mm' },
			{ keys: '⇧ while dragging', action: 'Keep to one axis' },
			{ keys: '⌫', action: 'Delete' }
		]
	},
	{
		group: 'View',
		items: [
			{ keys: '⇧1', action: 'Zoom to fit' },
			{ keys: '⇧2', action: 'Zoom to selection' },
			{ keys: '⇧0 or ⌘0', action: '100%' },
			{ keys: '⌘+ ⌘−', action: 'Zoom in, out' },
			{ keys: 'Pinch, ⌘ scroll', action: 'Zoom' },
			{ keys: '⌘\\', action: 'Hide panels' },
			{ keys: '⌥R', action: 'Rulers, show and hide' }
		]
	},
	{
		group: 'Group and frame',
		items: [
			{ keys: '⌘G ⇧⌘G', action: 'Group, ungroup' },
			{ keys: '⌥⌘G', action: 'Frame the selection' },
			{ keys: '⌘ click', action: 'Select through a group' },
			{ keys: '↩ ⇧↩', action: 'Into a group or frame, out of it' }
		]
	},
	{
		group: 'Yadori',
		items: [
			{ keys: 'C', action: 'Checks list, open and close' },
			{ keys: 'S', action: 'Simulate, start and stop' },
			{ keys: 'Tab', action: 'Next part' },
			{ keys: '⌘1 ⌘2', action: 'Parts list, first canvas' },
			{ keys: '⌘K', action: 'Find a part or an action' },
			{ keys: '⌘]  ⌘[', action: 'Bring forward, send back' },
			{ keys: '⌥⌘]  ⌥⌘[', action: 'To the front, to the back' },
			{ keys: '?', action: 'These shortcuts' }
		]
	}
];

/** What each bare letter does on a canvas */
const LETTER_ACTIONS: Partial<Record<string, (cx: CanvasCx) => void>> = {
	v: (cx) => {
		cx.setTool('select');
	},
	h: (cx) => {
		cx.setTool('hand');
	},
	f: (cx) => {
		cx.setTool('frame');
	},
	t: (cx) => {
		cx.setTool('note');
	},
	r: (cx) => {
		cx.pickUpLastRoll();
	},
	m: (cx) => {
		cx.askForMaterial();
	},
	a: (cx) => {
		cx.add.toggle();
	},
	c: (cx) => {
		cx.shell.toggleRight({ kind: 'checks', instanceKey: null });
	},
	s: (cx) => {
		cx.shell.toggleSimulate();
	}
};

function updateGestureModifiers(cx: CanvasCx, event: KeyboardEvent): boolean {
	const isModifier = event.key === 'Shift' || event.key === 'Alt' || event.key === 'Meta' || event.key === 'Control';
	if (!isModifier || cx.gesture == null || cx.lastPointer == null) {
		return false;
	}
	cx.lastPointer = { ...cx.lastPointer, isShift: event.shiftKey, isAlt: event.altKey, isMeta: event.metaKey || event.ctrlKey };
	cx.gesture.move(cx.lastPointer);
	return true;
}

function isTyping(target: EventTarget | null): boolean {
	return target instanceof Element && isTextField(target);
}

/** A bare letter waits this long, so a second one can show it was the start of a word */
const LETTER_WAIT_MS = 140;
/** Letters closer together than this are typing, not shortcuts */
const TYPING_GAP_MS = 250;

/**
 * Words typed on the canvas must not fire what their letters stand for: "Solar" would start Simulate and pick up a roll, and
 * neither is something to undo. A letter only acts with nothing being typed and never on a repeat, and it
 * waits a moment: another letter close behind means someone is typing, and all of them are dropped. Anything else that follows,
 * a press or another key, acts on it at once, so working fast never feels the wait.
 */
function createLetterGate() {
	let pending: (() => void) | null = null;
	let timer: number | null = null;
	let lastAt = -Infinity;

	const clear = (): void => {
		if (timer != null) {
			window.clearTimeout(timer);
			timer = null;
		}
		pending = null;
	};

	return {
		press(at: number, action: () => void): void {
			const isTyped = at - lastAt < TYPING_GAP_MS;
			lastAt = at;
			clear();
			if (!isTyped) {
				pending = action;
				timer = window.setTimeout(() => {
					const held = pending;
					clear();
					held?.();
				}, LETTER_WAIT_MS);
			}
		},
		/** No letter came just before this one, so nobody is in the middle of a word */
		isQuiet(at: number): boolean {
			return at - lastAt >= TYPING_GAP_MS;
		},
		/** Something other than a letter came next, so no one is typing, and a letter still waiting acts now */
		flush(): void {
			const held = pending;
			lastAt = -Infinity;
			clear();
			held?.();
		},
		clear
	};
}

/**
 * One rule, everywhere: Esc closes or cancels the topmost thing and leaves focus on the work. A popover, a menu or a field
 * takes it first, in its own handler. Then it is the gesture, the shortcuts, the roll or tool in hand, the right column's
 * panel, and last the selection. False when there was nothing to close.
 */
function escape(cx: CanvasCx): boolean {
	const { shell } = cx;
	if (cx.add.$origin.value != null) {
		cx.add.close();
		shell.focusWork();
		return true;
	}
	if (cx.scene != null && cx.router.cancelGesture()) {
		return true;
	}
	if (cx.add.cancelPlacing()) {
		return true;
	}
	if (cx.$isHelpOpen.value) {
		cx.$isHelpOpen.set(false);
	} else if (cx.scene != null && cx.$heldMaterial.value !== undefined) {
		cx.putRollDown();
	} else if (cx.scene != null && cx.$tool.value !== 'select') {
		cx.setTool('select');
	} else if (!shell.closeTopPanel()) {
		if (cx.scene == null || cx.$selection.value.length === 0) {
			return false;
		}
		cx.select([]);
	}
	shell.focusWork();
	return true;
}

/** Option and a letter arranges. It reads the code, as Option turns the letter into another character. */
function arrangeByKey(cx: CanvasCx, code: string, isControl: boolean): boolean {
	if (isControl) {
		if (code === 'KeyH' || code === 'KeyV') {
			cx.distributeSelection(code === 'KeyH' ? 'x' : 'y');
			return true;
		}
		return false;
	}
	const edge = ({ KeyA: 'left', KeyH: 'center-x', KeyD: 'right', KeyW: 'top', KeyV: 'center-y', KeyS: 'bottom' } as const)[code];
	if (edge != null) {
		cx.alignSelection(edge);
		return true;
	}
	if (code === 'KeyR') {
		cx.toggleRulers();
		return true;
	}
	return false;
}

/** Keys for the whole window. Returns how to stop listening. */
export function listenForShortcuts(cx: CanvasCx): () => void {
	const { shell, project } = cx;
	const letters = createLetterGate();

	const onKeyDown = (event: KeyboardEvent): void => {
		if (isTyping(event.target)) {
			letters.clear();
			return;
		}
		const isMeta = event.metaKey || event.ctrlKey;
		const { key, code, shiftKey: isShift, altKey: isAlt } = event;
		const lower = key.toLowerCase();
		let isHandled = true;

		const isBareLetter = !isMeta && !isAlt && !isShift && /^[a-z]$/.test(lower);
		if (isBareLetter) {
			const hasAddPanel = shell.$appearance.value.adding === 'panel';
			const action = lower === 'a' || lower === 'm' ? (hasAddPanel ? LETTER_ACTIONS[lower] : undefined) : LETTER_ACTIONS[lower];
			if (cx.scene != null && !event.repeat) {
				// These open a field at once, so a name typed straight after lands in it
				if ((lower === 'a' || lower === 'm') && action != null && letters.isQuiet(event.timeStamp)) {
					letters.clear();
					action(cx);
				} else {
					letters.press(event.timeStamp, () => {
						action?.(cx);
					});
				}
			}
			if (cx.scene != null && action != null) {
				event.preventDefault();
			}
			return;
		}
		if (key !== 'Shift' && key !== 'Alt' && key !== 'Meta' && key !== 'Control') {
			letters.flush();
		}

		// A modifier changes the gesture in progress at once: axis lock, free of the grid, duplicate
		if (updateGestureModifiers(cx, event)) {
			return;
		}

		// The part on the pointer goes where it's been walked to
		const placing = cx.add.$placing.value;
		if (placing != null && !isMeta && (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown')) {
			const step = isShift ? 10 : 1;
			cx.add.nudgePlacing(key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0, key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0);
			event.preventDefault();
			return;
		}
		if (placing != null && key === 'Enter') {
			cx.add.place(isShift);
			event.preventDefault();
			return;
		}

		// Window-wide, also over the parts list
		if (isMeta && key === '1') {
			shell.showPartsList();
		} else if (isMeta && /^[2-9]$/.test(key)) {
			const canvas = project.$document.value.canvases[Number(key) - 2];
			if (canvas != null) {
				shell.showCanvas(canvas.id);
			}
		} else if (isMeta && key === '\\') {
			shell.togglePanels();
		} else if (isMeta && lower === 'z') {
			if (isShift) {
				cx.redo();
			} else {
				cx.undo();
			}
		} else if (key === 'Escape') {
			isHandled = escape(cx);
		} else if (cx.scene == null) {
			isHandled = false;
		} else if (key === ' ') {
			if (!cx.$isSpaceHeld.value) {
				cx.$isSpaceHeld.set(true);
				cx.dom.setCursor('grab');
			}
		} else if (isMeta && lower === 'a') {
			cx.selectAll();
		} else if (isMeta && lower === 'd') {
			cx.duplicateSelection();
		} else if (isMeta && isAlt && lower === 'g') {
			cx.frameSelection();
		} else if (isMeta && lower === 'g') {
			if (isShift) {
				cx.ungroupSelection();
			} else {
				cx.groupSelection();
			}
		} else if (isMeta && (key === '=' || key === '+')) {
			cx.zoomBy(1.5);
		} else if (isMeta && key === '-') {
			cx.zoomBy(1 / 1.5);
		} else if ((isMeta && key === '0') || (isShift && code === 'Digit0')) {
			cx.zoomTo100();
		} else if (isShift && code === 'Digit1') {
			cx.zoomToFit();
		} else if (isShift && code === 'Digit2') {
			cx.zoomToSelection();
		} else if (isMeta && (code === 'BracketRight' || code === 'BracketLeft')) {
			const isForward = code === 'BracketRight';
			cx.reorderSelection(isAlt ? (isForward ? 'front' : 'back') : isForward ? 'forward' : 'backward');
		} else if (isShift && lower === 'r') {
			cx.rotateSelection(isMeta ? 3 : 1);
		} else if (isAlt && !isMeta && !isShift && arrangeByKey(cx, code, event.ctrlKey)) {
			isHandled = true;
		} else if (isMeta) {
			// Copy, cut and paste arrive as their own events, also from the native menu
			isHandled = false;
		} else if (key === 'Backspace' || key === 'Delete') {
			cx.deleteSelection();
		} else if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown') {
			const step = isShift ? 10 : 1;
			cx.nudge(key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0, key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0);
		} else if (key === 'Tab') {
			cx.selectNext(isShift ? -1 : 1);
		} else if (key === 'Enter') {
			if (isShift) {
				cx.selectOut();
			} else {
				cx.selectIn();
			}
		} else if (key === '?') {
			cx.$isHelpOpen.set(!cx.$isHelpOpen.value);
		} else {
			isHandled = false;
		}
		if (isHandled) {
			event.preventDefault();
		}
	};

	const onKeyUp = (event: KeyboardEvent): void => {
		updateGestureModifiers(cx, event);
		if (event.key === ' ') {
			cx.$isSpaceHeld.set(false);
			if (cx.$gesture.value !== 'pan') {
				cx.dom.setCursor(cx.$tool.value === 'hand' ? 'grab' : 'default');
			}
		}
	};

	const onCopy = (event: ClipboardEvent): void => {
		if (isTyping(event.target) || cx.scene == null) {
			return;
		}
		const clip = cx.copySelection();
		if (clip != null) {
			event.clipboardData?.setData('text/plain', JSON.stringify(clip));
			event.preventDefault();
		}
	};
	const onCut = (event: ClipboardEvent): void => {
		if (isTyping(event.target) || cx.scene == null) {
			return;
		}
		const clip = cx.copySelection();
		if (clip != null) {
			event.clipboardData?.setData('text/plain', JSON.stringify(clip));
			event.preventDefault();
			cx.deleteSelection();
		}
	};
	const onPaste = (event: ClipboardEvent): void => {
		if (isTyping(event.target) || cx.scene == null) {
			return;
		}
		const clip = parseClip(event.clipboardData?.getData('text/plain') ?? '');
		if (clip != null) {
			cx.paste(clip);
			event.preventDefault();
		}
	};

	const onPress = (): void => {
		letters.flush();
	};

	window.addEventListener('pointerdown', onPress, true);
	window.addEventListener('keydown', onKeyDown);
	window.addEventListener('keyup', onKeyUp);
	window.addEventListener('copy', onCopy);
	window.addEventListener('cut', onCut);
	window.addEventListener('paste', onPaste);
	return () => {
		letters.clear();
		window.removeEventListener('pointerdown', onPress, true);
		window.removeEventListener('keydown', onKeyDown);
		window.removeEventListener('keyup', onKeyUp);
		window.removeEventListener('copy', onCopy);
		window.removeEventListener('cut', onCut);
		window.removeEventListener('paste', onPaste);
	};
}
