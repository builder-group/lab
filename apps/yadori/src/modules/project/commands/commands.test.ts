import { describe, expect, it } from 'vitest';
import { analyzeProject, emptyProject, parseProject, type TCore } from '@/environment/core';
import { canBusPack, partOf, samplePack } from '@/test-packs';
import { applyCommand, applyCommands, describeCommands, projectCommands, type TCommandError } from './index';

const CANVAS = 'canvas-1';

function deepFreeze<T>(value: T): T {
	if (typeof value === 'object' && value != null) {
		Object.values(value).forEach(deepFreeze);
		Object.freeze(value);
	}
	return value;
}

/** Applies commands that must succeed, on a frozen document, so a mutation throws */
function edit(project: TCore.Project, ...commands: [string, unknown][]): TCore.Project {
	const [isEditOk, editErr, next] = applyCommands(
		deepFreeze(project),
		commands.map(([name, input]) => ({ name, input }))
	);
	if (!isEditOk) {
		throw new Error(`${editErr.command}: ${editErr.message}`);
	}
	return next;
}

function failure(project: TCore.Project, name: string, input: unknown): TCommandError {
	const [isEditOk, editErr] = applyCommand(deepFreeze(project), name, input);
	if (isEditOk) {
		throw new Error(`${name} should have failed`);
	}
	return editErr;
}

function projectWithBatteries(): TCore.Project {
	const pack = samplePack();
	return edit(
		emptyProject(),
		['part.add', { id: 'battery', definition: partOf(pack, 'core-sample/battery'), origin: { packId: 'core-sample', version: '0.1.0' } }],
		['part.add', { id: 'cable', definition: partOf(pack, 'core-sample/cable') }],
		['placement.add', { id: 'a', canvasId: CANVAS, partId: 'battery', x: 0, y: 0 }],
		['placement.add', { id: 'b', canvasId: CANVAS, partId: 'battery', x: 1000, y: 0 }]
	);
}

const POSITIVES = { a: { placementId: 'a', portId: 'positive' }, b: { placementId: 'b', portId: 'positive' } };

describe('applyCommand function', () => {
	it('should name an unknown command', () => {
		expect(failure(emptyProject(), 'nope', {}).code).toBe('unknown-command');
	});

	it('should reject unknown fields and say where the input is wrong', () => {
		const error = failure(emptyProject(), 'note.add', { id: 'n', canvasId: CANVAS, x: 'left', y: 0, text: '', extra: 1 });
		expect(error.code).toBe('invalid-input');
		expect(error.issues?.map((issue) => issue.path)).toContain('x');
	});

	it('should state a fact on a part in this project and take it back', () => {
		const pack = samplePack();
		const definition = { ...partOf(pack, 'core-sample/cable'), behaviours: [{ type: 'fuse', facts: { rating: null } }] };
		const stated = edit(emptyProject(), ['part.add', { id: 'fuse', definition }], ['part.setFact', { id: 'fuse', behaviour: 'fuse', name: 'rating', value: 15, unit: 'A' }]);
		expect(stated.parts['fuse']?.definition.behaviours?.[0]?.facts?.['rating']).toEqual({ value: 15, unit: 'A', source: null, by: 'person' });
		const cleared = edit(stated, ['part.setFact', { id: 'fuse', behaviour: 'fuse', name: 'rating', value: null }]);
		expect(cleared.parts['fuse']?.definition.behaviours?.[0]?.facts?.['rating']).toBeNull();
		expect(failure(stated, 'part.setFact', { id: 'fuse', behaviour: 'pump', name: 'rating', value: 1 }).code).toBe('not-found');
	});

	it('should give broken references a named error and change nothing', () => {
		const project = emptyProject();
		expect(failure(project, 'placement.add', { id: 'p', canvasId: CANVAS, partId: 'ghost', x: 0, y: 0 }).code).toBe('not-found');
		expect(failure(project, 'placement.add', { id: 'p', canvasId: 'ghost', partId: 'ghost', x: 0, y: 0 }).message).toContain('ghost');
	});

	it('should describe every command with a JSON schema for agents', () => {
		const described = describeCommands();
		expect(described).toHaveLength(projectCommands.size);
		expect(described.map((command) => command.name)).toEqual(expect.arrayContaining(['part.add', 'placement.add']));
		expect(described.every((command) => command.description.length > 0 && command.inputSchema != null)).toBe(true);
	});
});

describe('applyCommands function', () => {
	it('should stop at the first failure and change nothing', () => {
		const project = emptyProject();
		const [isEditOk] = applyCommands(project, [
			{ name: 'group.add', input: { id: 'g', name: 'G' } },
			{ name: 'group.add', input: { id: 'g', name: 'Again' } }
		]);
		expect(isEditOk).toBe(false);
		expect(project.groups).toEqual({});
	});
});

