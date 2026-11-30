import { useFeatureState } from 'feature-react/state';
import { Check } from 'lucide-react';
import React from 'react';
import { Tooltip } from '@/components';
import { onIndexProgress, type IndexProgress } from '@/environment';
import { cn } from '@/lib';
import { ActorMark } from '../source-control';
import { ownerPath, pageTitle, useWorkspace, type WorkspaceCx } from '../workspace';
import type { TAgentBurst } from './AgentActivityCx';
import type { ShellCx } from './ShellCx';

/**
 * A small status card just above the sidebar's bottom bar, in the slot where Capy puts its setup card, only while
 * something runs in the background: an import from Notion with its phase and count, a backup, the index reading many
 * pages, or an agent editing pages. Kioku's dot-grid loader leads it, or the agent's mark, and work that knows how far it is shows the
 * setup card's progress bar. With several at once, the one that started last shows and the others are counted, "+1".
 * A click opens where the work can be followed or acted on.
 */
export const BackgroundWork: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const all = useActivities(shell);
	const started = useStartOrder(all.map((activity) => activity.key));
	const shown = all.reduce<TActivity | null>(
		(latest, activity) =>
			latest == null || (started[activity.key] ?? 0) >= (started[latest.key] ?? 0)
				? activity
				: latest,
		null
	);
	if (shown == null) {
		return null;
	}
	const others = all.length - 1;
	const label = shown.detail != null ? `${shown.label} · ${shown.detail}` : shown.label;
	// A status named by what runs, quiet for assistive tech since its count moves on every step, holding a button
	// named apart from it, so a page's title in the card never names a button
	return (
		<div
			role="status"
			aria-live="off"
			aria-label={others > 0 ? `${label}, ${others} more` : label}
			className="shrink-0 px-2 pb-2"
		>
			<Tooltip content={shown.tooltip ?? label} side="right" className="max-w-80">
				<button
					type="button"
					aria-label="Show background work"
					onClick={shown.run}
					data-state={shown.isDone ? 'done' : 'running'}
					className="animate-delayed-in bg-card shadow-card hover:bg-card-hover focus-visible:outline-ring-inset flex w-full flex-col gap-1.5 rounded-(--radius-card) border-[0.5px] border-(--card-hairline) px-2.5 py-2 text-left transition-colors duration-100 outline-none select-none"
				>
					<span className="flex min-w-0 items-center gap-2">
						{shown.mark ??
							(shown.isDone ? (
								<Check className="text-muted-foreground-2 size-(--icon-sm) shrink-0" />
							) : (
								<DotGrid />
							))}
						<span
							className={cn(
								'min-w-0 flex-1 truncate text-sm font-medium',
								shown.isDone ? 'text-muted-foreground-1' : 'text-foreground'
							)}
						>
							{shown.label}
						</span>
						{others > 0 ? (
							<span className="text-muted-foreground-2 text-2xs shrink-0 tabular-nums">
								+{others}
							</span>
						) : null}
					</span>
					{shown.share != null || shown.detail != null ? (
						<span className="flex min-w-0 items-center gap-2">
							{shown.share != null ? (
								<span className="bg-border-2 flex h-1 flex-1 overflow-hidden rounded-full">
									<span
										className="bg-primary duration-base h-full rounded-full transition-[width]"
										style={{ width: `${Math.round(Math.min(1, shown.share) * 100)}%` }}
									/>
								</span>
							) : (
								<span className="flex-1" />
							)}
							{shown.detail != null ? (
								<span className="text-muted-foreground-2 text-2xs shrink-0 tabular-nums">
									{shown.detail}
								</span>
							) : null}
						</span>
					) : null}
				</button>
			</Tooltip>
		</div>
	);
};

interface TActivity {
	key: string;
	label: string;
	/** How far it is in words, "340 of 552" or "40%", beside the progress bar */
	detail: string | null;
	/** How far it is from 0 to 1, for the progress bar, `undefined` while it can't tell */
	share?: number;
	tooltip?: string;
	/** A finished burst, shown for a moment after it ends */
	isDone?: boolean;
	/** Who does the work, in place of the loader, such as an agent's mark */
	mark?: React.ReactNode;
	run: () => void;
}

