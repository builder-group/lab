import type { DiagramNode, DiagramWire } from '@/modules/diagram';
import { describeComponent, describePart } from '@/modules/engine';
import { boundsOf, fitProblem, insetCorners, shapeCorners, stripSpans } from './geometry';
import { classifyParts, plainLabel, genericPartSize, type BoardPart, zoneContents, looksHandSized } from './parts';
import {
	addBoard,
	addItemsToBoard,
	boardById,
	createSheet,
	itemBox,
	itemIdsForNodes,
	moveItemsToBoard,
	newId,
	placedNodes,
	placeOnBoard,
	readSheet,
	uniqueBoardName,
	wrapBoard
} from './sheet';
import type { Board, BoardItem, BoardSheet, GridInfo, OutlinePoint, TrunkingRun, UnitSystem } from './types';

// Auto layout measures, in millimetres.
const ROW_GAP = 8;
const COLUMN_GAP = 16;
const STACK_GAP = 10;
const FUSE_BOX_GAP = 8;
const ROW_INSET = 20;
const PADDING = 35;
const TRUNKING = 25;
const TRUNKING_OVERHANG = 6;
const MIN_RUN_AFTER_TRIM = 60;
const TRIM_AT_OUTLINE = 10;

const ANNOTATION_TYPES = new Set(['rect', 'circle', 'triangle', 'line', 'text', 'image', 'area']);

type Slot =
	| 'solar-top'
	| 'dcdc-top'
	| 'acdc-top'
	| 'dc-fuse-box-top'
	| 'monitoring-top'
	| 'battery-bottom'
	| 'distribution-bottom'
	| 'appliance-fuses-bottom'
	| 'appliance-isolators-bottom'
	| 'misc-center'
	| 'inverter-right'
	| 'consumer-right'
	| 'battery-bay';

const isPvSwitch = (id: string) => id === 'pv-mcb' || id === 'pv-isolator';
const isMainFuse = (id: string) => id === 'class-t-fuse' || id === 'anl-fuse';
const isIsolator = (id: string) => id === 'dc-isolator-dual' || id === 'dc-isolator' || id === 'victron-battery-protect';
const isShunt = (id: string) => id.includes('shunt') && !id.includes('lynx');
const isDistribution = (id: string) => id.includes('lynx') || id.includes('busbar') || id === 'fused-busbar-pos' || id === 'fused-busbar-pos-neg';
const isFuseBox = (id: string) => id === 'dc-fuse-box' || id === 'blue-sea-st-blade-fuse-block';
const isSmallFuse = (id: string) =>
	id === 'mega-fuse' || id === 'midi-fuse' || id === 'mrbf-terminal-fuse' || id === 'dc-breaker' || id === 'inline-blade-fuse' || id === 'dc-inline-breaker';
const isConsumerUnit = (id: string) => describeComponent(id)['isConsumerUnit'] === true;

const isBattery = (node: DiagramNode) => describePart(node)['isBattery'] === true;

const neighbours = (nodeId: string, wires: DiagramWire[]): string[] =>
	wires.filter((wire) => wire.sourceNodeId === nodeId || wire.targetNodeId === nodeId).map((wire) => (wire.sourceNodeId === nodeId ? wire.targetNodeId : wire.sourceNodeId));

function isolatorOnBatterySide(nodeId: string, wires: DiagramWire[], nodes: DiagramNode[]): boolean {
	const near = new Set(neighbours(nodeId, wires));
	return nodes.some((node) => near.has(node.id) && !!node.componentId && (isBattery(node) || isShunt(node.componentId) || isMainFuse(node.componentId)));
}

function touchesCategory(nodeId: string, category: string, wires: DiagramWire[], nodes: DiagramNode[]): boolean {
	const near = new Set(neighbours(nodeId, wires));
	return nodes.some((node) => near.has(node.id) && !!node.componentId && genericPartSize(node.componentId).category === category);
}

