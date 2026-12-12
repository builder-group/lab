import { createComputed, createState } from 'feature-state';
import { tellError, toasts, tryOrTell } from '@/components';
import {
	commands,
	FULL_WIDTH_KEY,
	isErrorKind,
	LOCKED_KEY,
	type Icon,
	type PageRead,
	type PropertyChanges
} from '@/environment';
import { blurActive, busyUntil, errorMessage, isoDay, TYPING_SAVE_MS, watchBusy } from '@/lib';
import { KeyHold } from './key-hold';
import type { TKeptTyping } from './OpenPages';
import { isDatabaseFile, ownerPath, pageText, propertyChange, type TPageFile } from './page-file';
import { pageSettings } from './page-settings';
// Note: a type only, the workspace makes and keeps its open pages
import type { WorkspaceCx } from './WorkspaceCx';

/** The page's editor as its page uses it, a part of the editor module's `TKernelEditorHandle` */
export interface TPageEditor {
	/** The text as last saved, `null` before the person changed anything */
	currentText: () => string | null;
	/** Waits until the changes typed so far are saved */
	settle: () => Promise<void>;
	/** Takes the page's text from disk in place, see `KernelEditorCx.receive` */
	receive: (
		text: string,
		written?: string | null,
		isOutside?: boolean
	) => Promise<'applied' | 'unchanged' | 'conflict' | 'stale'>;
	/** Focuses the editor at its start, or where the caret is for `null`, and types `typed` there */
	focus: (at: 'start' | null, typed?: string, isCaretBefore?: boolean) => void;
}

/** Text mode's text as its page uses it, the editor module's `TFileTextHandle` */
export interface TPageText {
	text: () => string;
	receive: (text: string) => void;
}

export interface TPageOptions {
	/** The tab's page, whose menu the top bar shows and which follows text mode; the side peek's isn't */
	isTab: boolean;
	/** Whether the page opens in text mode */
	isTextMode: boolean;
}

/**
 * One page open in a tab or the peek, or a database's `database.yaml` in text mode, made by `WorkspaceCx.openPage` and rendered by `PageView`: its file, its typing
 * on the way to disk, its reads of the file, text mode and the keys held for it. While mounted, the workspace
 * writes its typing before a command changes its file, moves it along with a rename, and has it read its file again
 * when a write other than its own changed it, see `WriteGateway.refresh`.
 *
 * Saving and reading are one sequence:
 * - A save waits for the one before it and starts from the text that one wrote (`diskText`), so Rust merges a write
 *   that landed since, such as an agent's, and never writes over it (`save_page`).
 * - A read first writes the typing, so the file holds it and Rust has merged it with the change on disk, then hands
 *   the text to the editor, which takes it in place, or answers `stale` once it reported typing after the text the
 *   file was read with, and the read starts over. One read at a time, and once more when asked during one.
 * - The text a save merges from moves on only once the editor took the new text: a save of the editor's older text
 *   keeps the older base, so it merges with the change rather than writing over it. On `conflict` the base stays
 *   too, so the next save, with the person's text in the blocks both changed, takes those lines (`replaced`).
 * - While text mode has the page, reads go to its text, keeping the selection, and the editor falls behind. Once
 *   the mode is left, the next read hands the file to the editor, which keeps every block whose bytes are the same.
 * - A save the Markdown engine refused has the editor read the file again through `bodyOnDisk`, outside this
 *   sequence, since it is the editor's save that a read here would wait for. An edit it refuses again is saved as
 *   plain text (`tellSavedPlain`). Edits it can't save even so stay waiting in the editor, which every flush tries
 *   again, and are told like typing a write couldn't land (`keepRefused`).
 * - Typing a write couldn't land, for any reason, such as a page deleted meanwhile or a full disk, stays on the page,
 *   which reads show as typed rather than the file, and waits in a toast that writes it
 *   again. The text it merges from stays where it was until it lands.
 */
