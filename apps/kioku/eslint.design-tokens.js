/**
 * `design/no-raw-px`: a Tailwind class with a size in pixels, such as `w-[256px]` or `text-[13px]`, in a string of
 * the window's code. Sizes come from the scales in `src/styles.css`, `w-(--w-menu)` or `text-sm`, so surfaces built
 * by different hands keep to one set of sizes. Hairlines and insets under 2px, such as `border-[0.5px]`, are fine.
 *
 * A drawing detail that belongs to one place, such as a popover arrow's offset, disables the rule on its line with
 * the reason.
 */
const RAW_PX =
	/(?:^|[\s:'"`!(-])-?(?:w|h|size|min-w|max-w|min-h|max-h|text|leading|rounded(?:-[a-z]+)?|p[xytrbl]?|m[xytrbl]?|gap(?:-[xy])?|top|right|bottom|left|inset(?:-[xy])?)-\[-?(?:[2-9]|\d{2,})(?:\.\d+)?px\]/;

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

export const designPlugin = { rules: { 'no-raw-px': noRawPx } };
