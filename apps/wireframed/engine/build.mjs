#!/usr/bin/env node
// pnpm engine:build: compiles the Rust engine to public/engine.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ENGINE = import.meta.dirname;
const ROOT = path.resolve(ENGINE, '..');
const OUT = path.join(ROOT, 'public/engine');

const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', ...options });

// ------------------------------------------------------ wasm-bindgen

// The tool has to match the wasm-bindgen crate exactly, so its version comes from Cargo.toml.
const BINDGEN_VERSION = /^wasm-bindgen = "=([\d.]+)"$/m.exec(fs.readFileSync(path.join(ENGINE, 'Cargo.toml'), 'utf8'))?.[1];
if (!BINDGEN_VERSION) throw new Error('Cargo.toml has to pin wasm-bindgen to an exact version.');

// SHA-256 of each release archive, for BINDGEN_VERSION.
const BINDGEN_ARCHIVES = {
	'darwin-arm64': { target: 'aarch64-apple-darwin', sha256: 'cd93e691eb5953ace5d8ffce52a20b024077a3dac3e2215b8224136b0efb7585' },
	'darwin-x64': { target: 'x86_64-apple-darwin', sha256: '81049c79f4e283e1725e6582a0528af1301a70ad23add1df1c4d042ec825263d' },
	'linux-arm64': { target: 'aarch64-unknown-linux-gnu', sha256: '1ce0ebd74e378d989651091f93c917bd7700996945d4c5ce37ec9507f149225c' },
	'linux-x64': { target: 'x86_64-unknown-linux-musl', sha256: '61d4a7dc85acfa0d2354ccc0b8361928c7e52a746d17f28ebaa795ed3dc1614a' }
};

/** The pinned wasm-bindgen, downloaded once into target/, which `cargo clean` empties. */
async function installBindgen() {
	const archive = BINDGEN_ARCHIVES[`${process.platform}-${process.arch}`];
	if (!archive) throw new Error(`No wasm-bindgen ${BINDGEN_VERSION} archive listed for ${process.platform}-${process.arch}.`);
	const name = `wasm-bindgen-${BINDGEN_VERSION}-${archive.target}`;
	const tools = path.join(ENGINE, 'target/tools');
	const binary = path.join(tools, name, 'wasm-bindgen');
	if (fs.existsSync(binary)) return binary;

	const url = `https://github.com/wasm-bindgen/wasm-bindgen/releases/download/${BINDGEN_VERSION}/${name}.tar.gz`;
	console.log(`Downloading ${url}`);
	const response = await fetch(url);
	if (!response.ok) throw new Error(`Could not download wasm-bindgen (${response.status}).`);
	const bytes = Buffer.from(await response.arrayBuffer());
	const sha256 = createHash('sha256').update(bytes).digest('hex');
	if (sha256 !== archive.sha256) throw new Error(`${name}.tar.gz has SHA-256 ${sha256}, expected ${archive.sha256}.`);

	fs.mkdirSync(tools, { recursive: true });
	const file = path.join(tools, `${name}.tar.gz`);
	fs.writeFileSync(file, bytes);
	run('tar', ['xzf', file, '-C', tools]);
	fs.rmSync(file);
	return binary;
}

const bindgen = await installBindgen();

// ------------------------------------------------------ build

// Run from engine/ so rust-toolchain.toml and .cargo/config.toml apply.
run('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '-p', 'wireframed-engine'], { cwd: ENGINE });
fs.mkdirSync(OUT, { recursive: true });
// Names make a profile or a trap readable, and are a fifth of the size. ENGINE_KEEP_NAMES=1 keeps them.
const stripping = process.env['ENGINE_KEEP_NAMES'] ? [] : ['--remove-name-section', '--remove-producers-section'];
run(bindgen, [path.join(ENGINE, 'target/wasm32-unknown-unknown/release/wireframed_engine.wasm'), '--out-dir', OUT, '--out-name', 'wireframed_engine', '--target', 'web', '--no-typescript', ...stripping]);

const size = fs.statSync(path.join(OUT, 'wireframed_engine_bg.wasm')).size;
console.log(`Built ${path.relative(ROOT, OUT)} (${Math.round(size / 1024)} KB).`);
