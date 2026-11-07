import { describe, expect, it, vi } from 'vitest';
import { Ok } from 'tuple-result';
import { partLook, serializeProject } from '@/environment/core';
import type { THost, TMenuCommandId, TUnsavedAnswer, TWindowBridge } from '@/environment/host/types';
import { partOf, samplePack } from '@/test-packs';
import { documentNameOf, ProjectCx } from './ProjectCx';

const CANVAS = 'canvas-1';

function createFakeHost(overrides: Partial<THost> = {}): THost {
	return {
		kind: 'browser',
		openProject: async () => Ok(null),
		saveProject: async (path) => Ok(path ?? 'chosen.yadori'),
		loadPacks: async () => Ok([{ origin: 'bundled', location: 'test', pack: samplePack(), issues: [] }]),
		onMenuCommand: () => () => undefined,
		...overrides
	};
}

function createCx(host = createFakeHost()): ProjectCx {
	const cx = new ProjectCx(host);
	cx.setPackLoads([{ origin: 'bundled', location: 'test', pack: samplePack(), issues: [] }]);
	return cx;
}

function placeBattery(cx: ProjectCx): void {
	cx.runAll([
		{ name: 'part.add', input: { id: 'battery', definition: partOf(samplePack(), 'core-sample/battery') } },
		{ name: 'placement.add', input: { id: 'a', canvasId: CANVAS, partId: 'battery', x: 0, y: 0 } }
	]);
}

