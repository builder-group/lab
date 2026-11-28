/**
 * Whether pages open in the kernel's editor instead of the Milkdown one: `kioku.editor=kernel` in localStorage, or
 * `VITE_KIOKU_EDITOR=kernel` when Vite starts. A development switch until the kernel replaces Milkdown.
 */
export function isKernelEditor(): boolean {
	// eslint-disable-next-line turbo/no-undeclared-env-vars
	if (import.meta.env['VITE_KIOKU_EDITOR'] === 'kernel') {
		return true;
	}
	try {
		return localStorage.getItem('kioku.editor') === 'kernel';
	} catch {
		return false;
	}
}
