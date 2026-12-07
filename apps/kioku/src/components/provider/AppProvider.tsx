import React from 'react';
import { ToastProvider } from '../display';
import { TooltipProvider } from '../overlay';
import { ThemeProvider } from './ThemeProvider';

/** Theme, tooltips, toasts, the window's focus state and how the person moves through lists, for everything below */
export const AppProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;

	// `data-window-inactive` drives the `inactive:` variant, which dims selection while the window is in the background
	React.useEffect(() => {
		const root = document.documentElement;
		const update = (): void => {
			root.toggleAttribute('data-window-inactive', !document.hasFocus());
		};
		update();
		window.addEventListener('focus', update);
		window.addEventListener('blur', update);
		return () => {
			window.removeEventListener('focus', update);
			window.removeEventListener('blur', update);
		};
	}, []);

	// `data-keyboard-nav` is set while the arrows or Tab move through the window and cleared by the pointer, so a
	// menu's highlighted row shows its keyboard ring only when the keys put the highlight there, see `list-row`.
	// Typing in the page clears it too, so the `/` menu under the caret keeps a plain highlight, as Notion's, while a
	// picker's search keeps the ring its arrows gave
	React.useEffect(() => {
		const root = document.documentElement;
		const onKeyDown = (event: KeyboardEvent): void => {
			if (NAVIGATION_KEYS.has(event.key)) {
				root.toggleAttribute('data-keyboard-nav', true);
			} else if (
				event.key.length === 1 &&
				event.target instanceof HTMLElement &&
				event.target.isContentEditable
			) {
				root.toggleAttribute('data-keyboard-nav', false);
			}
		};
		// Only a pointer that moved clears it: WebKit sends a move in place when a list scrolls under a resting pointer
		let last = { x: Number.NaN, y: Number.NaN };
		const onPointer = (event: PointerEvent): void => {
			const moved = event.clientX !== last.x || event.clientY !== last.y;
			last = { x: event.clientX, y: event.clientY };
			if (event.type === 'pointerdown' || moved) {
				root.toggleAttribute('data-keyboard-nav', false);
			}
		};
		document.addEventListener('keydown', onKeyDown, true);
		document.addEventListener('pointermove', onPointer, true);
		document.addEventListener('pointerdown', onPointer, true);
		return () => {
			document.removeEventListener('keydown', onKeyDown, true);
			document.removeEventListener('pointermove', onPointer, true);
			document.removeEventListener('pointerdown', onPointer, true);
		};
	}, []);

	return (
		<ThemeProvider>
			<TooltipProvider>
				<ToastProvider>{children}</ToastProvider>
			</TooltipProvider>
		</ThemeProvider>
	);
};

const NAVIGATION_KEYS = new Set([
	'ArrowUp',
	'ArrowDown',
	'ArrowLeft',
	'ArrowRight',
	'Tab',
	'Home',
	'End',
	'PageUp',
	'PageDown'
]);
