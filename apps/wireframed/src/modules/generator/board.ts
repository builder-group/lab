import type { CatalogPort, PaletteEntry } from '@/modules/catalog';
import { createNode, snapToGrid } from '@/modules/diagram/operations';
import type { DiagramNode, Point } from '@/modules/diagram/types';
import { blockWidth, boardBlock, feedsOwnWay, newBoardDevice, wayDevices, type BoardDevice } from '@/modules/diagram/board';

export { BOARD_DEVICE_TYPES, canAddDevice, feedsOwnWay as hasOwnWay, MAX_BOARD_DEVICES, newBoardDevice as makeBoardDevice, SPD_TYPES, TRIP_CURVES, wayNumbers } from '@/modules/diagram/board';
export type { BoardDevice as BoardListDevice, BoardDeviceType } from '@/modules/diagram/board';

/** What a new board starts with. */
export function defaultBoardDevices(): BoardDevice[] {
	return [
		{ ...newBoardDevice('isolator'), label: 'Main switch' },
		newBoardDevice('rcd'),
		{ ...newBoardDevice('mcb'), label: 'Sockets' },
		{ ...newBoardDevice('mcb'), label: 'Lights', ratedCurrent: '6 A' }
	];
}

const isBreaker = (device: BoardDevice): boolean => device.type === 'mcb' || device.type === 'rcbo';

/** With no main switch on a list, and nothing but devices that can't feed a board, one gets added when the cover comes off. */
export function willFitMainSwitch(devices: BoardDevice[], wiredWays = 0): boolean {
	if (devices.some((device) => device.type === 'isolator')) return false;
	const rcds = devices.filter((device) => device.type === 'rcd');
	if (rcds.some((device) => !feedsOwnWay(device, devices))) return false;
	return !(rcds.length === 1 && wiredWays === 0 && !devices.some(isBreaker));
}

export function deviceSummary(device: BoardDevice): string {
	const parts =
		device.type === 'mcb'
			? [device.ratedCurrent, device.tripCurve]
			: device.type === 'rcbo'
				? [device.ratedCurrent, device.tripCurve, device.residualCurrent]
				: device.type === 'rcd'
					? [device.ratedCurrent, device.residualCurrent]
					: device.type === 'spd'
						? [device.spdType]
						: [device.ratedCurrent];
	return parts.filter(Boolean).join(' · ');
}

const SHORT_SIDE_PORTS = ['L', 'N', 'PE'];

/**
 * A board with its cover on, drawn as one block: its devices on the rail, a set of terminals for
 * each circuit, its supply on top and an earth stud. Ways that don't fit along the bottom go up the sides.
 */
export function coveredBoard(entry: PaletteEntry, devices: BoardDevice[], center: Point): DiagramNode {
	const made = createNode(entry, center);
	const ways = wayDevices(devices).map(() => SHORT_SIDE_PORTS.map((type): CatalogPort => ({ id: crypto.randomUUID(), type, side: 'bottom', offset: 0.5, role: 'out' })));
	const empty: DiagramNode = {
		...made,
		width: blockWidth([], made.data),
		ports: [...made.ports.filter((port) => port.role === 'in'), ...ways.flat().map((port, index) => ({ ...port, ordinal: Math.floor(index / SHORT_SIDE_PORTS.length) + 1 }))],
		data: { ...made.data, consumerUnitDevices: [] }
	};
	const { block } = boardBlock(empty, devices, []);
	return { ...block, x: snapToGrid(center.x - block.width / 2), y: snapToGrid(center.y - block.height / 2) };
}
