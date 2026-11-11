import React from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib';
import type { CommandContext } from './commands';
import { COMMANDS_BY_ID } from './commandList';

/**
 * A message over the canvas. On a phone the panels are modal sheets, which sit above everything else
 * on the page, so there it goes in that same top layer, last.
 */
export function NoticeToast(props: { raised: boolean; children: React.ReactNode }) {
	const { raised, children } = props;
	const ref = React.useRef<HTMLParagraphElement>(null);
	React.useEffect(() => {
		const element = ref.current;
		if (!raised || !element || typeof element.showPopover !== 'function') return;
		if (element.matches(':popover-open')) element.hidePopover();
		element.showPopover();
	});
	return (
		<p
			ref={ref}
			role="alert"
			popover={raised ? 'manual' : undefined}
			className={cn('bg-foreground text-background max-w-lg rounded-md px-3 py-2 text-sm shadow-lg', raised ? 'fixed inset-x-3 top-auto bottom-24 mx-auto my-0 w-auto border-0' : 'absolute bottom-16 left-1/2 -translate-x-1/2')}
		>
			{children}
		</p>
	);
}

// The editor at phone width: panels become sheets, and a bar along
// the bottom holds what the header and quick bar hold on a wider screen.

export function PhoneSheet(props: { title: string; onClose: () => void; children: React.ReactNode }) {
	const { title, onClose, children } = props;
	const ref = React.useRef<HTMLDialogElement>(null);
	React.useEffect(() => {
		ref.current?.showModal();
	}, []);
	return (
		<dialog
			ref={ref}
			aria-label={title}
			onClose={onClose}
			onClick={(event) => {
				if (event.target === ref.current) ref.current?.close();
			}}
			className="bg-card text-foreground fixed inset-x-0 top-auto bottom-0 m-0 h-[85dvh] max-h-none w-full max-w-none overflow-hidden rounded-t-lg p-0 shadow-xl backdrop:bg-black/40"
		>
			<div className="flex h-full flex-col">
				<header className="border-border flex items-center justify-between border-b px-4 py-2">
					<h2 className="text-sm font-medium">{title}</h2>
					<Button variant="ghost" aria-label={`Close ${title}`} onClick={() => ref.current?.close()}>
						✕
					</Button>
				</header>
				<div className="min-h-0 flex-1 overflow-y-auto [&>aside]:h-full [&>aside]:w-full [&>aside]:border-0">{children}</div>
			</div>
		</dialog>
	);
}

function IconButton(props: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
	const { label, disabled, onClick, children, className } = props;
	return (
		<button type="button" aria-label={label} disabled={disabled} onClick={onClick} className={cn('hover:bg-muted relative flex h-10 min-w-10 items-center justify-center rounded-md px-2 text-base disabled:opacity-40', className)}>
			{children}
		</button>
	);
}

export function PhoneToolbar(props: {
	canUndo: boolean;
	canRedo: boolean;
	issueCount: number;
	safetyCount: number;
	onComponents: () => void;
	onUndo: () => void;
	onRedo: () => void;
	onFit: () => void;
	onIssues: () => void;
}) {
	const { canUndo, canRedo, issueCount, safetyCount, onComponents, onUndo, onRedo, onFit, onIssues } = props;
	return (
		<div className="pointer-events-none fixed inset-x-0 z-30 flex justify-center px-3" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}>
			<div role="toolbar" aria-label="Canvas" className="border-border bg-card pointer-events-auto flex items-center gap-1 rounded-lg border p-1.5 shadow-lg">
				<Button aria-label="Add component" className="h-10 gap-1 px-3" onClick={onComponents}>
					+ Components
				</Button>
				<IconButton label="Undo" disabled={!canUndo} onClick={onUndo}>
					↶
				</IconButton>
				<IconButton label="Redo" disabled={!canRedo} onClick={onRedo}>
					↷
				</IconButton>
				<IconButton label="Fit to screen" onClick={onFit}>
					⤢
				</IconButton>
				<IconButton label="Open validation" onClick={onIssues} className={safetyCount > 0 ? 'text-destructive' : ''}>
					{issueCount > 0 ? '⚠' : '✓'}
					{issueCount > 0 ? <span className={cn('absolute -top-0.5 -right-0.5 min-w-4 rounded-full px-1 text-center text-[10px] text-white', safetyCount > 0 ? 'bg-destructive' : 'bg-primary')}>{issueCount > 99 ? '99+' : issueCount}</span> : null}
				</IconButton>
			</div>
		</div>
	);
}

