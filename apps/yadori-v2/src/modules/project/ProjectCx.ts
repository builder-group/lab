import { createComputed, createState } from 'feature-state';
import { Err, Ok, type TResult } from 'tuple-result';
import { analyzeProject, emptyProject, parseProject, recordDismissals, serializeProject, type TCore } from '@/environment/core';
import type { THost, THostError } from '@/environment/host/types';
import { applyCommands, type TCommandCall, type TCommandError } from './commands';
import { editLabel } from './edit-labels';
import { applyEdit, beginGesture, cancelGesture, commitGesture, createHistory, redo, undo } from './history';
import { RecoveryCx } from './RecoveryCx';

/** Undo and Redo inside a field are the field's own, not the project's. True when there was a field to give it to. */
function runInField(command: 'undo' | 'redo'): boolean {
	if (typeof document === 'undefined') {
		return false;
	}
	const active = document.activeElement;
	if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
		document.execCommand(command);
		return true;
	}
	return false;
}

/** `/some/where/van.yadori` is `van` */
export function documentNameOf(path: string | null): string {
	const file = path?.split(/[\\/]/).pop() ?? '';
	const name = file.replace(/\.yadori$/i, '');
	return name !== '' ? name : 'Untitled';
}

/**
 * Owns the document. Selection, tool and camera state live elsewhere, so they never enter Undo. Analysis runs after each
 * finished edit, and not during a gesture such as a drag.
 */
/**
 * Trying switches in Simulate leaves the design as it was, so it doesn't make a project Edited. What's switched on still saves
 * with the next save, and undo still steps through it. Every edit makes new objects for what it changes, so comparing the
 * document's fields is enough.
 */
function isSameBesidesScenario(a: TCore.Project, b: TCore.Project | null): boolean {
	if (a === b) {
		return true;
	}
	if (b == null) {
		return false;
	}
	const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof TCore.Project>;
	return [...keys].every((key) => key === 'scenario' || a[key] === b[key]);
}

function hasNothingInIt(project: TCore.Project): boolean {
	const { parts, placements, frames, groups, runs, joints, notes, dismissed, conditions = {} } = project;
	return project.canvases.length <= 1 && [parts, placements, frames, groups, runs, joints, notes, dismissed, conditions].every((things) => !Object.keys(things).length);
}

export class ProjectCx {
	private readonly $history = createState(createHistory(emptyProject()));

	readonly $document = createComputed(this.$history, (history) => history.present);
	readonly $canUndo = createComputed(this.$history, (history) => history.past.length > 0);
	readonly $canRedo = createComputed(this.$history, (history) => history.future.length > 0);
	/** Nothing in it and nothing to undo or redo, so something else can take its place with nothing lost */
	readonly $isBlank = createComputed(this.$history, (history) => !history.past.length && !history.future.length && hasNothingInIt(history.present));
	/** What each document came from, for naming Undo and Redo. A snapshot is the edit's own identity. */
	private readonly editLabels = new WeakMap<TCore.Project, string>();
	readonly $undoLabel = createComputed(this.$history, (history) => this.editLabels.get(history.present) ?? null);
	readonly $redoLabel = createComputed(this.$history, (history) => (history.future[0] != null ? (this.editLabels.get(history.future[0]) ?? null) : null));

	/** Null before the first run, and after the core rejects the document, which `$analysisIssues` explains */
	readonly $analysis = createState<TCore.Analysis | null>(null);
	readonly $analysisIssues = createState<TCore.ValidationIssue[]>([]);

	/** The valid packs: everything available to add */
	readonly $catalog = createState<TCore.Pack[]>([]);
	/** Every pack folder tried, with why any was rejected */
	readonly $packLoads = createState<TCore.PackLoad[]>([]);

	/** Counts each time another project comes into the window, new or opened */
	readonly $openings = createState(0);

