import type { ChargingSource, Complexity, StarterTemplate } from './catalog';

// "Help me choose" scoring.

export type WizardUsage = 'weekend' | 'extended' | 'fulltime';
export type WizardBudget = 'cheap' | 'value' | 'premium';
export type WizardAc = 'yes' | 'no' | 'unsure';

export interface WizardAnswers {
	usage: WizardUsage | null;
	budget: WizardBudget | null;
	charging: ChargingSource[];
	acPower: WizardAc | null;
}

export interface WizardResult {
	template: StarterTemplate;
	score: number;
	/** Keys into the wizard's copy. */
	matchReasons: string[];
}

const LEVELS: Complexity[] = ['Ultra-Basic', 'Basic', 'Intermediate', 'Advanced', 'Ultra-Advanced'];
const USAGE_LEVELS: Record<WizardUsage, Complexity[]> = {
	weekend: ['Ultra-Basic', 'Basic'],
	extended: ['Basic', 'Intermediate'],
	fulltime: ['Intermediate', 'Advanced', 'Ultra-Advanced']
};
const BUDGET_LEVELS: Record<WizardBudget, Complexity[]> = {
	cheap: ['Ultra-Basic', 'Basic'],
	value: ['Basic', 'Intermediate'],
	premium: ['Advanced', 'Ultra-Advanced']
};
const FALLBACK_REASONS = ['wizard.reason.popular', 'wizard.reason.balanced', 'wizard.reason.tested', 'wizard.reason.easy', 'wizard.reason.expandable'];
const RESULT_COUNT = 3;

/** The wording varies by the length of the template's name. */
const reasonFor = (template: StarterTemplate, topic: string): string => `wizard.reason.${topic}${(template.name.length % 3) + 1}`;

function score(answers: WizardAnswers, template: StarterTemplate): WizardResult {
	let total = 0;
	const reasons: string[] = [];

	if (answers.usage) {
		const levels = USAGE_LEVELS[answers.usage];
		if (levels.includes(template.complexity)) {
			total += 3;
			reasons.push(reasonFor(template, answers.usage));
		} else {
			const own = LEVELS.indexOf(template.complexity);
			const distance = Math.min(...levels.map((level) => Math.abs(own - LEVELS.indexOf(level))));
			if (distance === 1) total += 1;
		}
	}

	if (answers.budget) {
		if (BUDGET_LEVELS[answers.budget].includes(template.complexity)) {
			total += 2;
			reasons.push(reasonFor(template, answers.budget));
		}
		const battery = template.specs.batteryCapacity.toLowerCase();
		if (answers.budget === 'cheap' && battery.includes('agm')) {
			total += 1;
			reasons.push('wizard.reason.agm');
		}
		if ((answers.budget === 'value' || answers.budget === 'premium') && battery.includes('lithium')) {
			total += 1;
			reasons.push(reasonFor(template, 'lithium'));
		}
	}

	if (answers.charging.length > 0) {
		let matched = 0;
		for (const source of answers.charging) {
			if (template.chargingSources.includes(source)) {
				matched += 1;
				reasons.push(reasonFor(template, source));
			}
		}
		total += matched * 2;
		if (matched === answers.charging.length && matched === template.chargingSources.length) total += 1;
	}

	if (answers.acPower) {
		const hasAc = template.specs.architecture === 'AC + DC';
		if (answers.acPower === 'yes' && hasAc) {
			total += 3;
			reasons.push(reasonFor(template, 'ac'));
		} else if (answers.acPower === 'no' && template.specs.architecture === 'DC Only') {
			total += 3;
			reasons.push(reasonFor(template, 'dc'));
		} else if (answers.acPower === 'unsure' && hasAc) {
			total += 1;
		}
	}

	const unique = [...new Set(reasons)];
	for (let index = 0; unique.length < RESULT_COUNT && index < FALLBACK_REASONS.length; index += 1) {
		const fallback = FALLBACK_REASONS[index] as string;
		if (!unique.includes(fallback)) unique.push(fallback);
	}
	return { template, score: total, matchReasons: unique.slice(0, RESULT_COUNT) };
}

/** The best three templates for a set of answers. Ties keep the catalogue's order. */
export function recommendTemplates(answers: WizardAnswers, templates: StarterTemplate[]): WizardResult[] {
	return templates
		.map((template) => score(answers, template))
		.sort((a, b) => b.score - a.score)
		.slice(0, RESULT_COUNT);
}
