import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decorItem } from '@/modules/scene';
import { TOOL_NAMES } from './mcp-tools';
import { AGENT_COMMAND_EXAMPLES, builtInSkins, commandProblem } from './project-commands';

const MCP_FOLDER = new URL('../../../src-tauri/src/modules/mcp/', import.meta.url);

function guides(): string {
	const folder = new URL('guides/', MCP_FOLDER);
	return readdirSync(folder).map((name) => readFileSync(new URL(name, folder), 'utf8')).join('\n');
}

/** The look notes of the Packs the app comes with, which agents get with their themes */
function packNotes(): string {
	const folder = new URL('../../../packs/', import.meta.url);
	return readdirSync(folder).filter((name) => name.endsWith('.marblepack')).map((name) => readFileSync(new URL(`${name}/AGENTS.md`, folder), 'utf8')).join('\n');
}

describe('MCP guides', () => {
	it('should show every project command', () => {
		const text = guides();
		const missing = Object.keys(AGENT_COMMAND_EXAMPLES).filter((type) => !text.includes(`type: '${type}'`));
		expect(missing).toEqual([]);
	});

	it("should name only skins list_commands lists and Decor items there are, the Packs' notes too", () => {
		const named = [...`${guides()}\n${packNotes()}`.matchAll(/[`']((?:platform|rail|tunnel|windmill|bowl|marble|decor):[a-z-]+)[`']/g)].flatMap((match) => (match[1] != null ? [match[1]] : []));
		const listed = new Set(Object.values(builtInSkins()).flatMap((skins) => skins.map((skin) => skin.id)));
		const unknown = named.filter((id) => (id.startsWith('decor:') ? decorItem(id) == null : !listed.has(id)));
		expect(named).toContain('decor:bauble-red');
		expect(named).toContain('rail:candy');
		expect(unknown).toEqual([]);
	});

	it('should show an updateFilm that fits', () => {
		// The example has no placeholders, so it reads as the command it shows
		const example = JSON.parse(AGENT_COMMAND_EXAMPLES.updateFilm.replace(/(\w+):/g, '"$1":').replace(/'/g, '"')) as { type: string };
		expect(commandProblem(example)).toBeNull();
	});

	it('should have every tool Rust offers answered by the app, and the other way round', () => {
		const protocol = readFileSync(new URL('protocol.rs', MCP_FOLDER), 'utf8');
		// What Rust answers itself instead of forwarding
		const inRust = new Set(['get_guide']);
		const definitions = protocol.slice(protocol.indexOf('pub fn tool_definitions'), protocol.indexOf('#[cfg(test)]'));
		const offered = [...definitions.matchAll(/tool\(\s*"([a-z_]+)"/g)].flatMap((match) => (match[1] == null || inRust.has(match[1]) ? [] : [match[1]]));
		expect(offered.sort()).toEqual([...TOOL_NAMES].sort());
	});
});