describe('ProjectCx class', () => {
	describe('run method', () => {
		it('should start with one canvas and an analysis', () => {
			const cx = createCx();
			expect(cx.$document.value.canvases).toHaveLength(1);
			expect(cx.$analysis.value?.budget.isComplete).toBe(true);
		});

		it('should run analysis after each committed edit and expose the result', () => {
			const cx = createCx();
			placeBattery(cx);
			expect(cx.$analysis.value?.materials.lines[0]?.quantity).toBe(1);
			expect(cx.$analysis.value?.looks['battery']?.isTrueScale).toBe(true);
		});

		it('should record what a check read when it is dismissed, as part of the same edit', () => {
			const cx = createCx();
			cx.runAll([
				{ name: 'part.add', input: { id: 'battery', definition: partOf(samplePack(), 'core-sample/battery') } },
				{ name: 'part.add', input: { id: 'cable', definition: partOf(samplePack(), 'core-sample/cable') } },
				{ name: 'placement.add', input: { id: 'a', canvasId: CANVAS, partId: 'battery', x: 0, y: 0 } }
			]);
			const finding = cx.$analysis.value?.findings[0];
			if (finding == null) {
				throw new Error('The project should have a finding');
			}
			const [isDismissedOk, , dismissed] = cx.run('finding.dismiss', { instanceKey: finding.instanceKey, reason: 'Later' });
			expect(isDismissedOk).toBe(true);
			expect(dismissed?.dismissed[finding.instanceKey]?.against?.summary).toBe(finding.summary);
			expect(cx.$document.value).toBe(dismissed);
			expect(cx.$analysis.value?.findings.find((one) => one.instanceKey === finding.instanceKey)?.isDismissed).toBe(true);
			cx.run('finding.dismiss', { instanceKey: 'no-such-check' });
			expect(cx.$document.value.dismissed['no-such-check']?.against ?? null).toBeNull();
			cx.undo();
			expect(cx.$document.value.dismissed['no-such-check']).toBeUndefined();
		});

		it('should leave the document alone when a command fails', () => {
			const cx = createCx();
			const before = cx.$document.value;
			const [isEditOk, editErr] = cx.run('placement.remove', { id: 'ghost' });
			expect(isEditOk).toBe(false);
			expect(editErr?.code).toBe('not-found');
			expect(cx.$document.value).toBe(before);
			expect(cx.$canUndo.value).toBe(false);
		});

		it('should notify subscribers of the document', () => {
			const cx = createCx();
			const listener = vi.fn();
			cx.$document.listen(listener);
			placeBattery(cx);
			expect(listener).toHaveBeenCalledTimes(1);
		});
	});

	describe('undo and redo', () => {
		it('should step through immutable snapshots and restore analysis', () => {
			const cx = createCx();
			const empty = cx.$document.value;
			placeBattery(cx);
			const placed = cx.$document.value;

			cx.undo();
			expect(cx.$document.value).toBe(empty);
			expect(cx.$analysis.value?.materials.lines).toEqual([]);
			expect(cx.$canRedo.value).toBe(true);

			cx.redo();
			expect(cx.$document.value).toBe(placed);
			expect(cx.$analysis.value?.materials.lines).toHaveLength(1);
		});

		it('should drop the redo branch on a new edit', () => {
			const cx = createCx();
			placeBattery(cx);
			cx.undo();
			cx.run('group.add', { id: 'g', name: 'G' });
			expect(cx.$canRedo.value).toBe(false);
		});

		it('should undo a set of commands in one step', () => {
			const cx = createCx();
			placeBattery(cx);
			cx.undo();
			expect(cx.$document.value.parts).toEqual({});
			expect(cx.$document.value.placements).toEqual({});
		});
	});

	describe('gestures', () => {
		it('should coalesce a drag into one Undo step and analyse only at the end', () => {
			const cx = createCx();
			placeBattery(cx);
			const before = cx.$document.value;
			const analysisBefore = cx.$analysis.value;

			cx.beginGesture();
			for (const x of [10, 20, 30]) {
				cx.run('placement.move', { id: 'a', x, y: 0 });
			}
			expect(cx.$document.value.placements['a']?.x).toBe(30);
			expect(cx.$analysis.value).toBe(analysisBefore);

			cx.commitGesture();
			expect(cx.$analysis.value).not.toBe(analysisBefore);

			cx.undo();
			expect(cx.$document.value).toBe(before);
			cx.redo();
			expect(cx.$document.value.placements['a']?.x).toBe(30);
		});

		it('should restore the start on cancel and leave no step', () => {
			const cx = createCx();
			placeBattery(cx);
			const before = cx.$document.value;
			cx.beginGesture();
			cx.run('placement.move', { id: 'a', x: 99, y: 0 });
			cx.cancelGesture();
			expect(cx.$document.value).toBe(before);
			cx.undo();
			expect(cx.$document.value.placements).toEqual({});
		});

		it('should leave no step for a gesture that changed nothing, and ignore undo during one', () => {
			const cx = createCx();
			placeBattery(cx);
			cx.beginGesture();
			cx.undo();
			expect(cx.$document.value.placements['a']).toBeDefined();
			cx.commitGesture();
			cx.undo();
			expect(cx.$document.value.placements).toEqual({});
			expect(cx.$canUndo.value).toBe(false);
		});
	});

	describe('files', () => {
		it('should save through the host, then open the same project', async () => {
			let saved = '';
			const host = createFakeHost({
				saveProject: async (path, text) => {
					saved = text;
					return Ok(path ?? 'chosen.yadori');
				}
			});
			const cx = createCx(host);
			placeBattery(cx);
			expect(cx.$isDirty.value).toBe(true);

			const [isSaveOk] = await cx.save();
			expect(isSaveOk).toBe(true);
			expect(cx.$filePath.value).toBe('chosen.yadori');
			expect(cx.$isDirty.value).toBe(false);

			const other = createCx(createFakeHost({ openProject: async () => Ok({ path: 'chosen.yadori', text: saved }) }));
			const [isOpenOk, , isOpened] = await other.open();
			expect(isOpenOk && isOpened).toBe(true);
			expect(other.$document.value.placements['a']?.partId).toBe('battery');
			expect(other.$canUndo.value).toBe(false);
			expect(other.$isDirty.value).toBe(false);
		});

		it('should be clean again after undoing back to what was saved', async () => {
			const cx = createCx();
			placeBattery(cx);
			await cx.save();
			cx.run('group.add', { id: 'g', name: 'G' });
			expect(cx.$isDirty.value).toBe(true);
			cx.undo();
			expect(cx.$isDirty.value).toBe(false);
		});

		it('should refuse an invalid file with a named error and keep the document', async () => {
			const cx = createCx(createFakeHost({ openProject: async () => Ok({ path: 'bad.yadori', text: '{ "format": "other" }' }) }));
			placeBattery(cx);
			const before = cx.$document.value;
			const [isOpenOk, openErr] = await cx.open();
			expect(isOpenOk).toBe(false);
			expect(openErr?.code).toBe('invalid-project');
			expect(openErr?.message).toContain('unsupported-format');
			expect(cx.$document.value).toBe(before);
		});

		it('should do nothing when the person cancels', async () => {
			const cx = createCx();
			const before = cx.$document.value;
			const [isOpenOk, , isOpened] = await cx.open();
			expect(isOpenOk).toBe(true);
			expect(isOpened).toBe(false);
			expect(cx.$document.value).toBe(before);
		});
	});

	describe('mount method', () => {
		it('should load packs into the catalog and run analysis again', async () => {
			const cx = new ProjectCx(createFakeHost());
			const stop = cx.mount();
			await vi.waitFor(() => {
				expect(cx.$catalog.value).toHaveLength(1);
			});
			expect(cx.$packLoads.value[0]?.issues).toEqual([]);
			stop();
		});

		it('should run menu commands', () => {
			let send: (id: TMenuCommandId) => void = () => undefined;
			const cx = new ProjectCx(
				createFakeHost({
					onMenuCommand: (listener) => {
						send = listener;
						return () => undefined;
					}
				})
			);
			const stop = cx.mount();
			cx.run('group.add', { id: 'g', name: 'G' });
			send('edit.undo');
			expect(cx.$document.value.groups).toEqual({});
			send('edit.redo');
			expect(cx.$document.value.groups['g']).toBeDefined();
			send('project.new');
			expect(cx.$document.value.groups).toEqual({});
			stop();
		});
	});
});

