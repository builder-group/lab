import type { CopiedParts } from './arrange';
import type { DiagramNode, DiagramWire } from './types';

const STORAGE_KEY = 'wireframe-clipboard-v1';
const CLIP_KIND = 'wireframe/diagram-clipboard';
const CLIP_VERSION = 1;
const MAX_STORED_LENGTH = 1_000_000;

export function serializeParts(parts: CopiedParts): string {
	return JSON.stringify({ kind: CLIP_KIND, version: CLIP_VERSION, copiedAt: Date.now(), nodes: parts.nodes, wires: parts.wires });
}

/** Reads copied parts from clipboard text. Anything else on the clipboard gives null. */
export function parseParts(text: string | null | undefined): CopiedParts | null {
	const trimmed = text?.trim();
	if (!trimmed || trimmed[0] !== '{' || !trimmed.includes(CLIP_KIND)) return null;
	try {
		const parsed = JSON.parse(trimmed) as { kind?: unknown; version?: unknown; nodes?: unknown; wires?: unknown };
		if (parsed.kind !== CLIP_KIND || typeof parsed.version !== 'number' || parsed.version > CLIP_VERSION) return null;
		if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.wires) || parsed.nodes.length === 0) return null;
		const nodes = (parsed.nodes as DiagramNode[]).filter((node) => typeof node.width === 'number' && Array.isArray(node.ports));
		return nodes.length === 0 ? null : { nodes, wires: parsed.wires as DiagramWire[] };
	} catch {
		return null;
	}
}

/** Keeps a copy in this browser as well as on the system clipboard, which can refuse a write. */
export function writePartsToClipboard(parts: CopiedParts): string {
	const text = serializeParts(parts);
	try {
		if (text.length <= MAX_STORED_LENGTH) localStorage.setItem(STORAGE_KEY, text);
		else localStorage.removeItem(STORAGE_KEY);
	} catch {
		// Private windows can refuse storage; the system clipboard may still work.
	}
	try {
		navigator.clipboard?.writeText(text).catch(() => undefined);
	} catch {
		// The local copy above still pastes.
	}
	return text;
}

export function storedParts(): CopiedParts | null {
	try {
		return parseParts(localStorage.getItem(STORAGE_KEY));
	} catch {
		return null;
	}
}

export async function readPartsFromClipboard(): Promise<CopiedParts | null> {
	try {
		const parts = parseParts(await navigator.clipboard?.readText());
		if (parts) return parts;
	} catch {
		// Reading the clipboard needs permission; the local copy is the fallback.
	}
	return storedParts();
}
