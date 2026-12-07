import path from 'node:path';

/**
 * The design rules: sizes, radii and layers come from the scales in `src/styles.css`, so surfaces built by different
 * hands keep to one set of values.
 *
 * - `design/no-raw-px`: a Tailwind class with a size in pixels, such as `w-[256px]` or `text-[13px]`, in a string of
 *   the window's code. Sizes come from the scales, `w-(--w-menu)` or `text-sm`. Hairlines and insets under 2px, such
 *   as `border-[0.5px]`, are fine.
 * - `design/no-raw-z-index`: a layer by number, `z-[600]` or `zIndex: 600`. The window's layers are the `--z-*`
 *   scale, `z-(--z-popup)`; small steps up to 5, `z-[2]`, stack things inside one part.
 * - `design/valid-css-value`: a Tailwind arbitrary value with a CSS function, such as `bg-[color:color-mix(...)]`,
 *   whose parentheses don't close or whose `var()` names no variable, `var(--14%)`. The browser drops such a
 *   declaration without a word, so the class silently does nothing.
 * - `design/css-tokens`: the same in the CSS files: a `font-size` or `border-radius` in pixels and a `z-index` above
 *   5. A token's own definition, `--text-base: 14px`, is where the value belongs. Spacing and the geometry of one
 *   block, such as Notion's room above a heading, have no scale and stay in pixels.
 *
 * - `design/no-pointer-cursor`: the hand, `cursor-pointer` or `cursor: pointer`, anywhere in the window's code or CSS
 *   but the one rule in `src/styles.css`, which keeps the arrow on the chrome and the hand on page content's links,
 *   see docs/components.md.
 * - `design/no-raw-button`: a raw `<button>` in a module. Buttons are the library's `Button`, `IconButton`, `ListRow`,
 *   `PopoverItem` or `Chip`, see docs/components.md. `RAW_BUTTONS_TO_MOVE` lists the modules that still draw their own.
 *
 * A value that belongs to one place, such as a popover arrow's offset or YouTube's play button, disables the rule on
 * its line with the reason.
 */
