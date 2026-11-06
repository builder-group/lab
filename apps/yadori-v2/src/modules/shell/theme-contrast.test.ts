import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type TRgba = [number, number, number, number];
type TTokens = Record<string, string>;

const CSS = readFileSync(new URL('../../../docs/design-tokens.css', import.meta.url), 'utf8');

function block(selector: string): TTokens {
	const start = CSS.indexOf(`${selector} {`);
	if (start < 0) {
		throw new Error(`No block for ${selector}`);
	}
	const body = CSS.slice(start + selector.length + 2, CSS.indexOf('}', start));
	return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1] as string, (match[2] as string).trim()]));
}

const THEME_SELECTORS: Record<string, [string, string]> = {
	native: [":root,\n:root[data-theme='native']", ":root[data-theme='native'][data-scheme='dark']"],
	grounded: [":root[data-theme='grounded']", ":root[data-theme='grounded'][data-scheme='dark']"],
	neutral: [":root[data-theme='neutral']", ":root[data-theme='neutral'][data-scheme='dark']"]
};

function tokens(theme: string, isDark: boolean): TTokens {
	const selectors = THEME_SELECTORS[theme] as [string, string];
	return { ...block(':root'), ...(isDark ? block(":root[data-scheme='dark']") : {}), ...block(selectors[isDark ? 1 : 0]) };
}

function parse(value: string): TRgba {
	const hex = /^#([0-9a-f]{6})$/i.exec(value);
	if (hex != null) {
		const number = Number.parseInt(hex[1] as string, 16);
		return [(number >> 16) & 255, (number >> 8) & 255, number & 255, 1];
	}
	const rgb = /^rgb\((\d+) (\d+) (\d+)(?: \/ (\d+)%)?\)$/.exec(value);
	if (rgb != null) {
		return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] != null ? Number(rgb[4]) / 100 : 1];
	}
	throw new Error(`Can't read the colour ${value}`);
}

function over(top: TRgba, under: TRgba): TRgba {
	const [r, g, b, a] = top;
	return [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a), 1];
}