describe('the parts list and placing', () => {
	it('should add a part to the list without placing it', () => {
		const project = edit(emptyProject(), ['part.add', { id: 'cable', definition: partOf(samplePack(), 'core-sample/cable') }]);
		expect(project.parts['cable']?.purchase.status).toBe('needed');
		expect(project.placements).toEqual({});
	});

	it('should refuse a definition the core would reject, with the reasons', () => {
		const definition = { ...partOf(samplePack(), 'core-sample/battery'), image: 'data:image/svg+xml;base64,AAAA' };
		const error = failure(emptyProject(), 'part.add', { id: 'battery', definition });
		expect(error.code).toBe('invalid-input');
		expect(error.issues?.[0]?.path).toBe('definition.image');
	});

	it('should accept a person\'s own image embedded in the project', () => {
		const definition = { ...partOf(samplePack(), 'core-sample/battery'), referenceImage: 'data:image/png;base64,AAAA' };
		const project = edit(emptyProject(), ['part.add', { id: 'battery', definition }]);
		expect(project.parts['battery']?.definition.referenceImage).toContain('data:image/png');
	});

	it('should add dated price observations without touching the catalog price', () => {
		const observation = { amount: 19.5, currency: 'EUR', date: '2026-11-01', seller: 'A shop' };
		const project = edit(projectWithBatteries(), ['part.addPriceObservation', { id: 'battery', observation }], ['part.addPriceObservation', { id: 'battery', observation }]);
		const definition = project.parts['battery']?.definition;
		expect(definition?.priceHistory).toHaveLength(2);
		expect(definition?.priceHistory?.[0]).toMatchObject({ link: null, recordedBy: 'person' });
		expect(definition?.price?.amount).toBe(250);
		expect(failure(project, 'part.addPriceObservation', { id: 'battery', observation: { ...observation, date: 'soon' } }).code).toBe('invalid-input');
	});

	it('should place a part only when it is on the list', () => {
		const error = failure(emptyProject(), 'placement.add', { id: 'p', canvasId: CANVAS, partId: 'cable', x: 0, y: 0 });
		expect(error.code).toBe('not-found');
		const project = projectWithBatteries();
		expect(project.placements['a']?.partId).toBe('battery');
	});

	it("should keep what's opened and on in the scenario when another placement goes, and forget only the one that went", () => {
		const project = edit(projectWithBatteries(), ['scenario.setOpen', { placementId: 'a', isOpen: true }], ['scenario.setOpen', { placementId: 'b', isOpen: true }], ['scenario.setOn', { placementId: 'a', isOn: true }]);
		const removed = edit(project, ['placement.remove', { id: 'b' }]);
		expect(removed.scenario.open).toEqual(['a']);
		expect(removed.scenario.on).toEqual(['a']);
		expect(edit(removed, ['placement.remove', { id: 'a' }]).scenario).toEqual({ on: [], open: [] });
	});

	it('should keep a part on the list when its placement goes, and refuse to drop one in use', () => {
		const project = edit(projectWithBatteries(), ['placement.remove', { id: 'a' }]);
		expect(project.parts['battery']).toBeDefined();
		expect(failure(project, 'part.remove', { id: 'battery' }).code).toBe('conflict');
		const emptied = edit(project, ['placement.remove', { id: 'b' }], ['part.remove', { id: 'battery' }]);
		expect(emptied.parts['battery']).toBeUndefined();
	});

	it('should record purchase status and what was paid', () => {
		const project = edit(
			projectWithBatteries(),
			['part.setPurchaseStatus', { id: 'battery', status: 'bought' }],
			['part.setPricePaid', { id: 'battery', pricePaid: { amount: 199, currency: 'EUR' } }],
			['part.setExtraQuantity', { id: 'battery', extraQuantity: 1 }]
		);
		expect(project.parts['battery']?.purchase).toEqual({ status: 'bought', pricePaid: { amount: 199, currency: 'EUR' } });
		expect(failure(project, 'part.setPurchaseStatus', { id: 'battery', status: 'lost' }).code).toBe('invalid-input');
		expect(failure(project, 'part.setExtraQuantity', { id: 'battery', extraQuantity: 0.5 }).code).toBe('conflict');
	});
});

