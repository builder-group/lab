import type { TCore } from '@/environment/core';
import { formatFactValue, humanise } from './format';

/**
 * What the panels read from analysis results, in one place. The field names are the core's. Reading through these views
 * keeps a value the core doesn't send yet as null rather than something invented, so the panels show less, never more.
 */

export interface TSourceView extends TCore.Source {
	/** How much of the source was read, such as `second-hand` */
	reading: string | null;
	/** Such as `maker`, `standard`, `law`, `physics` or `derived` */
	kind: string | null;
}

export interface TWorkingView {
	inputs: TCore.WorkingValue[];
	method: string;
	/** The formula with this project's numbers in it */
	formula: string | null;
	formulaId: string | null;
	numbers: TCore.WorkingValue[];
	/** The number the short answer quotes */
	deciding: TCore.WorkingValue | null;
	/** The test that decided, when several tests ran */
	decidingTest: string | null;
	assumptions: string[];
}

export interface TSizingTest {
	label: string;
	value: string;
	isDeciding: boolean;
}

export interface TSizingView {
	suggested: string | null;
	minimumSafe: string | null;
	/** Why there is no size, when there isn't one */
	reason: string | null;
	perTest: TSizingTest[];
	flags: string[];
	assumptions: string[];
	alternatives: string[];
	guidance: string[];
}

export interface TFindingView {
	ruleId: string;
	instanceKey: string;
	severity: TCore.Severity;
	title: string;
	summary: string;
	working: TWorkingView;
	source: TSourceView | null;
	guideId: string | null;
	fix: TCore.Fix | null;
	placementIds: string[];
	runIds: string[];
	isDismissed: boolean;
}

export interface TSuggestionView {
	ruleId: string;
	instanceKey: string;
	kind: string;
	runId: string | null;
	placementId: string | null;
	value: TCore.Fact<TCore.FactValue>;
	summary: string | null;
	working: TWorkingView;
	source: TSourceView | null;
	guideId: string | null;
	fix: TCore.Fix | null;
	isHandPicked: boolean;
	sizing: TSizingView | null;
}

export interface TNotCovered {
	id: string;
	what: string;
	standard: string | null;
	domain: string | null;
	source: TSourceView | null;
}

export interface TReadingView {
	name: string;
	value: TCore.Fact<TCore.FactValue>;
	isEstimate: boolean;
}

type TLoose = Record<string, unknown>;

function asText(value: unknown): string | null {
	return typeof value === 'string' && value !== '' ? value : null;
}

function asTextList(value: unknown): string[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.flatMap((item: unknown) => {
		if (typeof item === 'string') {
			return [item];
		}
		if (item != null && typeof item === 'object') {
			const record = item as TLoose;
			const text = asText(record['text']) ?? asText(record['label']) ?? asText(record['what']) ?? asText(record['name']) ?? asText(record['message']) ?? asText(record['description']);
			return text != null ? [text] : [];
		}
		return [];
	});
}

export function sourceView(source: TCore.Source | null | undefined): TSourceView | null {
	if (source == null) {
		return null;
	}
	const loose = source as unknown as TLoose;
	return { ...source, reading: asText(loose['reading']), kind: asText(loose['kind']) };
}

export function workingView(working: TCore.Working): TWorkingView {
	const loose = working as unknown as TLoose;
	return {
		inputs: working.inputs,
		method: working.method,
		formula: asText(loose['formula']),
		formulaId: working.formulaId,
		numbers: working.numbers,
		deciding: working.deciding,
		decidingTest: asText(loose['decidingTest']),
		assumptions: asTextList(loose['assumptions'])
	};
}

export function findingView(finding: TCore.Finding): TFindingView {
	const loose = finding as unknown as TLoose;
	return {
		ruleId: finding.ruleId,
		instanceKey: finding.instanceKey,
		severity: finding.severity,
		title: finding.title,
		summary: asText(loose['summary']) ?? asText(loose['explanation']) ?? '',
		working: workingView(finding.working),
		source: sourceView(finding.source),
		guideId: asText(loose['guideId']) ?? finding.working.formulaId,
		fix: finding.fix,
		placementIds: finding.placementIds,
		runIds: finding.runIds,
		isDismissed: finding.isDismissed
	};
}

function sizeText(value: unknown, unit: string | null): string | null {
	return typeof value === 'number' ? formatFactValue(value, unit) : null;
}

