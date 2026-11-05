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
