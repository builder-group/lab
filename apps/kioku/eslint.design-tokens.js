import path from 'node:path';

/**
 * The design rules: sizes, radii and layers come from the scales of the UI library's `src/components/tokens/tokens.css`
 * and, for page content, `src/styles.css`, so surfaces built by different hands keep to one set of values.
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
 * - `design/no-native-tokens`: a `--macos-*` value of `src/components/tokens/macos.css` used outside the library's
 *   tokens. That layer holds what macOS draws; parts and the app's stylesheets use the roles `tokens.css` gives its
 *   values, so a role is the one place that says where Kioku follows macOS and where it doesn't.
 * - `design/no-pointer-cursor`: the hand, `cursor-pointer` or `cursor: pointer`, anywhere in the window's code or CSS
 *   but the one rule in `src/styles.css`, which keeps the arrow on the chrome and the hand on page content's links,
 *   see docs/components.md.
 * - `design/no-raw-button`: a raw `<button>` in a module. Buttons are the library's `Button`, `IconButton`, a `Row`,
 *   `ListRow`, `PopoverItem` or `Chip`, see docs/components.md.
 *
 * - `design/library-rows`: a row of a menu, a list or a popover built in a module: a plain element with a row's role,
 *   `option` or `menuitem`, or a class string at its place's row, `h-(--row-h)`, that highlights as a row does, with
 *   `list-row` or a hover fill, such as a hand-made result of ⌘K or a reorderable option. Rows are the library's `Row`,
 *   `MenuItem`, `PopoverItem`, `ListRow`, `PopoverControlRow`, `EmojiCell` or, in a page or a pane, `ContentRow`, which
 *   take a role, so every row sizes, highlights and lines up alike, see docs/components.md.
 *
 * - `design/no-raw-steps`: a raw size step, `--step-*`, read outside the library's tokens.css, in a part, a module or
 *   a stylesheet, or one of the retired names it replaced, `--h-row*` or `--h-control-*`. The steps feed the bundles and
 *   the roles; a part or a module reads a role, such as `--control-h`, `--row-h`, `--field-h`, `--property-row-h`,
 *   `--section-label-h` or `--h-toolbar`, so a size in a class is always a role and a round changes the role, not its
 *   sites. There is no exception: a size without a role gets one in tokens.css.
 *
 * - `design/region-size`: a `size` on a control in a module, which takes its place's size instead, see "Sizes by
 *   place" in docs/components.md. `auto` and `xl` are roles of their own; any other size says why in a `// size:`
 *   comment right above it. The same for a height chosen by hand in a module's classes: a fixed Tailwind height, `h-9`,
 *   `min-h-11` or `size-7`, which follows neither Interface size nor the place, and a length in brackets, `h-[190px]`
 *   or `min-h-[50vh]`. A box that is no control or row of its place, such as a cover, says why in a `// size:` comment
 *   above its string or attribute.
 *
 * - `design/icon-size`: an icon sized by hand at one of the library's icon sizes, `size-(--icon-base)`, without its
 *   stroke. An icon's stroke comes with its size, so it takes the class that sets both, `size-icon-base`; a deliberate
 *   weight, such as a check's, sets `[--icon-stroke:…]` in the same string.
 *
 * A value that belongs to one place, such as a popover arrow's offset or YouTube's play button, disables the rule on
 * its line with the reason.
 */