export class PageCx {
	/** The page's path now, which a rename or move changes while the page stays open */
	readonly $path: ReturnType<typeof createState<string>>;
	/**
	 * The file as the page shows it: its header, properties and text mode's text follow it. The editor holds the
	 * text as typed, which this takes as it is saved.
	 */
	readonly $file = createState<TPageFile | null>(null);
	/** Text mode's text when it was shown, `null` while the page's editor shows */
	readonly $text = createState<string | null>(null);
	/** Why the text as typed isn't in the file, such as a database's YAML that doesn't read; `null` while it is */
	readonly $problem = createState<string | null>(null);
	/** Whether the page's find bar is open */
	readonly $isFindOpen = createState(false);
	/** Full width and Lock page, from the frontmatter */
	readonly $settings = createComputed(this.$file, (file) => pageSettings(file?.properties ?? {}));
	readonly isTab: boolean;

	private readonly workspace: WorkspaceCx;
	private editor: TPageEditor | null = null;
	// Text mode's text while it shows, see `setText`
	private text: TPageText | null = null;
	private isTextMode: boolean;
	// While text mode has the page, its text is the typing, and the editor lacks it until the mode is left
	private isEditorBehind = false;
	// Whether the next read is of a change from outside the app, see `reload`
	private isOutsideChanged = false;
	// The file with the typing as last saved, which `$file` shows once a read or a property change sets it
	private file: TPageFile | null = null;
	// The text this page last wrote or read, which a save of the same text skips
	private lastWritten: string | null = null;
	// The file's text as this page last read or wrote it, which its typing merges from with a write since
	private diskText: string | null = null;
	private pending: { timer: number; text: string } | null = null;
	private saving: Promise<void> | null = null;
	// Counts property changes, so an answer to one that a later change overtook doesn't show older values
	private propertyChanges = 0;
	// The property change being shown, which the next one waits for, so it is shown and checked after this one
	private shownChange: Promise<void> = Promise.resolve();
	// Property changes on their way, from asked for to answered, and when all of them are answered
	private changing = 0;
	private changed: Promise<void> = Promise.resolve();
	private isMounted = false;
	private isReading = false;
	private isReadQueued = false;
	// The read of the file on its way to Rust, which a rename of the page waits for, see `whenRead`
	private reading: Promise<unknown> = Promise.resolve();
	// The body of the file as last read, with its tree as Rust parsed it in the same call, see `parsedBody`
	private readBody: { body: string; parsed: string } | null = null;
	// The file as last read whole, which the page keeps for its next open once it closes, see `OpenPages.lastRead`, with
	// `changesTold` as the read was asked
	private lastRead: { read: PageRead; told: number } | null = null;
	// Counts the changes of the file told to the page, by `reload` or `forgetRead`, so a read asked before the last of
	// them, such as one on its way as the page closes, isn't kept for its next open
	private changesTold = 0;
	// The text's first block takes the caret once the editor is there, after an Enter in the title, see `goOnInText`
	private goOn: { rest: string; hold: KeyHold | null } | null = null;
	// Typing a save couldn't write, with the text it was made from, `null` for a page deleted meanwhile; see
	// `keepUnsaved`
	private unsaved: { text: string; base: string | null } | null = null;
	// The toast holding that typing, which a later one replaces
	private unsavedToast: string | null = null;

	constructor(workspace: WorkspaceCx, path: string, options: TPageOptions) {
		this.workspace = workspace;
		this.$path = createState(path);
		this.isTab = options.isTab;
		this.isTextMode = options.isTextMode;
	}

	get path(): string {
		return this.$path.get();
	}

