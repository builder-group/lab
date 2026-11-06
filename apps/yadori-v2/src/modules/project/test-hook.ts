import type { TResult } from 'tuple-result';
import type { TCore } from '@/environment/core';
import type { TCommandCall, TCommandError } from './commands';
import type { ProjectCx } from './ProjectCx';

/** What end-to-end tests drive the app through. Only installed in development. */
export interface TYadoriTestHook {
	run: (name: string, input: unknown) => TResult<TCore.Project, TCommandError>;
	runAll: (commands: TCommandCall[]) => TResult<TCore.Project, TCommandError>;
	undo: () => void;
	redo: () => void;
	document: () => TCore.Project;
	analysis: () => TCore.Analysis | null;
	catalog: () => TCore.Pack[];
	load: (text: string, path?: string | null) => boolean;
	/** Puts packs in the catalog, and shows an analysis until the next edit, so a test can drive what the core will send */
	setPacks: (packs: TCore.Pack[]) => void;
	setAnalysis: (analysis: TCore.Analysis) => void;
}

declare global {
	interface Window {
		__yadori: TYadoriTestHook;
	}
}

export function installTestHook(cx: ProjectCx): void {
	window.__yadori = {
		run: (name, input) => cx.run(name, input),
		runAll: (commands) => cx.runAll(commands),
		undo: () => {
			cx.undo();
		},
		redo: () => {
			cx.redo();
		},
		document: () => cx.$document.value,
		analysis: () => cx.$analysis.value,
		catalog: () => cx.$catalog.value,
		load: (text, path = null) => {
			const [isLoadOk] = cx.load(text, path);
			return isLoadOk;
		},
		setPacks: (packs) => {
			cx.setPackLoads(packs.map((pack) => ({ origin: 'bundled', location: `test/${pack.manifest.id}`, pack, issues: [] })));
		},
		setAnalysis: (analysis) => {
			cx.$analysis.set(analysis);
		}
	};
}