	readonly $filePath = createState<string | null>(null);
	/** What the project is called: its file's name, or Untitled before it has one */
	readonly $documentName = createComputed(this.$filePath, (path) => documentNameOf(path));
	/** The document the file on disk holds. Comparing against it makes undoing back to the saved state clean. */
	private readonly $saved = createState<TCore.Project | null>(this.$history.value.present);
	readonly $isDirty = createComputed([this.$history, this.$saved], ([history, saved]) => !isSameBesidesScenario(history.present, saved));

	private firstPackLoad: ReturnType<THost['loadPacks']> | null = null;
	/** Saves run one after another, in the order they were asked for */
	private saving: Promise<unknown> = Promise.resolve();

	/** Null where the host can't keep copies */
	readonly recovery: RecoveryCx | null;

	constructor(private readonly host: THost) {
		this.recovery = host.recovery != null ? new RecoveryCx(this, host.recovery) : null;
		this.analyze();
	}

	mount(): () => void {
		let isMounted = true;
		// Mounted again straight away, as React does in development, it's still the one read
		this.firstPackLoad ??= this.host.loadPacks();
		void this.firstPackLoad.then(([isLoadOk, , loads]) => {
			if (isMounted && isLoadOk) {
				this.setPackLoads(loads);
			}
		});
		const stopMenu = this.host.onMenuCommand((id) => {
			switch (id) {
				case 'project.new':
					void this.whenSafe(() => {
						this.newProject();
					});
					break;
				case 'project.open':
					void this.whenSafe(async () => {
						this.reportFileError('The project couldn’t be opened', await this.open());
					});
					break;
				case 'project.save':
					void this.save().then((result) => {
						this.reportFileError('The project couldn’t be saved', result);
					});
					break;
				case 'project.save-as':
					void this.saveAs().then((result) => {
						this.reportFileError('The project couldn’t be saved', result);
					});
					break;
				case 'project.revert':
					void this.revert();
					break;
				case 'edit.undo':
					if (!runInField('undo')) {
						this.undo();
					}
					break;
				case 'edit.redo':
					if (!runInField('redo')) {
						this.redo();
					}
					break;
			}
		});
		const stopWindow = this.mountWindow();
		const stopRecovery = this.recovery?.mount();
		return () => {
			isMounted = false;
			stopMenu();
			stopWindow();
			stopRecovery?.();
		};
	}

	/** The real window follows the document: its title, what the menu can do, files from Finder, and asking before a close */
	private mountWindow(): () => void {
		const bridge = this.host.window;
		const publish = (): void => {
			const name = this.$documentName.value;
			const isEdited = this.$isDirty.value;
			if (bridge != null) {
				bridge.setDocument(name, this.$filePath.value, isEdited);
			} else if (typeof document !== 'undefined') {
				document.title = isEdited ? `${name} — Edited` : name;
			}
		};
		publish();
		const stops = [this.$documentName.listen(publish), this.$isDirty.listen(publish)];
		if (bridge != null) {
			stops.push(
				bridge.onOpenFile((path) => {
					void this.openFile(path);
				}),
				bridge.onCloseRequest(() => {
					void this.closeWindow();
				})
			);
			void bridge.ready().then((paths) => {
				const last = paths.at(-1);
				if (last != null) {
					void this.openFile(last);
				}
			});
		}
		return () => {
			for (const stop of stops) {
				stop();
			}
		};
	}

	// MARK: - Commands

	/** Runs a named command. Outside a gesture it is one Undo step. */
	run(name: string, input: unknown): TResult<TCore.Project, TCommandError> {
		return this.runAll([{ name, input }]);
	}

	/** Runs commands as one edit and one Undo step, such as placing a part from the catalog or applying a fix */
	runAll(commands: TCommandCall[], by: TCore.Actor = 'person'): TResult<TCore.Project, TCommandError> {
		const history = this.$history.value;
		const result = applyCommands(history.present, commands, by);
		const [isEditOk, , edited] = result;
		if (!isEditOk) {
			return result;
		}
		const next = this.withDismissalsRecorded(history.present, edited);
		const label = editLabel(commands);
		if (label != null) {
			this.editLabels.set(next, label);
		}
		this.$history.set(applyEdit(history, next));
		if (history.gestureBase == null) {
			this.analyze();
		}
		return Ok(next);
	}