function luminance([r, g, b]: TRgba): number {
	const channel = (value: number): number => {
		const unit = value / 255;
		return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(one: TRgba, other: TRgba): number {
	const [a, b] = [luminance(one) + 0.05, luminance(other) + 0.05];
	return Math.max(a, b) / Math.min(a, b);
}

/** A kind's line as the browser paints it: OKLCH to sRGB, with the chroma drawn in until it fits */
function oklch(l: number, c: number, hue: number): TRgba {
	const toLinear = (chroma: number): [number, number, number] => {
		const a = chroma * Math.cos((hue * Math.PI) / 180);
		const b = chroma * Math.sin((hue * Math.PI) / 180);
		const lp = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
		const mp = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
		const sp = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
		return [4.0767416621 * lp - 3.3077115913 * mp + 0.2309699292 * sp, -1.2684380046 * lp + 2.6097574011 * mp - 0.3413193965 * sp, -0.0041960863 * lp - 0.7034186147 * mp + 1.707614701 * sp];
	};
	let chroma = c;
	let linear = toLinear(chroma);
	while (chroma > 0 && linear.some((value) => value < 0 || value > 1)) {
		chroma -= 0.005;
		linear = toLinear(chroma);
	}
	const gamma = (value: number): number => 255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);
	return [gamma(linear[0]), gamma(linear[1]), gamma(linear[2]), 1];
}

const BASE_PACK_HUES = [28, 55, 85, 125, 190, 235, 300];

const ALL = Object.keys(THEME_SELECTORS).flatMap((theme) => [
	{ theme, isDark: false, name: `${theme} light` },
	{ theme, isDark: true, name: `${theme} dark` }
]);

describe('the themes', () => {
	it('should all state the same colours', () => {
		const names = (tokenSet: TTokens): string[] => Object.keys(tokenSet).sort();
		const expected = names(tokens('native', false));
		for (const { theme, isDark } of ALL) {
			expect(names(tokens(theme, isDark))).toEqual(expected);
		}
	});

	it.each(ALL)('$name should meet the contrast limits', ({ theme, isDark }) => {
		const t = tokens(theme, isDark);
		const color = (name: string): TRgba => parse(t[`--${name}`] as string);
		const window = color('color-window');
		const panel = color('color-panel');
		const bench = color('color-bench');
		const canvas = color('color-canvas');
		const control = color('color-control');
		const sidebar = over(color('color-sidebar'), window);
		const surfaces: [string, TRgba][] = [
			['canvas', canvas],
			['bench', bench],
			['panel', panel],
			['control', control],
			['sidebar', sidebar],
			['selected row', over(color('color-accent-tint'), panel)],
			['ruler band', over(color('color-accent-tint'), bench)],
			['hovered row', over(color('color-hover'), panel)],
			['size unknown box', color('art-unknown-fill')]
		];
		const failures: string[] = [];
		const check = (what: string, one: TRgba, other: TRgba, limit: number): void => {
			const ratio = contrast(one, other);
			if (ratio < limit) {
				failures.push(`${what}: ${ratio.toFixed(2)} under ${String(limit)}`);
			}
		};

		// Text, AA
		for (const [name, surface] of surfaces) {
			check(`ink on ${name}`, color('color-ink'), surface, 4.5);
			check(`ink 2 on ${name}`, color('color-ink-2'), surface, 4.5);
			check(`ink 3 on ${name}`, color('color-ink-3'), surface, 4.5);
		}
		for (const [name, surface] of [['canvas', canvas], ['panel', panel], ['control', control]] as [string, TRgba][]) {
			check(`accent as text on ${name}`, color('color-accent-strong'), surface, 4.5);
			check(`warning as text on ${name}`, color('color-warning'), surface, 4.5);
		}
		check('error as text on panel', color('color-error'), panel, 4.5);
		check('guide numbers on canvas', color('color-guide'), canvas, 4.5);
		check('text on accent', color('color-on-accent'), color('color-accent'), 4.5);
		check('text on error', color('color-on-error'), color('color-error'), 4.5);
		check('tooltip text', color('color-on-ink'), color('color-ink'), 4.5);

		// Meaningful marks, 3:1
		for (const [name, surface] of surfaces) {
			check(`error mark on ${name}`, color('color-error'), surface, 3);
			check(`warning mark on ${name}`, color('color-warning'), surface, 3);
			check(`not verified mark on ${name}`, color('color-not-verified'), surface, 3);
			check(`focus ring on ${name}`, color('color-accent-strong'), surface, 3);
		}
		check('size unknown dashes on its box', color('color-ink-3'), color('art-unknown-fill'), 3);
		check('size unknown dashes on the canvas', color('color-ink-3'), canvas, 3);

		// Connections and ports, on the canvas. A port keeps a keyline in the canvas colour wherever it sits.
		for (const hue of BASE_PACK_HUES) {
			check(`line of hue ${String(hue)}`, oklch(Number(t['--kind-line-l']), Number(t['--kind-line-c']), hue), canvas, 3);
		}
		check('dark neutral line', color('kind-neutral-dark'), canvas, 3);
		check('mid neutral line', color('kind-neutral-mid'), canvas, 3);

		// Selection: the core and casing are far enough apart that one of them holds on anything under it
		check('selection core against its casing', color('color-selection'), color('color-selection-casing'), 9);
		const under: [string, TRgba][] = [
			['canvas', canvas],
			...['steel', 'steel-shade', 'brass', 'brass-shade', 'plastic', 'plastic-shade', 'black', 'black-shade', 'plate', 'plate-shade', 'accent', 'accent-shade'].map((name): [string, TRgba] => [`drawn ${name}`, color(`art-${name}`)])
		];
		for (const [name, surface] of under) {
			const best = Math.max(contrast(color('color-selection'), surface), contrast(color('color-selection-casing'), surface));
			if (best < 3) {
				failures.push(`selection on ${name}: ${best.toFixed(2)}`);
			}
		}

		expect(failures).toEqual([]);
	});
});

describe('colours in the code', () => {
	const SRC = new URL('../../', import.meta.url).pathname;
	const COLOUR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\[color:(?:white|black)\]|\b(?:bg|text|border|fill|stroke)-(?:white|black|red|green|blue|yellow|amber|gray|zinc|neutral|slate|stone)\b/;
	// Rings on a part's drawing in an image only an agent sees: never on screen, so they stay one colour on the white of a drawing
	const ALLOWED = new Set(['modules/mcp/mcp-tools.ts']);

	function sourceFiles(folder: string): string[] {
		return readdirSync(folder).flatMap((name) => {
			const path = join(folder, name);
			if (statSync(path).isDirectory()) {
				return name === 'wasm' ? [] : sourceFiles(path);
			}
			return /\.tsx?$/.test(name) && !/\.test\.|\.gen\./.test(name) ? [path] : [];
		});
	}

	it('should only come from the tokens', () => {
		const offenders = sourceFiles(SRC)
			.filter((path) => !ALLOWED.has(path.slice(SRC.length)))
			.flatMap((path) =>
				readFileSync(path, 'utf8')
					.split('\n')
					.flatMap((line, index) => (COLOUR.test(line.replace(/rgba\(0, 0, 0, 0\)/, '')) ? [`${path.slice(SRC.length)}:${String(index + 1)} ${line.trim()}`] : []))
			);

		expect(offenders).toEqual([]);
	});
});