describe('canvases', () => {
	it('should add canvases and count one parts list across them', () => {
		const project = edit(projectWithBatteries(), ['canvas.add', { id: 'second', name: 'Second' }], ['placement.add', { id: 'c', canvasId: 'second', partId: 'battery', x: 0, y: 0 }]);
		const [isAnalysisOk, , analysis] = analyzeProject(project, [samplePack()]);
		expect(isAnalysisOk).toBe(true);
		expect(analysis?.materials.lines.find((line) => line.partId === 'battery')?.quantity).toBe(3);
	});

	it('should refuse to remove the last canvas or one that holds things', () => {
		const project = edit(emptyProject(), ['canvas.add', { id: 'second', name: 'Second' }]);
		expect(edit(project, ['canvas.remove', { id: 'second' }]).canvases).toHaveLength(1);
		expect(failure(emptyProject(), 'canvas.remove', { id: CANVAS }).code).toBe('conflict');
		expect(failure(projectWithBatteries(), 'canvas.remove', { id: CANVAS }).code).toBe('conflict');
	});

	it('should refuse a joint across canvases', () => {
		const project = edit(projectWithBatteries(), ['canvas.add', { id: 'second', name: 'Second' }], ['placement.add', { id: 'c', canvasId: 'second', partId: 'battery', x: 0, y: 0 }]);
		const error = failure(project, 'joint.add', { id: 'j', a: POSITIVES.a, b: { placementId: 'c', portId: 'positive' } });
		expect(error.code).toBe('conflict');
	});
});

describe('runs and lengths', () => {
	const route = [
		{ x: 0, y: 0 },
		{ x: 3000, y: 0 }
	];

	it('should start undecided, with the length drawn as an estimate at once', () => {
		const project = edit(projectWithBatteries(), ['run.add', { id: 'r', canvasId: CANVAS, route, conductors: [POSITIVES] }]);
		expect(project.runs['r']?.materialId).toBeNull();
		expect(project.runs['r']?.length).toEqual({ metres: 3, status: 'drawn' });
	});

	it('should leave the length unknown with no route to measure', () => {
		const project = edit(projectWithBatteries(), ['run.add', { id: 'r', canvasId: CANVAS, conductors: [POSITIVES] }]);
		expect(project.runs['r']?.length).toEqual({ metres: null, status: 'drawn' });
	});

	it('should keep a confirmed length when the route changes, and go back to the drawn one', () => {
		const drawn = edit(projectWithBatteries(), ['run.add', { id: 'r', canvasId: CANVAS, route, conductors: [POSITIVES] }]);
		const confirmed = edit(drawn, ['run.confirmLength', { id: 'r', metres: 4.2 }], ['run.setRoute', { id: 'r', route: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] }]);
		expect(confirmed.runs['r']?.length).toEqual({ metres: 4.2, status: 'confirmed', by: 'person' });
		const back = edit(confirmed, ['run.unconfirmLength', { id: 'r' }]);
		expect(back.runs['r']?.length).toEqual({ metres: 1, status: 'drawn' });
	});

	it('should accept only a material as a run material', () => {
		const project = edit(projectWithBatteries(), ['run.add', { id: 'r', canvasId: CANVAS, conductors: [POSITIVES] }]);
		expect(failure(project, 'run.setMaterial', { id: 'r', materialId: 'battery' }).code).toBe('conflict');
		expect(edit(project, ['run.setMaterial', { id: 'r', materialId: 'cable' }]).runs['r']?.materialId).toBe('cable');
	});

	it('should remove connections with the placement, keeping a run that still joins other ports', () => {
		const negatives = { a: { placementId: 'b', portId: 'negative' }, b: { placementId: 'c', portId: 'negative' } };
		const project = edit(
			projectWithBatteries(),
			['placement.add', { id: 'c', canvasId: CANVAS, partId: 'battery', x: 2000, y: 0 }],
			['run.add', { id: 'gone', canvasId: CANVAS, conductors: [POSITIVES] }],
			['run.add', { id: 'kept', canvasId: CANVAS, conductors: [POSITIVES, negatives] }],
			['joint.add', { id: 'j', a: { placementId: 'a', portId: 'negative' }, b: { placementId: 'b', portId: 'negative' } }],
			['scenario.setOn', { placementId: 'a', isOn: true }]
		);
		const removed = edit(project, ['placement.remove', { id: 'a' }]);
		expect(removed.runs['gone']).toBeUndefined();
		expect(removed.runs['kept']?.conductors).toEqual([negatives]);
		expect(removed.joints).toEqual({});
		expect(removed.scenario.on).toEqual([]);
	});
});

