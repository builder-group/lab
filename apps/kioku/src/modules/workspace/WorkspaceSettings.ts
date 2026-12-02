import { commands, SETTINGS_FILE, type TypeChange } from '@/environment';
import type { WorkspaceCx } from './WorkspaceCx';
import type { WriteGateway } from './WriteGateway';

/**
 * The settings of a workspace the person changes: its name, Favorites and the types of properties outside a
 * database, all in kioku.yaml, and the name versions are saved under, in git's settings on this device. The file tree
 * shows the new value at once, before its next read.
 */
export class WorkspaceSettings {
	constructor(
		private readonly workspace: WorkspaceCx,
		private readonly writes: WriteGateway
	) {}

	/** Names the workspace in kioku.yaml; an empty name shows the folder's name again */
	async setName(name: string): Promise<void> {
		const { root, tree, info } = this.workspace;
		await this.writes.run({
			send: () => commands.setWorkspaceName(root, name),
			refresh: { paths: [SETTINGS_FILE] }
		});
		tree.$name.set(name.trim() || info.name);
	}

	/**
	 * Sets the name versions are saved under, kept in git's settings on this device, never in the workspace. Answers
	 * the name versions now use, which `info.user` takes, so later versions count as the person's.
	 */
	async setAuthorName(name: string): Promise<string> {
		const user = await commands.setAuthorName(this.workspace.root, name);
		this.workspace.info.user = user;
		return user;
	}

	/**
	 * Adds a page or database to Favorites, before the favorite `before` or at their end, or removes it, in
	 * kioku.yaml. A favorite added again moves there.
	 */
	async setFavorite(path: string, isFavorite: boolean, before?: string): Promise<void> {
		const favorites = await this.writes.run({
			send: () => commands.setFavorite(this.workspace.root, path, isFavorite, before ?? null),
			refresh: { paths: [SETTINGS_FILE] }
		});
		this.workspace.tree.$favorites.set(favorites);
	}

	/**
	 * Changes the workspace's type of a property of pages outside a database, its entry in kioku.yaml's `properties:`,
	 * from the file as it is, so a change made since by another device or an agent stays (`commands.setPropertyType`).
	 * ⌘Z puts the entry back as it was.
	 */
	async setPropertyType(name: string, change: TypeChange): Promise<void> {
		await this.writes.run({
			send: () => commands.setPropertyType(this.workspace.root, name, change),
			refresh: { paths: [SETTINGS_FILE] },
			undo: (run) => ({
				undo: async () => this.setPropertyType(name, { kind: 'entry', entry: await run }),
				redo: () => this.setPropertyType(name, change),
				places: []
			})
		});
	}
}