function slotFor(item: BoardItem, wires: DiagramWire[], nodes: DiagramNode[]): Slot {
	const { category, componentId: id, diagramNodeId } = item;
	if (category === 'battery') return 'battery-bay';
	if (isConsumerUnit(id)) return 'consumer-right';
	if (category === 'inverter') return 'inverter-right';
	if (isPvSwitch(id) || category === 'solar-controller') return 'solar-top';
	if (category === 'dcdc' || id === 'voltage-sensitive-relay' || id === 'split-charge-relay') return 'dcdc-top';
	if (category === 'acdc') return 'acdc-top';
	if (isFuseBox(id)) return 'dc-fuse-box-top';
	if (category === 'monitoring' && !isShunt(id)) return 'monitoring-top';
	if (isShunt(id) || isMainFuse(id)) return 'battery-bottom';
	if (isIsolator(id)) return diagramNodeId && isolatorOnBatterySide(diagramNodeId, wires, nodes) ? 'battery-bottom' : 'appliance-isolators-bottom';
	if (isDistribution(id)) return 'distribution-bottom';
	if (isSmallFuse(id)) return 'appliance-fuses-bottom';
	if (category === 'fuse' && diagramNodeId && touchesCategory(diagramNodeId, 'solar-controller', wires, nodes)) return 'solar-top';
	return 'misc-center';
}

/** Puts the battery's main fuse and isolator nearest the battery, walking out along the wires. */
function sortAlongBatteryRun(items: BoardItem[], wires: DiagramWire[], nodes: DiagramNode[]): void {
	if (items.length <= 1) return;
	const links = new Map<string, Set<string>>();
	const link = (from: string, to: string) => {
		const set = links.get(from) ?? new Set<string>();
		set.add(to);
		links.set(from, set);
	};
	for (const wire of wires) {
		link(wire.sourceNodeId, wire.targetNodeId);
		link(wire.targetNodeId, wire.sourceNodeId);
	}
	const queue = nodes.filter(isBattery).map((node) => node.id);
	const seen = new Set(queue);
	const order = new Map<string, number>();
	let next = 0;
	for (const id of queue) order.set(id, next++);
	while (queue.length > 0) {
		const current = queue.shift() as string;
		for (const other of links.get(current) ?? []) {
			if (seen.has(other)) continue;
			seen.add(other);
			order.set(other, next++);
			queue.push(other);
		}
	}
	const rank = (item: BoardItem) => (item.diagramNodeId ? (order.get(item.diagramNodeId) ?? 999) : 999);
	items.sort((a, b) => {
		const aShunt = isShunt(a.componentId);
		const bShunt = isShunt(b.componentId);
		if (aShunt && !bShunt) return 1;
		if (!aShunt && bShunt) return -1;
		return rank(a) - rank(b);
	});
}

const heightClass = (height: number): number => (height <= 90 ? 1 : height <= 200 ? 2 : height <= 300 ? 3 : 4);

type Align = 'center' | 'top' | 'bottom';

/** Two parts bolted or clipped together sit edge to edge, with no gap. */
function areJoined(a: DiagramNode | undefined, b: DiagramNode | undefined, wires: DiagramWire[]): boolean {
	if (!a || !b) return false;
	if (a.data['attachedToId'] === b.id || b.data['attachedToId'] === a.id) return true;
	return wires.some(
		(wire) =>
			wire.connectionType === 'direct' &&
			((wire.sourceNodeId === a.id && wire.targetNodeId === b.id) || (wire.sourceNodeId === b.id && wire.targetNodeId === a.id))
	);
}

function trunkingAlong(items: BoardItem[], yMm: number, from: number, to: number): TrunkingRun[] {
	const blockers = items
		.filter((item) => item.yMm + item.heightMm > yMm && item.yMm < yMm + TRUNKING)
		.map((item) => ({ left: item.xMm - COLUMN_GAP / 2, right: item.xMm + item.widthMm + COLUMN_GAP / 2 }))
		.sort((a, b) => a.left - b.left);
	const merged: { left: number; right: number }[] = [];
	for (const blocker of blockers) {
		const last = merged[merged.length - 1];
		if (last && blocker.left <= last.right) last.right = Math.max(last.right, blocker.right);
		else merged.push({ ...blocker });
	}
	const runs: TrunkingRun[] = [];
	const add = (start: number, length: number) => {
		if (length >= TRUNKING * 2) {
			runs.push({ id: newId(), xMm: start, yMm, widthMm: length, heightMm: TRUNKING, orientation: 'horizontal', style: 'slotted' });
		}
	};
	let cursor = from;
	for (const blocker of merged) {
		if (blocker.left > cursor) add(cursor, blocker.left - cursor);
		cursor = blocker.right;
	}
	if (cursor < to) add(cursor, to - cursor);
	return runs;
}

