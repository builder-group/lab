import { THIS_PAGE } from '@/environment';
import { dateText } from '@/lib';
import {
	conditionsFor,
	isDateType,
	isDaySpan,
	RELATIVE_DAYS,
	STATUS_GROUPS,
	TITLE,
	type TFilter,
	type TProperty
} from '../database';
import { filterValues, needsValue, RELATIVE_DATES, relativeWords } from './filters';

/*
 * A filter's operator and value in words, as its chip and the filter editor show them and a described view says
 * them, see describe-view.ts
 */

// Operators a property's type doesn't offer in the filter editor, such as one written by hand
export const OPERATOR_WORDS: Record<string, string> = {
	is: 'is',
	is_not: 'is not',
	contains: 'contains',
	above: 'is above',
	below: 'is below',
	on_or_after: 'is on or after',
	on_or_before: 'is on or before',
	is_empty: 'is empty',
	is_not_empty: 'is not empty',
	in_group: 'is in group',
	within: 'is within'
};

/**
 * A filter chip's operator and value in Notion's words: "is" · "GREAT, OKAY", "≥" · "5", "is within" · "This week",
 * and "is empty" without a value. Three values or more read as their count, "3 options". `value` is `null` when the
 * filter needs none, or waits for one.
 */
export function chipWords(
	filter: TFilter,
	property: TProperty | undefined
): { operator: string; value: string | null } {
	const type = filter.property === TITLE ? 'title' : (property?.type ?? 'text');
	if (type === 'checkbox') {
		return { operator: 'is', value: filterValueText(filter, property) };
	}
	const condition = conditionsFor(type).find((c) => c.op === filter.op);
	const isNumber = type === 'number' || type === 'rollup' || type === 'formula';
	// A status group and a relative date read as the value: "is Complete", "is within This week"
	const operator =
		filter.op === 'in_group'
			? 'is'
			: filter.op === 'within'
				? 'is within'
				: isNumber
					? (condition?.label ?? OPERATOR_WORDS[filter.op] ?? filter.op)
					: (condition?.label.toLowerCase() ??
						OPERATOR_WORDS[filter.op] ??
						filter.op.replaceAll('_', ' '));
	const values = filterValues(filter.value);
	if (!needsValue(filter.op) || !values.length) {
		return { operator, value: null };
	}
	const text = filterValueText(filter, property);
	if (values.length >= 3 && text.includes(', ')) {
		return { operator, value: `${values.length} ${type === 'relation' ? 'pages' : 'options'}` };
	}
	return { operator, value: text };
}

/**
 * What a filter's pill reads after its property's name and a colon, Notion's "Status: Reading, Done": the value
 * alone where the condition is "is", else the condition first, "Is not Done", "≥ 5", "Is empty". `null` while the
 * filter waits for its value, so the pill reads only "Status".
 */
export function pillText(filter: TFilter, property: TProperty | undefined): string | null {
	const { operator, value } = chipWords(filter, property);
	if (value == null) {
		return needsValue(filter.op) ? null : capitalized(operator);
	}
	return operator === 'is' || operator === 'is within'
		? value
		: `${capitalized(operator)} ${value}`;
}

function capitalized(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A filter's value in words. A chip and the filter editor's buttons list it, "Done, Doing", "This week",
 * "Today", "Checked", and read ticked options that make up a status group as the group. A sentence, as
 * `describeFilter` says a view, joins with "or" in lowercase words, "Done or Doing", "this week", "today", with
 * "…" for no value yet.
 */
export function filterValueText(
	filter: TFilter,
	property: TProperty | undefined,
	form: 'chip' | 'sentence' = 'chip'
): string {
	const { op, value } = filter;
	const type = property?.type;
	const isSentence = form === 'sentence';
	const word = (label: string): string => (isSentence ? label.toLowerCase() : label);
	if (type === 'checkbox') {
		return word(value === true || value === 'true' ? 'Checked' : 'Unchecked');
	}
	if (isSentence && (value == null || value === '')) {
		return '…';
	}
	if (op === 'within') {
		const label = RELATIVE_DATES.find((d) => d.value === value)?.label;
		return label != null ? word(label) : String(value ?? '');
	}
	if (op === 'in_group') {
		return STATUS_GROUPS.find((g) => g.group === value)?.label ?? String(value ?? '');
	}
	const day = (text: string): string =>
		isSentence && RELATIVE_DAYS.has(text) ? filterDay(text).toLowerCase() : filterDay(text);
	if (isDaySpan(value)) {
		return `${day(value.start)}${isSentence ? ' and ' : ' → '}${day(value.end)}`;
	}
	const values = filterValues(value);
	const joiner = isSentence ? ' or ' : ', ';
	if (isDateType(type)) {
		return values.map(day).join(joiner);
	}
	if (type === 'status' && !isSentence) {
		// Every option of a group reads as the group, like Notion's status filter
		const group = STATUS_GROUPS.find((g) => {
			const options = (property?.options ?? []).filter((o) => property?.groups?.[o] === g.group);
			return options.length > 0 && sameSet(options, values);
		});
		if (group != null) {
			return group.label;
		}
	}
	return values
		.map((v) => (v === THIS_PAGE && type === 'relation' ? word('This page') : v))
		.join(joiner);
}

function sameSet(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((item) => b.includes(item));
}

/** A filter's day: "Today" or "One week ago" for a relative day, as Notion words them, "Nov 27, 2026" for a date */
export function filterDay(value: string): string {
	return RELATIVE_DAYS.has(value) ? relativeWords(value) : dateText({ start: value, end: null });
}
