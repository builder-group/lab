import { describe, expect, it } from 'vitest';
import type { TFindingView } from '@/modules/inspector/analysis-fields';
import { foldConsequences, foldFamilies, gatherQuestions, groupInstances, questionCheckTitle, reasonSentence, type TRuleFamilies } from './check-groups';

function finding(ruleId: string, severity: TFindingView['severity'], extra: Partial<TFindingView> = {}): TFindingView {
	return {
		ruleId,
		instanceKey: `${ruleId}:${(extra.runIds ?? []).join()}`,
		severity,
		danger: 'failure',
		title: ruleId,
		summary: '',
		working: { inputs: [], method: '', formula: null, formulaId: null, numbers: [], deciding: null, decidingTest: null, assumptions: [] },
		source: null,
		guideId: null,
		fix: null,
		choices: [],
		toDo: null,
		placementIds: [],
		runIds: [],
		isDismissed: false,
		dismissal: null,
		isProposed: false,
		missing: [],
		consequenceOf: null,
		...extra
	};
}

const FAMILIES: TRuleFamilies = new Map([
	['drop-limit', { family: 'drop', rank: 3 }],
	['drop-target', { family: 'drop', rank: 2 }],
	['drop-advice', { family: 'drop', rank: 1 }]
]);

describe('the order of the rows', () => {
	it('should put the most dangerous first within a severity, whatever is most common', () => {
		const wear = ['one', 'two', 'three'].map((run) => finding('worn', 'error', { danger: 'wear', instanceKey: run }));
		const groups = groupInstances([...wear, finding('fire', 'error', { danger: 'harm' }), finding('broken', 'error', { danger: 'damage' })].map((one) => ({ finding: one, also: [] })));
		expect(groups.map((group) => group.title)).toEqual(['fire', 'broken', 'worn']);
	});

	it('should keep a fault ahead of what it causes, by the worst it causes', () => {
		const origin = finding('reversed', 'error', { danger: 'damage', instanceKey: 'origin' });
		const follows = finding('burnt', 'error', { danger: 'harm', instanceKey: 'follows', consequenceOf: 'origin' });
		const groups = groupInstances([...foldConsequences([origin, follows].map((one) => ({ finding: one, also: [] }))), { finding: finding('fire', 'error', { danger: 'harm' }), also: [] }]);
		expect(groups[0]?.title).toEqual('reversed');
	});
});

describe('a proposal to dismiss', () => {
	const proposed = { isProposed: true, dismissal: { by: 'agent' as const, reason: 'Why' } };

	it('should never fold out of sight', () => {
		const inFamily = foldFamilies([finding('drop-limit', 'error'), finding('drop-target', 'error', proposed)], FAMILIES);
		expect(inFamily.map((instance) => instance.finding.ruleId).sort()).toEqual(['drop-limit', 'drop-target']);

		const origin = finding('reversed', 'error', { instanceKey: 'origin' });
		const following = finding('reversed', 'error', { ...proposed, instanceKey: 'a', consequenceOf: 'origin' });
		const folded = foldConsequences([origin, following].map((one) => ({ finding: one, also: [] })));
		expect(folded.map((instance) => instance.finding.instanceKey)).toEqual(['origin', 'a']);

		const groups = groupInstances([finding('rule', 'error', { instanceKey: 'one' }), finding('rule', 'error', { instanceKey: 'two' }), finding('rule', 'error', { ...proposed, instanceKey: 'three' })].map((one) => ({ finding: one, also: [] })));
		expect(groups.map((group) => group.instances.length).sort()).toEqual([1, 2]);
	});
});

describe('foldConsequences', () => {
	const origin = finding('reversed', 'error', { instanceKey: 'origin' });
	const follower = (key: string, severity: TFindingView['severity'] = 'error'): TFindingView => finding('reversed', severity, { instanceKey: key, consequenceOf: 'origin' });
	const asInstances = (findings: TFindingView[]) => findings.map((one) => ({ finding: one, also: [] }));

	it('should fold what follows under where to start, with nothing lost and severities as given', () => {
		const folded = foldConsequences(asInstances([follower('a'), origin, follower('b', 'warning')]));

		expect(folded.map((instance) => instance.finding.instanceKey)).toEqual(['origin']);
		expect(folded[0]?.follows?.map((one) => [one.instanceKey, one.severity])).toEqual([
			['a', 'error'],
			['b', 'warning']
		]);
	});

	it('should let each stand on its own when the fault it follows from isn\'t in the list', () => {
		const folded = foldConsequences(asInstances([follower('a'), follower('b')]));

		expect(folded.map((instance) => instance.finding.instanceKey)).toEqual(['a', 'b']);
		expect(folded.every((instance) => instance.follows == null)).toBe(true);
	});

	it('should put where to start first in its severity, on a row of its own', () => {
		const others = [finding('thin', 'error', { instanceKey: 'x' }), finding('thin', 'error', { instanceKey: 'y' }), finding('reversed', 'error', { instanceKey: 'lone' })];
		const groups = groupInstances(foldConsequences(asInstances([...others, follower('a'), origin])));

		expect(groups[0]?.instances.map((instance) => instance.finding.instanceKey)).toEqual(['origin']);
		expect(groups.flatMap((group) => group.instances).map((instance) => instance.finding.instanceKey)).toContain('lone');
	});
});