	/** Reads the file and joins the workspace's open pages; unmounting writes the typing */
	mount(): () => void {
		this.isMounted = true;
		const { openPages } = this.workspace;
		const leave = openPages.add(this);
		const kept = openPages.takeTyping(this.path);
		if (kept != null) {
			this.unsaved = kept;
			this.diskText = kept.base;
			this.$problem.set(kept.problem);
			toasts.close(kept.toast);
		}
		const stopBusy = watchBusy(
			`the page ${this.path}`,
			() => this.pending != null || this.saving != null || this.isReading || this.changing > 0
		);
		// Opened again, or read ahead, the page shows the file as read then at once, and reads it again behind it
		const known = kept == null && !this.isTextMode ? openPages.lastRead(this.path) : null;
		const isKnown = known != null && this.workspace.tree.has(this.path);
		if (isKnown) {
			this.readBody = { body: known.file.body, parsed: known.body };
			this.diskText = known.text;
			this.lastWritten = known.text;
			this.show(known.file);
		}
		this.reload();
		if (isKnown) {
			this.lastRead = { read: known, told: this.changesTold };
		}
		return () => {
			this.isMounted = false;
			this.goOn?.hold?.release();
			this.goOn = null;
			stopBusy();
			const flushing = this.flush();
			leave(busyUntil(`closing the page ${this.path}`, flushing));
			// Kept for the next open while nothing was typed or told since the file was read
			void flushing.then(() => {
				const last = this.lastRead;
				if (
					last != null &&
					last.told === this.changesTold &&
					last.read.text === this.lastWritten &&
					this.unsaved == null &&
					!this.isTextMode &&
					this.workspace.tree.has(this.path)
				) {
					openPages.keepRead(this.path, last.read);
				}
			});
		};
	}

	/** The typing its file couldn't take, once the page closed and flushed, `null` for none */
	unsavedOnClose(): Omit<TKeptTyping, 'toast'> | null {
		const problem = this.$problem.get();
		return this.isMounted || problem == null || this.unsaved == null
			? null
			: { ...this.unsaved, problem };
	}

	/** The page's editor once it is ready, `null` once it is gone */
	setEditor(editor: TPageEditor | null): void {
		this.editor = editor;
		this.focusText();
	}

	/** Text mode's text once it is made, `null` once it is gone */
	setText(text: TPageText | null): void {
		this.text = text;
	}

	/** Follows a rename or move of the page's file, see `PageFiles.relocate` */
	follow(path: string): void {
		this.$path.set(path);
	}

	// MARK: - Saving

	/** The editor's text once typing pauses, which goes to disk at once */
	save(body: string): void {
		if (this.file != null) {
			this.saveFile({ ...this.file, body });
		}
	}

	/**
	 * The editor's text after a change Rust wrote in the page and the editor took as a step of its history, such as a
	 * synced block's unsync, which the file holds already. It isn't saved again: the next save starts from it, after
	 * a save on its way. Saved as typing, it would join the save of a ⌘Z pressed right after it, whose text is the one
	 * the page had before, and Rust would find nothing to write.
	 */
	written(body: string): void {
		const current = this.file;
		if (current == null) {
			return;
		}
		const next = { ...current, body };
		const text = pageText(next);
		this.file = next;
		window.clearTimeout(this.pending?.timer);
		this.pending = null;
		this.lastWritten = text;
		const written = (async () => {
			await this.saving;
			this.diskText = text;
		})();
		this.saving = written;
		void written.then(() => {
			if (this.saving === written) {
				this.saving = null;
			}
		});
	}

	/** Text mode's text as typed, which goes to disk once typing pauses */
	saveText(text: string): void {
		if (text === this.lastWritten) {
			return;
		}
		this.lastWritten = text;
		window.clearTimeout(this.pending?.timer);
		this.pending = { text, timer: window.setTimeout(() => void this.flush(), TYPING_SAVE_MS) };
	}

	/**
	 * Writes what is typed and not saved yet, and waits for a save on its way, so a read, a rename, a delete or a close
	 * that flushes comes after it
	 */
	async flush(): Promise<void> {
		await this.writeTyped();
	}

	/**
	 * `flush`, answering the text the editor had reported when its typing was taken, which the file holds once this
	 * returns; while the editor is behind, the text it holds, since it reports nothing then
	 */
	private async writeTyped(): Promise<string | null> {
		// The editor writes its text through the Markdown engine a moment after typing; wait for it. A flush as the
		// page closes runs while its editor unmounts.
		const editor = this.isEditorBehind ? null : this.editor;
		if (editor != null) {
			await editor.settle();
		}
		const typed = editor?.currentText() ?? null;
		const current = this.file;
		if (typed != null && current != null && typed !== current.body) {
			const next = { ...current, body: typed };
			const text = pageText(next);
			this.file = next;
			if (text !== this.lastWritten) {
				this.lastWritten = text;
				window.clearTimeout(this.pending?.timer);
				this.pending = { text, timer: 0 };
			}
		}
		await this.writePending();
		return editor != null ? typed : (this.editor?.currentText() ?? null);
	}

