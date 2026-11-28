// @vitest-environment happy-dom
import { defaultValueCtx, Editor, rootCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { afterEach, describe, expect, it } from 'vitest';
import { blockEditorPlugins, BlockPortals, type TBlockHost } from '../blocks';
import { pageMarks } from './page-marks';

// The page editor's rendering, without Crepe's views, marking `after` against `before`
async function render(before: string, after: string): Promise<HTMLElement> {
	const root = document.createElement('div');
	document.body.append(root);
	const host: TBlockHost = {
		openLink: () => undefined,
		watchLinkIcon: () => () => undefined,
		DatabaseView: () => null
	};
	const editor = Editor.make()
		.config((ctx) => {
			ctx.set(rootCtx, root);
			ctx.set(defaultValueCtx, after);
		})
		.use(commonmark)
		.use(gfm)
		.use(blockEditorPlugins({ host, portals: new BlockPortals() }))
		.use(pageMarks(before));
	editors.push(editor);
	await editor.create();
	return root;
}

const editors: Editor[] = [];

afterEach(async () => {
	await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
	document.body.innerHTML = '';
});

function texts(root: HTMLElement, selector: string): string[] {
	return [...root.querySelectorAll(selector)].map((element) => element.textContent);
}

describe('pageMarks function', () => {
	it('should highlight new words and strike removed ones inline in the page as it is now', async () => {
		const root = await render(
			'Tomatoes along the fence, in rows.\n',
			'Tomatoes by the fence, in rows.\n'
		);

		expect(texts(root, 'ins')).toEqual(['by']);
		expect(texts(root, 'del')).toEqual(['along']);
		// The paragraph reads as the page has it now, with the removed word beside it
		expect(root.querySelector('p')?.textContent).toBe('Tomatoes alongby the fence, in rows.');
		expect(root.textContent).not.toContain('Changed');
	});

	it('should show a removed block as a marker that shows it on a click', async () => {
		const root = await render('One.\n\nTwo, gone.\n\nThree.\n', 'One.\n\nThree.\n');

		const marker = root.querySelector('button');
		expect(marker?.textContent).toBe('1 block removed');
		expect(marker?.getAttribute('aria-expanded')).toBe('false');
		const removed = marker?.nextElementSibling as HTMLElement | null;
		expect(removed?.hidden).toBe(true);

		marker?.click();

		expect(removed?.hidden).toBe(false);
		expect(removed?.textContent).toBe('Two, gone.');
		// The blocks that stay are not marked
		expect(texts(root, 'ins')).toEqual([]);
	});

	it('should label a block whose formatting or kind changed, without rebuilding the old one', async () => {
		const root = await render('## Beds\n\nPeas.\n', '### Beds\n\nPeas.\n');

		// The heading as it is now, with a quiet tag before its words
		expect(root.querySelector('h3')?.textContent).toBe('ChangedBeds');
		expect(root.querySelector('h2')).toBeNull();
		expect(texts(root, 'h3 > [title^="Its formatting"]')).toEqual(['Changed']);
		expect(texts(root, 'ins')).toEqual([]);
		expect(texts(root, 'del')).toEqual([]);
	});

	it('should label a callout whose kind changed and mark only its changed words', async () => {
		const root = await render(
			'> [!note] Water early\n> Before the sun is on the beds.\n',
			'> [!tip] Water early\n> Before the sun is on the beds, twice a week.\n'
		);

		expect(texts(root, '[title^="Its formatting"]')).toEqual(['Changed']);
		expect(texts(root, 'ins')).toEqual([', twice a week']);
	});

	it('should label blocks whose colour or attributes changed', async () => {
		const root = await render(
			'Plain line.\n\nSome red words.\n\n> [!note] Tip\n\n- Item\n',
			'Plain line. {color=blue}\n\nSome [red]{color=red} words.\n\n> [!note] Tip {background=red icon=🌱}\n\n- Item {background=gray}\n'
		);

		expect(texts(root, '[title^="Its formatting"]')).toEqual([
			'Changed',
			'Changed',
			'Changed',
			'Changed'
		]);
		expect(texts(root, 'ins')).toEqual([]);
	});

	it('should keep a paragraph rewritten in place as one block, its old words struck', async () => {
		const root = await render('Tomatoes along the fence.\n', 'Peppers by the shed.\n');

		expect(root.querySelector('button')).toBeNull();
		expect(texts(root, 'del').join(' ')).toContain('Tomatoes');
		expect(texts(root, 'ins').join('')).toContain('Peppers');
	});

	it('should highlight a new block whole', async () => {
		const root = await render('One.\n', 'One.\n\nBasil beside the tomatoes.\n');

		expect(texts(root, 'ins')).toEqual(['Basil beside the tomatoes.']);
		expect(texts(root, 'del')).toEqual([]);
	});
});