describe('foldFamilies', () => {
	it('should let the highest ranked speak for one problem in one place, and keep the others under it', () => {
		const [instance, ...rest] = foldFamilies([finding('drop-target', 'warning', { runIds: ['a'] }), finding('drop-limit', 'warning', { runIds: ['a'] }), finding('drop-advice', 'info', { runIds: ['a'] })], FAMILIES);

		expect(rest).toEqual([]);
		expect(instance?.finding.ruleId).toBe('drop-limit');
		expect(instance?.also.map((one) => one.ruleId)).toEqual(['drop-target', 'drop-advice']);
	});

	it('should not fold the same rules across different places, nor rules with no family', () => {
		const instances = foldFamilies([finding('drop-limit', 'warning', { runIds: ['a'] }), finding('drop-target', 'warning', { runIds: ['b'] }), finding('other', 'warning', { runIds: ['a'] })], FAMILIES);

		expect(instances).toHaveLength(3);
	});

	it('should keep every finding reachable', () => {
		const findings = [finding('drop-limit', 'warning', { runIds: ['a'] }), finding('drop-target', 'warning', { runIds: ['a'] }), finding('drop-target', 'warning', { runIds: ['b'] }), finding('other', 'error', { runIds: ['c'] })];
		const reached = foldFamilies(findings, FAMILIES).flatMap((instance) => [instance.finding, ...instance.also]);

		expect(reached).toHaveLength(findings.length);
	});
});

describe('groupInstances', () => {
	it('should put the same rule under one row, worst and then largest first', () => {
		const groups = groupInstances(foldFamilies([finding('small', 'warning', { runIds: ['a'] }), finding('large', 'warning', { runIds: ['b'] }), finding('large', 'warning', { runIds: ['c'] }), finding('bad', 'error', { runIds: ['d'] })], new Map()));

		expect(groups.map((group) => [group.title, group.instances.length])).toEqual([
			['bad', 1],
			['large', 2],
			['small', 1]
		]);
	});
});

describe('gatherQuestions', () => {
	const missing = (reason: string, ask: string | null, runIds: string[]): TFindingView['missing'][number] => ({ reason, question: reason, ask, runIds, placementIds: [] });

	it('should ask once for what one answer settles, whichever reason each check gives', () => {
		const first = { ...missing("a panel's power isn't known", null, []), question: 'what a panel gives is not stated', placementIds: ['pv'] };
		const second = { ...missing("a panel's voltage isn't known", null, []), question: 'what a panel gives is not stated', placementIds: ['pv'] };
		const questions = gatherQuestions([finding('one', 'not-verified', { missing: [first] }), finding('two', 'not-verified', { missing: [second] })]);
		expect(questions).toHaveLength(1);
		expect(questions[0]?.title).toBe('What a panel gives is not stated');
		expect(questions[0]?.findings).toHaveLength(2);
	});

	it('should say what stops many checks once, with the most useful answer first', () => {
		const laid = missing("how it's laid isn't known", 'condition:installation', ['a', 'b']);
		const questions = gatherQuestions(
			[
				finding('one', 'not-verified', { runIds: ['a', 'b'], missing: [laid] }),
				finding('two', 'not-verified', { runIds: ['a', 'b'], missing: [laid] }),
				finding('three', 'not-verified', { runIds: ['c'], missing: [missing("a part's size isn't known", null, ['c'])] })
			],
			new Set(['installation'])
		);

		expect(questions.map((question) => [question.key, question.findings.length, question.runIds.length])).toEqual([
			['conditions', 2, 2],
			["a part's size isn't known", 1, 1]
		]);
	});

	it('should put a check waiting on two things under the one most checks wait on', () => {
		const length = missing("a length isn't confirmed", 'length', ['a']);
		const questions = gatherQuestions([finding('one', 'not-verified', { missing: [length] }), finding('two', 'not-verified', { missing: [length] }), finding('three', 'not-verified', { missing: [missing('a rating', null, ['a']), length] })]);

		expect(questions).toHaveLength(1);
		expect(questions[0]?.findings).toHaveLength(3);
	});

	it('should gather a project-wide condition however a check names it, and leave a connection\'s own apart', () => {
		const questions = gatherQuestions(
			[
				finding('a', 'not-verified', { missing: [missing('temperature', 'condition:ambient', ['a'])] }),
				finding('b', 'not-verified', { missing: [missing('laid', 'condition:installation', ['a'])] }),
				finding('c', 'not-verified', { missing: [missing('distance', 'condition:fuseDistance', ['a'])] })
			],
			new Set(['ambient', 'installation'])
		);

		expect(questions.map((question) => question.ask)).toEqual(['conditions', 'condition:fuseDistance']);
	});

	it('should still show a finding that names no reason', () => {
		const questions = gatherQuestions([finding('notice', 'not-verified', { title: 'Communication is not analysed' })]);

		expect(questions[0]?.title).toBe('Communication is not analysed');
		expect(questions[0]?.ask).toBeNull();
	});
});

describe('wording', () => {
	it('should read as a sentence, with a fact\'s name in words', () => {
		expect(reasonSentence("a fuse's rating isn't known")).toBe("A fuse's rating isn't known");
		expect(reasonSentence("`hasEmcApproval` isn't known for this part")).toBe("Has EMC approval isn't known for this part");
		expect(questionCheckTitle('Not checked whether the fuse has little margin')).toBe('Whether the fuse has little margin');
	});
});