	/**
	 * The page's text on disk without its frontmatter, once every text the editor reported is written, for the editor
	 * to save against again after the engine refused a save; `null` when the file can't be read, such as once deleted.
	 * It writes only what the page holds: the editor's save waiting for it is the one recovering.
	 */
	async bodyOnDisk(): Promise<string | null> {
		await this.writePending();
		const path = await this.workspace.paths.pathAfterMoves(this.path);
		const text = await this.workspace.read(path).catch(() => null);
		return text != null ? (await commands.readPageFile(text)).body : null;
	}

	private async writePending(): Promise<void> {
		// Saves stay in order, each from the text the one before wrote
		await this.saving;
		const pending = this.pending;
		if (pending == null) {
			// Another flush took it, and its save may have started meanwhile
			await this.saving;
			return;
		}
		window.clearTimeout(pending.timer);
		this.pending = null;
		const isTextTyping = this.isEditorBehind;
		const saving = (async () => {
			// Only text mode's typing can change the frontmatter, which the panel's properties then follow as typed
			let isFrontmatterTyped = false;
			if (isTextTyping) {
				const typed = await commands.readPageFile(pending.text);
				isFrontmatterTyped =
					isDatabaseFile(this.path) || typed.frontmatter !== this.file?.frontmatter;
				this.show(typed);
			}
			await this.write(pending.text, isTextTyping, isFrontmatterTyped);
		})();
		this.saving = saving;
		await saving;
		if (this.saving === saving) {
			this.saving = null;
		}
	}

	private saveFile(next: TPageFile): void {
		this.file = next;
		const text = pageText(next);
		window.clearTimeout(this.pending?.timer);
		if (text === this.lastWritten) {
			this.pending = null;
			return;
		}
		this.lastWritten = text;
		this.pending = { text, timer: window.setTimeout(() => void this.flush(), 0) };
	}

	private async write(
		text: string,
		isTextTyping: boolean,
		isFrontmatterTyped: boolean
	): Promise<void> {
		const base = this.diskText;
		try {
			const wrote = await this.workspace.content.savePage(this, text, base, isFrontmatterTyped);
			this.diskText = text;
			this.forgetUnsaved();
			if (wrote === 'replaced') {
				tellReplaced(this.workspace, this.path);
			}
			// Merged with a write since, such as an agent's: the page shows the file as it is now. The watcher may never
			// report that write, since the file it finds is the merged one this save wrote.
			if (wrote === 'merged' || wrote === 'replaced' || (isTextTyping && wrote !== 'written')) {
				this.reload();
			}
		} catch (error) {
			this.keepUnsaved(text, base, error);
		}
	}

	/**
	 * Keeps typing a save couldn't write, whatever refused it: it stays on the page, which reads leave as typed, and a
	 * toast writes it again from the text it was made from, so it merges with whatever landed meanwhile. A page deleted
	 * meanwhile is written anew. Typing that saves later writes it too, and either closes the toast.
	 */
	private keepUnsaved(text: string, base: string | null, error: unknown): void {
		const isDeleted = isErrorKind(error, 'deletedSinceRead');
		this.unsaved = { text, base: isDeleted ? null : base };
		// The next change saves the whole text again
		this.lastWritten = null;
		// Such as YAML that doesn't read, as it doesn't while it is typed: told where it is typed, until it does
		if (isDatabaseFile(this.path) && isErrorKind(error, 'invalid')) {
			this.$problem.set(errorMessage(error));
			return;
		}
		const title = this.workspace.tree.pageTitle(ownerPath(this.path));
		if (isDeleted) {
			// Such as by an agent or a pull
			this.tellUnsaved(
				`${title} was deleted while you typed`,
				'Your typing is kept here until you write the page again.'
			);
		} else {
			// Such as a full disk, a file that can't be written, or a workspace a newer Kioku made read-only
			this.tellUnsaved(
				`Couldn't save your typing in “${title}”`,
				`${errorMessage(error)} Your typing is kept here until you write it again.`
			);
		}
	}

