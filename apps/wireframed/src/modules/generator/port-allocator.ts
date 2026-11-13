import type { CatalogPort, PortSide } from '@/modules/catalog';
import type { DiagramNode } from '@/modules/diagram/types';
import type { PlanPortRef } from './plan';

const PORT_SPACING = 24;
const MINT_SIDES: PortSide[] = ['bottom', 'top', 'right'];
const MINT_MARGIN = 3;

const sameType = (a: { type: string }, b: { type: string }): boolean =>
	(a.type === 'L1' ? 'L' : a.type) === (b.type === 'L1' ? 'L' : b.type);

const isInput = (port: CatalogPort): boolean => port.role === 'in' || port.role === 'bat';
const isBusbar = (port: CatalogPort): boolean => port.role === 'bus' || (port.type === 'PE' && port.role === undefined);

/** Spreads a side's ports evenly. Used after adding ports, which breaks the old spacing. */
export function spreadSide(node: DiagramNode, side: PortSide, spreads: (port: CatalogPort) => boolean = () => true): void {
	// In place: the allocator counts uses per port object.
	const onSide = node.ports.filter((port) => port.side === side && spreads(port));
	onSide.forEach((port, index) => {
		port.offset = (index + 1) / (onSide.length + 1);
	});
}

function sideCapacity(node: DiagramNode, side: PortSide): number {
	const length = side === 'top' || side === 'bottom' ? node.width : node.height;
	return Math.floor(length / PORT_SPACING);
}

interface Way {
	positive: CatalogPort;
	negative: CatalogPort | undefined;
}

/**
 * Picks which port each planned connection lands on, adding ports where a board can grow.
 * Nodes are mutated while a system is being built, so call this before they're shared.
 */
export class PortAllocator {
	private readonly uses = new Map<CatalogPort, number>();
	private readonly ways = new Map<string, Map<number, Way>>();
	private readonly mintedSides = new Map<string, PortSide>();
	private minted = 0;

	constructor(
		private readonly mintable: Set<string>,
		private readonly studded: Set<string>,
		private readonly wayCounts: Map<string, number>
	) {}

	use(port: CatalogPort): void {
		this.uses.set(port, this.count(port) + 1);
	}

	private count(port: CatalogPort): number {
		return this.uses.get(port) ?? 0;
	}

	private nextId(): string {
		this.minted += 1;
		return `minted-${this.minted}`;
	}

	/** Any port of a type: an unused one, preferring a side; otherwise the least used. */
	any(node: DiagramNode, ref: { type: string }, preferredSide?: PortSide): CatalogPort | undefined {
		const matching = node.ports.filter((port) => sameType(port, ref));
		const unused = matching.filter((port) => this.count(port) === 0);
		const onSide = preferredSide ? unused.find((port) => port.side === preferredSide) : undefined;
		const free = onSide ?? unused[0];
		if (free) return free;
		const [first] = matching;
		if (first && this.studded.has(node.id)) {
			const stud: CatalogPort = { id: this.nextId(), type: first.type, side: first.side, offset: 0.5 };
			node.ports = [...node.ports, stud];
			spreadSide(node, first.side);
			return node.ports.find((port) => port.id === stud.id);
		}
		const load = (port: CatalogPort): number =>
			this.count(port) * 2 + (preferredSide && port.side !== preferredSide ? 1 : 0);
		return [...matching].sort((a, b) => load(a) - load(b))[0];
	}

	resolve(node: DiagramNode, ref: PlanPortRef, preferredSide?: PortSide): CatalogPort | undefined {
		const matching = node.ports.filter((port) => sameType(port, ref));
		if (matching.length === 0) return undefined;
		const inSlot = (ports: CatalogPort[]): CatalogPort | undefined =>
			ref.slot === undefined ? undefined : ports.find((port) => (port.ordinal ?? 1) === ref.slot);
		const withRole = (role: string): CatalogPort | undefined => matching.find((port) => port.role === role);
		const outs = matching.filter((port) => port.role === 'out');
		const bars = matching.filter(isBusbar);
		switch (ref.hint) {
			case 'in':
			case 'ac-in':
				return inSlot(matching.filter((port) => port.role === 'in')) ?? withRole('in') ?? matching[0];
			case 'out': {
				const slot = ref.slot ?? 1;
				const exact = outs.length > 0 ? outs.find((port) => (port.ordinal ?? 1) === slot) : bars[slot - 1];
				if (exact) return exact;
				if (ref.slot !== undefined && this.mintable.has(node.id)) return this.mintOutput(node, ref, slot);
				return outs[outs.length - 1] ?? bars[bars.length - 1] ?? matching[matching.length - 1];
			}
			case 'battery-side':
				return inSlot(matching.filter((port) => port.role === 'bat')) ?? withRole('bat') ?? withRole('out') ?? matching[0];
			case 'load-side':
				return withRole('load') ?? matching[0];
			case 'sense':
				return matching.find((port) => port.type === 'SENSE') ?? matching[0];
			case 'ac-out':
				return outs.find((port) => (port.ordinal ?? 1) === 1) ?? outs[0] ?? matching[matching.length - 1];
			case 'way':
				return this.way(node, ref);
			default:
				return inSlot(matching) ?? this.any(node, ref, preferredSide);
		}
	}

