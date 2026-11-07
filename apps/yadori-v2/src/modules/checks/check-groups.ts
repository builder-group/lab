import type { TCore } from '@/environment/core';
import { humanise } from '@/modules/inspector/format';
import { SEVERITY_ORDER, type TFindingView } from '@/modules/inspector/analysis-fields';

/** Rules that describe one problem, from the packs: a family, and which of them says it best */
export type TRuleFamilies = Map<string, { family: string; rank: number }>;

export function ruleFamilies(packs: TCore.Pack[]): TRuleFamilies {
	const families: TRuleFamilies = new Map();
	for (const pack of packs) {
		for (const rule of pack.rules) {
			const { family, rank } = (rule.params ?? {}) as Record<string, TCore.FactValue | undefined>;
			if (typeof family === 'string') {
				families.set(rule.id, { family, rank: typeof rank === 'number' ? rank : 0 });
			}
		}
	}
	return families;
}

/** One finding in the list, with what other rules say about the same problem in the same place */
export interface TCheckInstance {
	finding: TFindingView;
	also: TFindingView[];
	/** What this one makes unreliable, when it's where to start */
	follows?: TFindingView[];
}

/** One rule's findings, under one row with a count */
export interface TCheckGroup {
	key: string;
	severity: TCore.Severity;
	danger: TCore.Danger;
	title: string;
	instances: TCheckInstance[];
}

function placeOf(finding: TFindingView): string {
	return `${finding.runIds.join(',')}|${finding.placementIds.join(',')}`;
}

function severityRank(severity: TCore.Severity): number {
	return SEVERITY_ORDER.indexOf(severity);
}

const DANGER_ORDER: TCore.Danger[] = ['harm', 'damage', 'failure', 'wear', 'advice'];

function dangerRank(danger: TCore.Danger): number {
	return DANGER_ORDER.indexOf(danger);
}

/**
 * Several rules can describe one problem, such as a voltage drop above its target, its limit and an advice line. In each
 * place, the worst and then the highest ranked speaks, and the others stay reachable from it. Nothing is lost: every finding
 * comes back, as an instance or under one.
 */
export function foldFamilies(findings: TFindingView[], families: TRuleFamilies): TCheckInstance[] {
	const byProblem = new Map<string, TFindingView[]>();
	const instances: TCheckInstance[] = [];
	for (const finding of findings) {
		const member = families.get(finding.ruleId);
		// A proposal waits on the person, so it never folds out of sight
		if (member == null || finding.isProposed) {
			instances.push({ finding, also: [] });
			continue;
		}
		const key = `${member.family}|${placeOf(finding)}`;
		byProblem.set(key, [...(byProblem.get(key) ?? []), finding]);
	}
	const rankOf = (finding: TFindingView): number => families.get(finding.ruleId)?.rank ?? 0;
	for (const members of byProblem.values()) {
		const [first, ...rest] = [...members].sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || rankOf(b) - rankOf(a));
		if (first != null) {
			instances.push({ finding: first, also: rest });
		}
	}
	return instances;
}

/**
 * A fault that makes its network's readings unreliable is where to start, so what follows from it folds under it and stays
 * reachable. Only while that one is in the list: with it dismissed or filtered away, each stands on its own.
 */
export function foldConsequences(instances: TCheckInstance[]): TCheckInstance[] {
	const origins = new Map(instances.map((instance) => [instance.finding.instanceKey, instance]));
	const standing: TCheckInstance[] = [];
	const follows = new Map<string, TFindingView[]>();
	for (const instance of instances) {
		const { consequenceOf } = instance.finding;
		if (consequenceOf != null && consequenceOf !== instance.finding.instanceKey && origins.has(consequenceOf) && !instance.finding.isProposed) {
			follows.set(consequenceOf, [...(follows.get(consequenceOf) ?? []), instance.finding, ...instance.also]);
		} else {
			standing.push(instance);
		}
	}
	return standing.map((instance) => {
		const under = follows.get(instance.finding.instanceKey);
		return under != null ? { ...instance, follows: under } : instance;
	});
}

function isOrigin(instance: TCheckInstance): boolean {
	return (instance.follows?.length ?? 0) > 0;
}

/**
 * One row per rule, in the sections of its severity: the most dangerous first, by what the rule is about, then where to start,
 * then most places first, and otherwise in the order the checks gave. Where to start takes the danger of the worst it causes.
 */
export function groupInstances(instances: TCheckInstance[]): TCheckGroup[] {
	const groups = new Map<string, TCheckGroup>();
	for (const instance of instances) {
		const { finding } = instance;
		// Where to start has a row of its own, as it's a different thing to do from others of its rule, and so does a proposal
		const key = `${finding.severity}|${finding.ruleId}|${finding.title}${isOrigin(instance) || finding.isProposed ? `|${finding.instanceKey}` : ''}`;
		const danger = [finding, ...(instance.follows ?? [])].reduce((worst, one) => (dangerRank(one.danger) < dangerRank(worst) ? one.danger : worst), finding.danger);
		const group = groups.get(key);
		if (group != null) {
			group.instances.push(instance);
			group.danger = dangerRank(danger) < dangerRank(group.danger) ? danger : group.danger;
		} else {
			groups.set(key, { key, severity: finding.severity, danger, title: finding.title, instances: [instance] });
		}
	}
	return [...groups.values()].sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || dangerRank(a.danger) - dangerRank(b.danger) || Number(b.instances.some(isOrigin)) - Number(a.instances.some(isOrigin)) || b.instances.length - a.instances.length);
}

