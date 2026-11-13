import type { CatalogPort } from '@/modules/catalog';
import { isChassisPart } from '@/modules/diagram/wire-style';
import data from './port-tooltips.json';

// What a port's tooltip says.

const TABLE = data.table as Record<string, string>;
const WORDS = data.words as Record<string, string>;
const word = (key: string): string => WORDS[key] ?? '';
const LIVE = new Set(['L', 'L1', 'L2', 'L3']);

/** Which three-phase or split-phase leg a live port is, or else what it connects to. */
export function portTooltipText(componentId: string, port: Pick<CatalogPort, 'type' | 'custom'>, nodePorts: Pick<CatalogPort, 'type' | 'custom'>[]): string {
	const type = port.custom ? undefined : port.type;
	const has = (wanted: string) => nodePorts.some((other) => !other.custom && other.type === wanted);
	const isLive = !!type && LIVE.has(type);
	if (isLive && has('L3')) return word('portTooltip.threePhase').replaceAll('{n}', type === 'L2' ? '2' : type === 'L3' ? '3' : '1');
	if (isLive && has('L2') && type !== 'L3') return word(type === 'L2' ? 'portTooltip.splitPhaseL2' : 'portTooltip.splitPhaseL1');
	if (type === 'GND' && isChassisPart(componentId)) return word('portTooltip.connect.chassisGround');
	return word((type ? TABLE[type] : undefined) ?? 'portTooltip.connect.compatible');
}

/** The hint for moving a port, which a touch screen has no use for. */
export function portMoveHint(): string | null {
	if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(hover: none) and (pointer: coarse)').matches) return null;
	const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
	return word('portTooltip.dragHint').replace('{key}', isMac ? '⌥ Option' : 'Alt');
}