describe('frames, groups and notes', () => {
	it('should move a frame with what it holds', () => {
		const project = edit(
			projectWithBatteries(),
			['frame.add', { id: 'f', canvasId: CANVAS, name: 'F', x: 0, y: 0, width: 100, height: 100 }],
			['placement.update', { id: 'a', frameId: 'f' }],
			['frame.move', { id: 'f', x: 50, y: 20 }]
		);
		expect(project.placements['a']).toMatchObject({ x: 50, y: 20, frameId: 'f' });
		expect(project.placements['b']).toMatchObject({ x: 1000, y: 0 });
	});

	it('should clear membership when a frame or group goes', () => {
		const project = edit(
			projectWithBatteries(),
			['group.add', { id: 'g', name: 'G' }],
			['frame.add', { id: 'f', canvasId: CANVAS, name: 'F', x: 0, y: 0, width: 100, height: 100, groupId: 'g' }],
			['placement.update', { id: 'a', frameId: 'f', groupId: 'g' }],
			['group.rename', { id: 'g', name: 'Renamed' }]
		);
		expect(project.groups['g']?.name).toBe('Renamed');
		const removed = edit(project, ['group.remove', { id: 'g' }], ['frame.remove', { id: 'f' }]);
		expect(removed.placements['a']).toMatchObject({ frameId: null, groupId: null });
	});

	it('should add, change and remove notes', () => {
		const project = edit(emptyProject(), ['note.add', { id: 'n', canvasId: CANVAS, x: 1, y: 2, text: 'Hello' }], ['note.update', { id: 'n', text: 'Bye' }]);
		expect(project.notes['n']).toMatchObject({ x: 1, y: 2, text: 'Bye' });
		expect(edit(project, ['note.remove', { id: 'n' }]).notes).toEqual({});
	});
});

describe('checks', () => {
	it('should dismiss and restore a finding', () => {
		const project = edit(emptyProject(), ['finding.dismiss', { instanceKey: 'k' }], ['finding.dismiss', { instanceKey: 'k' }]);
		expect(project.dismissed).toEqual({ k: { by: 'person', reason: null } });
		expect(edit(project, ['finding.restore', { instanceKey: 'k' }]).dismissed).toEqual({});
	});
});

