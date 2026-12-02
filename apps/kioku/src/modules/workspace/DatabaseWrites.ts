import { commands, DATABASE_FILE, type DatabaseEdit, type DatabaseEdited } from '@/environment';
import { templateFolder } from './templates';
import type { WorkspaceCx } from './WorkspaceCx';
import type { WriteGateway } from './WriteGateway';

/**
 * The changes of a database as a whole: its database.yaml, and the renames of a property or an option, which change
 * every row and template naming it in one op, so a rename is whole or not done. The open rows and templates write
 * their typing first and reload after. Each is one step for ⌘Z.
 */
export class DatabaseWrites {
	constructor(
		private readonly workspace: WorkspaceCx,
		private readonly writes: WriteGateway
	) {}

	/**
	 * Changes a database's database.yaml as `edit` says, such as a new property or a view's filters, in one op in Rust
	 * that changes only the lines of what changes (`commands::edit_database`). ⌘Z writes the file's text before the
	 * edit back from its text after, merged with what changed since like any write, and ⌘⇧Z the other way.
	 */
	edit(database: string, edit: DatabaseEdit): Promise<DatabaseEdited> {
		const path = `${database}/${DATABASE_FILE}`;
		const { content } = this.workspace;
		return this.writes.run({
			send: () => commands.editDatabase(this.workspace.root, database, edit),
			refresh: { paths: [path] },
			undo: (run) => ({
				undo: async () => {
					const { before, after } = await run;
					await content.write(path, before, after);
				},
				redo: async () => {
					const { before, after } = await run;
					await content.write(path, after, before);
				},
				places: [database]
			})
		});
	}

	/**
	 * Renames a property in every row of a database at once, changing only that key in each, and in every
	 * database.yaml naming it
	 */
	async renameProperty(database: string, from: string, to: string): Promise<void> {
		await this.writes.run({
			// Its templates are renamed too
			flush: [database, templateFolder(database)],
			send: () => commands.renameProperty(this.workspace.root, database, from, to),
			refresh: { paths: [database] },
			undo: () => ({
				undo: () => this.renameProperty(database, to, from),
				redo: () => this.renameProperty(database, from, to),
				places: [database]
			})
		});
	}

	/**
	 * Renames an option of a property in every row that has it, also inside lists, and in its database.yaml, the
	 * option and the views naming it; `null` removes it
	 */
	async renameOption(
		database: string,
		property: string,
		from: string,
		to: string | null
	): Promise<void> {
		await this.writes.run({
			flush: [database, templateFolder(database)],
			send: () => commands.renameOption(this.workspace.root, database, property, from, to),
			refresh: { paths: [database] },
			// A deleted option's values are gone from the rows, so only a rename is taken back
			undo:
				to != null
					? () => ({
							undo: () => this.renameOption(database, property, to, from),
							redo: () => this.renameOption(database, property, from, to),
							places: [database]
						})
					: undefined
		});
	}
}