	/** Tells that a block of the page was saved as plain text, which the Markdown engine couldn't write as it is */
	tellSavedPlain(): void {
		toasts.add({
			title: `Part of “${this.workspace.tree.pageTitle(this.path)}” was saved as plain text`,
			description:
				'Kioku couldn’t write your last change as it is here. Its words are saved, and undoing it saves the page as it was.',
			type: 'error'
		});
	}

	/**
	 * Tells of edits the Markdown engine refused to write again after the editor recovered: they wait in the editor,
	 * which the next change or flush tries again, as Write it again does
	 */
	keepRefused(error: unknown): void {
		this.tellUnsaved(
			`Couldn't save your typing in “${this.workspace.tree.pageTitle(this.path)}”`,
			`${errorMessage(error)} Your typing is kept here until you write it again.`,
			() => void this.flush()
		);
	}

	/**
	 * Tells that typing couldn't be written, with Write it again, which `retry` does. The toast, as any error's, stays
	 * until it is closed, or the typing is written, and a later one replaces it, such as when writing it again fails too.
	 */
	private tellUnsaved(
		title: string,
		description: string,
		retry: () => void = () => void this.writeUnsaved()
	): void {
		if (this.unsavedToast != null) {
			toasts.close(this.unsavedToast);
		}
		const id = toasts.add({
			title,
			description,
			type: 'error',
			actionProps: {
				children: 'Write it again',
				onClick: () => {
					toasts.close(id);
					this.unsavedToast = null;
					retry();
				}
			}
		});
		this.unsavedToast = id;
	}

	private async writeUnsaved(): Promise<void> {
		const unsaved = this.unsaved;
		if (unsaved == null) {
			return;
		}
		const path = this.path;
		try {
			const wrote = await this.workspace.content.savePage(this, unsaved.text, unsaved.base, true);
			this.diskText = unsaved.text;
			this.forgetUnsaved();
			if (wrote === 'replaced') {
				tellReplaced(this.workspace, path);
			}
			// A page written anew shows again wherever its tab went
			if (unsaved.base == null || !this.isMounted) {
				this.workspace.tabs.open(ownerPath(path));
			}
			this.reload();
		} catch (error) {
			this.keepUnsaved(unsaved.text, unsaved.base, error);
		}
	}

	private forgetUnsaved(): void {
		this.unsaved = null;
		this.$problem.set(null);
		if (this.unsavedToast != null) {
			toasts.close(this.unsavedToast);
			this.unsavedToast = null;
		}
	}

	// MARK: - Reading

	/**
	 * Reads the file again for the editor, or text mode's text, which take the new text in place: when another
	 * write changed it, a refused write, and switching text mode. A change from outside the app, `isOutside`, shows for
	 * a moment where the editor takes it, as a rename of the person's own that rewrites a link here doesn't.
	 */
	reload(isOutside = false): void {
		this.changesTold += 1;
		this.isOutsideChanged ||= isOutside;
		if (this.isReading) {
			this.isReadQueued = true;
			return;
		}
		this.isReading = true;
		void (async () => {
			do {
				this.isReadQueued = false;
				const isOutsideRead = this.isOutsideChanged;
				this.isOutsideChanged = false;
				await this.read(isOutsideRead).catch((error: unknown) => console.error(error));
			} while (this.isReadQueued && this.isMounted);
			this.isReading = false;
		})();
	}

	/** The file changed while the page closes, so its last read isn't kept for its next open, see `OpenPages.reload` */
	forgetRead(): void {
		this.changesTold += 1;
	}

	/**
	 * Resolves once the read of the file on its way to Rust is answered. A new title waits for it, since a read asked
	 * for before the rename started would otherwise reach Rust after the file moved, such as a new page's first read
	 * when its title is typed at once. It waits for no save or later read, so a rename never waits on itself.
	 */
	async whenRead(): Promise<void> {
		await this.reading;
	}

