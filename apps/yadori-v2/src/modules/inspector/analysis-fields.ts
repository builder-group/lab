import type { TCore } from '@/environment/core';
import { formatFactValue, humanise, roundFiguresInText } from './format';

/** What the panels read from analysis results, in one place. The field names are the core's. */

export type TSourceView = TCore.Source;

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
	id: string;
	label: string;
	value: string;
	isDeciding: boolean;
}

export interface TSizingView {
	suggested: string | null;
	minimumSize: string | null;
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
	danger: TCore.Danger;
	title: string;
	summary: string;
	working: TWorkingView;
	source: TSourceView | null;
	guideId: string | null;
	fix: TCore.Fix | null;
	/** Where a person has to judge, what they can choose between */
	choices: TCore.Fix[];
	/** What to do, in a sentence, when no press settles it */
	toDo: string | null;
	placementIds: string[];
	runIds: string[];
	isDismissed: boolean;
	/** Who dismissed it or proposes to, and why */
	dismissal: TCore.Dismissal | null;
	/** An agent proposes dismissing it, and it stays open until the person answers */
	isProposed: boolean;
	/** A dismissal that no longer holds, as what it was dismissed against has materially changed */
	reopened?: TCore.Reopened | null;
	/** What stopped a check that couldn't run, and what would answer it */
	missing: TCore.Missing[];
	/** The finding that makes this one's reading unreliable, and where to start */
	consequenceOf: string | null;
}

export interface TSuggestionView {
	ruleId: string;
	instanceKey: string;
	kind: string;
	runId: string | null;
	placementId: string | null;
	value: TCore.Fact<TCore.FactValue>;
	summary: string | null;
	why: string | null;
	hasBetterWay: boolean;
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
	guideId: string | null;
	source: TSourceView | null;
}

export interface TReadingView {
	name: string;
	value: TCore.Fact<TCore.FactValue>;
	isEstimate: boolean;
}

export function sourceView(source: TCore.Source | null): TSourceView | null {
	return source;
}

export function workingView(working: TCore.Working): TWorkingView {
	return {
		inputs: working.inputs,
		method: working.method,
		formula: working.formula,
		formulaId: working.formulaId,
		numbers: working.numbers,
		deciding: working.deciding,
		decidingTest: working.decidingTest,
		assumptions: working.assumptions
	};
}

export function findingView(finding: TCore.Finding): TFindingView {
	return {
		ruleId: finding.ruleId,
		instanceKey: finding.instanceKey,
		severity: finding.severity,
		danger: finding.danger ?? 'failure',
		title: finding.title,
		summary: roundFiguresInText(finding.summary),
		working: workingView(finding.working),
		source: finding.source,
		guideId: finding.guideId ?? finding.working.formulaId,
		fix: finding.fix,
		choices: finding.choices ?? [],
		toDo: finding.toDo ?? null,
		placementIds: finding.placementIds,
		runIds: finding.runIds,
		isDismissed: finding.isDismissed,
		dismissal: finding.dismissal ?? null,
		isProposed: finding.dismissal != null && !finding.isDismissed,
		reopened: finding.reopened ?? null,
		missing: finding.missing ?? [],
		consequenceOf: finding.consequenceOf
	};
}

function sizeText(value: number | null, unit: string | null): string | null {
	return value != null ? formatFactValue(value, unit) : null;
}

/** The core's per-test result for a size. Its numbers are in the unit of the suggestion's value. */
function sizingView(sizing: TCore.CircuitSizing | null, unit: string | null): TSizingView | null {
	if (sizing == null) {
		return null;
	}
	return {
		suggested: sizeText(sizing.suggested, unit),
		minimumSize: sizeText(sizing.minimumSize, unit),
		reason: sizing.reason,
		perTest: sizing.perTest.map((test) => ({
			id: test.test,
			label: humanise(test.test),
			value: sizeText(test.size, unit) ?? humanise(test.answer),
			isDeciding: sizing.deciding.includes(test.test)
		})),
		flags: sizing.flags.map((flag) => (flag.includes(' ') ? flag : humanise(flag))),
		assumptions: sizing.assumptions.map((assumption) => assumption.text),
		alternatives: sizing.alternatives.map((alternative) => `${alternative.label}: ${sizeText(alternative.size, unit) ?? ''}`),
		guidance: sizing.guidance
	};
}

