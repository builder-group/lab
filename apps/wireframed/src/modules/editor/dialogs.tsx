import { Link } from '@tanstack/react-router';
import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { listDiagrams, type DiagramRecord } from '@/modules/diagram';
import { formatShortcut, shortcutsOf, type CheatsheetSection, type ConfirmAction } from './commands';
import { COMMANDS } from './commandList';

function useModal() {
	const ref = React.useRef<HTMLDialogElement>(null);
	React.useEffect(() => {
		const dialog = ref.current;
		if (dialog && !dialog.open) dialog.showModal();
	}, []);
	return ref;
}

export function ConfirmDialog(props: { title: string; body: string; actions: ConfirmAction[]; onClose: () => void }) {
	const { title, body, actions, onClose } = props;
	const ref = useModal();
	return (
		<dialog ref={ref} onClose={onClose} className="bg-card text-foreground m-auto w-full max-w-md rounded-lg p-5 shadow-xl backdrop:bg-black/40">
			<h2 className="font-display mb-2 text-base font-semibold">{title}</h2>
			<p className="text-muted-foreground mb-4 text-sm">{body}</p>
			<div className="flex justify-end gap-2">
				<Button onClick={onClose}>Cancel</Button>
				{actions.map((action, index) => (
					<Button
						key={action.label}
						autoFocus={index === actions.length - 1}
						variant={action.variant === 'secondary' ? 'secondary' : action.variant === 'danger' ? 'danger' : 'primary'}
						onClick={() => {
							onClose();
							action.run();
						}}
					>
						{action.label}
					</Button>
				))}
			</div>
		</dialog>
	);
}

const SECTION_ORDER: { section: CheatsheetSection; heading: string }[] = [
	{ section: 'Edit', heading: 'Edit' },
	{ section: 'File', heading: 'File' },
	{ section: 'Tools', heading: 'Tools' },
	{ section: 'Panels', heading: 'Panels' },
	{ section: 'Transform', heading: 'Transform' },
	{ section: 'Arrange', heading: 'Arrange' },
	{ section: 'View', heading: 'View' },
	{ section: 'Layout', heading: 'Layout and sizing' },
	{ section: 'Zoom', heading: 'Zoom' }
];

/** Gestures with no command behind them, which the cheatsheet still lists. */
const GESTURE_ROWS: Partial<Record<CheatsheetSection, { label: string; keys: string }[]>> = {
	Tools: [{ label: 'Add wire bend', keys: 'Alt + Click' }],
	Panels: [{ label: 'Change section', keys: 'Scroll at the edge' }],
	Transform: [
		{ label: 'Nudge', keys: '← ↑ → ↓' },
		{ label: 'Nudge further', keys: 'Shift + arrows' }
	],
	Zoom: [
		{ label: 'Zoom with a mouse', keys: 'Scroll' },
		{ label: 'Zoom with a trackpad', keys: 'Pinch' },
		{ label: 'Pan', keys: 'Drag the canvas' },
		{ label: 'Pan from anywhere', keys: 'Space + drag' }
	]
};

function Keys(props: { children: string }) {
	return <kbd className="border-border bg-muted rounded border px-1.5 py-0.5 font-sans text-xs whitespace-nowrap">{props.children}</kbd>;
}

function ShortcutRow(props: { label: string; keys: string }) {
	return (
		<div className="flex items-center justify-between gap-4 py-1 text-sm">
			<span>{props.label}</span>
			<Keys>{props.keys}</Keys>
		</div>
	);
}

