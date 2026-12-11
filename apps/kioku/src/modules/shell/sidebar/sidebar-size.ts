import { commands, deviceRecord, type SidebarSize } from '@/environment';

/*
 * The Mac's sidebar size, System Settings › Appearance › Sidebar icon size, which every native sidebar follows: rows,
 * labels and icons at Small, Medium or Large, see docs/components.md. Rust reads the setting; the window sets
 * `data-sidebar-size` on <html>, which the tokens size the sidebar's and the page panel's rows by. The last size is
 * kept on this device, so the window paints at it before Rust answers, and it is asked again whenever the window
 * becomes the key window, since the person may have changed it meanwhile.
 */

const SIDEBAR_SIZES = ['small', 'medium', 'large'] as const satisfies readonly SidebarSize[];

const LAST_SIZE = deviceRecord<SidebarSize>({
	name: 'sidebar-size',
	version: 1,
	is: (value): value is SidebarSize => SIDEBAR_SIZES.includes(value as SidebarSize),
	fallback: 'medium'
});

applySidebarSize(LAST_SIZE.read());

/** Follows the Mac's sidebar size while the window runs; returns how to stop */
export function followSidebarSize(): () => void {
	const ask = (): void => {
		if (pinned != null) {
			return;
		}
		void commands
			.windowSettings()
			.then((settings) => {
				if (pinned == null) {
					applySidebarSize(settings.sidebarSize);
					LAST_SIZE.write(settings.sidebarSize);
				}
			})
			.catch((error: unknown) => console.error(error));
	};
	ask();
	window.addEventListener('focus', ask);
	return () => window.removeEventListener('focus', ask);
}

function applySidebarSize(size: SidebarSize): void {
	document.documentElement.dataset['sidebarSize'] = size;
}

// A size the tests set, which the Mac's setting no longer replaces
let pinned: SidebarSize | null = null;

// The tests' way to see the sidebar at each size without touching the Mac's setting, in development builds only
if (import.meta.env.DEV) {
	const hooks = ((window as unknown as { __kioku?: Record<string, unknown> }).__kioku ??= {});
	hooks['setSidebarSize'] = (size: SidebarSize): void => {
		pinned = size;
		applySidebarSize(size);
	};
}