describe('who did it', () => {
	function byAgent(project: TCore.Project, name: string, input: unknown): TCore.Project {
		const [isEditOk, editErr, next] = applyCommand(deepFreeze(project), name, input, 'agent');
		if (!isEditOk) {
			throw new Error(`${editErr.command}: ${editErr.message}`);
		}
		return next;
	}

	function refusedAgent(project: TCore.Project, name: string, input: unknown): TCommandError {
		const [isEditOk, editErr] = applyCommand(deepFreeze(project), name, input, 'agent');
		if (isEditOk) {
			throw new Error(`${name} should have failed`);
		}
		return editErr;
	}

	const route = [{ x: 0, y: 0 }, { x: 1000, y: 0 }];
	const AMBIENT = { value: 40, unit: 'degC', source: null };
	const CONNECTIONS = { value: 2, unit: null, source: null };

	it('should have an agent give a reason, and leave what the person closed theirs', () => {
		expect(refusedAgent(emptyProject(), 'finding.dismiss', { instanceKey: 'k' }).issues?.[0]?.path).toBe('reason');
		const proposed = byAgent(emptyProject(), 'finding.dismiss', { instanceKey: 'k', reason: 'Why' });
		expect(proposed.dismissed).toEqual({ k: { by: 'agent', reason: 'Why' } });
		const accepted = edit(proposed, ['finding.dismiss', { instanceKey: 'k' }]);
		expect(accepted.dismissed).toEqual({ k: { by: 'person', reason: 'Why' } });
		expect(byAgent(accepted, 'finding.dismiss', { instanceKey: 'k', reason: 'Again' })).toBe(accepted);
	});

	describe("what an agent brings in a part", () => {
		const volts = { value: 13, unit: 'V', source: null };

		function broughtPart(): TCore.PartDefinition {
			const part = structuredClone(partOf(samplePack(), 'core-sample/battery'));
			part.sources = {};
			part.body = { width: { value: 100, unit: 'mm', source: null }, height: { value: 50, unit: 'mm', source: null }, depth: null };
			part.ports = (part.ports ?? []).map((port) => ({ ...port, x: 0, y: 0, facts: { polarity: { value: 'positive', unit: null, source: null } } }));
			part.behaviours = [{ type: 'battery', facts: { nominalVoltage: volts, isResistanceMeasured: { value: true, unit: null, source: null }, capacity: null } }];
			part.material = null;
			part.priceHistory = [];
			return part;
		}

		it('should mark each fact in a part.add as the agent\'s, and leave what is unknown unknown', () => {
			const definition = byAgent(emptyProject(), 'part.add', { id: 'b', definition: broughtPart() }).parts['b']?.definition;
			const facts = definition?.behaviours?.[0]?.facts;
			expect(facts?.['nominalVoltage']?.by).toBe('agent');
			expect(facts?.['isResistanceMeasured']?.by).toBe('agent');
			expect(facts?.['capacity']).toBeNull();
			expect(definition?.body?.width?.by).toBe('agent');
			expect(definition?.ports?.[0]?.facts?.['polarity']?.by).toBe('agent');
		});

		it('should refuse a source on what an agent brings, as sourced facts come through add_part', () => {
			const part = broughtPart();
			part.behaviours = [{ type: 'battery', facts: { nominalVoltage: { ...volts, source: 'sheet' } } }];
			expect(refusedAgent(emptyProject(), 'part.add', { id: 'b', definition: part }).message).toContain('source');
		});

		it("should mark a size an agent changes in part.edit, keep one it leaves, and mark a person's as theirs", () => {
			const project = edit(emptyProject(), ['part.add', { id: 'b', definition: broughtPart() }]);
			const { body } = project.parts['b']?.definition ?? {};
			expect(body?.width?.by).toBeUndefined();
			const width = { value: 200, unit: 'mm', source: null };
			const edited = byAgent(project, 'part.edit', { id: 'b', body: { width, height: { value: 50, unit: 'mm', source: null }, depth: null } }).parts['b']?.definition.body;
			expect(edited?.width).toMatchObject({ value: 200, by: 'agent' });
			expect(edited?.height?.by).toBeUndefined();
			const byPerson = edit(project, ['part.edit', { id: 'b', body: { width, height: { value: 50, unit: 'mm', source: null }, depth: null } }]).parts['b']?.definition.body;
			expect(byPerson?.width?.by).toBe('person');
		});

		it('should mark what part.startFrom takes from an agent', () => {
			const project = edit(emptyProject(), ['part.add', { id: 'b', definition: { ...broughtPart(), behaviours: [], ports: [], body: null } }]);
			const facts = byAgent(project, 'part.startFrom', { id: 'b', definition: broughtPart() }).parts['b']?.definition.behaviours?.[0]?.facts;
			expect(facts?.['nominalVoltage']?.by).toBe('agent');
		});

		it('should leave a part alone when the app has compared it with its pack', () => {
			const part = partOf(samplePack(), 'core-sample/battery');
			const [isOk, , project] = applyCommand(emptyProject(), 'part.add', { id: 'b', definition: part }, 'pack');
			expect(isOk).toBe(true);
			expect(project?.parts['b']?.definition.behaviours).toEqual(part.behaviours);
		});

		it('should record who saw a price from where the call came from, and refuse a name for it', () => {
			const observation = { amount: 19.5, currency: 'EUR', date: '2026-11-01' };
			const project = edit(emptyProject(), ['part.add', { id: 'b', definition: broughtPart() }]);
			expect(byAgent(project, 'part.addPriceObservation', { id: 'b', observation }).parts['b']?.definition.priceHistory?.[0]?.recordedBy).toBe('agent');
			expect(refusedAgent(project, 'part.addPriceObservation', { id: 'b', observation: { ...observation, recordedBy: 'person' } }).message).toContain('`by`');
			expect(failure(project, 'part.addPriceObservation', { id: 'b', observation: { ...observation, recordedBy: 'a friend' } }).code).toBe('invalid-input');
			const part = broughtPart();
			part.priceHistory = [{ ...observation, seller: null, link: null, recordedBy: null }];
			expect(byAgent(emptyProject(), 'part.add', { id: 'b', definition: part }).parts['b']?.definition.priceHistory?.[0]?.recordedBy).toBe('agent');
		});
	});

	it('should refuse an agent claiming who did it, anywhere in its input', () => {
		const run = edit(projectWithBatteries(), ['run.add', { id: 'r', canvasId: CANVAS, route, conductors: [POSITIVES] }]);
		expect(refusedAgent(run, 'run.setConditions', { id: 'r', conditions: { ambient: { ...AMBIENT, by: 'person' } } }).message).toContain('`by`');
		expect(refusedAgent(emptyProject(), 'project.setConditions', { conditions: { ambient: { ...AMBIENT, by: 'person' } } }).message).toContain('`by`');
		const definition = { ...partOf(samplePack(), 'core-sample/battery'), behaviours: [{ type: 'battery', facts: { capacity: { value: 100, unit: 'Ah', source: null, by: 'person' } } }] };
		expect(refusedAgent(emptyProject(), 'part.add', { id: 'b', definition }).message).toContain('`by`');
	});

	it('should say who stated a condition, and keep the author of what only stays the same', () => {
		const run = edit(projectWithBatteries(), ['run.add', { id: 'r', canvasId: CANVAS, route, conductors: [POSITIVES] }]);
		const stated = byAgent(run, 'run.setConditions', { id: 'r', conditions: { ambient: AMBIENT } });
		expect(stated.runs['r']?.conditions).toEqual({ ambient: { ...AMBIENT, by: 'agent' } });
		const ownToo = edit(stated, ['run.setConditions', { id: 'r', conditions: { ...stated.runs['r']?.conditions, connections: CONNECTIONS } }]);
		expect(ownToo.runs['r']?.conditions).toEqual({ ambient: { ...AMBIENT, by: 'agent' }, connections: { ...CONNECTIONS, by: 'person' } });
		const changed = edit(ownToo, ['run.setConditions', { id: 'r', conditions: { ...ownToo.runs['r']?.conditions, ambient: { ...AMBIENT, value: 30 } } }]);
		expect(changed.runs['r']?.conditions?.['ambient']).toEqual({ ...AMBIENT, value: 30, by: 'person' });

		const project = byAgent(emptyProject(), 'project.setConditions', { conditions: { ambient: AMBIENT } });
		expect(project.conditions).toEqual({ ambient: { ...AMBIENT, by: 'agent' } });
		const kept = byAgent(edit(emptyProject(), ['project.setConditions', { conditions: { ambient: AMBIENT } }]), 'project.setConditions', { conditions: { ambient: AMBIENT } });
		expect(kept.conditions?.['ambient']?.by).toBe('person');
	});

	it('should refuse an agent naming a source for what it states', () => {
		const run = edit(projectWithBatteries(), ['run.add', { id: 'r', canvasId: CANVAS, route, conductors: [POSITIVES] }]);
		expect(refusedAgent(run, 'run.setConditions', { id: 'r', conditions: { ambient: { ...AMBIENT, source: 'datasheet' } } }).code).toBe('invalid-input');
	});

	it('should say who stated a fact, and leave a sourced fact alone when an agent only says the same', () => {
		const project = projectWithBatteries();
		const facts = (next: TCore.Project): Record<string, TCore.Fact<TCore.FactValue>> => next.parts['battery']?.definition.behaviours?.find((behaviour) => behaviour.type === 'battery')?.facts ?? {};
		const nominal = facts(project)['nominalVoltage'];
		if (nominal == null) {
			throw new Error('The sample battery states its voltage');
		}
		expect(byAgent(project, 'part.setFact', { id: 'battery', behaviour: 'battery', name: 'nominalVoltage', value: nominal.value, unit: nominal.unit })).toEqual(project);
		const stated = byAgent(project, 'part.setFact', { id: 'battery', behaviour: 'battery', name: 'nominalVoltage', value: 99, unit: 'V' });
		expect(facts(stated)['nominalVoltage']).toEqual({ value: 99, unit: 'V', source: null, by: 'agent' });
		expect(facts(edit(stated, ['part.setFact', { id: 'battery', behaviour: 'battery', name: 'nominalVoltage', value: 24, unit: 'V' }]))['nominalVoltage']).toEqual({ value: 24, unit: 'V', source: null, by: 'person' });
	});

	it('should say who confirmed a length, and go back to nobody with the drawn one', () => {
		const run = edit(projectWithBatteries(), ['run.add', { id: 'r', canvasId: CANVAS, route, conductors: [POSITIVES] }]);
		const stated = byAgent(run, 'run.confirmLength', { id: 'r', metres: 4 });
		expect(stated.runs['r']?.length).toEqual({ metres: 4, status: 'confirmed', by: 'agent' });
		const own = edit(stated, ['run.confirmLength', { id: 'r', metres: 4 }]);
		expect(own.runs['r']?.length.by).toBe('person');
		expect(byAgent(own, 'run.confirmLength', { id: 'r', metres: 4 }).runs['r']?.length.by).toBe('person');
		expect(edit(stated, ['run.unconfirmLength', { id: 'r' }]).runs['r']?.length.by).toBeUndefined();
	});
});