/** Auto layout. The placing order is what decides the result. */
function layoutParts(
	nodes: DiagramNode[],
	wires: DiagramWire[],
	options: { include: (node: DiagramNode) => boolean; footprint: (node: DiagramNode) => { widthMm: number; heightMm: number; category: string } | null }
): { items: BoardItem[]; trunkingRuns: TrunkingRun[]; gridInfo: GridInfo } {
	const included = nodes.filter((node) => !ANNOTATION_TYPES.has(node.type) && options.include(node));
	if (included.length === 0) {
		return { items: [], trunkingRuns: [], gridInfo: { subRowHeight: 80, mainRowCount: 2, boardPadding: PADDING, trunkingHeight: TRUNKING } };
	}
	const items: BoardItem[] = included.map((node) => {
		const componentId = node.componentId || node.type;
		const size = options.footprint(node) ?? genericPartSize(componentId);
		return { id: newId(), componentId, label: plainLabel(node), xMm: 0, yMm: 0, widthMm: size.widthMm, heightMm: size.heightMm, diagramNodeId: node.id, category: size.category };
	});
	const slots: Record<Slot, BoardItem[]> = {
		'solar-top': [],
		'dcdc-top': [],
		'acdc-top': [],
		'dc-fuse-box-top': [],
		'monitoring-top': [],
		'battery-bottom': [],
		'distribution-bottom': [],
		'appliance-fuses-bottom': [],
		'appliance-isolators-bottom': [],
		'misc-center': [],
		'inverter-right': [],
		'consumer-right': [],
		'battery-bay': []
	};
	for (const item of items) slots[slotFor(item, wires, nodes)].push(item);

	slots['solar-top'].sort((a, b) => {
		const aFuse = a.category === 'fuse';
		const bFuse = b.category === 'fuse';
		return aFuse && !bFuse ? -1 : !aFuse && bFuse ? 1 : 0;
	});
	sortAlongBatteryRun(slots['battery-bottom'], wires, nodes);
	slots['distribution-bottom'].sort((a, b) => (a.componentId.includes('lynx') ? 0 : 1) - (b.componentId.includes('lynx') ? 0 : 1));

	const bottomCount = slots['appliance-fuses-bottom'].length + slots['appliance-isolators-bottom'].length + slots['distribution-bottom'].length;
	// With little else below, a fuse box goes on the lower row with trunking either side.
	let fuseBoxesBelow: BoardItem[] = [];
	if (slots['dc-fuse-box-top'].length > 0 && bottomCount < 3) {
		fuseBoxesBelow = [...slots['dc-fuse-box-top']];
		slots['dc-fuse-box-top'] = [];
	}

	let subRow = 80;
	for (const item of items) {
		if (item.category === 'battery') continue;
		subRow = Math.max(subRow, item.heightMm / heightClass(item.heightMm));
	}
	const tallest = [
		...slots['solar-top'].filter((item) => !isPvSwitch(item.componentId)),
		...slots['dcdc-top'],
		...slots['acdc-top'],
		...slots['monitoring-top'],
		...slots['dc-fuse-box-top'],
		...fuseBoxesBelow,
		...slots['distribution-bottom'].filter((item) => item.componentId.includes('lynx')),
		...slots['misc-center']
	].reduce((most, item) => Math.max(most, item.heightMm), 0);
	const wanted = Math.max(subRow * 2, tallest > 0 ? tallest + ROW_INSET * 2 : 0);
	subRow = Math.max(subRow, Math.ceil(wanted / 2));
	const rowHeight = subRow * 2;
	const trunkingY = PADDING + rowHeight + ROW_GAP;
	const lowerY = trunkingY + TRUNKING + ROW_GAP;
	let topX = PADDING;
	let lowerX = PADDING;

	const byId = new Map(nodes.map((node) => [node.id, node]));
	const joined = (a: BoardItem | undefined, b: BoardItem) =>
		!!a?.diagramNodeId && !!b.diagramNodeId && areJoined(byId.get(a.diagramNodeId), byId.get(b.diagramNodeId), wires);

	const alignIn = (height: number, top: number, rowSize: number, align: Align): number =>
		align === 'center' || height + ROW_INSET > rowSize ? top + (rowSize - height) / 2 : align === 'top' ? top + ROW_INSET : top + rowSize - ROW_INSET - height;

	const inRow = (list: BoardItem[], startX: number, top: number, rowSize: number, align: Align = 'center'): number => {
		let x = startX;
		let previous: BoardItem | undefined;
		for (const item of list) {
			if (previous && joined(previous, item)) x -= COLUMN_GAP;
			item.xMm = x;
			item.yMm = alignIn(item.heightMm, top, rowSize, align);
			x += item.widthMm + COLUMN_GAP;
			previous = item;
		}
		return x;
	};
	const inStack = (list: BoardItem[], startX: number, top: number, rowSize: number, align: Align = 'center'): { endX: number } => {
		if (list.length === 0) return { endX: startX };
		const total = list.reduce((sum, item) => sum + item.heightMm, 0);
		const gap = total + (list.length - 1) * STACK_GAP > rowSize ? ROW_GAP / 2 : STACK_GAP;
		const size = total + (list.length - 1) * gap;
		let y = alignIn(size, top, rowSize, align);
		const widest = Math.max(...list.map((item) => item.widthMm));
		for (const item of list) {
			item.xMm = startX + (widest - item.widthMm) / 2;
			item.yMm = y;
			y += item.heightMm + gap;
		}
		return { endX: startX + widest + COLUMN_GAP };
	};
	const groupedByKind = (list: BoardItem[], startX: number, top: number, rowSize: number, align: Align = 'center'): number => {
		if (list.length === 0) return startX;
		const groups = new Map<string, BoardItem[]>();
		for (const item of list) groups.set(item.componentId, [...(groups.get(item.componentId) ?? []), item]);
		let x = startX;
		for (const group of groups.values()) {
			if (group.length === 1) {
				const only = group[0] as BoardItem;
				only.xMm = x;
				only.yMm = alignIn(only.heightMm, top, rowSize, align);
				x += only.widthMm + COLUMN_GAP;
			} else {
				x = inStack(group, x, top, rowSize, align).endX;
			}
		}
		return x;
	};

	const batterySide = slots['battery-bottom'].filter((item) => !isShunt(item.componentId));
	const shunts = slots['battery-bottom'].filter((item) => isShunt(item.componentId));
	if (batterySide.length > 0 || shunts.length > 0) {
		const tallSide = batterySide.reduce((most, item) => Math.max(most, item.heightMm), 0);
		const tallShunt = shunts.reduce((most, item) => Math.max(most, item.heightMm), 0);
		const stacks = ROW_INSET * 2 + tallSide + (tallShunt ? STACK_GAP + tallShunt : 0) <= rowHeight;
		let x = lowerX;
		let previous: BoardItem | undefined;
		for (const item of batterySide) {
			if (previous && joined(previous, item)) x -= COLUMN_GAP;
			item.xMm = x;
			item.yMm = stacks ? lowerY + ROW_INSET : lowerY + (subRow - item.heightMm) / 2;
			x += item.widthMm + COLUMN_GAP;
			previous = item;
		}
		const shuntY = stacks ? lowerY + ROW_INSET + (tallSide ? tallSide + STACK_GAP : 0) : lowerY + subRow + ROW_GAP / 2;
		let shuntEnd = lowerX;
		for (const item of shunts) {
			item.xMm = lowerX;
			item.yMm = stacks ? shuntY : shuntY + (subRow - item.heightMm) / 2;
			shuntEnd = lowerX + item.widthMm + COLUMN_GAP;
		}
		lowerX = Math.max(x, shuntEnd);
	}

	const pvSwitches = slots['solar-top'].filter((item) => isPvSwitch(item.componentId));
	const solarRest = slots['solar-top'].filter((item) => !isPvSwitch(item.componentId));
	if (pvSwitches.length > 0) topX = inStack(pvSwitches, topX, PADDING, rowHeight, 'bottom').endX;
	if (solarRest.length > 0) topX = inRow(solarRest, topX, PADDING, rowHeight, 'bottom');

	const lynx = slots['distribution-bottom'].filter((item) => item.componentId.includes('lynx'));
	const otherDistribution = slots['distribution-bottom'].filter((item) => !item.componentId.includes('lynx'));
	const schematicX = (item: BoardItem) => (item.diagramNodeId ? (byId.get(item.diagramNodeId)?.x ?? 0) : 0);
	lynx.sort((a, b) => schematicX(a) - schematicX(b));
	if (lynx.length > 0) lowerX = inRow(lynx, lowerX, lowerY, rowHeight, 'top');
	if (otherDistribution.length > 0) lowerX = inStack(otherDistribution, lowerX, lowerY, rowHeight, 'top').endX;
	if (slots['appliance-fuses-bottom'].length > 0) lowerX = groupedByKind(slots['appliance-fuses-bottom'], lowerX, lowerY, rowHeight, 'top');
	const beforeIsolators = lowerX;
	if (slots['appliance-isolators-bottom'].length > 0) lowerX = inStack(slots['appliance-isolators-bottom'], lowerX, lowerY, rowHeight, 'top').endX;
	const applianceIsolators = slots['appliance-isolators-bottom'];
	if (fuseBoxesBelow.length > 0) {
		lowerX += TRUNKING + FUSE_BOX_GAP;
		lowerX = inRow(fuseBoxesBelow, lowerX, lowerY, rowHeight, 'top');
		lowerX += TRUNKING + FUSE_BOX_GAP;
	}
	if (slots['dcdc-top'].length > 0) topX = inRow(slots['dcdc-top'], topX, PADDING, rowHeight, 'bottom');
	if (slots['acdc-top'].length > 0) topX = inRow(slots['acdc-top'], topX, PADDING, rowHeight, 'bottom');
	if (slots['monitoring-top'].length > 0) topX = inRow(slots['monitoring-top'], topX, PADDING, rowHeight, 'bottom');
	if (slots['dc-fuse-box-top'].length > 0) {
		topX += TRUNKING + FUSE_BOX_GAP;
		topX = inRow(slots['dc-fuse-box-top'], topX, PADDING, rowHeight, 'bottom');
		topX += TRUNKING + FUSE_BOX_GAP;
	}
	if (applianceIsolators.length > 0 && lowerX > topX * 1.3) {
		topX = inStack(applianceIsolators, topX, PADDING, rowHeight, 'bottom').endX;
		lowerX = beforeIsolators;
	}
	for (const item of slots['misc-center']) {
		if (topX <= lowerX) {
			item.xMm = topX;
			item.yMm = alignIn(item.heightMm, PADDING, rowHeight, 'bottom');
			topX += item.widthMm + COLUMN_GAP;
		} else {
			item.xMm = lowerX;
			item.yMm = alignIn(item.heightMm, lowerY, rowHeight, 'top');
			lowerX += item.widthMm + COLUMN_GAP;
		}
	}

	const fullHeight = rowHeight * 2 + TRUNKING + ROW_GAP * 2;
	const consumerUnits = slots['consumer-right'];
	const inverters = slots['inverter-right'];
	for (const inverter of inverters) {
		if (inverter.widthMm > inverter.heightMm * 1.3) {
			const width = inverter.widthMm;
			inverter.widthMm = inverter.heightMm;
			inverter.heightMm = width;
			inverter.rotation = 90;
		}
	}
	const inverterWidth = inverters.length > 0 ? Math.max(...inverters.map((item) => item.widthMm)) : 0;
	const rightX = Math.max(topX, lowerX);
	for (const inverter of inverters) {
		inverter.xMm = rightX;
		inverter.yMm = PADDING + (fullHeight - inverter.heightMm) / 2;
	}
	if (consumerUnits.length > 0) {
		if (inverters.length > 0) {
			const unitX = rightX + inverterWidth + COLUMN_GAP;
			if (consumerUnits.length === 1) {
				const only = consumerUnits[0] as BoardItem;
				only.xMm = unitX;
				only.yMm = alignIn(only.heightMm, lowerY, rowHeight, 'top');
			} else {
				consumerUnits.forEach((unit, index) => {
					unit.xMm = unitX;
					if (index === 0) unit.yMm = alignIn(unit.heightMm, PADDING, rowHeight, 'bottom');
					else if (index === 1) unit.yMm = alignIn(unit.heightMm, lowerY, rowHeight, 'top');
					else {
						const above = consumerUnits[index - 1] as BoardItem;
						unit.yMm = above.yMm + above.heightMm + STACK_GAP;
					}
				});
			}
		} else if (consumerUnits.length === 1) {
			const only = consumerUnits[0] as BoardItem;
			only.xMm = lowerX;
			only.yMm = alignIn(only.heightMm, lowerY, rowHeight, 'top');
			lowerX += only.widthMm + COLUMN_GAP;
		} else {
			consumerUnits.forEach((unit, index) => {
				if (index === 0) {
					unit.xMm = topX;
					unit.yMm = alignIn(unit.heightMm, PADDING, rowHeight, 'bottom');
					topX += unit.widthMm + COLUMN_GAP;
				} else if (index === 1) {
					unit.xMm = lowerX;
					unit.yMm = alignIn(unit.heightMm, lowerY, rowHeight, 'top');
					lowerX += unit.widthMm + COLUMN_GAP;
				} else {
					const above = consumerUnits[index - 1] as BoardItem;
					unit.xMm = above.xMm;
					unit.yMm = above.yMm + above.heightMm + STACK_GAP;
				}
			});
		}
	}
	const batteryBayY = lowerY + rowHeight + ROW_GAP + TRUNKING + ROW_INSET + ROW_GAP;
	let bayX = PADDING;
	for (const battery of slots['battery-bay']) {
		battery.xMm = bayX;
		battery.yMm = batteryBayY;
		bayX += battery.widthMm + COLUMN_GAP * 2;
	}

	const rightEdge = items.reduce((most, item) => Math.max(most, item.xMm + item.widthMm), 0);
	const runFrom = PADDING - TRUNKING_OVERHANG;
	const runTo = rightEdge + TRUNKING_OVERHANG;
	const trunkingRuns = [...trunkingAlong(items, trunkingY, runFrom, runTo), ...trunkingAlong(items, lowerY + rowHeight + ROW_GAP, runFrom, runTo)];
	for (const box of items.filter((item) => isFuseBox(item.componentId))) {
		const isTop = box.yMm < trunkingY;
		const top = (isTop ? PADDING : lowerY) - TRUNKING_OVERHANG;
		const height = rowHeight + 2 * TRUNKING_OVERHANG;
		const make = (xMm: number): TrunkingRun => ({ id: newId(), xMm, yMm: top, widthMm: TRUNKING, heightMm: height, orientation: 'vertical', style: 'slotted' });
		trunkingRuns.push(make(box.xMm - TRUNKING - FUSE_BOX_GAP), make(box.xMm + box.widthMm + FUSE_BOX_GAP));
	}
	return { items, trunkingRuns, gridInfo: { subRowHeight: subRow, mainRowCount: 2, boardPadding: PADDING, trunkingHeight: TRUNKING } };
}