/** What a check that couldn't run waits for. One answer can settle many checks, so they gather under it. */
export interface TQuestion {
	key: string;
	/** `length`, `material`, `conditions` or a single `condition:<id>`, when a person can answer it here */
	ask: string | null;
	title: string;
	findings: TFindingView[];
	runIds: string[];
	placementIds: string[];
}

/** The key one reason gathers under. Conditions said once for the project are one question, whichever a check names. */
function questionKey(missing: TCore.Missing, projectWide: ReadonlySet<string>): string {
	if (missing.ask != null) {
		return missing.ask.startsWith('condition:') && projectWide.has(missing.ask.slice('condition:'.length)) ? 'conditions' : missing.ask;
	}
	return missing.question;
}

/** "the battery's short-circuit current isn't published" to a sentence. A fact's own name comes out as words. */
export function reasonSentence(reason: string): string {
	const words = reason.replace(/`([^`]+)`/g, (_, name: string) => humanise(name));
	return `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;
}

/** What one reason asks for, without its ending: `a pump's prime height` */
export function reasonAsks(reason: string): string {
	return reason.replace(/\s+(isn't|aren't)( fully)? (stated|known|published|confirmed|entered|given)\.?$/, '');
}

/**
 * What a gathered question comes down to, in words: what its checks actually want. Empty when the question already says it all,
 * as there's nothing more to name.
 */
export function questionAsks(question: TQuestion, projectWide: ReadonlySet<string> = new Set()): string[] {
	const reasons = question.findings.flatMap((finding) => finding.missing.filter((missing) => questionKey(missing, projectWide) === question.key).map((missing) => missing.reason));
	// What the question already says, whole or in part, isn't said again
	const title = question.title.toLowerCase();
	const asks = [...new Set(reasons.map((reason) => reasonSentence(reasonAsks(reason))))];
	return asks.filter((ask) => !title.startsWith(ask.toLowerCase()));
}

/** What the checks say in numbers: what's wrong by its own count, and what's waiting by how few answers would settle it */
export interface TCheckCounts {
	errors: number;
	warnings: number;
	/** One question can settle many checks */
	questions: number;
	/** Checks that couldn't run, however many questions they gather under */
	waiting: number;
}

export function checkCounts(findings: readonly TFindingView[], projectWide: ReadonlySet<string> = new Set()): TCheckCounts {
	const open = findings.filter((finding) => !finding.isDismissed);
	const waiting = open.filter((finding) => finding.severity === 'not-verified');
	return {
		errors: open.filter((finding) => finding.severity === 'error').length,
		warnings: open.filter((finding) => finding.severity === 'warning').length,
		questions: gatherQuestions(waiting, projectWide).length,
		waiting: waiting.length
	};
}

/** Without the words a section's heading already says, and still a question and not a claim */
export function questionCheckTitle(title: string): string {
	return title.replace(/^Not checked whether /, 'Whether ').replace(/, which depends on how it's laid$/, '');
}

/**
 * Says what stops the checks once. A check waiting on several things goes under the one that most checks wait on, as that's
 * the most useful one to answer, and the questions come most useful first.
 */
export function gatherQuestions(findings: TFindingView[], projectWide: ReadonlySet<string> = new Set()): TQuestion[] {
	const waiting = new Map<string, number>();
	for (const finding of findings) {
		for (const key of new Set(finding.missing.map((missing) => questionKey(missing, projectWide)))) {
			waiting.set(key, (waiting.get(key) ?? 0) + 1);
		}
	}

	const questions = new Map<string, TQuestion & { runs: Set<string>; placements: Set<string> }>();
	for (const finding of findings) {
		const best = [...finding.missing].sort((a, b) => {
			const byCount = (waiting.get(questionKey(b, projectWide)) ?? 0) - (waiting.get(questionKey(a, projectWide)) ?? 0);
			return byCount !== 0 ? byCount : Number(b.ask != null) - Number(a.ask != null);
		})[0];
		const key = best != null ? questionKey(best, projectWide) : finding.ruleId;
		let question = questions.get(key);
		if (question == null) {
			const ask = best?.ask != null ? key : null;
			question = {
				key,
				ask,
				title: ask === 'conditions' ? 'The installation conditions aren\'t stated' : best != null ? reasonSentence(best.ask != null ? best.reason : best.question) : questionCheckTitle(finding.title),
				findings: [],
				runIds: [],
				placementIds: [],
				runs: new Set(),
				placements: new Set()
			};
			questions.set(key, question);
		}
		question.findings.push(finding);
		const covered = finding.missing.filter((missing) => questionKey(missing, projectWide) === key);
		for (const id of covered.length > 0 ? covered.flatMap((missing) => missing.runIds) : finding.runIds) {
			question.runs.add(id);
		}
		for (const id of covered.length > 0 ? covered.flatMap((missing) => missing.placementIds) : finding.placementIds) {
			question.placements.add(id);
		}
	}
	return [...questions.values()]
		.map(({ runs, placements, ...question }) => ({ ...question, runIds: [...runs], placementIds: [...placements] }))
		.sort((a, b) => Number(b.ask === 'conditions') - Number(a.ask === 'conditions') || Number(b.ask != null) - Number(a.ask != null) || b.findings.length - a.findings.length);
}