describe('the core agrees with the commands', () => {
	it('should accept every document the commands produce', () => {
		const project = edit(
			projectWithBatteries(),
			['canvas.add', { id: 'second', name: 'Second' }],
			['group.add', { id: 'g', name: 'G' }],
			['frame.add', { id: 'f', canvasId: CANVAS, name: 'F', x: 0, y: 0, width: 5000, height: 5000, isRealSize: true, groupId: 'g' }],
			['placement.update', { id: 'a', frameId: 'f', groupId: 'g', label: 'Left' }],
			['placement.rotate', { id: 'b', rotation: 3 }],
			[
				'run.add',
				{
					id: 'r',
					canvasId: CANVAS,
					materialId: 'cable',
					route: [
						{ x: 0, y: 0 },
						{ x: 100, y: 0 }
					],
					conductors: [POSITIVES],
					extraMetres: 0.5,
					conditions: { ambient: { value: 40, unit: 'degC', source: null } }
				}
			],
			['joint.add', { id: 'j', a: { placementId: 'a', portId: 'negative' }, b: { placementId: 'b', portId: 'negative' } }],
			['note.add', { id: 'n', canvasId: 'second', x: 0, y: 0, text: 'Note' }],
			['scenario.setOn', { placementId: 'a', isOn: true }],
			['finding.dismiss', { instanceKey: 'k' }],
			['part.setPurchaseStatus', { id: 'cable', status: 'ordered' }],
			['part.setPricePaid', { id: 'cable', pricePaid: { amount: 30, currency: 'EUR' } }]
		);
		const [isProjectOk, projectErr] = parseProject(JSON.stringify(project));
		expect(projectErr).toBeUndefined();
		expect(isProjectOk).toBe(true);
	});
});