	private async read(isOutside: boolean): Promise<void> {
		for (let tries = 0; tries < MAX_TRIES && this.isMounted; tries++) {
			let text: string | null;
			let read: PageRead | null;
			// The editor's text the file read holds: one it reports later, such as during the read, makes the read stale
			let written: string | null;
			do {
				// A changed property shows before the file has it, so the file is read once it does
				await this.changed;
				written = await this.writeTyped();
				// A read as the page is renamed waits for the rename
				const path = await this.workspace.paths.pathAfterMoves(this.path);
				// The file, split and its body parsed in one call, as the page shows it and its editor reads it
				const told = this.changesTold;
				const reading = this.workspace.readPage(path).catch(() => null);
				this.reading = reading;
				read = await reading;
				text = read?.text ?? null;
				this.lastRead = read != null ? { read, told } : null;
			} while ((this.pending != null || this.changing > 0) && this.isMounted);
			if (!this.isMounted) {
				return;
			}
			// Typing a save couldn't write shows as typed, and its base stays until it lands, see `keepUnsaved`
			const unsaved = this.unsaved;
			if (unsaved != null) {
				text = unsaved.text;
			}
			const disk = unsaved == null ? text : this.diskText;
			// Deleted, such as by an agent or a pull: the editor keeps its text until the tab closes
			if (text == null && this.file != null) {
				return;
			}
			const parsed =
				text == null
					? null
					: read != null && text === read.text
						? read.file
						: await commands.readPageFile(text);
			if (this.changing > 0) {
				continue;
			}
			this.readBody =
				read != null && parsed === read.file ? { body: read.file.body, parsed: read.body } : null;
			if (this.isTextMode && text != null && parsed != null) {
				// Every text the mode had is written, so its text is what this page last wrote
				this.isEditorBehind = true;
				this.diskText = disk;
				this.lastWritten = text;
				this.show(parsed);
				const shown = this.text;
				if (shown != null) {
					shown.receive(text);
				} else {
					this.$text.set(text);
				}
				return;
			}
			// Unchanged since this page wrote it, and the editor has it: nothing to take
			if (!this.isEditorBehind && text != null && this.file != null && text === this.lastWritten) {
				this.diskText = disk;
				return;
			}
			const receive = this.editor?.receive;
			if (receive == null || parsed == null || this.file == null) {
				this.diskText = disk;
				this.lastWritten = text;
				this.isEditorBehind = false;
				this.show(parsed);
				this.$text.set(null);
				return;
			}
			const received = await receive(parsed.body, written, isOutside);
			if (!this.isMounted || received === 'stale' || this.changing > 0) {
				continue;
			}
			if (received !== 'conflict') {
				this.diskText = disk;
			}
			this.lastWritten = text;
			this.isEditorBehind = false;
			// The header and properties follow the file; the editor keeps its own state
			this.show(parsed);
			this.$text.set(null);
			return;
		}
	}

	/**
	 * `body`'s tree as Rust parsed it with the last read of the file, JSON as `parse_page` answers it, for the editor
	 * made from that body; `null` for another body
	 */
	parsedBody(body: string): string | null {
		return this.readBody?.body === body ? this.readBody.parsed : null;
	}

	private show(file: TPageFile | null): void {
		this.file = file;
		this.$file.set(file);
	}

	// MARK: - Text mode

	/**
	 * Shows the page's file as Markdown text, or the page's editor again, through a read, one at a time with the
	 * others: entering writes the editor's typing and shows the file, leaving writes the text's typing and hands the
	 * file to the editor. Answers whether the mode changed.
	 */
	setTextMode(isOn: boolean): boolean {
		if (this.isTextMode === isOn) {
			return false;
		}
		this.isTextMode = isOn;
		this.reload();
		return true;
	}

	// MARK: - Properties and settings

