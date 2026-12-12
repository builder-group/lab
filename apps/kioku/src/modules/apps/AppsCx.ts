import { createState } from 'feature-state';
import { commands, onAppsChanged, type AppBlock, type AppInfo } from '@/environment';
import { $appLayouts } from '../database';
import { appBlock, BlockRegistry, BUILT_IN_BLOCKS, BUILT_IN_REGISTRY } from '../editor';
import { appLayout } from './app-layout';

/**
 * The open workspace's apps as this device sees them: each app Rust read from `.kioku/apps/`, with its problems and
 * whether the person allowed it here, and what the rest of the window learns from them: the block registry editors
 * read, with every app's blocks beside the built-ins, and the layouts views offer. It lists them again whenever
 * anything under `.kioku/apps/` changes. See docs/apps.md.
 */
export class AppsCx {
	readonly $apps = createState<readonly AppInfo[]>([]);
	/**
	 * The registry of the built-ins and the apps' blocks, made again only when the blocks themselves change, with a
	 * count of how often, which an editor is keyed by, since an editor keeps the registry it started with
	 */
	readonly $registry = createState<{ registry: BlockRegistry; version: number }>({
		registry: BUILT_IN_REGISTRY,
		version: 0
	});
	/** Whether the apps were listed once, so editors start with their blocks rather than start again */
	readonly $isListed = createState(false);
	// The built-ins' registry stands while the workspace has no app blocks, so its pages read as they always did
	private registryKey = '[]';
	private loading: Promise<void> | null = null;

	constructor(readonly root: string) {}

	/** Lists the apps and follows their changes; returns what stops following */
	mount(): () => void {
		void this.load();
		const stop = onAppsChanged(this.root, () => void this.load());
		return () => {
			stop();
			$appLayouts.set([]);
		};
	}

	/** Reads the apps again, once at a time; a change during a read reads once more after it */
	load(): Promise<void> {
		const run = (this.loading ?? Promise.resolve())
			.catch(() => {})
			.then(async () => {
				const apps = await commands.listApps(this.root);
				this.take(apps);
			})
			.finally(() => this.$isListed.set(true));
		this.loading = run;
		return run;
	}

	/** The app of `id`, `null` while the workspace has none */
	app(id: string): AppInfo | null {
		return this.$apps.get().find((app) => app.id === id) ?? null;
	}

	/**
	 * The app and block an identity names, ` example.habits.heatmap@1 `: `app` null when the workspace has no such app,
	 * `block` null when the app has no such block in that version
	 */
	blockOf(identity: string): { appId: string; app: AppInfo | null; block: AppBlock | null } {
		const bare = identity.replace(/@\d+$/, '');
		const version = Number(/@(\d+)$/.exec(identity)?.[1] ?? 1);
		const at = bare.lastIndexOf('.');
		const appId = bare.slice(0, at);
		const name = bare.slice(at + 1);
		const app = this.app(appId);
		const block =
			app?.manifest?.blocks.find((entry) => entry.name === name && version <= entry.version) ??
			null;
		return { appId, app, block };
	}

	/** Allows the app as it is now on this device, with `databases` it may use */
	async allow(id: string, databases: string[]): Promise<void> {
		this.put(await commands.allowApp(this.root, id, databases));
	}

	/** Connects the app to a database the person picked, which allows it that database */
	async connect(id: string, database: string): Promise<void> {
		this.put(await commands.connectAppDatabase(this.root, id, database));
	}

	/** Forgets what this device allowed the app, which then asks again */
	async revoke(id: string): Promise<void> {
		await commands.revokeApp(this.root, id);
		await this.load();
	}

	private put(app: AppInfo): void {
		this.take(this.$apps.get().map((known) => (known.id === app.id ? app : known)));
	}

	private take(apps: readonly AppInfo[]): void {
		this.$apps.set(apps);
		$appLayouts.set(
			apps.flatMap((app) => (app.manifest?.views ?? []).map((view) => appLayout(app, view)))
		);
		const entries = apps.flatMap((app) =>
			app.manifest == null
				? []
				: app.manifest.blocks.map((block) => ({
						app: app.id,
						appName: app.name,
						name: block.name,
						version: block.version,
						label: block.label,
						description: block.description,
						icon: block.icon,
						keywords: block.keywords,
						examples: block.examples,
						height: block.height
					}))
		);
		const key = JSON.stringify(entries);
		if (key === this.registryKey) {
			return;
		}
		this.registryKey = key;
		const version = this.$registry.get().version + 1;
		try {
			const registry = new BlockRegistry([...BUILT_IN_BLOCKS, ...entries.map(appBlock)]);
			this.$registry.set({ registry, version });
		} catch (error) {
			// Two apps claiming one identity, or a manifest the editor can't take; the built-ins stay
			console.error('An app block could not join the editor', error);
			this.$registry.set({ registry: BUILT_IN_REGISTRY, version });
		}
	}
}
