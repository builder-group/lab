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
}

/** What the desktop app gets from `yadori mcp`. Each listener's return value is how to stop listening. */
export interface TAgentBridge {
	/** Says the app is ready once it listens, so no call is lost while it loads */
	onToolCall(listener: (call: TAgentToolCall) => void): () => void;
	respond(requestId: number, reply: TAgentToolReply): Promise<void>;
	/** What each connected agent calls itself */
	onClients(listener: (clients: string[]) => void): () => void;
	clients(): Promise<string[]>;
	/** What the Agent menu has to say */
	onNotice(listener: (notice: TAgentNotice) => void): () => void;
	/** Reads a project by its path, for an agent's `project.open` */
	readProject(path: string): Promise<TResult<TProjectFile, THostError>>;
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
	| 'edit.undo'
	| 'edit.redo'
	| 'edit.select-all'
	| 'edit.duplicate'
	| 'edit.group'
	| 'edit.ungroup'
	| 'edit.frame-selection'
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
