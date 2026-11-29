// @vitest-environment happy-dom
import { imageBlockComponent } from '@milkdown/kit/component/image-block';
import { defaultValueCtx, Editor, editorViewCtx, rootCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { getMarkdown, insert } from '@milkdown/kit/utils';
import { afterEach, describe, expect, it } from 'vitest';
import { blockEditorPlugins, BlockPortals, type TBlockHost } from '../../blocks';
import { preserveBlocks, splitBlocks } from './block-source';

// The page editor's Markdown, without Crepe's views: Milkdown's presets with Kioku's blocks
async function openEditor(markdown: string): Promise<Editor> {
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
			ctx.set(defaultValueCtx, markdown);
		})
		.use(commonmark)
		.use(gfm)
		.use(imageBlockComponent)
		.use(blockEditorPlugins({ host, portals: new BlockPortals() }));
	editors.push(editor);
	return editor.create();
}

const editors: Editor[] = [];

afterEach(async () => {
	await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
});

const PAGE = `Prices stay text: $5 and $10, while $p = 1 - q$ and $$a^2$$ are math.

\`\`\`ts
const settle = (call: ToolCall) =>
  dispatch(call)
\`\`\`

$$
P(\\text{race}) = 1 - \\left(1 - \\frac{a}{b}\\right)^n
\\\\
x = 1
$$

\`\`\`mermaid
sequenceDiagram
  step->>machine: dispatch
\`\`\`

\`\`\`kioku-view
database: Notes
\`\`\`

![A photo](photo.png)

![](plain.png)

![0.50](sized.png)

Last paragraph.
`;

// Colours as people and agents write them: Pandoc's class, Obsidian's callout colour, keys Kioku doesn't know
const COLOURED = `Some [red text]{color=red} and [**bold** and more]{background=yellow .wide}, [old]{.red} and ==marked==.

A blue paragraph {color=blue}

## Plans {background=gray #plans}

- A green item {color=green}
- A plain item

> [!warning|red] Mind the gap {icon=🚧}
> Second line

<details><summary>More {color=purple}</summary>

Inside

</details>

Costs {5} and a [link](https://example.com){.wide} stay as they are.
`;

// The test's editor writes `*` bullets, the app's `-`
const COLOURED_WRITTEN = `Some [red text]{color=red} and [**bold** and more]{background=yellow .wide}, [old]{color=red} and ==marked==.

A blue paragraph {color=blue}

## Plans {background=gray #plans}

* A green item {color=green}
* A plain item

> [!warning] Mind the gap {background=red icon=🚧}
> Second line

<details><summary>More {color=purple}</summary>

Inside

</details>

Costs {5} and a [link](https://example.com){.wide} stay as they are.
`;

// Date mentions, and text that only looks like one: emails, handles, days that don't exist, code
const MENTIONS = `Call Sam @2026-11-28 about [[Projects]], then @2026-12-02T09:30.

## Week @2026-11-23/2026-11-29

- Made on @{{date:iso}}
- Mail me@2026-12-02.com or @bennobuilder, not @2026-02-30 or \`@2026-12-02\`

> Due (@2026-12-03).
`;

// The test's editor writes `*` bullets, and GFM writes an email as an autolink
const MENTIONS_WRITTEN = MENTIONS.replaceAll('\n- ', '\n* ').replace(
	'me@2026-12-02.com',
	'<me@2026-12-02.com>'
);

