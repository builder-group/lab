import type { TResult } from 'tuple-result';
import type { TCore } from '@/environment/core';

/** What the app needs from where it runs: files and packs. Everything else is the same in the desktop app and a browser. */
export interface THost {
	readonly kind: 'tauri' | 'browser';
	/** Null when the person cancels */
	openProject(): Promise<TResult<TProjectFile | null, THostError>>;
	/** Saves to `path`, or asks where when it is null. Gives the path it saved to, or null when the person cancels. */
	saveProject(path: string | null, text: string): Promise<TResult<string | null, THostError>>;
	/** Each pack folder found, valid or not, bundled packs first */
	loadPacks(): Promise<TResult<TCore.PackLoad[], THostError>>;
	/** Native menu items. Returns how to stop listening. */
	onMenuCommand(listener: (id: TMenuCommandId) => void): () => void;
	/** The app's end of `yadori mcp`. Only the desktop app has one: a browser has no socket. */
	readonly agent?: TAgentBridge;
	/** Only the desktop app has a real window */
	readonly window?: TWindowBridge;
	/** Opens a web link in the person's browser. Call `openLink`, which checks it first. */
	openWebLink?(url: string): void;
	/** Copies of unsaved work, for when the app goes before it can ask */
	readonly recovery?: TRecoveryBridge;
}

/** Copies of unsaved work, kept apart from the person's files. Each running app keeps its own. */
export interface TRecoveryBridge {
	write(name: string, path: string | null, text: string): Promise<void>;
	/** This app's copy is no longer needed */
	clear(): Promise<void>;
	/** Copies left by an app that's gone, newest first */
	offers(): Promise<TRecoveryOffer[]>;
	read(id: string): Promise<string | null>;
	discard(id: string): Promise<void>;
}

export interface TRecoveryOffer {
	id: string;
	name: string;
	path: string | null;
	/** Milliseconds since 1970 */
	savedAt: number;
}

export type TUnsavedAnswer = 'save' | 'discard' | 'cancel';

export interface TMenuState {
	undoLabel: string | null;
	redoLabel: string | null;
	canUndo: boolean;
	canRedo: boolean;
	canRevert: boolean;
	isOnCanvas: boolean;
	/** A field has the keyboard, so what can be typed belongs to it */
	isTyping: boolean;
	hasSelection: boolean;
	canGroup: boolean;
	canDistribute: boolean;
	canUngroup: boolean;
	hasPart: boolean;
	isSimulating: boolean;
	arePanelsHidden: boolean;
}

/** The window as a Mac document: its file, its menu, and asking before work is lost */
export interface TWindowBridge {
	/** A file from Finder or Open Recent. Returns how to stop listening. */
	onOpenFile(listener: (path: string) => void): () => void;
	/** Closing was asked for with unsaved work. Returns how to stop listening. */
	onCloseRequest(listener: () => void): () => void;
	/** Says the front end listens, and gives the files asked for until now */
	ready(): Promise<string[]>;
	readProject(path: string): Promise<TResult<TProjectFile, THostError>>;
	setDocument(name: string, path: string | null, isEdited: boolean): void;
	setMenuState(state: TMenuState): void;
	noteRecent(path: string): void;
	askUnsaved(name: string): Promise<TUnsavedAnswer>;
	showError(title: string, message: string): Promise<void>;
	close(): void;
	hasMaterial(): Promise<boolean>;
}

/** What the desktop app gets from `yadori mcp`. Each listener's return value is how to stop listening. */
export interface TAgentBridge {
	/** Says the app is ready once it listens, so no call is lost while it loads */
	onToolCall(listener: (call: TAgentToolCall) => void): () => void;
	/** A call's turn has come. False when it was cancelled while it waited, and it must not run. */
	begin(requestId: number): Promise<boolean>;
	respond(requestId: number, reply: TAgentToolReply): Promise<void>;
	/** What each connected agent calls itself */
	onClients(listener: (clients: string[]) => void): () => void;
	clients(): Promise<string[]>;
	/** What the Agent menu has to say */
	onNotice(listener: (notice: TAgentNotice) => void): () => void;
	/** Reads a project by its path, for an agent's `project.open` */
	readProject(path: string): Promise<TResult<TProjectFile, THostError>>;
	/** Whether an agent may save to this path: true with nothing there, and otherwise only if the person says so */
	confirmReplace(path: string): Promise<boolean>;
}

export interface TAgentToolCall {
	requestId: number;
	tool: string;
	arguments: unknown;
	client: string | null;
}

export type TAgentContent = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

export interface TAgentToolReply {
	content: TAgentContent[];
	isError: boolean;
}

export interface TAgentNotice {
	text: string;
	isError: boolean;
}

export interface TProjectFile {
	path: string;
	text: string;
}

export interface THostError {
	code: 'io' | 'invalid-project' | 'packs-unavailable';
	message: string;
}

export type TMenuCommandId =
	| 'project.new'
	| 'project.open'
	| 'project.save'
	| 'project.save-as'
	| 'project.revert'
	| 'edit.undo'
	| 'edit.redo'
	| 'edit.select-all'
	| 'edit.duplicate'
	| 'arrange.group'
	| 'arrange.ungroup'
	| 'arrange.frame-selection'
	| 'arrange.forward'
	| 'arrange.backward'
	| 'arrange.front'
	| 'arrange.back'
	| 'arrange.rotate'
	| 'arrange.align-left'
	| 'arrange.align-center-x'
	| 'arrange.align-right'
	| 'arrange.align-top'
	| 'arrange.align-center-y'
	| 'arrange.align-bottom'
	| 'arrange.distribute-x'
	| 'arrange.distribute-y'
	| 'view.rulers'
	| 'view.parts-list'
	| 'view.zoom-in'
	| 'view.zoom-out'
	| 'view.zoom-100'
	| 'view.zoom-fit'
	| 'view.zoom-selection'
	| 'view.hide-panels'
	| 'view.checks'
	| 'view.simulate'
	| 'help.shortcuts'
	| 'help.guide';