	/** A check dismissed by this edit keeps what it read just now, so it can reopen when that has materially changed */
	private withDismissalsRecorded(before: TCore.Project, after: TCore.Project): TCore.Project {
		const keys = Object.entries(after.dismissed)
			.filter(([key, dismissal]) => dismissal.against == null && dismissal !== before.dismissed[key])
			.map(([key]) => key);
		if (keys.length === 0) {
			return after;
		}
		const [isRecordedOk, , recorded] = recordDismissals(after, this.$catalog.value, keys);
		return isRecordedOk ? { ...after, dismissed: recorded.dismissed } : after;
	}

	// MARK: - Gestures

	/** Commands until the commit coalesce into one Undo step, and analysis waits for the commit */
	beginGesture(): void {
		this.$history.set(beginGesture(this.$history.value));
	}

	commitGesture(): void {
		this.$history.set(commitGesture(this.$history.value));
		this.analyze();
	}

	cancelGesture(): void {
		this.$history.set(cancelGesture(this.$history.value));
	}

	/** A person is mid-drag, so an agent's edit should wait rather than join their Undo step */
	get isInGesture(): boolean {
		return this.$history.value.gestureBase != null;
	}

	// MARK: - Undo

	/** What Undo would bring back */
	get undoTarget(): TCore.Project | null {
		return this.$history.value.past.at(-1) ?? null;
	}

	/** What Redo would bring back */
	get redoTarget(): TCore.Project | null {
		return this.$history.value.future[0] ?? null;
	}

	undo(): void {
		this.$history.set(undo(this.$history.value));
		this.analyze();
	}

	redo(): void {
		this.$history.set(redo(this.$history.value));
		this.analyze();
	}

	// MARK: - Files

	newProject(): void {
		this.setDocument(emptyProject(), null);
	}

	/** Opens through the host. False when the person cancels, and a named error when the file isn't a valid project. */
	async open(): Promise<TResult<boolean, THostError>> {
		const [isOpenOk, openErr, file] = await this.host.openProject();
		if (!isOpenOk) {
			return Err(openErr);
		}
		if (file == null) {
			return Ok(false);
		}
		return this.load(file.text, file.path);
	}

	/** A file by its path, from Finder or Open Recent. Unsaved work is asked about first. */
	async openFile(path: string): Promise<void> {
		const bridge = this.host.window;
		if (bridge == null) {
			return;
		}
		await this.whenSafe(async () => {
			const [isReadOk, readErr, file] = await bridge.readProject(path);
			this.reportFileError('The project couldn’t be opened', isReadOk ? this.load(file.text, file.path) : Err(readErr));
		});
	}

	/** Back to what's on disk, after asking, since it can't be undone */
	async revert(): Promise<void> {
		const bridge = this.host.window;
		const path = this.$filePath.value;
		if (bridge == null || path == null || !this.$isDirty.value) {
			return;
		}
		const answer = await bridge.askUnsaved(this.$documentName.value);
		if (answer === 'save') {
			this.reportFileError('The project couldn’t be saved', await this.save());
		} else if (answer === 'discard') {
			const [isReadOk, readErr, file] = await bridge.readProject(path);
			this.reportFileError('The project couldn’t be read', isReadOk ? this.load(file.text, file.path) : Err(readErr));
		}
	}

	/** Runs what would lose unsaved work once the person has said what to do with it. Saving and being cancelled stop it. */
	async whenSafe(then: () => void | Promise<void>): Promise<boolean> {
		const bridge = this.host.window;
		if (bridge != null && this.$isDirty.value) {
			const answer = await bridge.askUnsaved(this.$documentName.value);
			if (answer === 'cancel') {
				return false;
			}
			if (answer === 'save') {
				const result = await this.save();
				this.reportFileError('The project couldn’t be saved', result);
				const [isSaveOk, , didSave] = result;
				if (!isSaveOk || !didSave) {
					return false;
				}
			}
			if (answer === 'discard') {
				await this.recovery?.clear();
			}
		}
		await then();
		return true;
	}

