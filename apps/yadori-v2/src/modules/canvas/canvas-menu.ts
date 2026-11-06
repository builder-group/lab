import type { TContextItem } from '@/modules/shell';
import type { CanvasCx } from './CanvasCx';
import { hitTest, type THit, type TItemRef } from './scene';

function refOf(hit: THit | null): TItemRef | null {
	switch (hit?.kind) {
		case 'port':
			return { kind: 'placement', id: hit.placementId };
		case 'placement':
		case 'run':
		case 'joint':
		case 'note':
		case 'frame':
			return { kind: hit.kind, id: hit.id };
		default:
			return null;
	}
}

/** What a right click at this point offers. It takes what's under the pointer first, as a Mac app does. */
export function openCanvasMenu(cx: CanvasCx, world: { x: number; y: number }, client: { x: number; y: number }): void {
	const scene = cx.scene;
	if (scene == null) {
		return;
	}
	const ref = refOf(hitTest(scene, world));
	if (ref != null && !cx.isSelected(ref)) {
		cx.select(cx.expandToGroup(ref, false));
	} else if (ref == null) {
		cx.select([]);
	}
	const selection = cx.$selection.value;
	const hasParts = selection.some((one) => one.kind === 'placement');
	const hasRuns = selection.some((one) => one.kind === 'run');
	const hasGroup = selection.some((one) => (one.kind === 'placement' ? scene.placementById.get(one.id)?.placement.groupId != null : false));

	const items: TContextItem[] =
		selection.length > 0
			? [
					{
						label: 'Copy',
						keys: '⌘C',
						onPick: () => {
							cx.copySelection();
						}
					},
					{
						label: 'Duplicate',
						keys: '⌘D',
						onPick: () => {
							cx.duplicateSelection();
						}
					},
					{
						label: 'Delete',
						keys: '⌫',
						onPick: () => {
							cx.deleteSelection();
						}
					},
					'separator',
					...(hasParts
						? ([
								{
									label: 'Bring forward',
									keys: '⌘]',
									onPick: () => {
										cx.reorderSelection('forward');
									}
								},
								{
									label: 'Send back',
									keys: '⌘[',
									onPick: () => {
										cx.reorderSelection('backward');
									}
								},
								'separator',
								{
									label: 'Rotate',
									keys: '⇧R',
									onPick: () => {
										cx.rotateSelection(1);
									}
								},
								hasGroup
									? {
											label: 'Ungroup',
											keys: '⇧⌘G',
											onPick: () => {
												cx.ungroupSelection();
											}
										}
									: {
											label: 'Group',
											keys: '⌘G',
											isDisabled: selection.length < 2,
											onPick: () => {
												cx.groupSelection();
											}
										},
								{
									label: 'Frame selection',
									keys: '⌥⌘G',
									onPick: () => {
										cx.frameSelection();
									}
								}
							] as TContextItem[])
						: []),
					...(hasParts || hasRuns
						? ([
								{
									label: hasRuns && !hasParts ? 'Reroute' : 'Reroute its connections',
									onPick: () => {
										cx.rerouteSelection();
									}
								}
							] as TContextItem[])
						: []),
					'separator',
					{
						label: 'Zoom to selection',
						keys: '⇧2',
						onPick: () => {
							cx.zoomToSelection();
						}
					}
				]
			: [
					...(cx.shell.$appearance.value.adding === 'panel'
						? ([
								{
									label: 'Add part…',
									keys: 'A',
									onPick: () => {
										cx.add.open({ kind: 'here', client });
									}
								},
								'separator'
							] as TContextItem[])
						: []),
					{
						label: 'Paste',
						keys: '⌘V',
						isDisabled: !cx.hasClip,
						onPick: () => {
							cx.paste();
						}
					},
					{
						label: 'Select all',
						keys: '⌘A',
						onPick: () => {
							cx.selectAll();
						}
					},
					'separator',
					{
						label: 'Add a note here',
						keys: 'T',
						onPick: () => {
							cx.$editing.set({ kind: 'new-note', x: world.x, y: world.y });
						}
					},
					'separator',
					{
						label: 'Zoom to fit',
						keys: '⇧1',
						onPick: () => {
							cx.zoomToFit();
						}
					},
					{
						label: 'Zoom to 100%',
						keys: '⌘0',
						onPick: () => {
							cx.zoomTo100();
						}
					}
				];
	// Whatever's left of a section with nothing in it shouldn't leave a line behind
	const tidy = items.filter((item, index) => item !== 'separator' || (items[index + 1] !== 'separator' && index > 0 && index < items.length - 1));
	cx.shell.openContextMenu({ x: client.x, y: client.y, items: tidy });
}
