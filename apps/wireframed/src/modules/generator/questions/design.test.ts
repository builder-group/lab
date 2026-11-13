import { describe, expect, it } from 'vitest';
import { designFrom, exactPlace, initialAnswers, noWattsNote, planFrom, reduceAnswers, rowIssues, searchPlaces, specFrom, type AnswerAction, type Answers } from './design';
import reference from './question-cases.json';

const SITE = { label: 'United Kingdom', region: 'uk', matched: true };

const withoutIds = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (key, inner: unknown) => (key === 'id' && typeof inner === 'string' && inner.startsWith('appliance-') ? undefined : inner)));

function answersFor(actions: unknown[]): Answers {
	let answers = initialAnswers(230, SITE);
	for (const action of actions) answers = reduceAnswers(answers, action as AnswerAction);
	return answers;
}

describe('answers and sizing', () => {
	describe.each(reference.runs.map((run) => [run.name, run] as const))('%s', (_, run) => {
		it('reaches the same answers', () => {
			const normal = (answers: Record<string, unknown>) => {
				const { extras: _extras, loadTotals, listBeforeTotals, ...rest } = answers;
				return withoutIds({ ...rest, loadTotals: loadTotals ?? null, listBeforeTotals: listBeforeTotals ?? null });
			};
			expect(normal({ ...answersFor(run.actions) })).toEqual(normal(run.answers));
		});

		it('sizes the same system', () => {
			expect(withoutIds(designFrom(answersFor(run.actions)))).toEqual(run.design);
		});

		it('asks for the same spec', () => {
			const answers = answersFor(run.actions);
			const { standard: _standard, ...spec } = specFrom(answers, designFrom(answers), 'iec');
			expect(spec).toEqual(run.spec);
		});

		it('raises the same row issues', () => {
			const { appliances } = answersFor(run.actions);
			expect(rowIssues(appliances)).toEqual(run.rowIssues);
			expect(noWattsNote(appliances)).toEqual(run.noWatts);
		});
	});

	it('a refused build lists what stops it', () => {
		const answers = answersFor([{ type: 'buildType', buildType: 'van' }, { type: 'charging', patch: { shore: false } }, { type: 'starter', level: 'heavy' }, { type: 'choose', patch: { inverterW: 0 } }]);
		expect(planFrom(answers, 'iec').blockers).toEqual(['Mains appliances need an inverter or hook-up to run from.']);
	});
});

describe('places', () => {
	it.each(reference.search.map((entry) => [entry.query, entry] as const))('%s', (query, expected) => {
		expect(searchPlaces(query).map((place) => place.name)).toEqual(expected.names);
		expect(exactPlace(query)?.name ?? null).toBe(expected.exact);
	});
});