	private mintOutput(node: DiagramNode, ref: { type: string }, slot: number): CatalogPort | undefined {
		const key = `${node.id}:${slot}`;
		let side = this.mintedSides.get(key);
		if (!side) {
			const portsOn = (candidate: PortSide): number => node.ports.filter((port) => port.side === candidate).length;
			side = MINT_SIDES.find((candidate) => portsOn(candidate) + MINT_MARGIN <= sideCapacity(node, candidate)) ?? 'right';
			this.mintedSides.set(key, side);
		}
		const matching = (): CatalogPort[] => node.ports.filter((port) => sameType(port, ref));
		const usesBars =
			(ref.type === 'N' || ref.type === 'PE') && matching().some(isBusbar) && !matching().some((port) => port.role === 'out');
		const found = (): CatalogPort | undefined =>
			usesBars ? matching().filter(isBusbar)[slot - 1] : matching().find((port) => port.role === 'out' && (port.ordinal ?? 1) === slot);
		while (!found()) {
			const outCount = matching().filter((port) => port.role === 'out').length;
			const port: CatalogPort = {
				id: this.nextId(),
				type: ref.type,
				side,
				offset: 0.5,
				...(usesBars ? (ref.type === 'N' ? { role: 'bus' } : {}) : { role: 'out', ordinal: outCount + 1 })
			};
			node.ports = [...node.ports, port];
		}
		// A board's earth stud is the one port the catalogue gives a set place, so ways don't move it.
		spreadSide(node, side, (port) => port.type !== 'GND');
		return found();
	}

	private way(node: DiagramNode, ref: PlanPortRef): CatalogPort | undefined {
		const slot = ref.slot ?? 1;
		let nodeWays = this.ways.get(node.id);
		if (!nodeWays) {
			nodeWays = new Map();
			this.ways.set(node.id, nodeWays);
		}
		let way = nodeWays.get(slot);
		if (!way) {
			way = this.column(node, slot) ?? this.firstFree(node, nodeWays);
			if (!way) return undefined;
			nodeWays.set(slot, way);
		}
		return ref.type === 'DC+' ? way.positive : way.negative;
	}

	/** A fuse box's ways run down its sides, with each way's negative beside its positive. */
	private column(node: DiagramNode, slot: number): Way | undefined {
		const positives = node.ports.filter((port) => port.type === 'DC+' && !isInput(port));
		const negatives = node.ports.filter((port) => port.type === 'DC-' && !isInput(port));
		const sides = [...new Set(positives.map((port) => port.side))];
		if (sides.length === 0) return undefined;
		const locate = (way: number) => ({
			side: sides[(way - 1) % sides.length] as PortSide,
			index: Math.floor((way - 1) / sides.length)
		});
		const onSide = (ports: CatalogPort[], side: PortSide, index: number): CatalogPort | undefined =>
			ports.filter((port) => port.side === side)[index];
		const { side, index } = locate(slot);
		const positive = onSide(positives, side, index);
		if (!positive) return undefined;
		const offSide = negatives.filter((port) => !sides.includes(port.side));
		if (side === 'left' || side === 'right') {
			const total = this.wayCounts.get(node.id) ?? positives.length;
			const waysHere = Array.from({ length: total }, (_, way) => locate(way + 1)).filter(
				(way) => way.side === side && onSide(positives, way.side, way.index)
			).length;
			const distance = (port: CatalogPort): number => port.offset - 0.5;
			const nearby = offSide
				.filter((port) => (side === 'left' ? distance(port) < 0 : distance(port) > 0))
				.sort((a, b) => Math.abs(distance(a)) - Math.abs(distance(b)));
			const sameSide = negatives.filter((port) => port.side === side);
			const overflow = Math.min(Math.max(0, waysHere - sameSide.length), nearby.length);
			return { positive, negative: index < overflow ? nearby[index] : sameSide[index - overflow] };
		}
		const negative = onSide(negatives, side, index);
		if (negative) return { positive, negative };
		let missing = 0;
		for (let way = 1; way < slot; way += 1) {
			const location = locate(way);
			if (onSide(positives, location.side, location.index) && !onSide(negatives, location.side, location.index)) missing += 1;
		}
		return { positive, negative: offSide[missing] };
	}

	private firstFree(node: DiagramNode, ways: Map<number, Way>): Way | undefined {
		const taken = new Set([...ways.values()].flatMap((way) => [way.positive.id, way.negative?.id]));
		const positives = node.ports.filter((port) => port.type === 'DC+' && !isInput(port) && !taken.has(port.id));
		const negatives = node.ports.filter((port) => port.type === 'DC-' && !isInput(port) && !taken.has(port.id));
		for (const side of new Set(positives.map((port) => port.side))) {
			const positive = positives.find((port) => port.side === side);
			const negative = negatives.find((port) => port.side === side);
			if (positive && negative) return { positive, negative };
		}
		const [first] = positives;
		return first ? { positive: first, negative: negatives.find((port) => port.side === first.side) ?? negatives[0] } : undefined;
	}
}
