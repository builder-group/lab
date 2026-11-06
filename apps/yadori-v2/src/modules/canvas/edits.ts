import type { TCore } from '@/environment/core';
import { isInsideFrame, type TCommandCall } from '@/modules/project';
import { boxInside, unionBox, type TBox, type TPoint } from './camera';
import { partShape, placementPoint, shapeScale, sideOfPort } from './geometry';
import { autoRoute, simplifyRoute, splitRoute, stretchEnd, stretchStart, translateRoute, type TAnchor } from './routes';
import { anchorOf, boxOfItem, boxOfPlacement, frameFamily, groupOfItem, kindsConnect, routeBetweenPorts, topGroup, type TItemRef, type TScene, type TSceneRun } from './scene';

/** New routes around the parts for the connections asked for. A person's bends go too, so it's only ever asked for. */
export function rerouteCommands(scene: TScene, isAsked: (run: TSceneRun) => boolean): TCommandCall[] {
	return scene.runs.flatMap((run) => {
		const conductor = isAsked(run) ? run.run.conductors[0] : null;
		const a = conductor != null ? anchorOf(scene, conductor.a) : null;
		const b = conductor != null ? anchorOf(scene, conductor.b) : null;
		return conductor != null && a != null && b != null ? [{ name: 'run.setRoute', input: { id: run.id, route: routeBetweenPorts(scene, conductor.a, a, conductor.b, b) } }] : [];
	});
}

