import type { Page } from '@playwright/test';

export interface TOverlapCounts {
	labels: number;
	/** Two labels on each other */
	labelLabel: number;
	/** A label with a line through it that isn't its own */
	labelWire: number;
	examples: string[];
}

/** What's where on the page: a label by what it belongs to, in pixels */
export type TLabelSpots = Record<string, { x: number; y: number; width: number; text: string }>;

/**
 * Counts what the board's words lie on, from where they're drawn on the page. It looks at the page and not at the layout's own
 * boxes, so whatever a layout believes, what's counted is what a person sees. Only what's in the canvas's view counts.
 */
export async function overlapsInView(page: Page): Promise<TOverlapCounts> {
	return page.evaluate(() => {
		const SELECTOR = '[data-testid=part-name],[data-testid=tiny-part-name],[data-testid=part-under],[data-testid=run-size],[data-testid^=frame-label-],[data-testid=note-mark]';
		const cx = window.__yadoriCanvas;
		const scene = cx.$scene.value;
		const canvas = document.querySelector('[data-testid=canvas]')?.getBoundingClientRect();
		if (scene == null || canvas == null) {
			return { labels: 0, labelLabel: 0, labelWire: 0, examples: [] };
		}
		const { x: cameraX, y: cameraY, zoom } = cx.$camera.value;
		const inPage = (point: { x: number; y: number }): { x: number; y: number } => ({ x: canvas.left + cameraX + point.x * zoom, y: canvas.top + cameraY + point.y * zoom });
		const isInView = (box: DOMRect): boolean => box.right > canvas.left && box.left < canvas.right && box.bottom > canvas.top && box.top < canvas.bottom;
		const labels = [...document.querySelectorAll<HTMLElement>(SELECTOR)].flatMap((element) => {
			const box = element.getBoundingClientRect();
			return box.width > 0 && isInView(box) ? [{ box, text: element.textContent, kind: element.dataset['testid'] ?? '' }] : [];
		});
		const marks = [...document.querySelectorAll<HTMLElement>('[data-testid=check-pin] > span, [data-testid=check-pin-cluster]')].flatMap((element) => {
			const box = element.getBoundingClientRect();
			return box.width > 0 && isInView(box) ? [{ box, text: 'mark', kind: 'mark' }] : [];
		});
		const examples: string[] = [];
		let labelLabel = 0;
		const all = [...labels, ...marks];
		all.forEach((a, index) => {
			for (const b of all.slice(index + 1)) {
				const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
				const down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
				if (across > 1.5 && down > 1.5 && !(a.kind === 'mark' && b.kind === 'mark')) {
					labelLabel += 1;
					if (examples.length < 12) {
						examples.push(`${a.text ?? ''} / ${b.text ?? ''}`);
					}
				}
			}
		});
		const wires = scene.runs.map((run) => run.drawn.map(inPage));
		const crosses = (wire: { x: number; y: number }[], box: DOMRect): boolean => {
			for (let index = 0; index < wire.length - 1; index++) {
				const a = wire[index] as { x: number; y: number };
				const b = wire[index + 1] as { x: number; y: number };
				if (Math.max(a.x, b.x) > box.left + 1 && Math.min(a.x, b.x) < box.right - 1 && Math.max(a.y, b.y) > box.top + 1 && Math.min(a.y, b.y) < box.bottom - 1) {
					return true;
				}
			}
			return false;
		};
		let labelWire = 0;
		for (const { box, text, kind } of labels) {
			let through = wires.filter((wire) => crosses(wire, box)).length;
			// A size lies on its own line, so that one doesn't count
			if (kind === 'run-size') {
				through = Math.max(0, through - 1);
			}
			labelWire += through;
			if (through > 0 && examples.length < 24) {
				examples.push(`${text ?? ''} crossed by ${String(through)}`);
			}
		}
		return { labels: labels.length, labelLabel, labelWire, examples };
	});
}

/** Walks the board in steps of the view, adding up what's in each, at this zoom */
export async function overlapsAcrossBoard(page: Page, zoom: number): Promise<TOverlapCounts> {
	const stops = await page.evaluate((wanted) => {
		const cx = window.__yadoriCanvas;
		const scene = cx.$scene.value;
		const boxes = [...(scene?.placements ?? []).map((item) => ({ x: item.placement.x, y: item.placement.y })), ...(scene?.runs ?? []).flatMap((run) => run.drawn)];
		const left = Math.min(...boxes.map((box) => box.x));
		const right = Math.max(...boxes.map((box) => box.x));
		const top = Math.min(...boxes.map((box) => box.y));
		const bottom = Math.max(...boxes.map((box) => box.y));
		const { width, height } = cx.$viewport.value;
		const stepX = width / wanted;
		const stepY = height / wanted;
		const spots: { x: number; y: number }[] = [];
		for (let y = top + stepY / 2 - 80 / wanted; y - stepY / 2 < bottom; y += stepY) {
			for (let x = left + stepX / 2 - 80 / wanted; x - stepX / 2 < right; x += stepX) {
				spots.push({ x, y });
			}
		}
		return spots;
	}, zoom);
	const total: TOverlapCounts = { labels: 0, labelLabel: 0, labelWire: 0, examples: [] };
	for (const stop of stops) {
		await page.evaluate(
			({ wanted, at }) => {
				const cx = window.__yadoriCanvas;
				const { width, height } = cx.$viewport.value;
				cx.setCamera({ zoom: wanted, x: width / 2 - at.x * wanted, y: height / 2 - at.y * wanted });
			},
			{ wanted: zoom, at: stop }
		);
		await page.waitForTimeout(220);
		const counts = await overlapsInView(page);
		total.labels += counts.labels;
		total.labelLabel += counts.labelLabel;
		total.labelWire += counts.labelWire;
		total.examples.push(...counts.examples);
	}
	return total;
}

/** Where each part's name and each connection's size stands on the board, whatever the view. Pixels, from the camera's origin. */
export async function labelSpots(page: Page): Promise<TLabelSpots> {
	return page.evaluate(() => {
		const { x: cameraX, y: cameraY } = window.__yadoriCanvas.$camera.value;
		const canvas = document.querySelector('[data-testid=canvas]')?.getBoundingClientRect();
		const spots: TLabelSpots = {};
		for (const element of document.querySelectorAll<HTMLElement>('[data-label-of]')) {
			const box = element.getBoundingClientRect();
			spots[element.dataset['labelOf'] as string] = { x: box.x - (canvas?.left ?? 0) - cameraX, y: box.y - (canvas?.top ?? 0) - cameraY, width: box.width, text: element.textContent };
		}
		return spots;
	});
}
