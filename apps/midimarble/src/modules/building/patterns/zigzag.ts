import type { TPatternDefinition } from './contract';
import { ZIGZAG_WIDTH } from './fit-bars';
import { fitBarPattern } from './fit-bar-pattern';

export const zigzag: TPatternDefinition = {
	label: 'Zigzag',
	title: 'Two columns: the marble crosses between them on every note',
	takes: 'notes',
	defaults: { width: ZIGZAG_WIDTH, bounce: 0.5 },
	widthRange: { min: 0.08, max: 0.26 },
	// Half a 9 cm bar per note, the reference's drop: its same-column step of about one bar. The bars passing under the
	// one above add to it where they must
	drop: 0.045,
	fit: (input, world) => fitBarPattern('zigzag', input, world)
};
