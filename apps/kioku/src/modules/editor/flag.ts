import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { commands, isNative } from '@/environment';

/*
 * Whether pages open in the kernel's editor instead of the Milkdown one: `kioku.editor=kernel` in localStorage, or
 * `VITE_KIOKU_EDITOR=kernel` when Vite starts. View → Use New Editor and the workspace menu switch it per device,
 * and open pages switch at once.
 *
 * TODO: Remove the switch, its menu items and `check_new_editor` in src-tauri/src/app/menu.rs once the kernel
 * replaces Milkdown.
 */

const KEY = 'kioku.editor';

const $isKernel = createState(readFlag());

export function isKernelEditor(): boolean {
	return $isKernel.get();
}

/** Whether pages open in the kernel's editor, for components that switch with it */
export function useKernelEditor(): boolean {
	return useFeatureState($isKernel);
}

export function setKernelEditor(isOn: boolean): void {
	try {
		if (isOn) {
			localStorage.setItem(KEY, 'kernel');
		} else {
			localStorage.removeItem(KEY);
		}
	} catch {
		// Without storage the choice lasts until the window reloads
	}
	$isKernel.set(isOn);
	showKernelEditorInMenu();
}

/** Puts the native View menu's check mark where the choice is */
export function showKernelEditorInMenu(): void {
	if (isNative) {
		void commands.checkNewEditor($isKernel.get());
	}
}

function readFlag(): boolean {
	// eslint-disable-next-line turbo/no-undeclared-env-vars
	if (import.meta.env['VITE_KIOKU_EDITOR'] === 'kernel') {
		return true;
	}
	try {
		return localStorage.getItem(KEY) === 'kernel';
	} catch {
		return false;
	}
}
