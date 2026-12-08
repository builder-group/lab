import icon from '../../../src-tauri/icons/128x128@2x.png';

/**
 * The app's identity on the window's side. A fork renames or rehomes the app here, in
 * `src-tauri/src/environment/configs/app.rs` and in `src-tauri/tauri.conf.json`.
 */
export const appConfig = {
	/** The product's name: About, the version line and the `/` menu's group of its own blocks */
	name: 'Kioku',
	/** The app's icon, the bundle's own at 256px, which About shows at 64 */
	icon,
	/**
	 * Where About points: the source, its license, the third-party notices and where to report a problem. They point
	 * into the lab monorepo, Kioku's home until it moves to a repository of its own, and change with that move.
	 */
	links: {
		source: 'https://github.com/builder-group/lab/tree/develop/apps/kioku',
		license: 'https://github.com/builder-group/lab/blob/develop/apps/kioku/LICENSE',
		notices: 'https://github.com/builder-group/lab/blob/develop/apps/kioku/THIRD_PARTY_NOTICES.md',
		issues: 'https://github.com/builder-group/lab/issues'
	}
} as const;
