import { useFeatureState } from 'feature-react/state';
import {
	CalendarRange,
	FilePlus,
	FileText,
	Save,
	Search,
	Sun,
	Table2,
	type LucideIcon
} from 'lucide-react';
import React from 'react';
import { Kbd } from '@/components';
import { cn } from '@/lib';
import { DATABASE_FILE, pageTitle, parentPath, useWorkspace } from '../workspace';

/** ⌘K: jump to any page or run an action by typing a few letters */
export const CommandPalette: React.FC<{ onClose: () => void }> = (props) => {
	const { onClose } = props;
	const workspace = useWorkspace();
	const files = useFeatureState(workspace.$files);
	const [query, setQuery] = React.useState('');
	const [index, setIndex] = React.useState(0);

	const items = React.useMemo((): TItem[] => {
		const actions: TItem[] = [
			{ id: 'today', icon: Sun, label: 'Today', hint: '⌘J', run: () => void workspace.openToday() },
			{
				id: 'review',
				icon: CalendarRange,
				label: 'Weekly review',
				run: () => void workspace.openWeeklyReview()
			},
			{
				id: 'new',
				icon: FilePlus,
				label: 'New page',
				hint: '⌘N',
				run: () => void workspace.createPage('')
			},
			{
				id: 'save',
				icon: Save,
				label: 'Save version',
				hint: '⌘S',
				run: () => void workspace.versions.save()
			}
		];
		const databases = files
			.filter((f) => f.path.endsWith(`/${DATABASE_FILE}`))
			.map((f) => parentPath(f.path));
		const pages: TItem[] = [
			...databases.map((path) => ({
				id: path,
				icon: Table2,
				label: pageTitle(path),
				detail: 'Database',
				run: () => workspace.open(path)
			})),
			...files
				.filter((f) => !f.isDir && f.path.endsWith('.md'))
				.map((f) => ({
					id: f.path,
					icon: FileText,
					label: pageTitle(f.path),
					detail: parentPath(f.path),
					run: () => workspace.open(f.path)
				}))
		];
		const all = [...actions, ...pages];
		if (query.trim() === '') {
			return all;
		}
		return all
			.map((item) => ({ item, score: score(`${item.label} ${item.detail ?? ''}`, query) }))
			.filter((s) => s.score > 0)
			.sort((a, b) => b.score - a.score)
			.map((s) => s.item);
	}, [files, query, workspace]);

	const run = (item: TItem | undefined): void => {
		if (item == null) {
			return;
		}
		onClose();
		item.run();
	};

	return (
		<div
			className="fixed inset-0 z-50 flex items-start justify-center bg-black/15 pt-[14vh]"
			onClick={onClose}
		>
			<div
				className="bg-popover shadow-pop w-[560px] overflow-hidden rounded-xl"
				onClick={(e) => e.stopPropagation()}
			>
				<div className="border-border-1 flex h-12 items-center gap-2.5 border-b px-4">
					<Search className="text-fg-3 size-4" />
					<input
						autoFocus
						value={query}
						onChange={(e) => {
							setQuery(e.target.value);
							setIndex(0);
						}}
						onKeyDown={(e) => {
							if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
								e.preventDefault();
								const step = e.key === 'ArrowDown' ? 1 : -1;
								setIndex((i) => Math.max(0, Math.min(items.length - 1, i + step)));
							}
							if (e.key === 'Enter') {
								run(items[index]);
							}
							if (e.key === 'Escape') {
								onClose();
							}
						}}
						placeholder="Search pages or type a command"
						className="text-fg placeholder:text-fg-3 flex-1 bg-transparent text-base outline-none"
					/>
				</div>
				<div className="max-h-[50vh] overflow-y-auto p-1.5">
					{!items.length ? (
						<p className="text-fg-3 px-3 py-6 text-center text-sm">No matches</p>
					) : null}
					{items.map((item, i) => {
						const Icon = item.icon;
						return (
							<button
								key={item.id}
								type="button"
								onMouseMove={() => setIndex(i)}
								onClick={() => run(item)}
								className={cn(
									'flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left',
									i === index && 'bg-hover'
								)}
							>
								<Icon className="text-fg-3 size-4 shrink-0" />
								<span className="text-fg truncate text-sm">{item.label}</span>
								{item.detail != null && item.detail !== '' ? (
									<span className="text-fg-3 truncate text-xs">{item.detail}</span>
								) : null}
								<span className="flex-1" />
								{item.hint != null ? <Kbd>{item.hint}</Kbd> : null}
							</button>
						);
					})}
				</div>
			</div>
		</div>
	);
};

interface TItem {
	id: string;
	icon: LucideIcon;
	label: string;
	detail?: string;
	hint?: string;
	run: () => void;
}

/** Fuzzy score: every query letter must appear in order, earlier and consecutive matches count more */
function score(text: string, query: string): number {
	const haystack = text.toLowerCase();
	const needle = query.toLowerCase().replace(/\s+/g, '');
	let total = 0;
	let position = 0;
	let streak = 0;
	for (const char of needle) {
		const found = haystack.indexOf(char, position);
		if (found < 0) {
			return 0;
		}
		streak = found === position ? streak + 1 : 0;
		total += 1 + streak * 2 + (found === 0 ? 3 : 0);
		position = found + 1;
	}
	return total;
}
