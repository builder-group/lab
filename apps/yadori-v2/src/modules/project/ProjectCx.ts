import { createComputed, createState } from 'feature-state';
import { Err, Ok, type TResult } from 'tuple-result';
import { analyzeProject, emptyProject, parseProject, serializeProject, type TCore } from '@/environment/core';
import type { THost, THostError } from '@/environment/host/types';
import { applyCommands, type TCommandCall, type TCommandError } from './commands';
import { applyEdit, beginGesture, cancelGesture, commitGesture, createHistory, redo, undo } from './history';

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
export class ProjectCx {
	private readonly $history = createState(createHistory(emptyProject()));

	readonly $document = createComputed(this.$history, (history) => history.present);
	readonly $canUndo = createComputed(this.$history, (history) => history.past.length > 0);
	readonly $canRedo = createComputed(this.$history, (history) => history.future.length > 0);

	/** Null before the first run, and after the core rejects the document, which `$analysisIssues` explains */
	readonly $analysis = createState<TCore.Analysis | null>(null);
	readonly $analysisIssues = createState<TCore.ValidationIssue[]>([]);

	/** The valid packs: everything available to add */
	readonly $catalog = createState<TCore.Pack[]>([]);
	/** Every pack folder tried, with why any was rejected */
	readonly $packLoads = createState<TCore.PackLoad[]>([]);

	readonly $filePath = createState<string | null>(null);
	/** What the project is called: its file's name, or Untitled before it has one */
	readonly $documentName = createComputed(this.$filePath, (path) => documentNameOf(path));
	/** The document the file on disk holds. Comparing against it makes undoing back to the saved state clean. */
	private readonly $saved = createState<TCore.Project | null>(this.$history.value.present);
	readonly $isDirty = createComputed([this.$history, this.$saved], ([history, saved]) => history.present !== saved);

	constructor(private readonly host: THost) {
		this.analyze();
	}

	mount(): () => void {
		let isMounted = true;
		void this.host.loadPacks().then(([isLoadOk, , loads]) => {
			if (isMounted && isLoadOk) {
				this.setPackLoads(loads);
			}
		});
		const stopMenu = this.host.onMenuCommand((id) => {
			switch (id) {
				case 'project.new':
					this.newProject();
					break;
				case 'project.open':
					void this.open();
					break;
				case 'project.save':
					void this.save();
					break;
				case 'project.save-as':
					void this.saveAs();
					break;
				case 'edit.undo':
					this.undo();
					break;
				case 'edit.redo':
					this.redo();
					break;
			}
		});
		return () => {
			isMounted = false;
			stopMenu();
		};
	}

	// MARK: - Commands

	/** Runs a named command. Outside a gesture it is one Undo step. */
	run(name: string, input: unknown): TResult<TCore.Project, TCommandError> {
		return this.runAll([{ name, input }]);
	}

	/** Runs commands as one edit and one Undo step, such as placing a part from the catalog or applying a fix */
	runAll(commands: TCommandCall[]): TResult<TCore.Project, TCommandError> {
		const history = this.$history.value;
		const result = applyCommands(history.present, commands);
		const [isEditOk, , next] = result;
		if (!isEditOk) {
			return result;
		}
		this.$history.set(applyEdit(history, next));
		if (history.gestureBase == null) {
			this.analyze();
		}
		return result;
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

	save(): Promise<TResult<boolean, THostError>> {
		return this.saveTo(this.$filePath.value);
	}

	saveAs(): Promise<TResult<boolean, THostError>> {
		return this.saveTo(null);
	}

	/** Saves to `path`, or asks where when it is null. False when the person cancels. */
	async saveTo(path: string | null): Promise<TResult<boolean, THostError>> {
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
		this.analyze();
	}

	private analyze(): void {
		const [isAnalysisOk, analysisErr, analysis] = analyzeProject(this.$history.value.present, this.$catalog.value);
		this.$analysis.set(isAnalysisOk ? analysis : null);
		this.$analysisIssues.set(isAnalysisOk ? [] : analysisErr);
	}
}