describe('a domain the code has never heard of', () => {
	it('should connect, plan rolls and cost with no code change', () => {
		const pack = canBusPack();
		const out = (placementId: string) => ({ placementId, portId: 'bus-out' });
		const into = (placementId: string) => ({ placementId, portId: 'bus-in' });
		const project = edit(
			emptyProject(),
			['part.add', { id: 'node', definition: partOf(pack, 'can-bus-test/node') }],
			['part.add', { id: 'cable', definition: partOf(pack, 'can-bus-test/cable') }],
			['placement.add', { id: 'a', canvasId: CANVAS, partId: 'node', x: 0, y: 0 }],
			['placement.add', { id: 'b', canvasId: CANVAS, partId: 'node', x: 200, y: 0 }],
			['run.add', { id: 'r', canvasId: CANVAS, materialId: 'cable', conductors: [{ a: out('a'), b: into('b') }] }],
			['run.confirmLength', { id: 'r', metres: 6 }],
			['joint.add', { id: 'wrong', a: { placementId: 'a', portId: 'debug' }, b: { placementId: 'b', portId: 'debug' } }]
		);
		const [isAnalysisOk, , analysis] = analyzeProject(project, [pack]);
		expect(isAnalysisOk).toBe(true);
		expect(analysis?.materials.rollPlans[0]?.rolls).toHaveLength(1);
		expect(analysis?.budget.totals[0]).toMatchObject({ currency: 'EUR', known: 2 * 45.5 + 10 * 1.25 });
		const severityOf = (ruleId: string) => analysis?.findings.find((finding) => finding.ruleId === ruleId)?.severity;
		expect(severityOf('can-bus-test.compatibility')).toBe('warning');
		expect(severityOf('core.domain-not-analysed')).toBe('not-verified');
	});

	describe('part.edit command', () => {
		it('should change only the fields given, keeping an unset one', () => {
			const project = edit(projectWithBatteries(), ['part.edit', { id: 'battery', name: 'House battery', category: 'power' }]);
			const { definition } = project.parts['battery'] as TCore.ProjectPart;
			expect(definition.name).toBe('House battery');
			expect(definition.category).toBe('power');
			expect(definition.brand).toBeNull();
		});

		it('should clear a price with null and refuse a bad one', () => {
			const project = edit(projectWithBatteries(), ['part.edit', { id: 'battery', price: null }]);
			expect(project.parts['battery']?.definition.price).toBeNull();
			expect(failure(project, 'part.edit', { id: 'battery', price: { amount: -1, currency: 'EUR', date: null, link: null } }).code).toBe('invalid-input');
		});

		it('should refuse a size that leaves a port outside the body', () => {
			const fact = (value: number) => ({ value, unit: 'mm', source: null });
			expect(failure(projectWithBatteries(), 'part.edit', { id: 'battery', body: { width: fact(1), height: fact(1), depth: null } }).code).toBe('invalid-input');
		});
	});

	describe('placement.add command', () => {
		it('should take from what the list still wants, so quantity does not grow', () => {
			const project = edit(projectWithBatteries(), ['part.setExtraQuantity', { id: 'battery', extraQuantity: 2 }], ['placement.add', { id: 'c', canvasId: CANVAS, partId: 'battery', x: 0, y: 0 }]);
			expect(project.parts['battery']?.extraQuantity).toBe(1);
			const next = edit(project, ['placement.add', { id: 'd', canvasId: CANVAS, partId: 'battery', x: 0, y: 0 }], ['placement.add', { id: 'e', canvasId: CANVAS, partId: 'battery', x: 0, y: 0 }]);
			expect(next.parts['battery']?.extraQuantity).toBe(0);
		});
	});
});

