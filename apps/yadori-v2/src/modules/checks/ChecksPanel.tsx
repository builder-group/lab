import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { findingView, notCoveredList, SEVERITY_LABEL, SEVERITY_ORDER, type TFindingView, type TNotCovered } from '@/modules/inspector/analysis-fields';
import { WorkingBlock } from '@/modules/inspector/Explain';
import { formatWorkingValue } from '@/modules/inspector/format';
import { ControlButton, SeverityGlyph, SourceLine, TextButton } from '@/modules/inspector/kit';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { connectionName, placementName } from '@/modules/parts/part-names';
import { useProjectCx } from '@/modules/project';
import type { TCore } from '@/environment/core';

/**
 * The checks, beside the canvas. Quiet, grouped by severity, with the title bar's counts on the chips. A row goes to the
 * problem on the canvas and opens in place, with its working, source and fix.
 */
export const ChecksPanel: React.FC<{ panel: { kind: 'checks'; instanceKey: string | null } }> = (props) => {
	const { panel } = props;
	const project = useProjectCx();
	const analysis = useFeatureState(project.$analysis);
	const issues = useFeatureState(project.$analysisIssues);

	const [filter, setFilter] = React.useState<TCore.Severity | null>(null);
	const [openKey, setOpenKey] = React.useState<string | null>(panel.instanceKey);
	const [applied, setApplied] = React.useState<string | null>(null);

	// A pin or another panel asking for a check opens it here
	const [seenKey, setSeenKey] = React.useState(panel.instanceKey);
	if (panel.instanceKey !== seenKey) {
		setSeenKey(panel.instanceKey);
		setOpenKey(panel.instanceKey);
		setFilter(null);
	}

	const findings = React.useMemo(() => (analysis?.findings ?? []).map(findingView), [analysis]);
	const open = findings.filter((finding) => !finding.isDismissed);
	const dismissed = findings.filter((finding) => finding.isDismissed);
	const counts = new Map(SEVERITY_ORDER.map((severity) => [severity, open.filter((finding) => finding.severity === severity).length]));

	const notCovered = notCoveredList(analysis);
	const shown = SEVERITY_ORDER.filter((severity) => filter == null || filter === severity);

	const applyFix = (finding: TFindingView): void => {
		if (finding.fix == null) {
			return;
		}
		const [isFixOk] = project.runAll(finding.fix.commands);
		if (isFixOk) {
			setApplied(finding.fix.label);
			setOpenKey(null);
		}
	};

	return (
		<div
			className="flex min-h-full flex-col"
			data-testid="checks-panel"
		>
			<div className="flex h-[40px] shrink-0 items-center gap-1 pr-10 pl-3">
				{SEVERITY_ORDER.filter((severity) => severity !== 'info').map((severity) => {
					const count = counts.get(severity) ?? 0;
					return (
						<button
							aria-label={`${SEVERITY_LABEL[severity]}: ${String(count)}`}
							aria-pressed={filter === severity}
							className={cn('text-ui flex h-[24px] items-center gap-1.5 rounded-md border px-2', filter === severity ? 'bg-control border-line-strong shadow-control text-ink' : 'text-ink-2 hover:bg-hover border-transparent')}
							data-testid={`chip-${severity}`}
							key={severity}
							onClick={() => {
								setFilter(filter === severity ? null : severity);
							}}
							type="button"
						>
							<SeverityGlyph severity={severity} />
							<span className="mono-tabular">{count}</span>
						</button>
					);
				})}
			</div>

			{applied != null ? (
				<div
					className="border-line text-ui text-ink-2 flex items-center justify-between gap-2 border-t px-4 py-2"
					data-testid="fix-applied"
					role="status"
				>
					<span className="min-w-0 truncate">{applied}</span>
					<TextButton
						data-testid="fix-undo"
						onClick={() => {
							project.undo();
							setApplied(null);
						}}
					>
						Undo
					</TextButton>
				</div>
			) : null}

			<div className="flex-1">
				{analysis == null ? (
					<div className="border-line text-ui text-ink-2 border-t px-4 py-3">
						<p>The checks can't run because this project has a problem of its own:</p>
						<ul className="mt-1 flex flex-col gap-0.5">
							{issues.slice(0, 5).map((issue) => (
								<li key={`${issue.path}-${issue.code}`}>{issue.message}</li>
							))}
						</ul>
					</div>
				) : null}
				{analysis != null && !open.length && !dismissed.length ? (
					<p
						className="border-line text-ui text-ink-2 border-t px-4 py-3"
						data-testid="checks-empty"
					>
						The checks that ran found nothing to show.
					</p>
				) : null}
				{shown.map((severity) => {
					const inGroup = open.filter((finding) => finding.severity === severity);
					if (!inGroup.length) {
						return null;
					}
					return (
						<section
							className="border-line border-t py-1"
							data-testid={`group-${severity}`}
							key={severity}
						>
							<h3 className="text-label text-ink-2 flex h-[24px] items-center justify-between px-4 font-semibold">
								{SEVERITY_LABEL[severity]}
							</h3>
							{inGroup.map((finding) => (
								<CheckRow
									finding={finding}
									isOpen={openKey === finding.instanceKey}
									key={finding.instanceKey}
									onApplyFix={() => {
										applyFix(finding);
									}}
									onToggle={() => {
										setOpenKey(openKey === finding.instanceKey ? null : finding.instanceKey);
									}}
								/>
							))}
						</section>
					);
				})}
				{dismissed.length > 0 && filter == null ? (
					<section
						className="border-line border-t py-1"
						data-testid="group-dismissed"
					>
						<h3 className="text-label text-ink-2 flex h-[24px] items-center px-4 font-semibold">Dismissed</h3>
						{dismissed.map((finding) => (
							<div
								className="text-ui flex min-h-[28px] items-center gap-2 px-4"
								data-testid="dismissed-row"
								key={finding.instanceKey}
							>
								<SeverityGlyph severity={finding.severity} />
								<span className="text-ink-2 min-w-0 flex-1 truncate">{finding.title}</span>
								<TextButton
									data-testid="restore"
									onClick={() => {
										project.run('finding.restore', { instanceKey: finding.instanceKey });
									}}
								>
									Restore
								</TextButton>
							</div>
						))}
					</section>
				) : null}
			</div>

			<NotCovered items={notCovered} />
		</div>
	);
};