/** What's selected, above the toolbar: a tap opens its properties. */
export function PhonePeek(props: { kind: 'node' | 'wire'; label: string; onOpen: () => void; onDelete: () => void; onDismiss: () => void }) {
	const { kind, label, onOpen, onDelete, onDismiss } = props;
	return (
		<div className="pointer-events-none fixed inset-x-3 z-30 flex justify-center" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 76px)' }}>
			<div className="border-border bg-card pointer-events-auto flex w-full max-w-md items-center gap-1 rounded-lg border p-1.5 shadow-lg">
				<button type="button" onClick={onOpen} className="hover:bg-muted min-w-0 flex-1 rounded-md px-2 py-1 text-left">
					<span className="block truncate text-sm font-medium">{label || (kind === 'wire' ? 'Wire' : 'Component')}</span>
					<span className="text-muted-foreground block text-xs">Tap to edit</span>
				</button>
				<IconButton label={kind === 'wire' ? 'Delete wire' : 'Delete component'} onClick={onDelete} className="text-destructive">
					🗑
				</IconButton>
				<IconButton label="Deselect" onClick={onDismiss}>
					✕
				</IconButton>
			</div>
		</div>
	);
}

const MORE_SECTIONS: { title: string; items: { id: string; label?: string }[] }[] = [
	{
		title: 'File',
		items: [{ id: 'file.new', label: 'New diagram' }, { id: 'file.templates' }, { id: 'file.open', label: 'Open my diagrams' }, { id: 'file.versions' }]
	},
	{
		title: 'Tools',
		items: [{ id: 'layout.auto', label: 'Auto layout diagram' }, { id: 'layout.route', label: 'Auto route wires' }, { id: 'layout.tidy', label: 'Tidy up diagram' }]
	},
	{ title: 'Export', items: [{ id: 'file.export', label: 'Export' }, { id: 'docs.costs', label: 'Parts and costs' }] },
	{ title: 'Help', items: [{ id: 'help.tour' }] },
	{ title: 'Danger zone', items: [{ id: 'file.clear', label: 'Clear canvas' }] }
];

export function PhoneMoreSheet(props: { context: CommandContext; onClose: () => void; onCalculators: () => void }) {
	const { context, onClose, onCalculators } = props;
	const run = (id: string) => {
		const command = COMMANDS_BY_ID.get(id);
		onClose();
		// The sheet has to close first, or the dialog this opens would sit under it.
		window.setTimeout(() => command?.run(context));
	};
	const row = 'hover:bg-muted w-full rounded-md px-3 py-2 text-left text-sm disabled:opacity-40';
	return (
		<PhoneSheet title="Actions" onClose={onClose}>
			<div className="space-y-3 p-3">
				{MORE_SECTIONS.map((section) => (
					<section key={section.title}>
						<h3 className="text-muted-foreground px-3 pb-1 text-xs font-medium">{section.title}</h3>
						{section.items.map((item) => {
							const command = COMMANDS_BY_ID.get(item.id);
							if (!command) return null;
							const label = item.label ?? (typeof command.label === 'function' ? command.label(context) : command.label);
							return (
								<button key={item.id} type="button" className={row} onClick={() => run(item.id)}>
									{label}
								</button>
							);
						})}
						{section.title === 'Tools' ? (
							<>
								<button type="button" className={row} onClick={onCalculators}>
									Calculators
								</button>
								<button type="button" className={row} onClick={() => context.ui.notify('Schedules and the bill of materials need a bigger screen.')}>
									Schedules &amp; bill of materials <span className="text-muted-foreground text-xs">Desktop only</span>
								</button>
							</>
						) : null}
					</section>
				))}
			</div>
		</PhoneSheet>
	);
}