describe('editor round trip', () => {
	it('should write code, math, Mermaid and settings blocks back as they were read', async () => {
		const editor = await openEditor(PAGE);
		const markdown = editor.action(getMarkdown());
		expect(markdown).toContain(
			'Prices stay text: $5 and $10, while $p = 1 - q$ and $$a^2$$ are math.'
		);
		expect(markdown).toContain('```ts\nconst settle = (call: ToolCall) =>\n  dispatch(call)\n```');
		expect(markdown).toContain(
			'$$\nP(\\text{race}) = 1 - \\left(1 - \\frac{a}{b}\\right)^n\n\\\\\nx = 1\n$$'
		);
		expect(markdown).toContain('```mermaid\nsequenceDiagram\n  step->>machine: dispatch\n```');
		expect(markdown).toContain('```kioku-view\ndatabase: Notes\n```');
		// An image's alt text stays as written, also one Crepe's image block could take for its size ratio
		const images: string[] = [];
		editor.action((ctx) =>
			ctx.get(editorViewCtx).state.doc.descendants((node) => {
				if (node.type.name === 'image-block') {
					images.push(String(node.attrs['alt']));
				}
			})
		);
		expect(images).toEqual(['A photo', '', '0.50']);
		expect(markdown).toContain('![A photo](photo.png)\n\n![](plain.png)\n\n![0.50](sized.png)');
	});

	it('should read the same blocks back from what it wrote', async () => {
		const editor = await openEditor(PAGE);
		const types = (text: string): string[] => splitBlocks(text).map((block) => block.type);
		expect(types(editor.action(getMarkdown()))).toEqual(types(PAGE));
		expect(types(PAGE)).toEqual([
			'paragraph',
			'code',
			'math',
			'kiokuFence',
			'kiokuFence',
			'paragraph',
			'paragraph',
			'paragraph',
			'paragraph'
		]);
	});

	it('should read colours and attributes into the editor and write them in Kioku’s form', async () => {
		const editor = await openEditor(COLOURED);
		const markdown = editor.action(getMarkdown());
		expect(markdown).toBe(COLOURED_WRITTEN);
		const marks: string[] = [];
		const blocks: string[] = [];
		editor.action((ctx) =>
			ctx.get(editorViewCtx).state.doc.descendants((node) => {
				node.marks.forEach((mark) => {
					if (mark.type.name === 'kioku_color' || mark.type.name === 'highlight') {
						marks.push(
							`${node.text ?? ''}:${mark.attrs['color'] ?? mark.attrs['background'] ?? 'mark'}`
						);
					}
				});
				if (node.attrs['color'] != null || node.attrs['background'] != null) {
					blocks.push(`${node.type.name}:${node.attrs['color'] ?? node.attrs['background']}`);
				}
			})
		);
		expect(marks).toEqual([
			'red text:red',
			'bold:yellow',
			' and more:yellow',
			'old:red',
			'marked:mark'
		]);
		expect(blocks).toEqual([
			'paragraph:blue',
			'heading:gray',
			'paragraph:green',
			'callout:red',
			'details:purple'
		]);
	});

	it('should keep coloured blocks byte-identical when another block changes', async () => {
		const editor = await openEditor(COLOURED);
		const baseline = editor.action(getMarkdown());
		editor.action(insert('A new paragraph.'));
		const saved = preserveBlocks(COLOURED, baseline, editor.action(getMarkdown()));
		expect(saved).toBe(`A new paragraph.\n\n${COLOURED}`);
	});

	it('should read date mentions and write them back as written', async () => {
		const editor = await openEditor(MENTIONS);
		const markdown = editor.action(getMarkdown());
		expect(markdown).toBe(MENTIONS_WRITTEN);
		const mentions: string[] = [];
		editor.action((ctx) =>
			ctx.get(editorViewCtx).state.doc.descendants((node) => {
				if (node.type.name === 'date_mention') {
					mentions.push(String(node.attrs['value']));
				}
			})
		);
		expect(mentions).toEqual([
			'2026-11-28',
			'2026-12-02T09:30',
			'2026-11-23/2026-11-29',
			'{{date:iso}}',
			'2026-12-03'
		]);
	});

	it('should keep date mentions byte-identical when another block changes', async () => {
		const editor = await openEditor(MENTIONS);
		const baseline = editor.action(getMarkdown());
		editor.action(insert('A new paragraph.'));
		const saved = preserveBlocks(MENTIONS, baseline, editor.action(getMarkdown()));
		expect(saved).toBe(`A new paragraph.\n\n${MENTIONS}`);
	});

	it('should keep every other block byte-identical when one paragraph changes', async () => {
		const original = PAGE.replace('```ts', '```   ts').replace('$$\nP', '$$\n  P');
		const editor = await openEditor(original);
		const baseline = editor.action(getMarkdown());
		editor.action(insert('A new paragraph.'));
		const saved = preserveBlocks(original, baseline, editor.action(getMarkdown()));
		expect(saved).toBe(`A new paragraph.\n\n${original}`);
	});
});