/** The core's per-test result for a size. Its numbers are in the unit of the suggestion's value. */
function sizingView(raw: unknown, unit: string | null): TSizingView | null {
	if (raw == null || typeof raw !== 'object') {
		return null;
	}
	const loose = raw as TLoose;
	const deciding = Array.isArray(loose['deciding']) ? (loose['deciding'] as unknown[]) : [];
	const perTest = Array.isArray(loose['perTest']) ? (loose['perTest'] as TLoose[]) : [];
	const alternatives = Array.isArray(loose['alternatives']) ? (loose['alternatives'] as TLoose[]) : [];
	return {
		suggested: sizeText(loose['suggested'], unit),
		minimumSafe: sizeText(loose['minimumSafe'], unit),
		reason: asText(loose['reason']),
		perTest: perTest.map((test) => ({
			label: humanise(asText(test['test']) ?? ''),
			value: sizeText(test['size'], unit) ?? humanise(asText(test['answer']) ?? 'not-verified'),
			isDeciding: deciding.includes(test['test'])
		})),
		flags: asTextList(loose['flags']).map((flag) => (flag.includes(' ') ? flag : humanise(flag))),
		assumptions: asTextList(loose['assumptions']),
		alternatives: alternatives.map((alternative) => {
			const label = asText(alternative['label']) ?? '';
			const size = sizeText(alternative['size'], unit);
			return size != null ? `${label}: ${size}` : label;
		}),
		guidance: asTextList(loose['guidance'])
	};
}

export function suggestionView(suggestion: TCore.Suggestion): TSuggestionView {
	const loose = suggestion as unknown as TLoose;
	return {
		ruleId: suggestion.ruleId,
		instanceKey: suggestion.instanceKey,
		kind: suggestion.kind,
		runId: suggestion.runId,
		placementId: suggestion.placementId,
		value: suggestion.value,
		summary: asText(loose['summary']),
		working: workingView(suggestion.working),
		source: sourceView(loose['source'] as TCore.Source | null | undefined),
		guideId: asText(loose['guideId']) ?? suggestion.working.formulaId,
		fix: (loose['fix'] as TCore.Fix | null | undefined) ?? null,
		isHandPicked: suggestion.isHandPicked,
		sizing: sizingView(loose['sizing'], suggestion.value?.unit ?? null)
	};
}

export function notCoveredList(analysis: TCore.Analysis | null): TNotCovered[] {
	const raw = (analysis as unknown as TLoose | null)?.['notCovered'];
	if (!Array.isArray(raw)) {
		return [];
	}
	return (raw as TLoose[]).map((item) => ({
		id: asText(item['id']) ?? asText(item['what']) ?? '',
		what: asText(item['what']) ?? '',
		standard: asText(item['standard']),
		domain: asText(item['domain']),
		source: sourceView(item['source'] as TCore.Source | null | undefined)
	}));
}

/** A reading of what flows, marked when it rests on a length nobody has confirmed */
export function readingView(reading: { name: string; value: TCore.Fact<TCore.FactValue> }): TReadingView {
	return { name: reading.name, value: reading.value, isEstimate: (reading as unknown as TLoose)['isEstimate'] === true };
}

export interface TDeviceView {
	placementId: string;
	state: string;
	/** How a scenario switches it: `on` with `scenario.setOn`, `open` with `scenario.setOpen`, or null when it can't be */
	control: 'on' | 'open' | null;
}

/**
 * The devices the core solved, and how each is switched. The core's own `control` decides when it sends one. Until it
 * does, this reads the state's words, and the two behaviour types below are the only ones the panels name.
 */
export function deviceViews(analysis: TCore.Analysis | null): TDeviceView[] {
	return (analysis?.flows.devices ?? []).map((device) => {
		const control = (device as unknown as TLoose)['control'];
		return { placementId: device.placementId, state: device.state, control: control === 'on' || control === 'open' || control === null ? control : guessedControl(device) };
	});
}

function guessedControl(device: TCore.DeviceState): TDeviceView['control'] {
	switch (device.state) {
		case 'connected':
			return null;
		case 'open':
		case 'closed':
		case 'overloaded':
		case 'tripped':
		case 'blown':
			// A fuse only opens by blowing, and an outlet opens by being turned on
			return device.behaviourType === 'fuse' ? null : device.behaviourType === 'outlet' ? 'on' : 'open';
		default:
			return 'on';
	}
}

export interface TNetworkView {
	id: string;
	domain: string;
	/** `solved`, `no-supply`, `not-converged` or `not-verified`. Only a solved network has readings. */
	status: string;
	assumptions: string[];
	placementIds: string[];
}

export function networkViews(analysis: TCore.Analysis | null): TNetworkView[] {
	const raw = (analysis?.flows as unknown as TLoose | undefined)?.['networks'];
	if (!Array.isArray(raw)) {
		return [];
	}
	return (raw as TLoose[]).map((network) => ({
		id: asText(network['id']) ?? '',
		domain: asText(network['domain']) ?? '',
		status: asText(network['status']) ?? 'not-verified',
		assumptions: asTextList(network['assumptions']),
		placementIds: Array.isArray(network['placementIds']) ? (network['placementIds'] as string[]) : []
	}));
}

/** The severities in the order the checks list and its chips show them */
export const SEVERITY_ORDER: TCore.Severity[] = ['error', 'warning', 'not-verified', 'info'];

export const SEVERITY_LABEL: Record<TCore.Severity, string> = {
	error: 'Errors',
	warning: 'Warnings',
	'not-verified': 'Not verified',
	info: 'Notes'
};