	/** The window's close button, Close Window or Quit, with unsaved work */
	async closeWindow(): Promise<void> {
		await this.whenSafe(() => {
			this.host.window?.close();
		});
	}

	private reportFileError(title: string, result: TResult<boolean, THostError>): void {
		const [isOk, error] = result;
		if (!isOk) {
			void this.host.window?.showError(title, error.message);
		}
	}

	/** Loads a project's text into the app */
	load(text: string, path: string | null): TResult<boolean, THostError> {
		const [isProjectOk, projectErr, project] = parseProject(text);
		if (!isProjectOk) {
			const message = projectErr.map((issue) => `${issue.path}: ${issue.message} (${issue.code})`).join('\n');
			return Err({ code: 'invalid-project', message });
		}
		this.setDocument(project, path);
		return Ok(true);
	}

	/** A recovered copy: the project comes back with its work unsaved, so saving it to its file stays the person's to do */
	loadUnsaved(text: string, path: string | null): TResult<boolean, THostError> {
		const [isLoadOk, loadErr] = this.load(text, path);
		if (!isLoadOk) {
			return Err(loadErr);
		}
		this.$saved.set(null);
		return Ok(true);
	}

	/** An example only ever takes the place of a blank project, whatever asks for it. False when there's work it would replace. */
	startFromExample(text: string): TResult<boolean, THostError> {
		return this.$isBlank.value ? this.load(text, null) : Ok(false);
	}

	save(): Promise<TResult<boolean, THostError>> {
		return this.saveTo(this.$filePath.value);
	}

	saveAs(): Promise<TResult<boolean, THostError>> {
		return this.saveTo(null);
	}

	/** Saves to `path`, or asks where when it is null. False when the person cancels. */
	saveTo(path: string | null): Promise<TResult<boolean, THostError>> {
		const saved = this.saving.then(() => this.saveNow(path));
		this.saving = saved;
		return saved;
	}

	private async saveNow(path: string | null): Promise<TResult<boolean, THostError>> {
		const project = this.$history.value.present;
		const [isTextOk, textErr, text] = serializeProject(project);
		if (!isTextOk) {
			return Err({ code: 'invalid-project', message: JSON.stringify(textErr) });
		}
		const [isSaveOk, saveErr, savedPath] = await this.host.saveProject(path, text);
		if (!isSaveOk) {
			return Err(saveErr);
		}
		if (savedPath == null) {
			return Ok(false);
		}
		this.$filePath.set(savedPath);
		this.$saved.set(project);
		this.host.window?.noteRecent(savedPath);
		return Ok(true);
	}

	// MARK: - Packs

	/** Reads the packs again, such as after an agent added a part */
	async reloadPacks(): Promise<TResult<boolean, THostError>> {
		const [isLoadOk, loadErr, loads] = await this.host.loadPacks();
		if (!isLoadOk) {
			return Err(loadErr);
		}
		this.setPackLoads(loads);
		return Ok(true);
	}

	/** Takes what the host loaded and runs analysis again, as the rules may have changed */
	setPackLoads(loads: TCore.PackLoad[]): void {
		this.$packLoads.set(loads);
		this.$catalog.set(loads.flatMap((load) => (load.pack != null ? [load.pack] : [])));
		this.analyze();
	}

	// MARK: - Internals

	private setDocument(project: TCore.Project, path: string | null): void {
		this.$history.set(createHistory(project));
		this.$saved.set(project);
		this.$filePath.set(path);
		if (path != null) {
			this.host.window?.noteRecent(path);
		}
		this.analyze();
		this.$openings.set(this.$openings.value + 1);
	}

	private analyze(): void {
		const [isAnalysisOk, analysisErr, analysis] = analyzeProject(this.$history.value.present, this.$catalog.value);
		this.$analysis.set(isAnalysisOk ? analysis : null);
		this.$analysisIssues.set(isAnalysisOk ? [] : analysisErr);
	}
}