const CheckRow: React.FC<TCheckRowProps> = (props) => {
	const { finding, isOpen, onToggle, onApplyFix } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const { canvas } = usePanels();
	const [showsWorking, setShowsWorking] = React.useState(false);
	const ref = React.useRef<HTMLDivElement>(null);

	React.useEffect(() => {
		if (isOpen) {
			ref.current?.scrollIntoView({ block: 'nearest' });
		}
	}, [isOpen]);

	const onClick = (): void => {
		if (!isOpen) {
			canvas.focusFinding(finding);
		}
		onToggle();
	};

	const where = whereOf(document, finding);
	const deciding = finding.working.deciding;
	const hasWorking = finding.working.inputs.length > 0 || finding.working.numbers.length > 0 || finding.working.formula != null || finding.working.method !== '' || finding.guideId != null;

	return (
		<div
			className={cn(isOpen && 'bg-accent-tint')}
			data-instance-key={finding.instanceKey}
			data-testid="check-row"
			ref={ref}
		>
			<button
				aria-expanded={isOpen}
				className={cn('flex w-full items-start gap-2 px-4 py-1.5 text-left', !isOpen && 'hover:bg-hover')}
				data-check-button
				onClick={onClick}
				onKeyDown={(event) => {
					if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
						return;
					}
					event.preventDefault();
					const buttons = [...window.document.querySelectorAll<HTMLElement>('[data-check-button]')];
					buttons[buttons.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
				}}
				type="button"
			>
				<span className="mt-[4px] grid w-[10px] shrink-0 place-items-center">
					<SeverityGlyph severity={finding.severity} />
				</span>
				<span className="min-w-0 flex-1">
					<span className="text-ui text-ink block font-medium">{finding.title}</span>
					{where != null ? <span className="text-ui text-ink-2 block truncate">{where}</span> : null}
				</span>
			</button>
			{isOpen ? (
				<div
					className="flex flex-col gap-2 pr-4 pb-3 pl-[28px]"
					data-testid="check-detail"
				>
					<p className="text-ui text-ink">{finding.summary}</p>
					{deciding != null ? (
						<div className="text-ui flex items-baseline justify-between gap-3">
							<span className="text-ink-2">{deciding.name}</span>
							<span className="mono-tabular text-ink font-semibold">{formatWorkingValue(deciding)}</span>
						</div>
					) : null}
					{finding.working.formula != null && !showsWorking ? <pre className="mono-tabular text-ui text-ink break-words whitespace-pre-wrap">{finding.working.formula}</pre> : null}
					{finding.source != null && !showsWorking ? <SourceLine source={finding.source} /> : null}
					{showsWorking ? (
						<WorkingBlock
							explanation={{ summary: finding.summary, working: finding.working, source: finding.source, guideId: finding.guideId, about: where ?? '' }}
							onHide={() => {
								setShowsWorking(false);
							}}
						/>
					) : null}
					{finding.fix != null ? (
						<ControlButton
							className="self-start"
							data-testid="apply-fix"
							isPrimary
							onClick={onApplyFix}
						>
							{finding.fix.label}
						</ControlButton>
					) : null}
					<div className="flex items-center gap-3">
						{hasWorking && !showsWorking ? (
							<TextButton
								data-testid="show-working"
								onClick={() => {
									setShowsWorking(true);
								}}
							>
								Show working
							</TextButton>
						) : null}
						<TextButton
							data-testid="dismiss"
							onClick={() => {
								project.run('finding.dismiss', { instanceKey: finding.instanceKey });
							}}
						>
							Dismiss
						</TextButton>
					</div>
				</div>
			) : null}
		</div>
	);
};

