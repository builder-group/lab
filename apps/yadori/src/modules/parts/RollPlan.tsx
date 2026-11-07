import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { cn } from '@/lib';
import { QuestionMark } from '@/modules/inspector/Explain';
import { formatMetres, formatNumber } from '@/modules/inspector/format';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { materialWords, useProjectCx } from '@/modules/project';
import { connectionName } from './part-names';

/**
 * Which runs go on which roll, from the core's plan. One bar per roll, with each run as a segment, so reading it answers
 * how many rolls to buy and why. Only there when something is drawn.
 */
export const RollPlan: React.FC<TRollPlanProps> = (props) => {
	const { focusGrid } = props;
	const project = useProjectCx();
	const analysis = useFeatureState(project.$analysis);
	const document = useFeatureState(project.$document);
	const packs = useFeatureState(project.$catalog);
	const { canvas } = usePanels();

	const materials = analysis?.materials;
	if (materials == null || (!materials.rollPlans.length && !materials.undecided.runIds.length)) {
		return null;
	}

	const longest = Math.max(1, ...materials.rollPlans.flatMap((plan) => plan.rolls.map((roll) => roll.length)));

	return (
		<section
			className="border-line mt-6 border-t pb-16"
			data-testid="roll-plan"
		>
			<div className="flex h-[36px] items-end gap-2 pb-1.5 pl-4">
				<h2 className="text-ui text-ink font-semibold">Roll plan</h2>
				<span className="text-ui text-ink-2">One run never splits across rolls</span>
				<QuestionMark
					explanation={{ summary: `A run is one length of ${materialWords(packs).plain}. It can't be made from leftovers, so each run goes whole on a roll, longest first.`, guideId: 'roll-plan' }}
					label="How the roll plan works"
				/>
			</div>
			{materials.rollPlans.map((plan) => (
				<RollPlanRow
					document={document}
					focusRun={(runId) => {
						canvas.focusItems([{ kind: 'run', id: runId }]);
						focusGrid();
					}}
					key={plan.materialId}
					longest={longest}
					plan={plan}
				/>
			))}
			{materials.undecided.runIds.length > 0 ? (
				<button
					className="hover:bg-hover border-line text-ui text-ink-2 flex h-[34px] w-full items-center border-b pr-4 pl-4 text-left"
					onClick={() => {
						canvas.focusItems(materials.undecided.runIds.map((id) => ({ kind: 'run' as const, id })));
					}}
					type="button"
				>
					<span className="flex-1">
						{materials.undecided.runIds.length === 1 ? '1 connection has' : `${String(materials.undecided.runIds.length)} connections have`} no material yet
					</span>
					<span className="mono-tabular">
						{materials.undecided.isComplete ? '' : '≥ '}
						{formatMetres(materials.undecided.metres)}
					</span>
				</button>
			) : null}
		</section>
	);
};

interface TRollPlanProps {
	focusGrid: () => void;
	template: string;
}

const RollPlanRow: React.FC<TRollPlanRowProps> = (props) => {
	const { plan, longest, document, focusRun } = props;
	const name = document.parts[plan.materialId]?.definition.name ?? plan.materialId;

	return (
		<div
			className="border-line grid min-h-[34px] grid-cols-[minmax(120px,200px)_1fr_auto] items-center gap-x-3 border-b py-1.5 pr-4 pl-4"
			data-testid="roll-plan-row"
		>
			<span className="text-body text-ink truncate">{name}</span>
			<RollBars
				document={document}
				focusRun={focusRun}
				longest={longest}
				plan={plan}
			/>
			<span className="mono-tabular text-ui text-ink-2 whitespace-nowrap">
				{plan.isEstimate ? '≈ ' : ''}
				{rollCountLabel(plan)}
			</span>
			{plan.unplanned.length > 0 ? <UnplannedLine plan={plan} /> : null}
		</div>
	);
};

interface TRollPlanRowProps {
	plan: TCore.RollPlan;
	longest: number;
	document: TCore.Project;
	focusRun: (runId: string) => void;
}

function rollCountLabel(plan: TCore.RollPlan): string {
	const byLength = new Map<number, number>();
	for (const roll of plan.rolls) {
		byLength.set(roll.length, (byLength.get(roll.length) ?? 0) + 1);
	}
	return [...byLength.entries()].map(([length, count]) => `${String(count)} × ${formatNumber(length, 1)} m`).join(' + ') || 'no rolls';
}

const UnplannedLine: React.FC<{ plan: TCore.RollPlan }> = (props) => {
	const { plan } = props;
	const tooLong = plan.unplanned.filter((run) => run.reason === 'longer-than-any-roll').length;
	const unknown = plan.unplanned.filter((run) => run.reason === 'unknown-length').length;

	return (
		<p className="text-ui text-ink-2 col-start-2 col-end-4 pt-1">
			{tooLong > 0 ? `${String(tooLong)} ${tooLong === 1 ? 'run is' : 'runs are'} longer than any roll. ` : ''}
			{unknown > 0 ? `${String(unknown)} ${unknown === 1 ? 'run has' : 'runs have'} no known length, so ${unknown === 1 ? "it isn't" : "they aren't"} in this plan.` : ''}
		</p>
	);
};

/** One bar per roll, to one scale, so a short roll looks short. Each run is a segment that goes to the canvas. */
export const RollBars: React.FC<TRollBarsProps> = (props) => {
	const { plan, longest, document, focusRun } = props;

	return (
		<div className="flex min-w-0 flex-wrap gap-x-2 gap-y-1">
			{plan.rolls.map((roll) => (
				<div
					className="bg-track flex h-[8px] gap-px overflow-hidden rounded-full"
					data-testid="roll-bar"
					key={roll.runs[0]?.runId ?? String(roll.length)}
					style={{ width: `${String(Math.max(8, (roll.length / longest) * 160))}px` }}
					title={`${formatMetres(roll.used)} used, ${formatMetres(roll.leftover)} left of ${formatMetres(roll.length)}`}
				>
					{roll.runs.map((run) => (
						<button
							aria-label={`${connectionName(document, run.runId)}, ${formatMetres(run.metres)}`}
							className={cn('bg-ink-2 hover:bg-ink h-full min-w-[3px]')}
							key={run.runId}
							onClick={() => {
								focusRun(run.runId);
							}}
							style={{ width: `${String((run.metres / roll.length) * 100)}%` }}
							title={`${connectionName(document, run.runId)}, ${formatMetres(run.metres)}`}
							type="button"
						/>
					))}
				</div>
			))}
		</div>
	);
};

interface TRollBarsProps {
	plan: TCore.RollPlan;
	longest: number;
	document: TCore.Project;
	focusRun: (runId: string) => void;
}
