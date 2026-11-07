import type { TCore } from '@/environment/core';
import { formatFactValue, humanise, saysUnknown, tidyText } from './format';

export type TFactWordings = ReadonlyMap<string, TCore.FactWording>;

const wordingsOfPacks = new WeakMap<TCore.Pack[], TFactWordings>();

/** How the loaded packs word their facts. The first to word one wins. */
export function factWordings(packs: TCore.Pack[]): TFactWordings {
	const cached = wordingsOfPacks.get(packs);
	if (cached != null) {
		return cached;
	}
	const wordings = new Map<string, TCore.FactWording>();
	for (const pack of packs) {
		for (const [key, wording] of Object.entries(pack.facts ?? {})) {
			if (!wordings.has(key)) {
				wordings.set(key, wording);
			}
		}
	}
	wordingsOfPacks.set(packs, wordings);
	return wordings;
}

export function factLabel(key: string, wordings: TFactWordings): string {
	return wordings.get(key)?.name ?? humanise(key);
}

/** For the checks and agents: a person reads nothing from it */
export function isFactHidden(key: string, wordings: TFactWordings): boolean {
	return wordings.get(key)?.isHidden === true;
}

/** One lowercase word from data, such as `pressure`, reads as a word. Anything else is a person's text. */
function looksLikeAnId(text: string): boolean {
	return /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(text);
}

export function isFactUnknown(fact: TCore.Fact<TCore.FactValue>): boolean {
	return fact == null || (typeof fact.value === 'string' && saysUnknown(fact.value));
}

/** A fact's value as a person reads it, in the words its pack gives, with its unit */
export function factText(key: string, fact: TCore.Fact<TCore.FactValue>, wordings: TFactWordings): string {
	if (fact == null || isFactUnknown(fact)) {
		return 'unknown';
	}
	const { value, unit } = fact;
	const worded = wordings.get(key)?.values?.[String(value)];
	if (worded != null) {
		return worded;
	}
	if (typeof value === 'string') {
		return formatFactValue(looksLikeAnId(value) ? humanise(value) : tidyText(value), unit);
	}
	if (Array.isArray(value) || (typeof value === 'object' && value != null)) {
		return (Array.isArray(value) ? value : [value]).map((item) => listItemText(item, wordings.get(key))).join(', ');
	}
	return formatFactValue(value, unit);
}

/** One row of a list or a record, by its pack's `item` wording, such as `{current} A at {voltage} V`. A word from a list reads as a word. */
function listItemText(item: TCore.FactValue | null, wording: TCore.FactWording | undefined): string {
	if (item == null) {
		return 'unknown';
	}
	if (typeof item === 'object' && !Array.isArray(item)) {
		const fields = Object.entries(item);
		if (wording?.item != null) {
			return tidyText(wording.item.replace(/\{(\w+)\}/g, (_, name: string) => formatFactValue(item[name] ?? null)));
		}
		// With no wording for its rows it can't say what each number is, so it says each field in words, with no ID showing
		return fields.map(([name, field]) => `${humanise(name).toLowerCase()} ${formatFactValue(field ?? null)}`).join(' ');
	}
	if (typeof item === 'string') {
		return wording?.values?.[item] ?? (looksLikeAnId(item) ? humanise(item) : tidyText(item));
	}
	return formatFactValue(item);
}

const testNamesOfPacks = new WeakMap<TCore.Pack[], ReadonlyMap<string, string>>();

/** What a sizing test or a deciding test is called, in the pack's words */
export function testName(id: string, packs: TCore.Pack[]): string {
	let names = testNamesOfPacks.get(packs);
	if (names == null) {
		names = new Map(packs.flatMap((pack) => Object.entries(pack.tests ?? {})));
		testNamesOfPacks.set(packs, names);
	}
	return names.get(id) ?? humanise(id);
}
