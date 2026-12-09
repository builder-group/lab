/**
 * `e2e/hover-then-click`: a control shown on hover is clicked through `clickOnHover`, which hovers again until the
 * click lands, since a redraw under the pointer, such as a save's answer, can hide it between the two, see
 * docs/testing.md. Within a block, it reports a `click()` on a locator hovered earlier, as written, whatever runs
 * between, such as a check that the control shows; and any `click()` right after a `hover()`.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
const hoverThenClick = {
	meta: {
		type: 'problem',
		messages: {
			click: 'Click a control shown on hover with clickOnHover from tests/e2e/test.ts.'
		},
		schema: []
	},
	create(context) {
		const source = context.sourceCode;
		return {
			BlockStatement(block) {
				const hovered = [];
				let isAfterHover = false;
				for (const statement of block.body) {
					const call = awaitedCall(statement);
					if (call?.method === 'hover') {
						hovered.push(source.getText(call.target));
						isAfterHover = true;
						continue;
					}
					if (call?.method === 'click') {
						const clicked = source.getText(call.target);
						if (isAfterHover || hovered.includes(clicked)) {
							context.report({ node: statement, messageId: 'click' });
						}
					}
					isAfterHover = false;
				}
			}
		};
	}
};

/** The method and its object of `await <target>.<method>(…);`, `null` for another statement */
function awaitedCall(statement) {
	const expression = statement.type === 'ExpressionStatement' ? statement.expression : null;
	const call = expression?.type === 'AwaitExpression' ? expression.argument : null;
	if (call?.type !== 'CallExpression' || call.callee.type !== 'MemberExpression') {
		return null;
	}
	const { property, object } = call.callee;
	return property.type === 'Identifier' ? { method: property.name, target: object } : null;
}

export const e2ePlugin = { rules: { 'hover-then-click': hoverThenClick } };
