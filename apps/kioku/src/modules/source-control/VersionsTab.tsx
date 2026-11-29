import { Ellipsis } from 'lucide-react';
import React from 'react';
import { buttonVariants, IconButton, Menu, MenuContent, MenuItem, MenuTrigger } from '@/components';
import { cn } from '@/lib';
import { ChangesView } from './ChangesView';
import { HistoryView } from './HistoryView';
import { useHistory } from './use-history';
import { useReviewItems } from './use-review-data';
import { VersionSettingsDialog } from './VersionSettingsDialog';

/** The two parts of the sidebar's Versions tab */
export type TVersionsPart = 'changes' | 'history';

/**
 * The sidebar's Versions tab, always of the whole workspace: a switch between Changes, what isn't in a version yet
 * like VS Code's source control, and History, the versions by day. Each part takes the tab's whole height.
 */
export const VersionsTab: React.FC<TVersionsTabProps> = (props) => {
	const { part, onPartChange } = props;
	const id = React.useId();
	const items = useReviewItems();
	// Loaded beside Changes too, so History shows at once and Changes can say when the last version was made
	const history = useHistory();
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="flex shrink-0 items-center gap-1 px-2 pb-2">
				<PartSwitch id={id} part={part} changes={items.length} onChange={onPartChange} />
				<VersionsMenu />
			</div>
			<div
				role="tabpanel"
				id={`${id}-${part}`}
				aria-label={part === 'changes' ? 'Changes' : 'History'}
				className="flex min-h-0 flex-1 flex-col"
			>
				{part === 'changes' ? (
					<ChangesView
						items={items}
						lastVersion={history.versions == null ? undefined : (history.versions[0] ?? null)}
						onShowHistory={() => onPartChange('history')}
					/>
				) : (
					<HistoryView history={history} />
				)}
			</div>
		</div>
	);
};

interface TVersionsTabProps {
	part: TVersionsPart;
	onPartChange: (part: TVersionsPart) => void;
}

/**
 * Capy's segmented control as two tabs of equal width, a card sliding under the chosen one. Changes names how many
 * files wait, so it shows from History too. ← and → switch, like the sidebar's own tabs.
 */
const PartSwitch: React.FC<TPartSwitchProps> = (props) => {
	const { id, part, changes, onChange } = props;
	const onKeyDown = (e: React.KeyboardEvent): void => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') {
			return;
		}
		e.preventDefault();
		const next = part === 'changes' ? 'history' : 'changes';
		onChange(next);
		document.getElementById(`${id}-${next}-tab`)?.focus();
	};
	return (
		<div
			role="tablist"
			aria-label="Changes or history"
			onKeyDown={onKeyDown}
			className="border-border-2 bg-secondary relative grid min-w-0 flex-1 grid-cols-2 gap-0.5 rounded-lg border-[0.5px] p-0.5"
		>
			<span
				aria-hidden
				className={cn(
					'bg-card shadow-card duration-base ease-out-quint pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-3px)] rounded transition-transform',
					part === 'history' && 'translate-x-[calc(100%+2px)]'
				)}
			/>
			{PARTS.map((item) => {
				const isSelected = item.part === part;
				return (
					<button
						key={item.part}
						type="button"
						role="tab"
						id={`${id}-${item.part}-tab`}
						aria-selected={isSelected}
						aria-controls={`${id}-${item.part}`}
						tabIndex={isSelected ? 0 : -1}
						data-selected={isSelected ? '' : undefined}
						onClick={() => onChange(item.part)}
						className={cn(
							buttonVariants({ variant: 'segmented', size: 'xs' }),
							// The sliding card draws the chosen one
							'relative justify-center data-selected:bg-transparent data-selected:shadow-none'
						)}
					>
						{item.label}
						{item.part === 'changes' && changes > 0 ? (
							<span className="text-count-chip text-muted-foreground-2 tabular-nums">
								{changes}
							</span>
						) : null}
					</button>
				);
			})}
		</div>
	);
};

interface TPartSwitchProps {
	id: string;
	part: TVersionsPart;
	/** How many files wait in Changes */
	changes: number;
	onChange: (part: TVersionsPart) => void;
}

const PARTS: { part: TVersionsPart; label: string }[] = [
	{ part: 'changes', label: 'Changes' },
	{ part: 'history', label: 'History' }
];

/** The tab's ⋯ menu. How versions are made is rarely changed, so it stays out of both parts in a dialog of its own. */
const VersionsMenu: React.FC = () => {
	const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);
	return (
		<>
			<Menu>
				<MenuTrigger render={<IconButton label="More actions" size="xs" className="shrink-0" />}>
					<Ellipsis />
				</MenuTrigger>
				<MenuContent align="end" className="w-48">
					<MenuItem onClick={() => setIsSettingsOpen(true)}>Version settings…</MenuItem>
				</MenuContent>
			</Menu>
			<VersionSettingsDialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen} />
		</>
	);
};
