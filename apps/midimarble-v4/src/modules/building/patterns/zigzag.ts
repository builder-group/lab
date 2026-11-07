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
	glyph: {
		guide: 'M15 6 L33 12 L15 18 L33 24 L15 30',
		marks: ['M9 8 L19 5', 'M9 20 L19 17', 'M9 32 L19 29', 'M29 11 L39 14', 'M29 23 L39 26'],
		markWidth: 2
	},
	fit: (input, world) => fitBarPattern('zigzag', input, world)
};