	/**
	 * Changes properties through Rust, which rewrites only their lines in the file as it is, after the page's typing.
	 * The page shows the new values as soon as Rust answers how it writes them (`with_properties`), and then takes the
	 * text Rust wrote, without reloading its editor. In text mode the text reads the file again once Rust wrote it,
	 * and typing meanwhile merges with the change. `shown` is what else of the page shows with the new values, before
	 * Rust reads the new text. Changes show in the order they were made, each from what the one before shows.
	 */
	setProperties(changes: PropertyChanges, shown: Partial<Pick<TPageFile, 'icon'>> = {}): void {
		this.changing += 1;
		let written: Promise<void> = Promise.resolve();
		this.shownChange = this.shownChange.then(async () => {
			const before = await this.showProperties(changes, shown);
			if (before == null) {
				return;
			}
			// Not waited for: the next change shows from these values before Rust answers this one
			written = this.isEditorBehind
				? this.setPropertiesInText(changes)
				: this.setPropertiesInPlace(changes, before);
		});
		const answered = this.shownChange.then(() => written).finally(() => (this.changing -= 1));
		this.changed = Promise.all([this.changed, answered]).then(() => undefined);
	}

	/**
	 * Shows `changes` on the page and answers the page before them, `null` for one whose properties can't be set. The
	 * page can change meanwhile, as when the change before this one is answered; this one is then shown on what it is
	 * now, since the next change is checked against what the page shows, and refused where that lacks this one.
	 */
	private async showProperties(
		changes: PropertyChanges,
		shown: Partial<Pick<TPageFile, 'icon'>>
	): Promise<TPageFile | null> {
		for (;;) {
			const before = this.file;
			if (before == null || before.isUnreadable) {
				return null;
			}
			const preview = await this.previewProperties(before, changes);
			if (this.file === before) {
				if (preview != null) {
					this.show({ ...before, ...preview, ...shown });
				}
				return before;
			}
		}
	}

	// The properties and frontmatter `changes` give `file`, as Rust writes them; `null` for a frontmatter it refuses,
	// which the write then tells
	private async previewProperties(
		file: TPageFile,
		changes: PropertyChanges
	): Promise<Pick<TPageFile, 'properties' | 'links' | 'frontmatter'> | null> {
		try {
			const written = await commands.readPageFile(
				await commands.withProperties(file.frontmatter ?? '', changes)
			);
			return {
				properties: written.properties,
				links: written.links,
				frontmatter: written.frontmatter
			};
		} catch {
			return null;
		}
	}

	/** Sets the page's `icon:`, shown at once as it was picked: an emoji, or a file just added */
	setIcon(icon: Icon | null): void {
		this.setProperties(propertyChange('icon', icon?.value ?? null), { icon });
	}

	setFullWidth(isFull: boolean): void {
		this.setProperties(propertyChange(FULL_WIDTH_KEY, isFull ? true : null));
	}

	setLocked(isLocked: boolean): void {
		this.setProperties(propertyChange(LOCKED_KEY, isLocked ? true : null));
	}

	private async setPropertiesInPlace(changes: PropertyChanges, before: TPageFile): Promise<void> {
		const change = ++this.propertyChanges;
		try {
			const text = await this.workspace.content.setProperties(
				this.path,
				changes,
				before.properties,
				this
			);
			const written = await commands.readPageFile(text);
			// A later change shows its values already and its answer the file: showing this one would take the page
			// back to older values, which the next change would then be checked against and refused
			if (change !== this.propertyChanges) {
				return;
			}
			// Typing since the write stays, below the new frontmatter
			const next = { ...written, body: (this.file ?? written).body };
			this.diskText = text;
			this.lastWritten = pageText(next);
			if (this.pending != null) {
				this.pending.text = pageText(next);
			}
			this.show(next);
		} catch (error) {
			// Such as a value an agent changed meanwhile: the page shows what is on disk again
			tellError("Couldn't change the property", error);
			this.lastWritten = null;
			this.reload();
		}
	}

	private async setPropertiesInText(changes: PropertyChanges): Promise<void> {
		try {
			await this.flush();
			const before = await commands.readPageFile(this.lastWritten ?? '');
			if (before.isUnreadable) {
				return;
			}
			await this.workspace.content.setProperties(this.path, changes, before.properties, this);
		} catch (error) {
			tellError("Couldn't change the property", error);
		}
		this.reload();
	}

