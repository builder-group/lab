import { ChevronRight, CircleAlert, CircleCheck, LoaderCircle, TriangleAlert } from 'lucide-react';
import React from 'react';
import type { StudioCx } from '@/modules/studio';
import { formatTime } from '@/modules/project';
import { tipsInTimeOrder, type TExportPreflight, type TPreflightIssue } from '@/modules/building';

/**
 * Preflight in the export sheet, like Final Cut's share warnings with Xcode's issue list: a summary line
 * that discloses the issues, the same problem model as the hit summary. Clicking an issue closes the sheet and
 * shows it in Track, or in Film with the Camera selected for a framing problem.
 */
export const ExportPreflight: React.FC<TExportPreflightProps> = (props) => {
	const { cx, preflight } = props;
	const hasIssues = preflight.issues.length > 0 && preflight.state === 'checked';
	// Warnings start disclosed and notes folded, until the user toggles the list
	const [toggledOpen, setToggledOpen] = React.useState<boolean | null>(null);
	const isOpen = toggledOpen ?? preflight.warnings > 0;

	return (
		<div className="mm-preflight" aria-label="Preflight">
			<button className="mm-preflight-summary" disabled={!hasIssues} aria-expanded={hasIssues ? isOpen : undefined} onClick={() => setToggledOpen(!isOpen)} type="button">
				<PreflightIcon preflight={preflight} />
				<span className="min-w-0 flex-1 truncate font-medium">{preflight.summary}</span>
				{hasIssues ? (
					<span className="mm-disclosure" data-open={isOpen}>
						<ChevronRight size={11} strokeWidth={2.2} />
					</span>
				) : null}
			</button>
			{hasIssues && isOpen ? (
				<ul className="mm-preflight-list">
					{preflight.issues.map((issue) => (
						<li key={issue.id}>
							<PreflightRow issue={issue} onReveal={issue.target != null ? () => issue.target != null && cx.revealIssue(issue.target) : undefined} />
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
};

interface TExportPreflightProps {
	cx: StudioCx;
	preflight: TExportPreflight;
}

const PreflightRow: React.FC<{ issue: TPreflightIssue; onReveal?: () => void }> = (props) => {
	const { issue, onReveal } = props;
	const content = (
		<>
			<SeverityIcon severity={issue.severity} />
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="truncate">{issue.time != null ? (issue.listTitle ?? issue.title) : issue.title}</span>
				{issue.detail != null && issue.detail.length > 0 ? <span className="mm-preflight-detail">{issue.detail}</span> : null}
			</span>
			{issue.time != null ? <span className="mm-row-secondary shrink-0">{formatTime(issue.time)}</span> : null}
		</>
	);
	if (onReveal == null) return <div className="mm-preflight-row">{content}</div>;
	return (
		<button className="mm-preflight-row" data-clickable onClick={onReveal} title={issue.target?.workspace === 'film' ? 'Show in Film with the Camera' : 'Show in Track'} type="button">
			{content}
		</button>
	);
};

/** Problem, tip, check or spinner for the preflight summary, the mark the timeline's summary leads with */
export const PreflightIcon: React.FC<{ preflight: TExportPreflight }> = (props) => {
	const { preflight } = props;
	if (preflight.state === 'pending') return <LoaderCircle size={14} strokeWidth={2} className="shrink-0 animate-spin text-[var(--text-secondary)]" aria-label="Checking" />;
	if (preflight.warnings > 0) return <SeverityIcon severity="warning" />;
	if (tipsInTimeOrder(preflight).length > 0) return <SeverityIcon severity="info" />;
	return <CircleCheck size={14} strokeWidth={1.8} className="shrink-0 text-[var(--good)]" aria-label="Ready" />;
};

/** Two tiers, as the status mark draws them in Track: a Problem red with !, a tip Xcode's amber triangle */
const SeverityIcon: React.FC<{ severity: TPreflightIssue['severity'] }> = (props) =>
	props.severity === 'warning' ? (
		<CircleAlert size={14} strokeWidth={1.8} className="mt-px shrink-0 text-[var(--bad)]" aria-label="Problem" />
	) : (
		<TriangleAlert size={14} strokeWidth={1.8} className="mt-px shrink-0 text-[var(--warn)]" aria-label="Tip" />
	);