export function newId(prefix: string): string {
	return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

/** Everything a move carries along */
export interface TMoveSet {
	placements: Set<string>;
	frames: Set<string>;
	notes: Set<string>;
	/** Frames with no parent in the set: moving these moves the rest */
	rootFrames: string[];
	/** Placements and notes that a moved frame carries */
	carriedPlacements: Set<string>;
	carriedNotes: Set<string>;
}

export function moveSetOf(scene: TScene, selection: TItemRef[]): TMoveSet {
	const selectedFrames = selection.filter((ref) => ref.kind === 'frame').map((ref) => ref.id);
	const frames = frameFamily(scene.project, selectedFrames);
	const rootFrames = [...frames].filter((id) => {
		const parentId = scene.project.frames[id]?.parentId;
		return parentId == null || !frames.has(parentId);
	});
	const placements = new Set(selection.filter((ref) => ref.kind === 'placement').map((ref) => ref.id));
	const carriedPlacements = new Set<string>();
	for (const item of scene.placements) {
		if (item.placement.frameId != null && frames.has(item.placement.frameId)) {
			placements.add(item.id);
			carriedPlacements.add(item.id);
		}
	}
	const notes = new Set(selection.filter((ref) => ref.kind === 'note').map((ref) => ref.id));
	const carriedNotes = new Set<string>();
	for (const { id, note } of scene.notes) {
		if (rootFrames.some((frameId) => isInsideFrame(scene.project.frames[frameId] as TCore.Frame, note))) {
			notes.add(id);
			carriedNotes.add(id);
		}
	}
	return { placements, frames, notes, rootFrames, carriedPlacements, carriedNotes };
}

export function moveSetIsEmpty(set: TMoveSet): boolean {
	return set.placements.size === 0 && set.frames.size === 0 && set.notes.size === 0;
}

/** A run's route after a move, or null when the move doesn't touch it. Only the segments at a moved port stretch. */
export function movedRoute(run: TSceneRun, set: TMoveSet, dx: number, dy: number): TPoint[] | null {
	const conductor = run.run.conductors[0];
	if (conductor == null) {
		return null;
	}
	const isStartMoved = set.placements.has(conductor.a.placementId);
	const isEndMoved = set.placements.has(conductor.b.placementId);
	if (isStartMoved && isEndMoved) {
		return translateRoute(run.route, dx, dy);
	}
	const first = run.route[0];
	const last = run.route.at(-1);
	if (isStartMoved && first != null) {
		return stretchStart(run.route, { x: first.x + dx, y: first.y + dy });
	}
	if (isEndMoved && last != null) {
		return stretchEnd(run.route, { x: last.x + dx, y: last.y + dy });
	}
	return null;
}

export function moveCommands(scene: TScene, set: TMoveSet, dx: number, dy: number): TCommandCall[] {
	const commands: TCommandCall[] = [];
	for (const id of set.rootFrames) {
		const frame = scene.project.frames[id] as TCore.Frame;
		commands.push({ name: 'frame.move', input: { id, x: frame.x + dx, y: frame.y + dy } });
	}
	for (const id of set.placements) {
		const placement = scene.project.placements[id] as TCore.Placement;
		if (!set.carriedPlacements.has(id)) {
			commands.push({ name: 'placement.move', input: { id, x: placement.x + dx, y: placement.y + dy } });
		}
	}
	for (const id of set.notes) {
		const note = scene.project.notes[id] as TCore.Note;
		if (!set.carriedNotes.has(id)) {
			commands.push({ name: 'note.update', input: { id, x: note.x + dx, y: note.y + dy } });
		}
	}
	for (const run of scene.runs) {
		const route = movedRoute(run, set, dx, dy);
		if (route != null) {
			commands.push({ name: 'run.setRoute', input: { id: run.id, route: simplifyRoute(route) } });
		}
	}
	return commands;
}

/**
 * A self-contained copy of some things, for duplicating, copying and pasting, also into another project. It carries the
 * part definitions, so a paste works where a part isn't on the list yet.
 */
export interface TClip {
	yadoriClip: 1;
	parts: Record<string, { definition: TCore.PartDefinition; origin: TCore.PartOrigin | null }>;
	placements: Record<string, TCore.Placement>;
	frames: Record<string, TCore.Frame>;
	groups: Record<string, TCore.Group>;
	notes: Record<string, TCore.Note>;
	runs: Record<string, TCore.Run>;
	joints: Record<string, TCore.Joint>;
	box: TBox;
}

export function clipOf(scene: TScene, set: TMoveSet, box: TBox): TClip {
	const { project } = scene;
	const clip: TClip = { yadoriClip: 1, parts: {}, placements: {}, frames: {}, groups: {}, notes: {}, runs: {}, joints: {}, box };
	const addGroup = (id: string | null | undefined): void => {
		let current = id ?? null;
		while (current != null && clip.groups[current] == null) {
			const group = project.groups[current];
			if (group == null) {
				return;
			}
			clip.groups[current] = group;
			current = group.parentId ?? null;
		}
	};
	for (const id of set.frames) {
		const frame = project.frames[id];
		if (frame != null) {
			clip.frames[id] = frame;
			addGroup(frame.groupId);
		}
	}
	for (const id of set.placements) {
		const placement = project.placements[id];
		const part = placement != null ? project.parts[placement.partId] : null;
		if (placement != null && part != null) {
			clip.placements[id] = placement;
			clip.parts[placement.partId] = { definition: part.definition, origin: part.origin };
			addGroup(placement.groupId);
		}
	}
	for (const id of set.notes) {
		const note = project.notes[id];
		if (note != null) {
			clip.notes[id] = note;
		}
	}
	for (const run of scene.runs) {
		const isInside = run.run.conductors.length > 0 && run.run.conductors.every((conductor) => clip.placements[conductor.a.placementId] != null && clip.placements[conductor.b.placementId] != null);
		if (isInside) {
			clip.runs[run.id] = { ...run.run, route: run.route };
			const material = run.run.materialId != null ? project.parts[run.run.materialId] : null;
			if (material != null && run.run.materialId != null) {
				clip.parts[run.run.materialId] = { definition: material.definition, origin: material.origin };
			}
		}
	}
	for (const { id, joint } of scene.joints) {
		if (clip.placements[joint.a.placementId] != null && clip.placements[joint.b.placementId] != null) {
			clip.joints[id] = joint;
		}
	}
	return clip;
}

/** The commands that bring a clip onto a canvas, shifted, with fresh IDs. Returns what to select afterwards. */
export function pasteCommands(project: TCore.Project, clip: TClip, canvasId: string, dx: number, dy: number): { commands: TCommandCall[]; refs: TItemRef[] } {
	const commands: TCommandCall[] = [];
	const refs: TItemRef[] = [];

	for (const [id, part] of Object.entries(clip.parts)) {
		if (project.parts[id] == null) {
			commands.push({ name: 'part.add', input: { id, definition: part.definition, origin: part.origin } });
		}
	}

	const groups = new Map(Object.keys(clip.groups).map((id) => [id, newId('group')]));
	const addGroup = (id: string, seen: Set<string>): void => {
		if (seen.has(id)) {
			return;
		}
		seen.add(id);
		const group = clip.groups[id] as TCore.Group;
		const parentId = group.parentId ?? null;
		if (parentId != null && clip.groups[parentId] != null) {
			addGroup(parentId, seen);
		}
		commands.push({ name: 'group.add', input: { id: groups.get(id), name: group.name, parentId: parentId != null ? (groups.get(parentId) ?? null) : null } });
	};
	const seenGroups = new Set<string>();
	for (const id of Object.keys(clip.groups)) {
		addGroup(id, seenGroups);
	}

	const frames = new Map(Object.keys(clip.frames).map((id) => [id, newId('frame')]));
	const addFrame = (id: string, seen: Set<string>): void => {
		if (seen.has(id)) {
			return;
		}
		seen.add(id);
		const frame = clip.frames[id] as TCore.Frame;
		const parentId = frame.parentId ?? null;
		if (parentId != null && clip.frames[parentId] != null) {
			addFrame(parentId, seen);
		}
		commands.push({
			name: 'frame.add',
			input: {
				id: frames.get(id),
				canvasId,
				name: frame.name,
				x: frame.x + dx,
				y: frame.y + dy,
				width: frame.width,
				height: frame.height,
				isRealSize: frame.isRealSize,
				groupId: frame.groupId != null ? (groups.get(frame.groupId) ?? null) : null,
				parentId: parentId != null ? (frames.get(parentId) ?? (project.frames[parentId]?.canvasId === canvasId ? parentId : null)) : null
			}
		});
		if (parentId == null || clip.frames[parentId] == null) {
			refs.push({ kind: 'frame', id: frames.get(id) as string });
		}
	};
	const seenFrames = new Set<string>();
	for (const id of Object.keys(clip.frames)) {
		addFrame(id, seenFrames);
	}

	const placements = new Map(Object.keys(clip.placements).map((id) => [id, newId('placement')]));
	for (const [id, placement] of Object.entries(clip.placements)) {
		const copy = placements.get(id) as string;
		const copiedFrame = placement.frameId != null ? frames.get(placement.frameId) : undefined;
		const keptFrame = placement.frameId != null && project.frames[placement.frameId]?.canvasId === canvasId ? placement.frameId : null;
		commands.push({
			name: 'placement.add',
			input: {
				id: copy,
				canvasId,
				partId: placement.partId,
				x: placement.x + dx,
				y: placement.y + dy,
				rotation: placement.rotation,
				frameId: copiedFrame ?? keptFrame,
				groupId: placement.groupId != null ? (groups.get(placement.groupId) ?? null) : null,
				label: placement.label
			}
		});
		if (copiedFrame == null) {
			refs.push({ kind: 'placement', id: copy });
		}
	}

	for (const note of Object.values(clip.notes)) {
		const copy = newId('note');
		commands.push({ name: 'note.add', input: { id: copy, canvasId, x: note.x + dx, y: note.y + dy, text: note.text } });
		refs.push({ kind: 'note', id: copy });
	}

	const mapRef = (ref: TCore.PortRef): TCore.PortRef => ({ placementId: placements.get(ref.placementId) as string, portId: ref.portId });
	for (const run of Object.values(clip.runs)) {
		const copy = newId('run');
		commands.push({
			name: 'run.add',
			input: {
				id: copy,
				canvasId,
				materialId: run.materialId,
				route: translateRoute(run.route, dx, dy),
				extraMetres: run.extraMetres,
				conductors: run.conductors.map((conductor) => ({ a: mapRef(conductor.a), b: mapRef(conductor.b) })),
				conditions: run.conditions
			}
		});
		refs.push({ kind: 'run', id: copy });
	}
	for (const joint of Object.values(clip.joints)) {
		commands.push({ name: 'joint.add', input: { id: newId('joint'), a: mapRef(joint.a), b: mapRef(joint.b) } });
	}
	return { commands, refs };
}

export function deleteCommands(scene: TScene, selection: TItemRef[]): TCommandCall[] {
	const order: TItemRef['kind'][] = ['run', 'joint', 'note', 'placement', 'frame'];
	const names: Record<TItemRef['kind'], string> = { run: 'run.remove', joint: 'joint.remove', note: 'note.remove', placement: 'placement.remove', frame: 'frame.remove' };
	const commands: TCommandCall[] = [];
	const { project } = scene;
	const exists = (ref: TItemRef): boolean => {
		switch (ref.kind) {
			case 'run':
				return project.runs[ref.id] != null;
			case 'joint':
				return project.joints[ref.id] != null;
			case 'note':
				return project.notes[ref.id] != null;
			case 'placement':
				return project.placements[ref.id] != null;
			case 'frame':
				return project.frames[ref.id] != null;
		}
	};
	for (const kind of order) {
		for (const ref of selection) {
			if (ref.kind === kind && exists(ref)) {
				commands.push({ name: names[kind], input: { id: ref.id } });
			}
		}
	}
	return commands;
}

/** Selected things join a new group. A whole group joins as a nested group, and a loose thing joins directly. */
export function groupCommands(scene: TScene, selection: TItemRef[]): { commands: TCommandCall[]; id: string } | null {
	const members = selection.filter((ref) => ref.kind === 'placement' || ref.kind === 'frame');
	if (members.length < 2) {
		return null;
	}
	const { project } = scene;
	const id = newId('group');
	const commands: TCommandCall[] = [{ name: 'group.add', input: { id, name: `Group ${Object.keys(project.groups).length + 1}` } }];
	const nested = new Set<string>();
	for (const ref of members) {
		const groupId = ref.kind === 'placement' ? project.placements[ref.id]?.groupId : project.frames[ref.id]?.groupId;
		const top = topGroup(project, groupId);
		if (top != null) {
			nested.add(top);
		} else {
			commands.push({ name: ref.kind === 'placement' ? 'placement.update' : 'frame.update', input: { id: ref.id, groupId: id } });
		}
	}
	for (const groupId of nested) {
		commands.push({ name: 'group.setParent', input: { id: groupId, parentId: id } });
	}
	return { commands, id };
}

export function ungroupCommands(scene: TScene, selection: TItemRef[]): TCommandCall[] {
	const { project } = scene;
	const groups = new Set<string>();
	for (const ref of selection) {
		const groupId = ref.kind === 'placement' ? project.placements[ref.id]?.groupId : ref.kind === 'frame' ? project.frames[ref.id]?.groupId : null;
		const top = topGroup(project, groupId);
		if (top != null) {
			groups.add(top);
		}
	}
	return [...groups].map((id) => ({ name: 'group.remove', input: { id } }));
}

/** A new frame around the selection, holding it */
export function frameSelectionCommands(scene: TScene, selection: TItemRef[], boxes: TBox[], name: string): { commands: TCommandCall[]; id: string } | null {
	const box = unionBox(boxes);
	if (box == null) {
		return null;
	}
	const padding = 40;
	const snap = (value: number): number => Math.round(value / 10) * 10;
	const x = snap(box.x - padding);
	const y = snap(box.y - padding);
	const id = newId('frame');
	const width = snap(box.x + box.width + padding) - x;
	const height = snap(box.y + box.height + padding) - y;
	const parentId = enclosingFrame(scene, { x, y, width, height }, selection);
	const commands: TCommandCall[] = [{ name: 'frame.add', input: { id, canvasId: scene.canvasId, name, x, y, width, height, parentId } }];
	for (const ref of selection) {
		if (ref.kind === 'placement') {
			commands.push({ name: 'placement.update', input: { id: ref.id, frameId: id } });
		} else if (ref.kind === 'frame') {
			commands.push({ name: 'frame.update', input: { id: ref.id, parentId: id } });
		}
	}
	return { commands, id };
}

function enclosingFrame(scene: TScene, box: TBox, selection: TItemRef[]): string | null {
	const selected = new Set(selection.filter((ref) => ref.kind === 'frame').map((ref) => ref.id));
	for (let index = scene.frames.length - 1; index >= 0; index--) {
		const entry = scene.frames[index];
		if (entry != null && !selected.has(entry.id) && boxInside(box, { x: entry.frame.x, y: entry.frame.y, width: entry.frame.width, height: entry.frame.height })) {
			return entry.id;
		}
	}
	return null;
}

/** Quarter turns around the selection's middle, in place. Connections follow their ports. */
export function rotateCommands(scene: TScene, selection: TItemRef[], turns: 1 | 3): TCommandCall[] {
	const items = selection.flatMap((ref) => {
		const item = ref.kind === 'placement' ? scene.placementById.get(ref.id) : null;
		return item != null ? [item] : [];
	});
	const center = unionBox(items.map((item) => boxOfPlacement(scene, item)));
	if (center == null) {
		return [];
	}
	const cx = center.x + center.width / 2;
	const cy = center.y + center.height / 2;
	const commands: TCommandCall[] = [];
	const moved = new Map<string, TCore.Placement>();
	for (const item of items) {
		const box = boxOfPlacement(scene, item);
		const itemX = box.x + box.width / 2 - cx;
		const itemY = box.y + box.height / 2 - cy;
		const nextX = turns === 1 ? -itemY : itemY;
		const nextY = turns === 1 ? itemX : -itemX;
		const rotation = (item.placement.rotation + turns) % 4;
		const x = Math.round(cx + nextX - box.height / 2);
		const y = Math.round(cy + nextY - box.width / 2);
		commands.push({ name: 'placement.rotate', input: { id: item.id, rotation } }, { name: 'placement.move', input: { id: item.id, x, y } });
		moved.set(item.id, { ...item.placement, rotation, x, y });
	}
	const anchor = (ref: TCore.PortRef): TAnchor | null => {
		const item = scene.placementById.get(ref.placementId);
		const port = item?.ports.get(ref.portId);
		if (item == null || port == null) {
			return null;
		}
		const placement = moved.get(ref.placementId) ?? item.placement;
		return { ...placementPoint(placement, item.shape, scene.zoom, port), side: sideOfPort(placement, item.shape, port) };
	};
	for (const run of scene.runs) {
		const conductor = run.run.conductors[0];
		if (conductor == null || (!moved.has(conductor.a.placementId) && !moved.has(conductor.b.placementId))) {
			continue;
		}
		const a = anchor(conductor.a);
		const b = anchor(conductor.b);
		if (a != null && b != null) {
			commands.push({ name: 'run.setRoute', input: { id: run.id, route: autoRoute(a, b) } });
		}
	}
	return commands;
}

// MARK: - Splicing

export interface TSplice {
	runId: string;
	segment: number;
	/** Where the wire is cut */
	cut: TPoint;
	/** The part's port facing the run's start, and the one facing its end */
	inPort: string;
	outPort: string;
	/** Where to put the part so both ports sit on the line, when it can be done */
	x: number;
	y: number;
}

/** The two ports of a part that can take a connection's two ends, in the order they meet the run */
export function splicePorts(scene: TScene, definition: TCore.PartDefinition, run: TSceneRun): { inPort: string; outPort: string } | null {
	const conductor = run.run.conductors[0];
	if (conductor == null || run.run.conductors.length !== 1) {
		return null;
	}
	const kindA = scene.placementById.get(conductor.a.placementId)?.ports.get(conductor.a.portId)?.port.kind;
	const kindB = scene.placementById.get(conductor.b.placementId)?.ports.get(conductor.b.portId)?.port.kind;
	if (kindA == null || kindB == null) {
		return null;
	}
	const ports = definition.ports ?? [];
	for (const first of ports) {
		for (const second of ports) {
			if (first.id !== second.id && kindsConnect(scene.kinds, kindA, first.kind) && kindsConnect(scene.kinds, second.kind, kindB)) {
				return { inPort: first.id, outPort: second.id };
			}
		}
	}
	return null;
}

/** The connection a part would splice into at this spot, placing the part on the line */
export function findSplice(scene: TScene, definition: TCore.PartDefinition, box: TBox, ignoreRuns: Set<string>): TSplice | null {
	const shape = partShape(definition);
	const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	const reach = Math.min(box.width, box.height) / 2 + 8 / scene.zoom;
	const scale = shapeScale(shape, scene.zoom);
	let best: TSplice | null = null;
	let bestDistance = reach;
	for (const run of scene.runs) {
		if (ignoreRuns.has(run.id)) {
			continue;
		}
		const margin = reach;
		if (center.x < run.box.x - margin || center.x > run.box.x + run.box.width + margin || center.y < run.box.y - margin || center.y > run.box.y + run.box.height + margin) {
			continue;
		}
		const ports = splicePorts(scene, definition, run);
		if (ports == null) {
			continue;
		}
		for (let segment = 0; segment < run.route.length - 1; segment++) {
			const from = run.route[segment] as TPoint;
			const to = run.route[segment + 1] as TPoint;
			const isSideways = Math.abs(from.y - to.y) <= Math.abs(from.x - to.x);
			const distance = isSideways ? Math.abs(center.y - from.y) : Math.abs(center.x - from.x);
			const within = isSideways
				? center.x >= Math.min(from.x, to.x) && center.x <= Math.max(from.x, to.x)
				: center.y >= Math.min(from.y, to.y) && center.y <= Math.max(from.y, to.y);
			if (!within || distance > bestDistance) {
				continue;
			}
			const inShape = shape.ports.find((port) => port.port.id === ports.inPort);
			const outShape = shape.ports.find((port) => port.port.id === ports.outPort);
			if (inShape == null || outShape == null) {
				continue;
			}
			// The ports' middle lands on the wire, so a part with ports on one line sits exactly on it
			const midX = ((inShape.x + outShape.x) / 2) * scale;
			const midY = ((inShape.y + outShape.y) / 2) * scale;
			const cut = isSideways ? { x: center.x, y: from.y } : { x: from.x, y: center.y };
			const flow = isSideways ? Math.sign(to.x - from.x) : Math.sign(to.y - from.y);
			const inAlong = isSideways ? inShape.x : inShape.y;
			const outAlong = isSideways ? outShape.x : outShape.y;
			const isOrdered = (outAlong - inAlong) * flow >= 0;
			bestDistance = distance;
			best = {
				runId: run.id,
				segment,
				cut,
				inPort: isOrdered ? ports.inPort : ports.outPort,
				outPort: isOrdered ? ports.outPort : ports.inPort,
				x: isSideways ? box.x : cut.x - midX,
				y: isSideways ? cut.y - midY : box.y
			};
		}
	}
	return best;
}

/** The connection becomes two, one on each side of the placed part, with the same material. One Undo step with the drop. */
export function spliceCommands(scene: TScene, splice: TSplice, placementId: string, placement: TCore.Placement, definition: TCore.PartDefinition): TCommandCall[] {
	const run = scene.runById.get(splice.runId);
	const conductor = run?.run.conductors[0];
	if (run == null || conductor == null) {
		return [];
	}
	const shape = partShape(definition);
	const portPoint = (portId: string): TPoint => {
		const port = shape.ports.find((one) => one.port.id === portId);
		return port != null ? placementPoint(placement, shape, scene.zoom, port) : { x: placement.x, y: placement.y };
	};
	const [before, after] = splitRoute(run.route, splice.segment, splice.cut);
	const inPoint = portPoint(splice.inPort);
	const outPoint = portPoint(splice.outPort);
	const routeIn = simplifyRoute(stretchEnd(before.length >= 2 ? before : [before[0] as TPoint, splice.cut], inPoint));
	const routeOut = simplifyRoute(stretchStart(after.length >= 2 ? after : [splice.cut, after[0] as TPoint], outPoint));
	const shared = { canvasId: run.run.canvasId, materialId: run.run.materialId, conditions: run.run.conditions };
	return [
		{ name: 'run.remove', input: { id: run.id } },
		{ name: 'run.add', input: { id: newId('run'), ...shared, route: routeIn, extraMetres: run.run.extraMetres, conductors: [{ a: conductor.a, b: { placementId, portId: splice.inPort } }] } },
		{ name: 'run.add', input: { id: newId('run'), ...shared, route: routeOut, conductors: [{ a: { placementId, portId: splice.outPort }, b: conductor.b }] } }
	];
}

// MARK: - Align and distribute

export type TAlignEdge = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom';

/** What moves as one under align and distribute: a group whole, or one thing on its own */
export function arrangeUnits(scene: TScene, selection: TItemRef[]): { refs: TItemRef[]; box: TBox }[] {
	const groups = new Map<string, TItemRef[]>();
	const units: TItemRef[][] = [];
	for (const ref of selection) {
		const groupId = ref.kind === 'placement' || ref.kind === 'frame' ? groupOfItem(scene, ref) : null;
		if (groupId == null) {
			units.push([ref]);
		} else if (groups.has(groupId)) {
			groups.get(groupId)?.push(ref);
		} else {
			const refs = [ref];
			groups.set(groupId, refs);
			units.push(refs);
		}
	}
	return units.flatMap((refs) => {
		const box = unionBox(refs.flatMap((ref) => boxOfItem(scene, ref) ?? []));
		return box != null ? [{ refs, box }] : [];
	});
}

/** Moves things by different amounts as one edit. A connection follows both its ends, each stretching only its own segment. */
function moveEachCommands(scene: TScene, moves: { refs: TItemRef[]; dx: number; dy: number }[]): TCommandCall[] {
	const byPlacement = new Map<string, { dx: number; dy: number }>();
	const commands: TCommandCall[] = [];
	for (const { refs, dx, dy } of moves) {
		if (dx === 0 && dy === 0) {
			continue;
		}
		const set = moveSetOf(scene, refs);
		for (const id of set.placements) {
			byPlacement.set(id, { dx, dy });
		}
		commands.push(...moveCommands({ ...scene, runs: [] }, set, dx, dy));
	}
	for (const run of scene.runs) {
		const conductor = run.run.conductors[0];
		const start = conductor != null ? byPlacement.get(conductor.a.placementId) : null;
		const end = conductor != null ? byPlacement.get(conductor.b.placementId) : null;
		if (start == null && end == null) {
			continue;
		}
		const first = run.route[0];
		const last = run.route.at(-1);
		let route = run.route;
		if (start != null && end != null && start.dx === end.dx && start.dy === end.dy) {
			route = translateRoute(route, start.dx, start.dy);
		} else {
			route = start != null && first != null ? stretchStart(route, { x: first.x + start.dx, y: first.y + start.dy }) : route;
			route = end != null && last != null ? stretchEnd(route, { x: last.x + end.dx, y: last.y + end.dy }) : route;
		}
		commands.push({ name: 'run.setRoute', input: { id: run.id, route: simplifyRoute(route) } });
	}
	return commands;
}

/** Lines things up along one edge of what's selected, as in Figma: the outermost one stays where it is */
export function alignCommands(scene: TScene, selection: TItemRef[], edge: TAlignEdge): TCommandCall[] {
	const units = arrangeUnits(scene, selection);
	const whole = unionBox(units.map((unit) => unit.box));
	if (units.length < 2 || whole == null) {
		return [];
	}
	return moveEachCommands(
		scene,
		units.map(({ refs, box }) => {
			switch (edge) {
				case 'left':
					return { refs, dx: whole.x - box.x, dy: 0 };
				case 'center-x':
					return { refs, dx: Math.round(whole.x + whole.width / 2 - (box.x + box.width / 2)), dy: 0 };
				case 'right':
					return { refs, dx: whole.x + whole.width - (box.x + box.width), dy: 0 };
				case 'top':
					return { refs, dx: 0, dy: whole.y - box.y };
				case 'center-y':
					return { refs, dx: 0, dy: Math.round(whole.y + whole.height / 2 - (box.y + box.height / 2)) };
				case 'bottom':
					return { refs, dx: 0, dy: whole.y + whole.height - (box.y + box.height) };
			}
		})
	);
}

/** Equal gaps between things along one axis, with the first and last staying where they are */
export function distributeCommands(scene: TScene, selection: TItemRef[], axis: 'x' | 'y'): TCommandCall[] {
	const units = arrangeUnits(scene, selection);
	if (units.length < 3) {
		return [];
	}
	const start = (box: TBox): number => (axis === 'x' ? box.x : box.y);
	const size = (box: TBox): number => (axis === 'x' ? box.width : box.height);
	const sorted = [...units].sort((a, b) => start(a.box) - start(b.box));
	const first = sorted[0]?.box as TBox;
	const last = sorted.at(-1)?.box as TBox;
	const taken = sorted.reduce((sum, unit) => sum + size(unit.box), 0);
	const gap = (start(last) + size(last) - start(first) - taken) / (sorted.length - 1);
	let at = start(first);
	return moveEachCommands(
		scene,
		sorted.map(({ refs, box }) => {
			const delta = Math.round(at - start(box));
			at += size(box) + gap;
			return { refs, dx: axis === 'x' ? delta : 0, dy: axis === 'y' ? delta : 0 };
		})
	);
}

/** Moves what's selected, as one, so its top-left is at this spot. A field left out stays. */
export function moveToCommands(scene: TScene, selection: TItemRef[], target: { x?: number; y?: number }): TCommandCall[] {
	const box = unionBox(selection.flatMap((ref) => boxOfItem(scene, ref) ?? []));
	if (box == null) {
		return [];
	}
	return moveEachCommands(scene, [{ refs: selection, dx: target.x != null ? target.x - box.x : 0, dy: target.y != null ? target.y - box.y : 0 }]);
}