export function suggestionView(suggestion: TCore.Suggestion): TSuggestionView {
	return {
		ruleId: suggestion.ruleId,
		instanceKey: suggestion.instanceKey,
		kind: suggestion.kind,
		runId: suggestion.runId,
		placementId: suggestion.placementId,
		value: suggestion.value,
		summary: roundFiguresInText(suggestion.summary),
		why: suggestion.why != null ? roundFiguresInText(suggestion.why) : null,
		hasBetterWay: suggestion.hasBetterWay,
		working: workingView(suggestion.working),
		source: suggestion.source,
		guideId: suggestion.guideId ?? suggestion.working.formulaId,
		fix: suggestion.fix,
		isHandPicked: suggestion.isHandPicked,
		sizing: sizingView(suggestion.sizing, suggestion.value?.unit ?? null)
	};
}

export function notCoveredList(analysis: TCore.Analysis | null): TNotCovered[] {
	return analysis?.notCovered ?? [];
}

export type TNotConnected = TCore.NotConnected;

export function notConnectedList(analysis: TCore.Analysis | null): TNotConnected[] {
	return analysis?.notConnected ?? [];
}

/** A reading of what flows, marked when it rests on a length nobody has confirmed */
export function readingView(reading: TCore.RunReading): TReadingView {
	return { name: reading.name, value: reading.value, isEstimate: reading.isEstimate };
}

export interface TDeviceView {
	placementId: string;
	state: string;
	/** How a scenario switches it: `on` with `scenario.setOn`, `open` with `scenario.setOpen`, or null when it can't be */
	control: TCore.DeviceControl | null;
	/** What stands open between it and any supply */
	stoppedBy: string[];
}

/** A plain state says nothing the switch doesn't. Anything else is worth a word. */
export function isNoteworthyState(state: string | null): boolean {
	return state != null && !['on', 'off', 'open', 'closed', 'connected', 'available', 'unavailable'].includes(state);
}

/**
 * The devices the core solved, and how each is switched. A part in two domains, such as a pump with a motor and water ports, is
 * answered by both: it's one switch, and the answer that has something to say is the one to show.
 */
export function deviceViews(analysis: TCore.Analysis | null): TDeviceView[] {
	const views = new Map<string, TDeviceView>();
	for (const device of analysis?.flows.devices ?? []) {
		const seen = views.get(device.placementId);
		views.set(device.placementId, {
			placementId: device.placementId,
			state: seen != null && (isNoteworthyState(seen.state) || !isNoteworthyState(device.state)) ? seen.state : device.state,
			control: seen?.control ?? device.control,
			stoppedBy: [...(seen?.stoppedBy ?? []), ...(device.stoppedBy ?? [])]
		});
	}
	return [...views.values()];
}

export interface TNetworkView {
	id: string;
	domain: string;
	/** `solved`, `no-supply`, `not-converged` or `not-verified`. Only a solved network has readings. */
	status: TCore.NetworkStatus;
	assumptions: string[];
	placementIds: string[];
}

export function networkViews(analysis: TCore.Analysis | null): TNetworkView[] {
	return analysis?.flows.networks ?? [];
}

/** The severities in the order the checks list and its chips show them */
export const SEVERITY_ORDER: TCore.Severity[] = ['error', 'warning', 'not-verified', 'info'];

export const SEVERITY_LABEL: Record<TCore.Severity, string> = {
	error: 'Errors',
	warning: 'Warnings',
	'not-verified': 'Not verified',
	info: 'Notes'
};
