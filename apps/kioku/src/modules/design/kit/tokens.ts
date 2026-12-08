import React from 'react';

/*
 * The design tokens as the stylesheets have them, read live rather than retyped, so a token added to or changed in
 * the stylesheets shows on Settings › Components without a page edit: names from the stylesheets' rules, values computed
 * inside the theme preview they show in.
 */

/** Every custom property the stylesheets declare on `:root`, in source order */
export function tokenNames(): string[] {
	const names = new Set<string>();
	for (const sheet of Array.from(document.styleSheets)) {
		let rules: CSSRuleList;
		try {
			rules = sheet.cssRules;
		} catch {
			// A sheet from another origin can't be read, and holds none of Kioku's tokens
			continue;
		}
		collect(rules, names);
	}
	return [...names];
}

/** The names declared in a theme's own block, the roles a theme sets: Kioku's colors, shadows and page colors */
export function themeRoleNames(): string[] {
	const names = new Set<string>();
	for (const sheet of Array.from(document.styleSheets)) {
		try {
			collect(sheet.cssRules, names, (selector) => selector.includes(':root.dark'));
		} catch {
			continue;
		}
	}
	return [...names];
}

// A custom property's name where it is declared: first, after a `;`, or first in a nested block such as `@supports`
const DECLARED = /(?:^|[;{}])\s*(--[\w-]+)\s*:/g;

function collect(
	rules: CSSRuleList,
	names: Set<string>,
	// Utilities with a `dark:` variant name theme previews too, so only the blocks on `:root` count
	isTokenRule: (selector: string) => boolean = (selector) => selector.includes(':root')
): void {
	for (const rule of Array.from(rules)) {
		if (rule instanceof CSSStyleRule && isTokenRule(rule.selectorText.replaceAll('"', "'"))) {
			// Read from the rule's text, since the build wraps a `color-mix(…)` in a nested `@supports` block, where
			// WebKit's list of the rule's own properties, and its style's text, stop
			const declarations = rule.cssText.slice(rule.cssText.indexOf('{') + 1);
			for (const [, property] of declarations.matchAll(DECLARED)) {
				if (property != null) {
					names.add(property);
				}
			}
		} else if ('cssRules' in rule && rule.cssRules instanceof CSSRuleList) {
			// Tailwind's theme layer and `@media` blocks hold their own rules
			collect(rule.cssRules, names, isTokenRule);
		}
	}
}

/**
 * The tokens whose names start with `prefix`, such as `--radius-`, with their values inside `element`, which follow its
 * theme preview. Empty until the element mounts.
 */
export function useTokens(
	element: Element | null,
	prefix: string,
	names: () => string[] = tokenNames
): TToken[] {
	return React.useMemo(() => {
		if (element == null) {
			return [];
		}
		const style = getComputedStyle(element);
		return names()
			.filter((name) => name.startsWith(prefix))
			.map((name) => ({
				name,
				value: resolve(element, name, style.getPropertyValue(name).trim())
			}));
	}, [element, prefix, names]);
}

/**
 * A length written as a calculation, such as a size that follows Interface size, `round(calc(24px * var(--ui-scale)),
 * 1px)`, as the px it comes to here, so it reads and sorts as the plain lengths do
 */
function resolve(element: Element, name: string, value: string): string {
	if (!/^(calc|round)\(/.test(value)) {
		return value;
	}
	const probe = document.createElement('div');
	probe.style.cssText = `position:absolute;visibility:hidden;width:var(${name})`;
	element.append(probe);
	const width = probe.getBoundingClientRect().width;
	probe.remove();
	return `${String(Math.round(width * 100) / 100)}px`;
}

export interface TToken {
	name: string;
	value: string;
}

/** A token's name without its prefix, such as `card` for `--radius-card` */
export function shortName(token: TToken, prefix: string): string {
	return token.name.slice(prefix.length);
}