/** What runs in the background now */
function useActivities(shell: ShellCx): TActivity[] {
	const workspace = useWorkspace();
	const notionApi = useFeatureState(shell.notionApi.$state);
	const sync = useFeatureState(workspace.sync.$state);
	const upload = useFeatureState(workspace.sync.$upload);
	const burst = useFeatureState(shell.agentActivity.$burst);
	const reading = useIndexReading();
	// A sync is usually over in a moment, so it shows only once it runs a while or uploads
	const isLongSync = useIsLong(sync.kind === 'syncing', 800);
	const list: TActivity[] = [];

	if (notionApi.kind === 'running') {
		const counted =
			notionApi.total > 0
				? `${COUNT.format(notionApi.done)} of ${COUNT.format(notionApi.total)}`
				: notionApi.requests > 0
					? `${COUNT.format(notionApi.requests)} requests`
					: null;
		list.push({
			key: 'import',
			label: notionApi.isStopping ? 'Stopping the import' : 'Importing from Notion',
			detail: notionApi.isStopping ? null : counted,
			share: notionApi.total > 0 ? notionApi.done / notionApi.total : undefined,
			tooltip: `${notionApi.phase}${counted != null ? ` · ${counted}` : ''}`,
			run: () => shell.$isImportOpen.set(true)
		});
	}
	if (sync.kind === 'syncing' && (upload != null || isLongSync)) {
		list.push({
			key: 'backup',
			label: 'Backing up',
			detail: upload?.percent != null ? `${upload.percent}%` : null,
			share: upload?.percent != null ? upload.percent / 100 : undefined,
			tooltip: workspace.versions.$sync.get().remote ?? undefined,
			run: () => shell.openSettings('sync')
		});
	}
	if (reading != null) {
		list.push({
			key: 'index',
			label: `Reading ${COUNT.format(reading.total)} pages…`,
			detail: `${COUNT.format(reading.done)} done`,
			share: reading.done / Math.max(1, reading.total),
			run: () => {}
		});
	}
	if (burst != null) {
		list.push(agentActivity(burst, shell, workspace));
	}
	return list;
}

function agentActivity(burst: TAgentBurst, shell: ShellCx, workspace: WorkspaceCx): TActivity {
	const title = pageTitle(ownerPath(burst.latest));
	const count = burst.paths.length;
	return {
		key: 'agent',
		label: burst.isActive
			? `${burst.agent} is editing ${title}…`
			: count === 1
				? `${burst.agent} edited ${title}`
				: `${burst.agent} edited ${count} pages`,
		detail: null,
		isDone: !burst.isActive,
		mark: <ActorMark author={{ kind: 'agent', name: burst.agent }} hasTooltip={false} />,
		// Its changes, the latest open in the Versions tab
		run: () => {
			shell.showChanges();
			workspace.openReview({ kind: 'change', path: burst.latest });
		}
	};
}

/** The index reading many pages at once, until it is done or nothing moved for a few seconds */
function useIndexReading(): IndexProgress | null {
	const [reading, setReading] = React.useState<IndexProgress | null>(null);
	React.useEffect(() => {
		let timer: number | undefined;
		const stop = onIndexProgress((progress) => {
			window.clearTimeout(timer);
			const isDone = progress.done >= progress.total;
			setReading(isDone ? null : progress);
			if (!isDone) {
				timer = window.setTimeout(() => setReading(null), 5000);
			}
		});
		return () => {
			stop();
			window.clearTimeout(timer);
		};
	}, []);
	return reading;
}

/** Whether `isOn` has held for `ms` */
function useIsLong(isOn: boolean, ms: number): boolean {
	const [isLong, setIsLong] = React.useState(false);
	React.useEffect(() => {
		if (!isOn) {
			return;
		}
		const timer = window.setTimeout(() => setIsLong(true), ms);
		return () => {
			window.clearTimeout(timer);
			setIsLong(false);
		};
	}, [isOn, ms]);
	return isOn && isLong;
}

/** The order in which each activity by its key was first seen, so the one that started last can show */
function useStartOrder(keys: string[]): Record<string, number> {
	const [order, setOrder] = React.useState<Record<string, number>>({});
	const isChanged =
		keys.some((key) => order[key] == null) || Object.keys(order).some((key) => !keys.includes(key));
	if (isChanged) {
		let last = Math.max(0, ...Object.values(order));
		const next: Record<string, number> = {};
		for (const key of keys) {
			next[key] = order[key] ?? ++last;
		}
		setOrder(next);
	}
	return order;
}

/**
 * Kioku's loader: a 3×3 grid of dots whose light runs from the centre to the edges and the corners in turn, calm
 * enough to sit beside text for minutes, after the dot grid Capy uses for its working states. Still for reduced
 * motion.
 */
export const DotGrid: React.FC<{ className?: string }> = (props) => {
	const { className } = props;
	return (
		<svg
			aria-hidden
			viewBox="0 0 12 12"
			className={cn('text-muted-foreground-1 size-(--icon-sm) shrink-0', className)}
		>
			{DOTS.map((dot) => (
				<circle
					key={`${dot.x}-${dot.y}`}
					cx={dot.x}
					cy={dot.y}
					r={1.15}
					fill="currentColor"
					style={{ animationDelay: `${dot.ring * 220}ms` }}
					className="animate-dot-wave opacity-25 motion-reduce:animate-none motion-reduce:opacity-60"
				/>
			))}
		</svg>
	);
};

// Each dot by its ring: the centre, the four sides, then the four corners
const DOTS = [2, 6, 10].flatMap((y) =>
	[2, 6, 10].map((x) => ({ x, y, ring: (x === 6 ? 0 : 1) + (y === 6 ? 0 : 1) }))
);

const COUNT = new Intl.NumberFormat('en-GB');
