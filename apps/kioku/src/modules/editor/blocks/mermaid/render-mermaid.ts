import type { Mermaid } from 'mermaid';
import { errorMessage } from '@/lib';

/**
 * Renders Mermaid source to an SVG string. Mermaid loads the first time a diagram comes near the screen, and
 * takes its colors from the app's tokens at the time of the render, so a diagram matches the theme it was drawn
 * in: nodes are cards with a hairline on the panel.
 */
export async function renderMermaid(source: string): Promise<TMermaidResult> {
	const mermaid = await loadMermaid();
	mermaid.initialize({
		startOnLoad: false,
		securityLevel: 'strict',
		theme: 'base',
		fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif',
		// Sequence diagrams size their text and boxes apart from the theme; these are compact at 13px
		sequence: {
			actorFontSize: 13,
			messageFontSize: 13,
			noteFontSize: 13,
			width: 120,
			height: 40,
			boxMargin: 8,
			actorMargin: 40
		},
		themeVariables: themeVariables()
	});
	try {
		const { svg } = await mermaid.render(`kioku-mermaid-${nextId++}`, source);
		return { svg };
	} catch (error) {
		return { error: errorMessage(error) };
	}
}

export type TMermaidResult =
	{ svg: string; error?: undefined } | { svg?: undefined; error: string };

let mermaidLoad: Promise<Mermaid> | null = null;
let nextId = 1;

function loadMermaid(): Promise<Mermaid> {
	mermaidLoad ??= import('mermaid').then((module) => module.default);
	return mermaidLoad;
}

/** Mermaid's theme from the app's tokens; it needs hex colors, so alpha tokens are laid over their surface */
function themeVariables(): Record<string, string> {
	const panel = tokenColor('var(--base-200)');
	const card = tokenColor('var(--base-100)', panel);
	const text = tokenColor('var(--base-content)', card);
	const muted = tokenColor('var(--muted)', panel);
	const line = tokenColor('var(--subtle)', panel);
	const border = tokenColor('color-mix(in oklab, var(--base-content) 17%, transparent)', card);
	const fill = tokenColor('color-mix(in oklab, var(--base-content) 7%, transparent)', panel);
	return {
		background: panel,
		fontSize: '13px',
		primaryColor: card,
		primaryTextColor: text,
		primaryBorderColor: border,
		secondaryColor: fill,
		tertiaryColor: panel,
		mainBkg: card,
		nodeBorder: border,
		lineColor: line,
		textColor: text,
		titleColor: text,
		clusterBkg: fill,
		clusterBorder: border,
		edgeLabelBackground: panel,
		actorBkg: card,
		actorBorder: border,
		actorTextColor: text,
		actorLineColor: border,
		signalColor: line,
		signalTextColor: muted,
		labelBoxBkgColor: card,
		labelBoxBorderColor: border,
		labelTextColor: text,
		loopTextColor: muted,
		noteBkgColor: card,
		noteBorderColor: border,
		noteTextColor: text,
		activationBkgColor: fill,
		activationBorderColor: border
	};
}

/** A token's color as hex, laid over `under` when it has alpha */
function tokenColor(color: string, under = '#ffffff'): string {
	// An element resolves the roles' `var()` and `color-mix()` into one color
	const probe = document.createElement('span');
	probe.style.color = color;
	document.body.append(probe);
	const value = getComputedStyle(probe).color;
	probe.remove();
	const canvas = document.createElement('canvas');
	canvas.width = 1;
	canvas.height = 1;
	const context = canvas.getContext('2d', { willReadFrequently: true });
	if (context == null) {
		return under;
	}
	context.fillStyle = under;
	context.fillRect(0, 0, 1, 1);
	context.fillStyle = value;
	context.fillRect(0, 0, 1, 1);
	const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
	return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}