const round = (value: number) => Math.round(value * 10) / 10;

/** Cuts a run where a shaped board's outline interrupts it, dropping what's left too short to use. */
function trimRun(run: TrunkingRun, outline: OutlinePoint[]): TrunkingRun[] {
	const isAcross = run.orientation === 'horizontal';
	const near = isAcross ? run.yMm : run.xMm;
	const far = near + (isAcross ? run.heightMm : run.widthMm);
	const start = isAcross ? run.xMm : run.yMm;
	const end = start + (isAcross ? run.widthMm : run.heightMm);
	const kept: [number, number][] = [];
	for (const [from, to] of stripSpans(outline, isAcross ? 'h' : 'v', near + 0.5, far - 0.5)) {
		const left = Math.max(start, from > start + 0.01 ? from + TRIM_AT_OUTLINE : start);
		const right = Math.min(end, to < end - 0.01 ? to - TRIM_AT_OUTLINE : end);
		if (right - left >= MIN_RUN_AFTER_TRIM) kept.push([left, right]);
	}
	const only = kept[0];
	if (kept.length === 1 && only && only[0] === start && only[1] === end) return [run];
	return kept.map(([left, right], index) => ({
		...run,
		id: index === 0 ? run.id : newId(),
		...(isAcross ? { xMm: round(left), widthMm: round(right - left) } : { yMm: round(left), heightMm: round(right - left) })
	}));
}