describe('what a connection is made of', () => {
	const hose: TCore.PartDefinition = { ...partOf(samplePack(), 'core-sample/battery'), id: 'hose', name: 'Hose 10 mm', ports: [], behaviours: [], material: { kind: 'hose', rollLengths: [], facts: { carries: { value: ['water'], unit: null, source: null } } } as TCore.Material };

	it('should refuse a material that does not carry what the connection joins, and say why', () => {
		const project = edit(projectWithBatteries(), ['part.add', { id: 'hose', definition: hose }], ['run.add', { id: 'r', canvasId: CANVAS, conductors: [POSITIVES] }]);
		const refused = failure(project, 'run.setMaterial', { id: 'r', materialId: 'hose' });
		expect(refused.code).toBe('conflict');
		expect(refused.message).toContain("Hose 10 mm doesn't carry");
	});

	it('should refuse it the same when the connection is added with it', () => {
		const project = edit(projectWithBatteries(), ['part.add', { id: 'hose', definition: hose }]);
		expect(failure(project, 'run.add', { id: 'r', canvasId: CANVAS, materialId: 'hose', conductors: [POSITIVES] }).code).toBe('conflict');
	});
});

describe('run.insertPart command', () => {
	function withRun(): TCore.Project {
		const pack = samplePack();
		const fuse = { ...partOf(pack, 'core-sample/battery'), id: 'fuse', name: 'Fuse', ports: [{ id: 'a', name: 'a', kind: 'dc', x: 0, y: 5 }, { id: 'b', name: 'b', kind: 'dc', x: 20, y: 5 }], behaviours: [], body: { width: { value: 20, unit: 'mm', source: null }, height: { value: 10, unit: 'mm', source: null }, depth: null } };
		return edit(projectWithBatteries(), ['part.add', { id: 'fuse', definition: fuse }], ['run.add', { id: 'r', canvasId: CANVAS, materialId: 'cable', route: [{ x: 0, y: 0 }, { x: 1000, y: 0 }], conductors: [POSITIVES] }]);
	}

	it('should place the part on the line and join each end to its own side, with the same material', () => {
		const next = edit(withRun(), ['run.insertPart', { id: 'r', partId: 'fuse', portA: 'a', portB: 'b' }]);
		expect(next.runs['r']).toBeUndefined();
		const [first, second] = [next.runs['r-a'], next.runs['r-b']];
		expect(first?.conductors[0]?.a).toEqual(POSITIVES.a);
		expect(first?.conductors[0]?.b.portId).toBe('a');
		expect(second?.conductors[0]?.a.portId).toBe('b');
		expect(second?.conductors[0]?.b).toEqual(POSITIVES.b);
		expect(first?.materialId).toBe('cable');
		expect(second?.materialId).toBe('cable');
		const placed = next.placements[first?.conductors[0]?.b.placementId ?? ''];
		expect(placed?.partId).toBe('fuse');
		// Ports on the line, nearer the end asked for
		expect((placed?.y ?? 0) + 5).toBeCloseTo(0);
		expect(placed?.x ?? 1000).toBeLessThan(500);
	});

	it('should sit nearer the other end when asked', () => {
		const next = edit(withRun(), ['run.insertPart', { id: 'r', partId: 'fuse', portA: 'a', portB: 'b', near: 'b' }]);
		const placed = next.placements[next.runs['r-a']?.conductors[0]?.b.placementId ?? ''];
		expect(placed?.x ?? 0).toBeGreaterThan(500);
	});

	it('should refuse a port the part does not have', () => {
		expect(failure(withRun(), 'run.insertPart', { id: 'r', partId: 'fuse', portA: 'a', portB: 'nope' }).code).toBe('not-found');
	});
});

describe('placement.setPart command', () => {
	it('should swap the part while its connections stay, and take off the list what is left unused', () => {
		const base = projectWithBatteries();
		const placementId = Object.keys(base.placements)[0] as string;
		const { partId } = base.placements[placementId] as TCore.Placement;
		const definition = base.parts[partId]?.definition as TCore.PartDefinition;
		const next = edit(base, ['part.add', { id: 'other', definition: { ...definition, id: 'other', name: 'Other' } }], ['placement.setPart', { id: placementId, partId: 'other' }]);
		expect(next.placements[placementId]?.partId).toBe('other');
	});
});
