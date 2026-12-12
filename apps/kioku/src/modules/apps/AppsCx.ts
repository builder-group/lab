import { createState } from 'feature-state';
import { toasts, type TIcon } from '@/components';
import {
	commands,
	onAppsChanged,
	type AppBlock,
	type AppInfo,
	type AppPackage,
	type ApprovalState,
	type PackageSource
} from '@/environment';
import { $appLayouts } from '../database';
import { appBlock, BlockRegistry, BUILT_IN_BLOCKS, BUILT_IN_REGISTRY } from '../editor';
import { appLayout } from './app-layout';
import { appGlyph } from './AppMark';
import { clearStorage } from './host-api';

/**
 * The open workspace's apps as this device sees them: each app Rust read from `.kioku/apps/`, with its problems and
 * whether the person allowed it here, and what the rest of the window learns from them: the block registry editors
 * read, with every app's blocks beside the built-ins, and the layouts views offer. It lists them again whenever
 * anything under `.kioku/apps/` changes, and says so in a toast when an app arrives or starts waiting for the person's
 * OK again, once each time, with Review, which opens the app's page in Settings › Apps. See docs/apps.md.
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
	/**
	 * The databases a block or view waiting for an app's OK is connected to, by app, kept as Review app opens the app's
	 * page, so its Allow covers those databases too and its permissions name them
	 */
	readonly $reviewed = createState<ReadonlyMap<string, readonly TReviewedDatabase[]>>(new Map());
	/** Whether the apps were listed once, so editors start with their blocks rather than start again */
	readonly $isListed = createState(false);
	/**
	 * The `.kiokuapp` file the Add app sheet shows: what Rust read of it, or why it can't be added, `null` while no
	 * sheet is open
	 */
	readonly $adding = createState<TAdding | null>(null);
	// The built-ins' registry stands while the workspace has no app blocks, so its pages read as they always did
	private registryKey = '[]';
	private loading: Promise<void> | null = null;
	// Each app's state at the last listing, `null` before the first, which arrivals are told against
	private known: Map<string, ApprovalState> | null = null;
	// The `/` menu's glyph of each app's icon, kept while the icon stays, so the registry isn't made again for it
	private glyphs = new Map<string, { key: string; glyph: TIcon | null }>();

	/** `onReview` opens the app's page in Settings › Apps, as a toast's Review does */
	constructor(
		readonly root: string,
		private readonly onReview: (id: string) => void = () => {}
	) {}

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

	/**
	 * Reads a `.kiokuapp` file, opened with Kioku, dropped on the window or picked in Settings › Apps, into the Add app
	 * sheet, which shows the app, or why it can't be added
	 */
	async openPackage(source: PackageSource, name: string): Promise<void> {
		try {
			const read = await commands.readAppPackage(this.root, source);
			this.$adding.set({ source, name, package: read, refusal: null });
		} catch (error) {
			this.$adding.set({ source, name, package: null, refusal: messageOf(error) });
		}
	}

	/**
	 * Adds the app of the sheet's file, or updates the workspace's app of its id, as the person's change, and allows
	 * it, in one step; then shows its page
	 */
	async addPackage(): Promise<void> {
		const adding = this.$adding.get();
		if (adding?.package == null) {
			return;
		}
		// Added here, so no toast says it arrived, whichever comes first, the listing or the answer
		this.known?.set(adding.package.id, 'allowed');
		const app = await commands.addAppPackage(this.root, adding.source);
		this.$adding.set(null);
		await this.load();
		this.onReview(app.id);
	}

	/** Opens the app's page in Settings › Apps */
	openPage(id: string): void {
		this.onReview(id);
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

	/** Allows the app as it is now on this device, with `databases` it may use and the one it was reviewed from */
	async allow(id: string, databases: string[]): Promise<void> {
		const reviewed = this.$reviewed.get().get(id) ?? [];
		const all = [...new Set([...databases, ...reviewed.map((entry) => entry.folder)])];
		this.put(await commands.allowApp(this.root, id, all));
		const left = new Map(this.$reviewed.get());
		left.delete(id);
		this.$reviewed.set(left);
	}

	/** Keeps the databases a block or view of the app is connected to, as Review app opens the app's page */
	review(id: string, databases: readonly TReviewedDatabase[]): void {
		const next = new Map(this.$reviewed.get());
		if (databases.length > 0) {
			next.set(id, databases);
		} else {
			next.delete(id);
		}
		this.$reviewed.set(next);
	}

	/** Connects the app to a database the person picked, which allows it that database */
	async connect(id: string, database: string): Promise<void> {
		this.put(await commands.connectAppDatabase(this.root, id, database));
	}

	/**
	 * Sets the app's secret `name` on this device, kept in the app's state in Kioku's own folder, never in the
	 * workspace; `null` clears it
	 */
	async setSecret(id: string, name: string, value: string | null): Promise<void> {
		this.put(await commands.setAppSecret(this.root, id, name, value));
	}

	/**
	 * Sets one of the settings the app's parts share on this device, `null` taking it back to its default; a database
	 * setting's value is its folder, which allows the app that database
	 */
	async setSetting(id: string, key: string, value: unknown): Promise<void> {
		this.put(await commands.setAppSetting(this.root, id, key, (value ?? null) as never));
	}

	/** Connects the job's database to `folder` on this device, which allows the app that database */
	async connectJob(id: string, job: string, key: string, folder: string): Promise<void> {
		this.put(await commands.setUpAppJob(this.root, id, job, { key, folder }, null));
	}

	/** Sets the job's settings on this device */
	async setJobSettings(id: string, job: string, settings: Record<string, unknown>): Promise<void> {
		this.put(await commands.setUpAppJob(this.root, id, job, null, settings));
	}

	/** Turns the job off on this device, or on again, which also clears its failures */
	async setJobOn(id: string, job: string, on: boolean): Promise<void> {
		this.put(await commands.setAppJobOn(this.root, id, job, on));
	}

	/** Turns the app off on this device, or on again, keeping what the person allowed it */
	async setOn(id: string, on: boolean): Promise<void> {
		this.put(await commands.setAppOn(this.root, id, on));
	}

	/**
	 * Removes the app: its folder goes as the person's delete through the one write pipeline, so Changes shows it and
	 * Discard brings it back, and what it kept on this device goes with it. Pages keep its blocks as written.
	 */
	async remove(app: AppInfo): Promise<void> {
		await commands.removePath(this.root, app.folder);
		clearStorage(this.root, app.id);
		await this.load();
	}

	private put(app: AppInfo): void {
		this.take(this.$apps.get().map((known) => (known.id === app.id ? app : known)));
	}

	/**
	 * Tells of an app that arrived since the last listing, by an agent's `create_app`, a sync or a copied folder, and of
	 * one that waits for the person's OK again: an update that asks for more, or files changed outside Kioku. At the
	 * first listing, only the latter, so opening a workspace doesn't announce every app it has.
	 */
	private announce(apps: readonly AppInfo[]): void {
		const before = this.known;
		this.known = new Map(apps.map((app) => [app.id, app.approval.state]));
		for (const app of apps) {
			const was = before?.get(app.id);
			const asks = app.approval.state === 'asks';
			const isAgain =
				asks &&
				(app.approval.why === 'widened' || app.approval.why === 'updated') &&
				(before == null || (was != null && was !== 'asks'));
			if (before != null && was == null) {
				this.tell(
					app,
					`${app.name} was added to this workspace`,
					asks ? 'It needs your OK on this device before it runs.' : 'See what it adds.'
				);
			} else if (isAgain) {
				this.tell(
					app,
					app.approval.why === 'widened'
						? `${app.name} was updated and asks for more`
						: `${app.name} changed outside Kioku`,
					'It stays off until you allow it on this device.'
				);
			}
		}
	}

	private tell(app: AppInfo, title: string, description: string): void {
		const id = toasts.add({
			id: `app-arrived:${app.id}`,
			title,
			description,
			actionProps: {
				children: 'Review',
				onClick: () => {
					toasts.close(id);
					this.onReview(app.id);
				}
			}
		});
	}

	/** The `/` menu's glyph for the app's icon, the same one while the icon stays */
	private glyphOf(app: AppInfo): TIcon | null {
		const key = JSON.stringify(app.icon);
		const kept = this.glyphs.get(app.id);
		if (kept?.key === key) {
			return kept.glyph;
		}
		const glyph = appGlyph(app);
		this.glyphs.set(app.id, { key, glyph });
		return glyph;
	}

	private take(apps: readonly AppInfo[]): void {
		this.announce(apps);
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
						glyph: this.glyphOf(app),
						keywords: block.keywords,
						examples: block.examples,
						height: block.height
					}))
		);
		// The glyphs are functions, which JSON leaves out, so the icons they draw count in the key
		const key =
			entries.length === 0 ? '[]' : JSON.stringify([entries, apps.map((app) => app.icon)]);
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

/** A `.kiokuapp` file in the Add app sheet */
export interface TAdding {
	source: PackageSource;
	/** The file's name */
	name: string;
	package: AppPackage | null;
	/** Why it can't be added, Rust's words */
	refusal: string | null;
}

function messageOf(error: unknown): string {
	return typeof error === 'object' && error != null && 'message' in error
		? String((error as { message: unknown }).message)
		: String(error);
}

/** A database a block or view of an app is connected to, by folder, with the name a person knows it by */
export interface TReviewedDatabase {
	folder: string;
	name: string;
}
