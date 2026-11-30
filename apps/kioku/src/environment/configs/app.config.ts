/**
 * The app's identity on the window's side. A fork renames or rehomes the app here, in
 * `src-tauri/src/environment/configs/app.rs` and in `src-tauri/tauri.conf.json`.
 */
export const appConfig = {
	/** The product's name: the welcome screen, About, the version line and the `/` menu's group of its own blocks */
	name: 'Kioku',
	/** Where About points: the source, its license and where to report a problem */
	links: {
		source: 'https://github.com/builder-group/lab/tree/develop/apps/kioku',
		license: 'https://github.com/builder-group/lab/blob/develop/apps/kioku/LICENSE',
		issues: 'https://github.com/builder-group/lab/issues'
	}
} as const;