describe('partLook function', () => {
	it('should give a catalog part the same answer as the analysis', () => {
		const cx = createCx();
		placeBattery(cx);
		const definition = partOf(samplePack(), 'core-sample/battery');
		expect(partLook(definition)).toEqual(cx.$analysis.value?.looks['battery']);
		expect(partLook(definition)).toEqual({ state: 'drawing-and-size', isTrueScale: true });
	});
});

describe('ProjectCx as a document', () => {
	function withWindow(answer: TUnsavedAnswer) {
		const closed = vi.fn();
		const asked = vi.fn();
		const bridge: TWindowBridge = {
			onOpenFile: () => () => undefined,
			onCloseRequest: () => () => undefined,
			ready: () => Promise.resolve([]),
			readProject: (path) => Promise.resolve(Ok({ path, text: '' })),
			setDocument: () => undefined,
			setMenuState: () => undefined,
			noteRecent: () => undefined,
			askUnsaved: (name) => {
				asked(name);
				return Promise.resolve(answer);
			},
			showError: () => Promise.resolve(),
			close: closed,
			hasMaterial: () => Promise.resolve(false)
		};
		const project = new ProjectCx(createFakeHost({ window: bridge }));
		return { project, closed, asked };
	}

	const edit = (project: ProjectCx): void => {
		project.run('canvas.add', { id: 'another', name: 'Another' });
	};

	it('should close at once with nothing unsaved', async () => {
		const { project, closed, asked } = withWindow('cancel');
		await project.closeWindow();
		expect(asked).not.toHaveBeenCalled();
		expect(closed).toHaveBeenCalledOnce();
	});

	it('should stay open when the person cancels', async () => {
		const { project, closed, asked } = withWindow('cancel');
		edit(project);
		await project.closeWindow();
		expect(asked).toHaveBeenCalledWith('Untitled');
		expect(closed).not.toHaveBeenCalled();
	});

	it('should close without saving when told to', async () => {
		const { project, closed } = withWindow('discard');
		edit(project);
		await project.closeWindow();
		expect(closed).toHaveBeenCalledOnce();
		expect(project.$isDirty.value).toBe(true);
	});

	it('should save first, and close once that worked', async () => {
		const { project, closed } = withWindow('save');
		edit(project);
		await project.closeWindow();
		expect(project.$isDirty.value).toBe(false);
		expect(closed).toHaveBeenCalledOnce();
	});

	describe('losing work', () => {
		const example = (): string => {
			const other = new ProjectCx(createFakeHost());
			other.run('canvas.add', { id: 'from-example', name: 'From the example' });
			const [, , text] = serializeProject(other.$document.value);
			return text ?? '';
		};

		it('should let an example take the place of a blank project', () => {
			const { project } = withWindow('cancel');
			expect(project.$isBlank.value).toBe(true);
			expect(project.startFromExample(example())[2]).toBe(true);
			expect(project.$document.value.canvases.some((canvas) => canvas.id === 'from-example')).toBe(true);
			expect(project.$isDirty.value).toBe(false);
		});

		it('should never let an example replace work, saved or not, even with nothing left in it', () => {
			const { project } = withWindow('discard');
			edit(project);
			expect(project.$isBlank.value).toBe(false);
			expect(project.startFromExample(example())[2]).toBe(false);
			expect(project.$document.value.canvases.some((canvas) => canvas.id === 'another')).toBe(true);

			// Taken back, it can still be brought back, so that's not blank either
			project.undo();
			expect(project.$isBlank.value).toBe(false);
			expect(project.startFromExample(example())[2]).toBe(false);
			project.redo();
			expect(project.$document.value.canvases.some((canvas) => canvas.id === 'another')).toBe(true);
		});

		it('should not count a file with work in it as blank', () => {
			const { project } = withWindow('cancel');
			edit(project);
			const [, , text] = serializeProject(project.$document.value);
			project.load(text ?? '', '/saved.yadori');
			expect(project.$isDirty.value).toBe(false);
			expect(project.$isBlank.value).toBe(false);
			expect(project.startFromExample(example())[2]).toBe(false);
			expect(project.$filePath.value).toBe('/saved.yadori');
		});

		it('should ask before a file from Finder or Open Recent replaces unsaved work', async () => {
			const { project, asked } = withWindow('cancel');
			edit(project);
			await project.openFile('/other.yadori');
			expect(asked).toHaveBeenCalledOnce();
			expect(project.$document.value.canvases.some((canvas) => canvas.id === 'another')).toBe(true);
		});

		it('should ask before a new project replaces unsaved work, and stay on cancel', async () => {
			const { project, asked } = withWindow('cancel');
			edit(project);
			const went = await project.whenSafe(() => {
				project.newProject();
			});
			expect(went).toBe(false);
			expect(asked).toHaveBeenCalledOnce();
			expect(project.$document.value.canvases.some((canvas) => canvas.id === 'another')).toBe(true);
		});
	});

	it('should name what Undo and Redo would do', () => {
		const { project } = withWindow('cancel');
		expect(project.$undoLabel.value).toBeNull();
		edit(project);
		expect(project.$undoLabel.value).toBe('Add Canvas');
		project.undo();
		expect(project.$undoLabel.value).toBeNull();
		expect(project.$redoLabel.value).toBe('Add Canvas');
	});

	it('should call a project by its file', () => {
		expect(documentNameOf('/some/where/my van.yadori')).toBe('my van');
		expect(documentNameOf(null)).toBe('Untitled');
	});
});

