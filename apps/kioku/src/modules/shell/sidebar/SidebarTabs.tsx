import React from 'react';
import { FileTextIcon, HistoryIcon, SettingsIcon, Tab, TabTrack, Tooltip } from '@/components';
import { cn } from '@/lib';
import { useReviewItems } from '../../source-control';
import type { TTabMode } from '../../workspace';
import { STATE_DOT } from '../backup/BackupBadge';
import { useSyncView } from '../backup/use-sync-view';

const MODES: {
	mode: TTabMode;
	/** The name the selected segment shows, short where the workspace's avatar beside it says whose */
	label: string;
	/** The full name, for the tooltip and screen readers, which stand alone; the label where it is the same */
	name?: string;
	icon: React.FC<{ className?: string }>;
	shortcut?: string;
}[] = [
	{ mode: 'pages', label: 'Pages', icon: FileTextIcon },
	// Notion's version history reads as a clock turning back, clearer than a git branch when shown as an icon alone
	{ mode: 'versions', label: 'Versions', icon: HistoryIcon, shortcut: '⇧⌘G' },
	// ⌘, opens Kioku settings, the app's, as a Mac app's Settings… does; this mode is the workspace's
	{ mode: 'settings', label: 'Settings', name: 'Workspace settings', icon: SettingsIcon }
];

/**
 * The modes in the bottom bar, after the workspace, the library's `Tab` as the page panel's Info and Contents: the
 * current one filled with its icon and name, 28 tall with the sidebar's 18px icons, the others their icon alone, named
 * with their shortcut on hover. The name slides open and closed as the mode changes. The three always show, so the bar
 * never shifts. Versions carries a dot in the color of the page rows' dots while something there needs the person, as
 * VS Code's activity bar badges Source Control. ← and → move between them, as between tabs.
 */
export const SidebarTabs: React.FC<TSidebarTabsProps> = (props) => {
	const { id, mode, onSelect } = props;
	const attention = useVersionsAttention();
	const shown = MODES;
	const onKeyDown = (e: React.KeyboardEvent): void => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') {
			return;
		}
		e.preventDefault();
		const index = shown.findIndex((item) => item.mode === mode);
		const step = e.key === 'ArrowRight' ? 1 : -1;
		const next = shown[(index + step + shown.length) % shown.length]?.mode ?? 'pages';
		onSelect(next);
		document.getElementById(`${id}-${next}-tab`)?.focus();
	};
	return (
		<TabTrack
			role="tablist"
			aria-label="Sidebar tabs"
			className="ml-auto justify-end overflow-hidden"
			onKeyDown={onKeyDown}
		>
			{shown.map((item) => {
				const isSelected = item.mode === mode;
				const dot = item.mode === 'versions' ? attention : null;
				const name = item.name ?? item.label;
				return (
					<Tooltip
						key={item.mode}
						content={dot != null ? `${name} · ${dot.label}` : name}
						shortcut={item.shortcut}
						side="top"
					>
						<Tab
							role="tab"
							isCurrent={isSelected}
							id={`${id}-${item.mode}-tab`}
							aria-label={name}
							aria-selected={isSelected}
							aria-controls={`${id}-${item.mode}`}
							aria-description={dot?.label}
							tabIndex={isSelected ? 0 : -1}
							onClick={() => onSelect(item.mode)}
							className="gap-0 px-2 [--icon-stroke:var(--icon-stroke-row)]"
						>
							<span className="relative flex">
								<item.icon className="size-(--icon-sidebar)" />
								{dot != null ? (
									<span
										data-state={dot.state}
										className={cn(
											'absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2',
											isSelected ? 'ring-fill-raised' : 'ring-transparent',
											STATE_DOT[dot.state]
										)}
									/>
								) : null}
							</span>
							<span
								className={cn(
									'ease-out-quint duration-base grid transition-[grid-template-columns] motion-reduce:transition-none',
									isSelected ? 'grid-cols-[1fr]' : 'grid-cols-[0fr]'
								)}
							>
								<span className="overflow-hidden whitespace-nowrap">
									<span className="pr-0.5 pl-1.5">{item.label}</span>
								</span>
							</span>
						</Tab>
					</Tooltip>
				);
			})}
		</TabTrack>
	);
};

interface TSidebarTabsProps {
	id: string;
	mode: TTabMode;
	onSelect: (mode: TTabMode) => void;
}

/**
 * What waits in Versions, in the page rows' dot colors: a sync that needs the person, or edits not in a version yet,
 * a quiet unsaved dot. `null` while nothing waits.
 */
function useVersionsAttention(): { state: keyof typeof STATE_DOT; label: string } | null {
	const items = useReviewItems();
	const syncView = useSyncView();
	if (syncView?.tone === 'needs') {
		return { state: 'trouble', label: `Backup: ${syncView.label}` };
	}
	if (items.length > 0) {
		return { state: 'yours', label: `${items.length} not in a version yet` };
	}
	return null;
}