interface TCheckRowProps {
	finding: TFindingView;
	isOpen: boolean;
	onToggle: () => void;
	onApplyFix: () => void;
}

function whereOf(project: TCore.Project, finding: TFindingView): string | null {
	const runId = finding.runIds[0];
	if (runId != null && project.runs[runId] != null) {
		return connectionName(project, runId);
	}
	// The same part placed twice reads as one name
	const names = [...new Set(finding.placementIds.map((id) => placementName(project, id)))];
	return names.length > 0 ? names.slice(0, 3).join(', ') : null;
}

/** What the checks don't cover and which standard does, then, once, the words about a qualified person */
const NotCovered: React.FC<{ items: TNotCovered[] }> = (props) => {
	const { items } = props;
	const { guide } = usePanels();

	return (
		<footer
			className="border-line mt-4 border-t px-4 py-3"
			data-testid="not-covered"
		>
			{items.length > 0 ? (
				<>
					<h3 className="text-ui text-ink mb-1 font-semibold">Not covered by these checks</h3>
					{items.map((item) => (
						<div
							className="text-ui flex min-h-[22px] items-baseline justify-between gap-3 py-[2px]"
							key={item.id}
						>
							<span className="text-ink-2">
								{item.what}{' '}
								{item.guideId != null ? (
									<button
										className="text-accent-strong hover:underline"
										data-testid="not-covered-guide"
										onClick={() => {
											guide.open(item.guideId);
										}}
										type="button"
									>
										Read more
									</button>
								) : (
									<span className="text-ink-3">No Guide article yet.</span>
								)}
							</span>
							{item.standard != null ? <span className="mono-tabular text-micro text-ink-2 shrink-0 text-right">{item.standard}</span> : null}
						</div>
					))}
				</>
			) : null}
			<p className={cn('text-ui text-ink-2', items.length > 0 && 'mt-2')}>Checks find problems. They can't prove there are none, so have a qualified person check the installation.</p>
		</footer>
	);
};
