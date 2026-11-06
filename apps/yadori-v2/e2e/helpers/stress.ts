import type { TCore } from '../../src/environment/core';

interface TStressOptions {
	placements: number;
	runs: number;
}

/**
 * A project at the performance target, as text to load: parts with the real drawings from the catalog in a grid, and
 * connections between neighbours with square routes of several bends. Runs in the page, against the loaded catalog.
 */
export function buildStressProject({ placements, runs }: TStressOptions): string {
	const hook = window.__yadori;
	const packs = hook.catalog();
	const drawn = packs.flatMap((pack) =>
		pack.parts
			.filter((part) => part.art != null && part.body?.width != null && part.body.height != null && (part.ports ?? []).length > 0 && pack.art[part.art] != null)
			.map((part) => ({ pack, part }))
	);
	if (drawn.length === 0) {
		throw new Error('The catalog has no drawn parts');
	}
	const base = hook.document();
	const canvasId = base.canvases[0]?.id as string;
	const project: TCore.Project = structuredClone(base);
	for (const { pack, part } of drawn) {
		project.parts[part.id] = { definition: part, origin: { packId: pack.manifest.id, version: pack.manifest.version }, extraQuantity: 0, purchase: { status: 'needed', pricePaid: null } };
	}
	const columns = Math.ceil(Math.sqrt(placements));
	const pitch = 700;
	const ids: { id: string; part: TCore.PartDefinition; x: number; y: number }[] = [];
	for (let index = 0; index < placements; index++) {
		const entry = drawn[index % drawn.length] as (typeof drawn)[number];
		const id = `p${String(index).padStart(4, '0')}`;
		const x = (index % columns) * pitch;
		const y = Math.floor(index / columns) * pitch;
		project.placements[id] = { canvasId, partId: entry.part.id, x, y, rotation: 0, frameId: null, groupId: null, label: null };
		ids.push({ id, part: entry.part, x, y });
	}
	for (let index = 0; index < runs; index++) {
		const from = ids[index % ids.length] as (typeof ids)[number];
		const isAcross = index % 2 === 0;
		const stride = isAcross ? 1 : columns;
		const to = ids[(index + stride) % ids.length] as (typeof ids)[number];
		const portA = (from.part.ports ?? [])[index % (from.part.ports ?? []).length] as TCore.Port;
		const portB = (to.part.ports ?? [])[(index + 1) % (to.part.ports ?? []).length] as TCore.Port;
		const ax = from.x + portA.x;
		const ay = from.y + portA.y;
		const bx = to.x + portB.x;
		const by = to.y + portB.y;
		const midX = (ax + bx) / 2 + ((index % 7) - 3) * 12;
		const route = [
			{ x: ax, y: ay },
			{ x: midX, y: ay },
			{ x: midX, y: by },
			{ x: bx, y: by }
		];
		project.runs[`r${String(index).padStart(4, '0')}`] = {
			canvasId,
			materialId: null,
			route,
			length: { metres: 1, status: 'drawn' },
			extraMetres: 0,
			conductors: [{ a: { placementId: from.id, portId: portA.id }, b: { placementId: to.id, portId: portB.id } }],
			conditions: null
		};
	}
	return JSON.stringify(project);
}

export interface TFrameStats {
	frames: number;
	fps: number;
	averageMs: number;
	p95Ms: number;
	worstMs: number;
	over20Ms: number;
}

/** Runs `step` once per frame for a while and reports how evenly frames came */
export async function measureFrames(durationMs: number, step: (frame: number) => void): Promise<TFrameStats> {
	const deltas: number[] = [];
	let frame = 0;
	const startedAt = performance.now();
	let last = startedAt;
	await new Promise<void>((resolve) => {
		const tick = (now: number): void => {
			deltas.push(now - last);
			last = now;
			step(frame);
			frame += 1;
			if (now - startedAt < durationMs) {
				requestAnimationFrame(tick);
			} else {
				resolve();
			}
		};
		requestAnimationFrame(tick);
	});
	const sorted = [...deltas.slice(2)].sort((a, b) => a - b);
	const total = sorted.reduce((sum, value) => sum + value, 0);
	return {
		frames: sorted.length,
		fps: Math.round((1000 * sorted.length) / total),
		averageMs: Number((total / sorted.length).toFixed(1)),
		p95Ms: Number((sorted[Math.floor(sorted.length * 0.95)] ?? 0).toFixed(1)),
		worstMs: Number((sorted.at(-1) ?? 0).toFixed(1)),
		over20Ms: sorted.filter((value) => value > 20).length
	};
}