/** Lays a board out from the schematic. `keepSize` leaves its size alone and moves what won't fit. */
export function layOutBoard(board: Board, parts: BoardPart[], nodes: DiagramNode[], wires: DiagramWire[], options: { keepSize?: boolean } = {}): Board {
	if (options.keepSize && !board.sizeLocked) {
		const { sizeLocked: _sizeLocked, ...unlocked } = layOutBoard({ ...board, sizeLocked: true }, parts, nodes, wires);
		return unlocked;
	}
	const byNode = new Map(parts.map((part) => [part.node.id, part]));
	const layout = layoutParts(nodes, wires, {
		include: (node) => byNode.has(node.id),
		footprint: (node) => {
			const part = byNode.get(node.id);
			return part ? { widthMm: part.widthMm, heightMm: part.heightMm, category: part.category } : null;
		}
	});
	const all = boundsOf([...layout.items.map(itemBox), ...layout.trunkingRuns.map(itemBox)]);
	const padding = layout.gridInfo.boardPadding;
	const shift = all && all.y > padding + 1 ? all.y - padding : 0;
	let next = wrapBoard({
		...board,
		items: shift ? layout.items.map((item) => ({ ...item, yMm: round(item.yMm - shift) })) : layout.items,
		trunkingRuns: shift ? layout.trunkingRuns.map((run) => ({ ...run, yMm: round(run.yMm - shift) })) : layout.trunkingRuns,
		gridInfo: layout.gridInfo
	});
	if (next.shape !== 'rectangle' || next.sizeLocked) {
		const outline = insetCorners(shapeCorners(next.shape, next.dimensions));
		next = { ...next, trunkingRuns: next.trunkingRuns.flatMap((run) => trimRun(run, outline)) };
		const misplaced = next.items.filter((item) => fitProblem(itemBox(item), next.shape, next.dimensions) !== null);
		if (misplaced.length > 0) {
			const ids = new Set(misplaced.map((item) => item.id));
			next = placeOnBoard({ ...next, items: next.items.filter((item) => !ids.has(item.id)) }, misplaced);
		}
	}
	return next;
}

