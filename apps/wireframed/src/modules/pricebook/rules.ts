import React from 'react';
import type { DiagramNode } from '@/modules/diagram/types';

// Pricing rules: a default markup, markups by category and by brand, and a tax rate. They are a
// preference in this browser.

export type MarkupSource = 'brand' | 'category' | 'default';

export interface PricingRules {
	defaultMarkupPct: number | null;
	markupByCategory: Record<string, number>;
	markupByBrand: Record<string, number>;
	taxPct: number | null;
}

export const NO_PRICING_RULES: PricingRules = { defaultMarkupPct: null, markupByCategory: {}, markupByBrand: {}, taxPct: null };

const STORAGE_KEY = 'wireframe-price-book-rules';

const CATEGORY_ALIASES: Record<string, string> = {
	fuses: 'fuses-breakers',
	breakers: 'fuses-breakers',
	'dc-fuse-boxes': 'fuses-breakers',
	'ac-protection': 'fuses-breakers',
	busbars: 'distribution',
	'consumer-units': 'fuses-breakers',
	'switches-relays': 'dc-outlets',
	'dc-outlets-switches': 'dc-outlets',
	'ac-components': 'ac-loads'
};

/** The category a part's markup and bill of materials line go by. */
export const categoryOf = (category: string | undefined): string => (category ? (CATEGORY_ALIASES[category] ?? category) : 'custom');

/** The brand a part's markup and bill of materials line go by. */
export const brandKey = (node: DiagramNode): string => {
	const custom = node.data['customBrand'];
	const brand = (typeof custom === 'string' && custom) || node.brand || '';
	return brand === 'generic' ? '' : brand;
};

/** A percentage, or null for anything that isn't a number at or above zero. */
export function readPercent(value: unknown): number | null {
	if (value === null || value === undefined || value === '' || (typeof value !== 'number' && typeof value !== 'string')) return null;
	const parsed = Number(value);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function readPercentMap(value: unknown): Record<string, number> {
	const result: Record<string, number> = {};
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		for (const [key, entry] of Object.entries(value)) {
			const parsed = readPercent(entry);
			if (parsed !== null) result[key] = parsed;
		}
	}
	return result;
}

export function normaliseRules(raw: unknown): PricingRules {
	const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	return {
		defaultMarkupPct: readPercent(source['defaultMarkupPct']),
		markupByCategory: readPercentMap(source['markupByCategory']),
		markupByBrand: readPercentMap(source['markupByBrand']),
		taxPct: readPercent(source['taxPct'])
	};
}

/** The brand's rate beats the category's, which beats the default. */
export function markupFor(category: string, brandKey: string, rules: PricingRules | null | undefined): { pct: number; from: MarkupSource } | null {
	if (!rules) return null;
	const brandRate = brandKey ? rules.markupByBrand[brandKey] : undefined;
	if (typeof brandRate === 'number') return { pct: brandRate, from: 'brand' };
	const categoryRate = rules.markupByCategory[category];
	if (typeof categoryRate === 'number') return { pct: categoryRate, from: 'category' };
	return rules.defaultMarkupPct === null ? null : { pct: rules.defaultMarkupPct, from: 'default' };
}

let current: PricingRules | null = null;
const listeners = new Set<() => void>();

export function pricingRules(): PricingRules {
	if (current) return current;
	try {
		const stored = window.localStorage.getItem(STORAGE_KEY);
		current = stored ? normaliseRules(JSON.parse(stored)) : NO_PRICING_RULES;
	} catch {
		current = NO_PRICING_RULES;
	}
	return current;
}

export function setPricingRules(rules: PricingRules): void {
	current = normaliseRules(rules);
	try {
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
	} catch {
		// Used for this visit only if it can't be stored.
	}
	for (const listener of listeners) listener();
}

export function usePricingRules(): PricingRules {
	return React.useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		pricingRules,
		() => NO_PRICING_RULES
	);
}
