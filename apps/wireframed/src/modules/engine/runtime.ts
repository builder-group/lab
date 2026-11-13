import React from 'react';
import type { EngineBindings } from './bindings';

// Output of `pnpm engine:build`.
const GLUE_URL = '/engine/wireframed_engine.js';
const WASM_URL = '/engine/wireframed_engine_bg.wasm';
const EXPECTED_VERSION = '0.1.0';

let instance: EngineBindings | null = null;
let loading: Promise<void> | null = null;

/** Starts an engine that's already been initialised. Tests use this directly, and may wrap the engine. */
export function startEngine(engine: EngineBindings): void {
	if (instance) return;
	const version = engine.engine_version();
	if (version !== EXPECTED_VERSION) {
		throw new Error(`The engine reports version ${version}, but this app expects ${EXPECTED_VERSION}.`);
	}
	instance = engine;
}

async function download(url: string): Promise<Response> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`Could not download the engine (${response.status}).`);
	return response;
}

async function downloadAndStartEngine(): Promise<void> {
	const [glue, wasm] = await Promise.all([download(GLUE_URL), download(WASM_URL)]);
	// Vite's dev server won't serve a file from public/ as an ES module, so the glue loads from a blob.
	const glueUrl = URL.createObjectURL(new Blob([await glue.text()], { type: 'text/javascript' }));
	const engine = (await import(/* @vite-ignore */ glueUrl)) as EngineBindings;
	URL.revokeObjectURL(glueUrl);
	engine.initSync({ module: await WebAssembly.compile(await wasm.arrayBuffer()) });
	startEngine(engine);
}

export function loadEngine(): Promise<void> {
	loading ??= downloadAndStartEngine().catch((cause: unknown) => {
		loading = null; // Let the next caller retry.
		throw cause;
	});
	return loading;
}

export function getEngine(): EngineBindings {
	if (!instance) throw new Error('The engine has not finished loading.');
	return instance;
}

export type EngineStatus = { state: 'loading' } | { state: 'ready' } | { state: 'error'; message: string };

export function useEngineStatus(): EngineStatus {
	const [status, setStatus] = React.useState<EngineStatus>(() =>
		instance ? { state: 'ready' } : { state: 'loading' }
	);
	React.useEffect(() => {
		if (instance) return;
		let cancelled = false;
		loadEngine()
			.then(() => {
				if (!cancelled) setStatus({ state: 'ready' });
			})
			.catch((cause: unknown) => {
				if (!cancelled) {
					setStatus({ state: 'error', message: cause instanceof Error ? cause.message : String(cause) });
				}
			});
		return () => {
			cancelled = true;
		};
	}, []);
	return status;
}