/** A part as a fresh board item. */
export function itemFromPart(part: BoardPart, spot = { x: 0, y: 0 }): BoardItem {
	return {
		id: newId(),
		componentId: part.componentId,
		label: part.label,
		xMm: spot.x,
		yMm: spot.y,
		widthMm: part.widthMm,
		heightMm: part.heightMm,
		diagramNodeId: part.node.id,
		category: part.category,
		rotation: 0,
		locked: false
	};
}

/** Part sizes changed over time. A saved size no size ever matched must have been typed by hand. */
function markHandSized(sheet: BoardSheet, nodes: DiagramNode[]): BoardSheet {
	const byId = new Map(nodes.map((node) => [node.id, node]));
	return {
		...sheet,
		boards: sheet.boards.map((board) => ({
			...board,
			items: board.items.map((item) => {
				if (item.customSize) return item;
				const node = item.diagramNodeId ? byId.get(item.diagramNodeId) : undefined;
				return looksHandSized(item, node?.modelId) ? { ...item, customSize: true } : item;
			})
		}))
	};
}

/**
 * The sheet a diagram opens with. Reading it repairs what's saved, and the first time, with one
 * empty board, lays out what the schematic holds.
 */
export function openSheet(saved: unknown, nodes: DiagramNode[], wires: DiagramWire[], options: { unitSystem?: UnitSystem } = {}): BoardSheet {
	let sheet = saved ? readSheet(saved, options) : createSheet(options.unitSystem);
	if (saved && !(saved as { boards?: unknown }).boards) sheet = markHandSized(sheet, nodes);
	if (sheet.hasAutoLayouted) return sheet;
	const [first] = sheet.boards;
	if (sheet.boards.length !== 1 || !first || first.items.length > 0) return { ...sheet, hasAutoLayouted: true };
	const parts = classifyParts(nodes, wires).filter((part) => part.kind === 'board' && !sheet.skippedNodeIds.includes(part.node.id));
	if (parts.length === 0) return sheet;
	return { ...sheet, boards: [layOutBoard(first, parts, nodes, wires)], hasAutoLayouted: true };
}

