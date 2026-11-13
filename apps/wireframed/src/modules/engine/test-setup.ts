import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, beforeEach, expect } from 'vitest';
import type { EngineBindings } from './bindings';
import { startEngine } from './runtime';

// The output of `pnpm engine:build`, the same files the app loads.
const ENGINE_DIR = path.resolve(import.meta.dirname, '../../../public/engine');

beforeAll(async () => {
	const glue = pathToFileURL(path.join(ENGINE_DIR, 'wireframed_engine.js')).href;
	const engine = (await import(/* @vite-ignore */ glue)) as EngineBindings;
	engine.initSync({ module: new WebAssembly.Module(fs.readFileSync(path.join(ENGINE_DIR, 'wireframed_engine_bg.wasm'))) });
	startEngine(engine);
});

// A test that only asserts inside a loop passes in silence if the list comes up empty.
beforeEach(() => {
	expect.hasAssertions();
});