/** Built from the command list, so anything with a shortcut appears here on its own. */
export function ShortcutsDialog(props: { onClose: () => void }) {
	const { onClose } = props;
	const ref = useModal();
	return (
		<dialog
			ref={ref}
			onClose={onClose}
			aria-labelledby="shortcuts-title"
			className="bg-card text-foreground m-auto max-h-[85vh] w-full max-w-4xl overflow-y-auto rounded-lg p-6 shadow-xl backdrop:bg-black/40"
		>
			<div className="mb-4 flex items-start justify-between gap-4">
				<div>
					<h2 id="shortcuts-title" className="font-display text-lg font-semibold">
						Keyboard shortcuts
					</h2>
					<p className="text-muted-foreground text-sm">
						Speed up your workflow. Press <Keys>?</Keys> anytime to reopen.
					</p>
				</div>
				<Button variant="ghost" onClick={onClose}>
					Close
				</Button>
			</div>
			<div className="columns-1 gap-x-8 md:columns-2">
				{SECTION_ORDER.map(({ section, heading }) => {
					const rows = COMMANDS.filter((command) => command.section === section && shortcutsOf(command).length > 0);
					return (
						<section key={section} className="mb-4 break-inside-avoid">
							<h3 className="text-muted-foreground mb-1 text-xs font-medium uppercase">{heading}</h3>
							{rows.map((command) => (
								<ShortcutRow
									key={command.id}
									label={command.cheatsheetLabel ?? (typeof command.label === 'string' ? command.label : command.id)}
									keys={command.id === 'panels.jump-section' ? 'Alt + 1...9' : formatShortcut(shortcutsOf(command)[0] as string)}
								/>
							))}
							{GESTURE_ROWS[section]?.map((row) => <ShortcutRow key={row.label} {...row} />)}
						</section>
					);
				})}
			</div>
			<p className="text-muted-foreground mt-2 text-xs">
				Hold <Keys>Alt</Keys> and drag a port or label to reposition it. Hold <Keys>Shift</Keys> while clicking to add to a selection.
			</p>
		</dialog>
	);
}

export function OpenDiagramDialog(props: { currentId: string; onOpen: (id: string) => void; onNew: () => void; onClose: () => void }) {
	const { currentId, onOpen, onNew, onClose } = props;
	const ref = useModal();
	const [diagrams, setDiagrams] = React.useState<DiagramRecord[] | null>(null);
	const [query, setQuery] = React.useState('');
	React.useEffect(() => {
		listDiagrams()
			.then(setDiagrams)
			.catch(() => setDiagrams([]));
	}, []);
	const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
	const shown = (diagrams ?? []).filter((record) => terms.every((term) => record.name.toLowerCase().includes(term)));
	return (
		<dialog ref={ref} onClose={onClose} className="bg-card text-foreground m-auto w-full max-w-lg rounded-lg p-5 shadow-xl backdrop:bg-black/40">
			<h2 className="font-display mb-1 text-base font-semibold">Open diagram</h2>
			<p className="text-muted-foreground mb-3 text-sm">Select a saved diagram to open, or create a new one.</p>
			<input
				type="search"
				aria-label="Search diagrams"
				placeholder="Search by name"
				value={query}
				onChange={(event) => setQuery(event.target.value)}
				className={`${inputClass} mb-2`}
			/>
			<ul className="border-border divide-border mb-4 max-h-80 divide-y overflow-y-auto rounded-md border">
				{shown.map((record) => (
					<li key={record.id}>
						<button
							type="button"
							disabled={record.id === currentId}
							className="hover:bg-muted flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm disabled:opacity-50"
							onClick={() => onOpen(record.id)}
						>
							<span className="truncate">{record.name}</span>
							<span className="text-muted-foreground shrink-0 text-xs">
								{record.id === currentId ? 'Open now' : `${record.doc.nodes.length} parts`}
							</span>
						</button>
					</li>
				))}
				{diagrams && shown.length === 0 ? <li className="text-muted-foreground p-3 text-center text-sm">No diagrams match.</li> : null}
			</ul>
			<div className="flex justify-between gap-2">
				<Link to="/dashboard" className="text-muted-foreground self-center text-sm underline underline-offset-2">
					All diagrams
				</Link>
				<div className="flex gap-2">
					<Button onClick={onClose}>Cancel</Button>
					<Button variant="primary" onClick={onNew}>
						New diagram
					</Button>
				</div>
			</div>
		</dialog>
	);
}

export function SaveAsDialog(props: { name: string; onSave: (name: string) => void; onClose: () => void }) {
	const { name, onSave, onClose } = props;
	const ref = useModal();
	const [draft, setDraft] = React.useState(`${name} (Copy)`);
	return (
		<dialog ref={ref} onClose={onClose} className="bg-card text-foreground m-auto w-full max-w-md rounded-lg p-5 shadow-xl backdrop:bg-black/40">
			<form
				method="dialog"
				onSubmit={(event) => {
					event.preventDefault();
					if (draft.trim()) onSave(draft.trim());
				}}
			>
				<h2 className="font-display mb-3 text-base font-semibold">Save as</h2>
				<Field label="Name">
					<input autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} className={inputClass} />
				</Field>
				<div className="mt-4 flex justify-end gap-2">
					<Button onClick={onClose}>Cancel</Button>
					<Button type="submit" variant="primary" disabled={!draft.trim()}>
						Save a copy
					</Button>
				</div>
			</form>
		</dialog>
	);
}