/** Puts schematic parts on a board, moving them off any other. `'new'` makes the board first. */
export function assignToBoard(
	sheet: BoardSheet,
	nodeIds: string[],
	boardId: string,
	nodes: DiagramNode[],
	wires: DiagramWire[],
	options: { newBoardName?: string } = {}
): { sheet: BoardSheet; boardId: string; count: number } {
	let next = sheet;
	let target = boardId;
	if (boardId === 'new' || !boardById(sheet, boardId)) {
		const made = addBoard(next, options.newBoardName ? { name: options.newBoardName } : {});
		next = made.sheet;
		target = made.board.id;
	}
	const placed = placedNodes(next);
	const wanted = new Set(nodeIds);
	const parts = classifyParts(nodes, wires).filter((part) => wanted.has(part.node.id));
	const moving = parts.flatMap((part) => placed.get(part.node.id)?.item.id ?? []);
	const fresh = parts.filter((part) => !placed.has(part.node.id)).map((part) => itemFromPart(part));
	next = moveItemsToBoard(next, moving, target);
	next = addItemsToBoard(next, target, fresh);
	next = { ...next, activeBoardId: target, skippedNodeIds: next.skippedNodeIds.filter((id) => !nodeIds.includes(id)) };
	return { sheet: next, boardId: target, count: parts.length };
}

