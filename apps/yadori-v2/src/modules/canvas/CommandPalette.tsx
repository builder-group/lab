import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { searchCatalog } from '@/modules/catalog/catalog-search';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { addFromCatalogCommands, useProjectCx } from '@/modules/project';
import { storeAppearance, useShellCx } from '@/modules/shell';
import { useCanvasCx } from './CanvasProvider';
import { kindsConnect, portKey } from './scene';

interface TPaletteItem {
	id: string;
	label: string;
	hint?: string;
	section: string;
	isDisabled?: boolean;
	run: () => void;
}

const MAX_SHOWN = 12;

function matches(words: string[], text: string): boolean {
	const lower = text.toLowerCase();
	return words.every((word) => lower.includes(word));
}

/** Cmd+K: any action, any part on this project, and anything in the Catalog, from one field */
export const CommandPalette: React.FC = () => {
	const shell = useShellCx();
	const isOpen = useFeatureState(shell.$isPaletteOpen);

	React.useEffect(() => {
		const onKeyDown = (event: KeyboardEvent): void => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
				event.preventDefault();
				shell.$isPaletteOpen.set(!shell.$isPaletteOpen.value);
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
		};
	}, [shell]);

	return isOpen ? <Palette /> : null;
};

const Palette: React.FC = () => {
	const shell = useShellCx();
	const cx = useCanvasCx();
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const packs = useFeatureState(project.$catalog);
	const { catalog, partsList } = usePanels();
	const selection = cx.$selection.value;
	const isRulersShown = useFeatureState(cx.$isRulersShown);
	const isOnCanvas = cx.scene != null;
	const hasAddPanel = useFeatureState(shell.$appearance).adding === 'panel';
	const hasSelection = selection.length > 0;
	const [query, setQuery] = React.useState('');
	const [active, setActive] = React.useState(0);
	const listRef = React.useRef<HTMLDivElement>(null);

	const close = (): void => {
		shell.$isPaletteOpen.set(false);
	};

	const items = React.useMemo((): TPaletteItem[] => {
		const action = (label: string, run: () => void, hint?: string, isDisabled = false): TPaletteItem => ({ id: `action:${label}`, label, hint, run, section: 'Actions', isDisabled });
		const words = query.trim().toLowerCase().split(/\s+/).filter((word) => word !== '');
		const actions = [
			action('Show the checks', () => { shell.openRight({ kind: 'checks', instanceKey: null }); }, 'C'),
			action('State the conditions for the project', () => { shell.openRight({ kind: 'checks', instanceKey: null }); }),
			action('Simulate', () => { shell.toggleSimulate(); }, 'S'),
			action('Open the Guide', () => { shell.openRight({ kind: 'guide', articleId: null }); }),
			action('Show the parts list', () => { shell.showPartsList(); }, '⌘1'),
			...document.canvases.map((canvas, index) => action(`Show ${canvas.name}`, () => { shell.showCanvas(canvas.id); }, `⌘${String(index + 2)}`)),
			...(hasAddPanel
				? [
						action('Add a part', () => { cx.add.open({ kind: 'rail' }); }, 'A', !isOnCanvas),
						action(shell.$isSidebarOpen.value ? 'Hide the sidebar' : 'Show the sidebar', () => { shell.toggleSidebar(); }),
						action('Connect an agent', () => { shell.openRight({ kind: 'agent' }); }),
						action('Show every control', () => { shell.unfoldAll(); })
					]
				: [action('Search the Catalog', () => { catalog.focusSearch(); })]),
			...(import.meta.env.DEV
				? [
						action(hasAddPanel ? 'Development: add from a tray and a Catalog tab' : 'Development: add from the add panel', () => {
							const next = { ...shell.$appearance.value, adding: hasAddPanel ? ('tray' as const) : ('panel' as const) };
							shell.$appearance.set(next);
							storeAppearance(next);
						})
					]
				: []),
			action('Group the parts list', () => { shell.showPartsList(); partsList.$wantsGroupMenu.set(partsList.$wantsGroupMenu.value + 1); }, '⌥G'),
			action('Filter the parts list', () => { shell.showPartsList(); partsList.$wantsFilterFocus.set(partsList.$wantsFilterFocus.value + 1); }, '/'),
			action('Zoom to fit', () => { cx.zoomToFit(); }, '⇧1', !isOnCanvas),
			action('Zoom to selection', () => { cx.zoomToSelection(); }, '⇧2', !hasSelection),
			action('Zoom to 100%', () => { cx.zoomTo100(); }, '⌘0', !isOnCanvas),
			action('Select all', () => { cx.selectAll(); }, '⌘A', !isOnCanvas),
			action('Duplicate', () => { cx.duplicateSelection(); }, '⌘D', !hasSelection),
			action('Delete', () => { cx.deleteSelection(); }, '⌫', !hasSelection),
			action('Group', () => { cx.groupSelection(); }, '⌘G', selection.length < 2),
			action('Ungroup', () => { cx.ungroupSelection(); }, '⇧⌘G', !hasSelection),
			action('Frame selection', () => { cx.frameSelection(); }, '⌥⌘G', !hasSelection),
			action('Bring forward', () => { cx.reorderSelection('forward'); }, '⌘]', !hasSelection),
			action('Send back', () => { cx.reorderSelection('backward'); }, '⌘[', !hasSelection),
			action('Rotate', () => { cx.rotateSelection(1); }, '⇧R', !hasSelection),
			action('Align left', () => { cx.alignSelection('left'); }, '⌥A', selection.length < 2),
			action('Align horizontal centres', () => { cx.alignSelection('center-x'); }, '⌥H', selection.length < 2),
			action('Align right', () => { cx.alignSelection('right'); }, '⌥D', selection.length < 2),
			action('Align top', () => { cx.alignSelection('top'); }, '⌥W', selection.length < 2),
			action('Align vertical centres', () => { cx.alignSelection('center-y'); }, '⌥V', selection.length < 2),
			action('Align bottom', () => { cx.alignSelection('bottom'); }, '⌥S', selection.length < 2),
			action('Distribute horizontally', () => { cx.distributeSelection('x'); }, '⌃⌥H', selection.length < 3),
			action('Distribute vertically', () => { cx.distributeSelection('y'); }, '⌃⌥V', selection.length < 3),
			action('Set the position or rotation', () => {
				shell.openRight({ kind: 'selection' });
				requestAnimationFrame(() => {
					window.document.querySelector<HTMLInputElement>('[data-testid="position-x"]')?.select();
				});
			}, undefined, !hasSelection),
			action(isRulersShown ? 'Hide the rulers' : 'Show the rulers', () => { cx.toggleRulers(); }, '⌥R', !isOnCanvas),
			action('Reroute', () => { cx.rerouteSelection(); }, undefined, !hasSelection),
			action('Undo', () => { cx.undo(); }, '⌘Z'),
			action('Redo', () => { cx.redo(); }, '⇧⌘Z'),
			action('Hide the panels', () => { shell.togglePanels(); }, '⌘\\'),
			action('Show the shortcuts', () => { cx.$isHelpOpen.set(true); }, '?')
		].filter((item) => matches(words, item.label));

		const parts = words.length === 0 ? [] : Object.entries(document.parts).flatMap(([id, part]): TPaletteItem[] => {
			if (!matches(words, `${part.definition.name} ${part.definition.brand ?? ''} ${part.definition.model ?? ''}`)) {
				return [];
			}
			const placed = Object.entries(document.placements).flatMap(([placementId, placement]) => (placement.partId === id ? [{ kind: 'placement' as const, id: placementId }] : []));
			const runs = Object.entries(document.runs).flatMap(([runId, run]) => (run.materialId === id ? [{ kind: 'run' as const, id: runId }] : []));
			return [
				{
					id: `part:${id}`,
					label: part.definition.name,
					section: 'In this project',
					hint: placed.length > 0 ? `${String(placed.length)} placed` : runs.length > 0 ? `${String(runs.length)} ${runs.length === 1 ? 'connection' : 'connections'}` : 'Not placed',
					run: () => {
						if (placed.length + runs.length > 0) {
							cx.focusItems([...placed, ...runs]);
						} else {
							shell.openRight({ kind: 'peek', partId: id });
						}
					}
				}
			];
		});

		const inProject = new Set(Object.values(document.parts).map((part) => part.definition.id));
		const fromCatalog = words.length === 0 ? [] : searchCatalog(packs, query).flatMap((entry): TPaletteItem[] => {
			if (inProject.has(entry.part.id)) {
				return [];
			}
			return [
				{
					id: `catalog:${entry.part.id}`,
					label: entry.part.name,
					section: hasAddPanel ? 'Add' : 'Add from the Catalog',
					run: () => {
						if (hasAddPanel && isOnCanvas) {
							cx.add.pick(entry, null);
							return;
						}
						const { partId, commands } = addFromCatalogCommands(document, entry.pack, entry.part);
						const [isOk] = project.runAll(commands);
						if (isOk) {
							shell.openRight({ kind: 'peek', partId });
						}
					}
				}
			];
		}).slice(0, 6);

		// With one part selected, its free ports to what can take them, by name, so a connection can be drawn without the pointer
		const [only] = selection;
		const scene = cx.scene;
		const fromItem = hasAddPanel && only?.kind === 'placement' && selection.length === 1 && words.length > 0 ? scene?.placementById.get(only.id) : null;
		const connections = fromItem != null && scene != null
			? fromItem.shape.ports.flatMap(({ port }): TPaletteItem[] => {
					const a = { placementId: fromItem.id, portId: port.id };
					if (scene.connectedPorts.has(portKey(a))) {
						return [];
					}
					return scene.placements.flatMap((item) => {
						if (item.id === fromItem.id) {
							return [];
						}
						return item.shape.ports.flatMap((other): TPaletteItem[] => {
							const b = { placementId: item.id, portId: other.port.id };
							const label = `Connect ${port.name} to ${item.placement.label ?? item.definition.name}, ${other.port.name}`;
							if (!kindsConnect(scene.kinds, port.kind, other.port.kind) || scene.connectedPorts.has(portKey(b)) || !matches(words, label)) {
								return [];
							}
							return [{ id: `connect:${portKey(a)}:${portKey(b)}`, label, section: 'Connect', run: () => { cx.connectPorts(a, b); } }];
						});
					});
				}).slice(0, 6)
			: [];

		return [...connections, ...parts, ...actions, ...fromCatalog].slice(0, MAX_SHOWN);
	}, [query, document, packs, cx, shell, project, catalog, isOnCanvas, hasSelection, selection.length, isRulersShown, partsList, hasAddPanel]);

	const enabled = items.flatMap((item, index) => (item.isDisabled === true ? [] : [index]));
	const activeIndex = enabled.includes(active) ? active : (enabled[0] ?? -1);

	React.useEffect(() => {
		listRef.current?.querySelector('[data-active=true]')?.scrollIntoView({ block: 'nearest' });
	}, [activeIndex]);

	const runAt = (index: number): void => {
		const item = items[index];
		if (item != null && item.isDisabled !== true) {
			close();
			item.run();
		}
	};

	return (
		<div
			className="fixed inset-0 z-50"
			data-testid="command-palette"
			onPointerDown={(event) => {
				if (event.target === event.currentTarget) {
					close();
				}
			}}
		>
			<div className="bg-control border-line-strong shadow-popover absolute top-[72px] left-1/2 w-[min(480px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-lg border">
				<input
					aria-label="Find a part or an action"
					autoFocus
					className="text-body text-ink placeholder:text-ink-3 border-line h-[38px] w-full border-b bg-transparent px-3 outline-none!"
					data-testid="command-palette-input"
					onChange={(event) => {
						setQuery(event.target.value);
						setActive(0);
					}}
					onKeyDown={(event) => {
						event.stopPropagation();
						if (event.key === 'Escape') {
							close();
						} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
							event.preventDefault();
							const at = enabled.indexOf(activeIndex);
							setActive((event.key === 'ArrowDown' ? enabled[at + 1] ?? enabled[0] : enabled[at - 1] ?? enabled.at(-1)) ?? 0);
						} else if (event.key === 'Enter') {
							event.preventDefault();
							runAt(activeIndex);
						} else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
							event.preventDefault();
							close();
						}
					}}
					placeholder="Find a part or an action"
					value={query}
				/>
				<div
					className="max-h-[344px] overflow-y-auto p-1"
					ref={listRef}
					role="listbox"
				>
					{items.length === 0 ? <p className="text-ui text-ink-2 px-2 py-1.5">Nothing by that name.</p> : null}
					{items.map((item, index) => (
						<React.Fragment key={item.id}>
							{items[index - 1]?.section !== item.section ? <div className="text-label text-ink-2 px-2 pt-1.5 pb-0.5 font-semibold">{item.section}</div> : null}
							<button
								aria-selected={index === activeIndex}
								className={cn('text-ui flex h-[28px] w-full items-center justify-between gap-3 rounded-sm px-2 text-left', item.isDisabled === true ? 'text-ink-3' : 'text-ink', index === activeIndex && 'bg-accent-tint')}
								data-active={index === activeIndex}
								data-testid="command-palette-item"
								disabled={item.isDisabled}
								onClick={() => {
									runAt(index);
								}}
								onPointerEnter={() => {
									if (item.isDisabled !== true) {
										setActive(index);
									}
								}}
								role="option"
								type="button"
							>
								<span className="min-w-0 truncate">{item.label}</span>
								{item.hint != null ? <span className="mono-tabular text-micro text-ink-2 shrink-0">{item.hint}</span> : null}
							</button>
						</React.Fragment>
					))}
				</div>
			</div>
		</div>
	);
};
