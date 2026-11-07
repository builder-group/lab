import type { TCore } from '@/environment/core';
import { conditionsOf, valueLabel } from './Conditions';
import { factLabel, factText, factWordings } from './fact-wording';
import { formatFactValue } from './format';

/** One thing an agent stated, as a person reads it: `Rating 60 A` */
export function statedWords(item: TCore.StatedByAgent, packs: TCore.Pack[]): string {
	const fact = { value: item.value, unit: item.unit, source: null };
	if (item.name === 'length') {
		return `Length ${formatFactValue(item.value, item.unit)}`;
	}
	const condition = item.partId == null ? conditionsOf(packs).find((one) => one.id === item.name) : null;
	if (condition != null) {
		return `${condition.name} ${valueLabel(condition, item.value) ?? formatFactValue(item.value, item.unit)}`;
	}
	const wordings = factWordings(packs);
	return `${factLabel(item.name, wordings)} ${factText(item.name, fact, wordings)}`;
}