const RAW_PX =
	/(?:^|[\s:'"`!(-])-?(?:w|h|size|min-w|max-w|min-h|max-h|text|leading|rounded(?:-[a-z]+)?|p[xytrbl]?|m[xytrbl]?|gap(?:-[xy])?|top|right|bottom|left|inset(?:-[xy])?)-\[-?(?:[2-9]|\d{2,})(?:\.\d+)?px\]/;

// The highest step a part may use for its own stacking, see `--z-*` in src/components/tokens/tokens.css
const LOCAL_Z_MAX = 5;
const RAW_Z = /(?:^|[\s:'"`!(])z-\[(\d+)\]/;

const noRawPx = {
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Use a size from the design scales in tokens.css instead of a Tailwind class in pixels'
		},
		messages: {
			rawPx:
				'Use a token from src/components/tokens/tokens.css, such as `w-(--w-menu)` or `text-sm`, instead of `{{ match }}`.'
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
		docs: { description: 'Use a layer from the `--z-*` scale in tokens.css instead of a number' },
		messages: {
			rawZ: 'Use a layer from src/components/tokens/tokens.css, such as `z-(--z-popup)`, instead of `{{ match }}`.'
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
				'Use the type scales, radii and layers of tokens.css and styles.css in CSS instead of pixels and numbers'
		},
		messages: {
			fontSize:
				'Use a type size from tokens.css or src/styles.css, such as `var(--text-sm)` or `var(--content-meta)`, instead of `{{ value }}`.',
			radius:
				'Use a radius from src/components/tokens/tokens.css, such as `var(--radius-card)`, instead of `{{ value }}`.',
			zIndex:
				'Use a layer from src/components/tokens/tokens.css, such as `var(--z-popup)`, instead of `{{ value }}`, or a step up to 5 inside one part.'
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

const noRawButton = {
	meta: {
		type: 'suggestion',
		docs: { description: 'Use the buttons of the library in modules instead of a raw <button>' },
		messages: {
			rawButton:
				'Use `Button` (`variant="bare"` or `"ghost"`), `IconButton`, a `Row`, `ListRow`, `PopoverItem` or `Chip` from @/components instead of a raw <button>, see docs/components.md.'
		},
		schema: []
	},
	create(context) {
		const file = context.filename.split(`${path.sep}src${path.sep}`).pop() ?? '';
		if (!file.startsWith(`modules${path.sep}`)) {
			return {};
		}
		return {
			JSXOpeningElement(node) {
				// A library part's `render={<button … />}`, such as a `Row` on a plain button, is the part's, not raw
				const container = node.parent.parent;
				const isRendered =
					container?.type === 'JSXExpressionContainer' &&
					container.parent?.type === 'JSXAttribute' &&
					container.parent.name.name === 'render';
				if (node.name.type === 'JSXIdentifier' && node.name.name === 'button' && !isRendered) {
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

// A row's roles, which only the library's row parts take
const ROW_ROLES = new Set(['option', 'menuitem', 'menuitemcheckbox', 'menuitemradio']);
// A class string at the place's row that also highlights the way a row does: the library's row, drawn by hand
const PLACE_ROW_HEIGHT = /(?:^|[\s:'"`!])h-\(--row-h\)/;
const ROW_HIGHLIGHT =
	/(?:^|[\s:'"`!])(?:list-row|hover:bg-fill-hover|hover:bg-fill-current-hover)(?=[\s'"`]|$)/;

// The controls that take their place's size, and the sizes that are a role of their own
const PLACED_CONTROLS = new Set([
	'Button',
	'IconButton',
	'Tab',
	'SegmentedControl',
	'Select',
	'ToolbarMenuButton'
]);
const ROLE_SIZES = new Set(['auto', 'xl']);

// A fixed Tailwind height from 20 to 50px in a module's classes
const FIXED_HEIGHT = /(?:^|[\s:'"`!(])(?:min-h|h|size)-(?:5|6|7|8|9|10|11|12|12\.5)(?=[\s'"`]|$)/;
/*
 * A length in brackets, `h-[190px]` or `max-h-[min(420px,60vh)]`; a line's height, `1lh`, and what inherits are no
 * length chosen by hand
 */
const BRACKET_HEIGHT =
	/(?:^|[\s:'"`!(])(?:min-h|max-h|h)-\[[^\]\s]*\d(?:px|rem|em|vh|dvh|svh|%)[^\]\s]*\]/;

// Whether a `// size:` comment sits right above `node` or the attribute, property or statement that holds it
function hasSizeReason(sourceCode, node) {
	for (let at = node; at != null && at.type !== 'Program'; at = at.parent) {
		if (
			sourceCode.getCommentsBefore(at).some((comment) => comment.value.trim().startsWith('size:'))
		) {
			return true;
		}
		if (
			at.type === 'JSXAttribute' ||
			at.type === 'Property' ||
			at.type.endsWith('Statement') ||
			(at.type.endsWith('Declaration') && !at.parent.type.startsWith('Export'))
		) {
			return false;
		}
	}
	return false;
}

const regionSize = {
	meta: {
		type: 'suggestion',
		docs: { description: 'Let a control take the size of its place in modules' },
		messages: {
			placeSize:
				'`{{ part }}` takes its place’s size; drop `size`, or say why it differs in a `// size:` comment above it, see docs/components.md.',
			handHeight:
				'`{{ match }}` is a height chosen by hand; take a role, such as the place’s `--control-h`, `--row-h` or `--field-h` or `--property-row-h`, or say why in a `// size:` comment above it, see docs/components.md.'
		},
		schema: []
	},
	create(context) {
		const file = context.filename.split(`${path.sep}src${path.sep}`).pop() ?? '';
		if (
			!file.startsWith(`modules${path.sep}`) ||
			file.startsWith(`modules${path.sep}design${path.sep}`)
		) {
			return {};
		}
		const checkHeight = (node, text) => {
			const match = FIXED_HEIGHT.exec(text) ?? BRACKET_HEIGHT.exec(text);
			if (match != null && !hasSizeReason(context.sourceCode, node)) {
				context.report({ node, messageId: 'handHeight', data: { match: match[0].trim() } });
			}
		};
		return {
			JSXAttribute(node) {
				const element = node.parent;
				if (
					node.name.name !== 'size' ||
					element.name.type !== 'JSXIdentifier' ||
					!PLACED_CONTROLS.has(element.name.name)
				) {
					return;
				}
				if (node.value?.type === 'Literal' && ROLE_SIZES.has(node.value.value)) {
					return;
				}
				const reasons = context.sourceCode
					.getCommentsBefore(node)
					.filter((comment) => comment.value.trim().startsWith('size:'));
				if (reasons.length === 0) {
					context.report({ node, messageId: 'placeSize', data: { part: element.name.name } });
				}
			},
			Literal(node) {
				if (typeof node.value === 'string') {
					checkHeight(node, node.value);
				}
			},
			TemplateElement(node) {
				checkHeight(node, node.value.raw);
			}
		};
	}
};

const libraryRows = {
	meta: {
		type: 'suggestion',
		docs: { description: "Build a popup's rows from the library's row parts in modules" },
		messages: {
			rowRole:
				'A row with the role `{{ role }}` is the library’s `MenuItem`, `PopoverItem`, `ListRow` or `EmojiCell`, which take a role, see docs/components.md.',
			handRow:
				'A highlighted row at its place’s row is the library’s `Row`, `ListRow`, `PopoverItem` or `ContentRow`, not a class string of its own, see docs/components.md.'
		},
		schema: []
	},
	create(context) {
		const file = context.filename.split(`${path.sep}src${path.sep}`).pop() ?? '';
		if (!file.startsWith(`modules${path.sep}`)) {
			return {};
		}
		const checkClasses = (node, text) => {
			if (PLACE_ROW_HEIGHT.test(text) && ROW_HIGHLIGHT.test(text)) {
				context.report({ node, messageId: 'handRow' });
			}
		};
		return {
			JSXOpeningElement(node) {
				// A plain element, `<div>`, rather than a part, `<ListRow>`; a part's `render={<div />}` is the part's
				if (node.name.type !== 'JSXIdentifier' || !/^[a-z]/.test(node.name.name)) {
					return;
				}
				const container = node.parent.parent;
				const isRendered =
					container?.type === 'JSXExpressionContainer' &&
					container.parent?.type === 'JSXAttribute' &&
					container.parent.name.name === 'render';
				const role = node.attributes.find(
					(attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'role'
				);
				const value = role?.value?.type === 'Literal' ? role.value.value : null;
				if (!isRendered && typeof value === 'string' && ROW_ROLES.has(value)) {
					context.report({ node, messageId: 'rowRole', data: { role: value } });
				}
			},
			Literal(node) {
				if (typeof node.value === 'string') {
					checkClasses(node, node.value);
				}
			},
			TemplateElement(node) {
				checkClasses(node, node.value.raw);
			}
		};
	}
};

const TOKENS_DIR = `src${path.sep}components${path.sep}tokens${path.sep}`;

// A raw size step, or a retired name it replaced, which only the library's tokens.css reads
const RAW_STEP = /--(?:step-[a-z0-9-]+|h-row[a-z0-9-]*|h-control-[a-z]+|h-menu-row)\b/;
const noRawSteps = {
	meta: {
		type: 'suggestion',
		docs: { description: 'Read a size role, never a raw step of tokens.css' },
		messages: {
			step: '`{{ name }}` is a raw step, private to src/components/tokens/tokens.css; read a role, such as `--control-h`, `--row-h`, `--field-h`, `--property-row-h` or `--section-label-h`, or give the size a role there, see docs/components.md.'
		},
		schema: []
	},
	create(context) {
		if (context.filename.endsWith(`${TOKENS_DIR}tokens.css`)) {
			return {};
		}
		const check = (node, text) => {
			const match = RAW_STEP.exec(text);
			if (match != null) {
				context.report({ node, messageId: 'step', data: { name: match[0] } });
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
				check(node, context.sourceCode.getText(node));
			}
		};
	}
};

// A value of the native layer, `--macos-*`, which only the library's tokens read
const NATIVE_TOKEN = /--macos-[a-z0-9-]+/;
const noNativeTokens = {
	meta: {
		type: 'suggestion',
		docs: {
			description:
				'Read macOS values through the roles of tokens.css, never the native layer itself'
		},
		messages: {
			native:
				'`{{ name }}` is macOS’s value in src/components/tokens/macos.css; use the role tokens.css gives it, such as `var(--fill-hover)` or `text-sm`.'
		},
		schema: []
	},
	create(context) {
		if (context.filename.includes(TOKENS_DIR)) {
			return {};
		}
		const check = (node, text) => {
			const match = NATIVE_TOKEN.exec(text);
			if (match != null) {
				context.report({ node, messageId: 'native', data: { name: match[0] } });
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
				check(node, context.sourceCode.getText(node));
			}
		};
	}
};

// An icon at a library size set by hand, which would take its stroke from wherever it sits
const ICON_SIZE = /size-\(--icon-(xs|sm|base|row|lg|bar|xl)\)/;
const iconSize = {
	meta: {
		type: 'suggestion',
		docs: { description: 'Size an icon with the class that sets its stroke too' },
		messages: {
			size: '`{{ match }}` sets an icon’s size without its stroke; use `size-icon-{{ name }}`, which sets both, or set a deliberate weight with `[--icon-stroke:…]` beside it.'
		},
		schema: []
	},
	create(context) {
		const check = (node, text) => {
			const match = ICON_SIZE.exec(text);
			if (match != null && !text.includes('--icon-stroke')) {
				context.report({ node, messageId: 'size', data: { match: match[0], name: match[1] } });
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

export const designPlugin = {
	rules: {
		'library-rows': libraryRows,
		'region-size': regionSize,
		'no-raw-steps': noRawSteps,
		'icon-size': iconSize,
		'no-native-tokens': noNativeTokens,
		'no-pointer-cursor': noPointerCursor,
		'no-raw-button': noRawButton,
		'no-raw-px': noRawPx,
		'no-raw-z-index': noRawZIndex,
		'valid-css-value': validCssValue,
		'css-tokens': cssTokens
	}
};