const RAW_PX =
	/(?:^|[\s:'"`!(-])-?(?:w|h|size|min-w|max-w|min-h|max-h|text|leading|rounded(?:-[a-z]+)?|p[xytrbl]?|m[xytrbl]?|gap(?:-[xy])?|top|right|bottom|left|inset(?:-[xy])?)-\[-?(?:[2-9]|\d{2,})(?:\.\d+)?px\]/;

// The highest step a part may use for its own stacking, see `--z-*` in src/styles.css
const LOCAL_Z_MAX = 5;
const RAW_Z = /(?:^|[\s:'"`!(])z-\[(\d+)\]/;

const noRawPx = {
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Use a size from the design scales in styles.css instead of a Tailwind class in pixels'
		},
		messages: {
			rawPx:
				'Use a token from src/styles.css, such as `w-(--w-menu)` or `text-sm`, instead of `{{ match }}`.'
		},
		schema: []
	},
	create(context) {
		const check = (node, text) => {
			const match = RAW_PX.exec(text);
			if (match != null) {
				context.report({ node, messageId: 'rawPx', data: { match: match[0].trim() } });
			}
		};
		return {
			Literal(node) {
				if (typeof node.value === 'string') {
					check(node, node.value);
				}
			},
			TemplateElement(node) {
				check(node, node.value.raw);
			}
		};
	}
};

const noRawZIndex = {
	meta: {
		type: 'suggestion',
		docs: { description: 'Use a layer from the `--z-*` scale in styles.css instead of a number' },
		messages: {
			rawZ: 'Use a layer from src/styles.css, such as `z-(--z-popup)`, instead of `{{ match }}`.'
		},
		schema: []
	},
	create(context) {
		const check = (node, text) => {
			const match = RAW_Z.exec(text);
			if (match != null && Number(match[1]) > LOCAL_Z_MAX) {
				context.report({ node, messageId: 'rawZ', data: { match: match[0].trim() } });
			}
		};
		return {
			Literal(node) {
				if (typeof node.value === 'string') {
					check(node, node.value);
				}
			},
			TemplateElement(node) {
				check(node, node.value.raw);
			},
			// `style={{ zIndex: 600 }}`
			Property(node) {
				const key = node.key.type === 'Identifier' ? node.key.name : node.key.value;
				if (
					key === 'zIndex' &&
					node.value.type === 'Literal' &&
					typeof node.value.value === 'number' &&
					node.value.value > LOCAL_Z_MAX
				) {
					context.report({
						node,
						messageId: 'rawZ',
						data: { match: `zIndex: ${node.value.value}` }
					});
				}
			}
		};
	}
};

// A class's arbitrary value, the part in brackets, when it holds a CSS function such as `var(` or `color-mix(`
const ARBITRARY_FUNCTION = /\[[^\s[\]]*?(?:var|calc|color-mix|light-dark|min|max|clamp)\([^\s]*\]/g;
// `var(--` followed by something other than a variable's name; a template's `${` counts as a name
const NAMELESS_VAR = /var\(--(?![A-Za-z_]|\$|$)/;

const validCssValue = {
	meta: {
		type: 'problem',
		docs: {
			description:
				'Catch a Tailwind arbitrary value whose CSS the browser would drop, such as unclosed parentheses'
		},
		messages: {
			invalid: 'The CSS in `{{ match }}` is invalid: {{ reason }}, so the class does nothing.'
		},
		schema: []
	},
	create(context) {
		const check = (node, text) => {
			for (const [match] of text.matchAll(ARBITRARY_FUNCTION)) {
				let depth = 0;
				for (const char of match) {
					depth += char === '(' ? 1 : char === ')' ? -1 : 0;
				}
				const reason =
					depth !== 0
						? "its parentheses don't close"
						: NAMELESS_VAR.test(match)
							? '`var()` names no variable'
							: null;
				if (reason != null) {
					context.report({ node, messageId: 'invalid', data: { match, reason } });
				}
			}
		};
		return {
			Literal(node) {
				if (typeof node.value === 'string') {
					check(node, node.value);
				}
			},
			TemplateElement(node) {
				check(node, node.value.raw);
			}
		};
	}
};

// A length in pixels of 2 or more; a hairline, `0.5px`, and `1px` are fine
const CSS_PX = /(?<![\w.-])(?:[2-9]|\d{2,})(?:\.\d+)?px\b/;
const CSS_RADIUS = /^border(?:-[a-z]+)*-radius$/;

const cssTokens = {
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Use the type scale, radii and layers of styles.css in CSS instead of pixels and numbers'
		},
		messages: {
			fontSize:
				'Use a type size from src/styles.css, such as `var(--text-sm)` or `var(--content-meta)`, instead of `{{ value }}`.',
			radius:
				'Use a radius from src/styles.css, such as `var(--radius-card)`, instead of `{{ value }}`.',
			zIndex:
				'Use a layer from src/styles.css, such as `var(--z-popup)`, instead of `{{ value }}`, or a step up to 5 inside one part.'
		},
		schema: []
	},
	create(context) {
		return {
			Declaration(node) {
				const property = node.property.toLowerCase();
				// A token's own definition
				if (property.startsWith('--')) {
					return;
				}
				const value = context.sourceCode.getText(node.value).trim();
				if (property === 'font-size' && CSS_PX.test(value)) {
					context.report({ node, messageId: 'fontSize', data: { value } });
				} else if (CSS_RADIUS.test(property) && CSS_PX.test(value)) {
					context.report({ node, messageId: 'radius', data: { value } });
				} else if (property === 'z-index' && /^\d+$/.test(value) && Number(value) > LOCAL_Z_MAX) {
					context.report({ node, messageId: 'zIndex', data: { value } });
				}
			}
		};
	}
};

/**
 * Modules that still draw raw buttons, by file relative to `src/`: rows, cells and targets with a look of their own
 * that no library part has yet. Each is a button still to move onto the library; remove the entry when it has.
 *
 * @type {string[]}
 */
export const RAW_BUTTONS_TO_MOVE = [
	'modules/database/filters/FilterBar.tsx',
	'modules/database/layouts/gallery/GalleryView.tsx',
	'modules/database/properties/FilesField.tsx',
	'modules/database/properties/PlainPropertyList.tsx',
	'modules/database/properties/PropertyList.tsx',
	'modules/database/properties/PropertyMenu.tsx',
	'modules/database/rows/GroupHeader.tsx',
	'modules/database/templates/RepeatDialog.tsx',
	'modules/database/templates/TemplateParts.tsx',
	'modules/database/views/ViewBar.tsx',
	'modules/editor/blocks/code/CodeToolbar.tsx',
	'modules/editor/blocks/contents/contents.tsx',
	'modules/editor/blocks/embed/embed.tsx',
	'modules/editor/blocks/file/file.tsx',
	'modules/editor/blocks/media/MediaPlaceholder.tsx',
	'modules/editor/chrome/SelectionToolbar.tsx',
	'modules/editor/chrome/block/BlockGutter.tsx',
	'modules/editor/view/TableHandles.tsx',
	'modules/page/PageContents.tsx',
	'modules/page/PageHeader.tsx',
	'modules/page/PagePanel.tsx',
	'modules/shell/FolderView.tsx',
	'modules/shell/NewTab.tsx',
	'modules/shell/TabStrip.tsx',
	'modules/shell/TopBar.tsx',
	'modules/shell/backup/BackupBadge.tsx',
	'modules/shell/palette/CommandPalette.tsx',
	'modules/shell/setup/SetupCard.tsx',
	'modules/shell/sidebar/BackgroundWork.tsx',
	'modules/shell/sidebar/Sidebar.tsx',
	'modules/shell/sidebar/Trash.tsx',
	'modules/source-control/changes/ChangesView.tsx',
	'modules/source-control/changes/FileLine.tsx',
	'modules/source-control/diff/DiffView.tsx',
	'modules/source-control/diff/RenderedDiff.tsx',
	'modules/source-control/history/HistoryView.tsx',
	'modules/source-control/history/PageHistory.tsx',
	'modules/source-control/review/FileChange.tsx',
	'modules/source-control/review/ReviewFrame.tsx'
];

const noRawButton = {
	meta: {
		type: 'suggestion',
		docs: { description: 'Use the buttons of the library in modules instead of a raw <button>' },
		messages: {
			rawButton:
				'Use `Button` (`variant="bare"` or `"ghost"`), `IconButton`, `ListRow`, `PopoverItem` or `Chip` from @/components instead of a raw <button>, see docs/components.md.'
		},
		schema: []
	},
	create(context) {
		const file = context.filename.split(`${path.sep}src${path.sep}`).pop() ?? '';
		if (!file.startsWith(`modules${path.sep}`) || RAW_BUTTONS_TO_MOVE.includes(file)) {
			return {};
		}
		return {
			JSXOpeningElement(node) {
				if (node.name.type === 'JSXIdentifier' && node.name.name === 'button') {
					context.report({ node, messageId: 'rawButton' });
				}
			}
		};
	}
};

// The hand as a Tailwind class or a declaration in a string of CSS
const POINTER = /(?:^|[\s:'"`!])cursor-pointer\b|cursor:\s*pointer/;

const noPointerCursor = {
	meta: {
		type: 'suggestion',
		docs: { description: 'Keep the cursor to its one rule in styles.css' },
		messages: {
			pointer:
				'The chrome keeps the arrow and only page content’s links show the hand, by the rule in src/styles.css, see docs/components.md.'
		},
		schema: []
	},
	create(context) {
		if (context.filename.endsWith(`src${path.sep}styles.css`)) {
			return {};
		}
		const check = (node, text) => {
			if (POINTER.test(text)) {
				context.report({ node, messageId: 'pointer' });
			}
		};
		return {
			Literal(node) {
				if (typeof node.value === 'string') {
					check(node, node.value);
				}
			},
			TemplateElement(node) {
				check(node, node.value.raw);
			},
			Declaration(node) {
				if (
					node.property.toLowerCase() === 'cursor' &&
					/\bpointer\b/.test(context.sourceCode.getText(node.value))
				) {
					context.report({ node, messageId: 'pointer' });
				}
			}
		};
	}
};

export const designPlugin = {
	rules: {
		'no-pointer-cursor': noPointerCursor,
		'no-raw-button': noRawButton,
		'no-raw-px': noRawPx,
		'no-raw-z-index': noRawZIndex,
		'valid-css-value': validCssValue,
		'css-tokens': cssTokens
	}
};