/** Takes parts off every board, without marking them as skipped. */
export function removeFromBoards(sheet: BoardSheet, nodeIds: string[]): BoardSheet {
	const ids = new Set(itemIdsForNodes(sheet, nodeIds));
	if (ids.size === 0) return sheet;
	return {
		...sheet,
		boards: sheet.boards.map((board) => (board.items.some((item) => ids.has(item.id)) ? { ...board, items: board.items.filter((item) => !ids.has(item.id)) } : board))
	};
}

/**
 * Makes a board from a schematic zone, moving its parts off any other board. Running it again adds
 * whatever has since gone into the zone.
 */
export function boardFromZone(sheet: BoardSheet, zone: DiagramNode, nodes: DiagramNode[], wires: DiagramWire[]) {
	if (zone.type !== 'area') return null;
	const inside = new Set(zoneContents(nodes, zone.id));
	const skipped = new Set(sheet.skippedNodeIds);
	const parts = classifyParts(nodes, wires).filter((part) => inside.has(part.node.id) && part.kind === 'board' && !skipped.has(part.node.id));
	const existing = sheet.boards.find((board) => board.fromZoneId === zone.id);
	if (existing) {
		const missing = parts.filter((part) => !existing.items.some((item) => item.diagramNodeId === part.node.id)).map((part) => part.node.id);
		return { ...assignToBoard(sheet, missing, existing.id, nodes, wires), existed: true };
	}
	const label = plainLabel(zone);
	const name = label === zone.type || label === zone.componentId ? 'Zone' : label;
	const taken = new Set(itemIdsForNodes(sheet, parts.map((part) => part.node.id)));
	const without = taken.size ? { ...sheet, boards: sheet.boards.map((board) => ({ ...board, items: board.items.filter((item) => !taken.has(item.id)) })) } : sheet;
	const made = addBoard(without, { name: uniqueBoardName(without, name), fromZoneId: zone.id });
	const laidOut = parts.length > 0 ? layOutBoard(made.board, parts, nodes, wires) : made.board;
	return {
		sheet: { ...made.sheet, boards: made.sheet.boards.map((board) => (board.id === laidOut.id ? laidOut : board)), activeBoardId: laidOut.id },
		boardId: laidOut.id,
		count: parts.length,
		existed: false
	};
}