	/**
	 * Gives the page with no text yet a template of `database`'s text, and its presets where it has no value, as
	 * Notion does when one is picked on an empty row page
	 */
	startFromTemplate(database: string, template: string): void {
		void tryOrTell("Couldn't start from the template", async () => {
			const current = this.file;
			if (current == null) {
				return;
			}
			const started = await commands.startFromTemplate(this.workspace.root, {
				database,
				template,
				path: this.path,
				text: pageText(current),
				at: isoDay(new Date())
			});
			const next = await commands.readPageFile(started.text);
			this.show(next);
			this.saveFile(next);
			// The editor takes the template's text in place
			await this.editor?.receive(next.body);
			// The rows its template presets from the other side list the page, written in those rows
			for (const link of started.links) {
				await this.workspace.content.linkRow(database, this.path, link.property, link.target, true);
			}
		});
	}

	openFind(): void {
		this.$isFindOpen.set(true);
	}

	closeFind(): void {
		this.$isFindOpen.set(false);
	}

	// MARK: - Title and keys held

	/**
	 * The keys typed for the title of a page just made since it was asked for, as Notion takes them, once: the title's
	 * line, and whether an Enter followed, after which the keys go on in the text, see `goOnInText`. `null` for a page
	 * opened any other way, and when the title can't be typed in, such as in text mode, which drops the keys.
	 */
	takeTitleKeys(canType: boolean): { title: string; isGoingOn: boolean } | null {
		const hold = this.workspace.newPageHold.take(this.path);
		if (hold == null || !canType) {
			hold?.release();
			return null;
		}
		const line = hold.takeLine();
		if (line == null) {
			return { title: hold.release(), isGoingOn: false };
		}
		// The same hold goes on to the text, until its editor is there
		this.goOn = { rest: '', hold };
		return { title: line, isGoingOn: true };
	}

	/**
	 * Goes on in the text's first block after an Enter in the title, with `rest`, the title after the caret, after the
	 * caret. The editor can show a moment after the title; keys typed until then are held and typed there once it does.
	 */
	goOnInText(rest: string): void {
		const hold = this.goOn?.hold ?? (this.editor == null ? new KeyHold() : null);
		this.goOn = { rest, hold };
		if (this.editor == null) {
			// The title gives up the caret at once, and its blur renames the page meanwhile
			blurActive();
		}
		this.focusText();
	}

	private focusText(): void {
		const { editor, goOn } = this;
		if (editor == null || goOn == null) {
			return;
		}
		this.goOn = null;
		// Held too long, so the keys were dropped and the caret stays where the person put it since
		if (goOn.hold != null && !goOn.hold.isActive) {
			return;
		}
		const typed = goOn.hold?.release() ?? '';
		editor.focus('start', goOn.rest, true);
		if (typed !== '') {
			editor.focus(null, typed);
		}
	}
}

// Reads again while the editor reported text in between, a few times at most
const MAX_TRIES = 10;

/**
 * Tells the person their typing took the place of lines an agent or another app changed at the same time, so that
 * edit isn't lost without a word. See `commands::save_page`.
 */
function tellReplaced(workspace: WorkspaceCx, path: string): void {
	const change = workspace.versions.$changes.get().find((c) => c.path === path);
	const credits = change?.agents ?? [];
	const agents = [...new Set(credits.filter((edit) => !edit.outside).map((edit) => edit.agent))];
	const names = [...agents, ...(credits.some((edit) => edit.outside) ? ['another app'] : [])];
	const named = names.join(' and ');
	const who =
		names.length > 0 ? `${named.charAt(0).toUpperCase()}${named.slice(1)}` : 'Another edit';
	toasts.add({
		title: `Your typing replaced part of ${names.length > 0 ? `${named}'s edit` : 'another edit'}`,
		description: `${who} changed the same lines of ${workspace.tree.pageTitle(ownerPath(path))} while you typed. Your text is there now.`,
		type: 'warning'
	});
}
