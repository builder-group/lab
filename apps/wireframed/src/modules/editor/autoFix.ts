import { loadComponentLibrary, type ComponentLibrary, type ModelProperty } from '@/modules/catalog';
import { setParallelCount, withModel, type DiagramDoc, type DiagramNode, type DiagramWire } from '@/modules/diagram';
import { tables } from '@/modules/electrical';
import { sizingSettings, type AutoFix } from '@/modules/engine';

const RATED_CURRENT = 'rated-current';

const propertyMatches = (id: string, propertyId: string): boolean => id === propertyId || id.startsWith(`${propertyId}-`);

const isRatedCurrent = (property: ModelProperty): boolean => property.id === RATED_CURRENT || property.id === 'rating' || property.name.toLowerCase() === 'rated current';

function ratedAmps(properties: ModelProperty[]): number | null {
	const property = properties.find((candidate) => candidate.id === RATED_CURRENT || candidate.name.toLowerCase() === 'rated current');
	const value = Number.parseFloat(String(property?.value));
	return Number.isFinite(value) && value > 0 ? value : null;
}

interface FuseModel {
	id: string;
	amps: number;
	series: string | undefined;
}

function fuseModels(library: ComponentLibrary): FuseModel[] {
	return library.models.flatMap((model) => {
		const amps = ratedAmps(model.properties);
		return amps === null ? [] : [{ id: model.id, amps, series: model.series }];
	});
}

/** The smallest model that reaches a rating, staying in the same series as the one fitted when it can. */
function modelFor(models: FuseModel[], rating: number, currentId: string | undefined): FuseModel | null {
	let best: FuseModel | null = null;
	for (const model of models) {
		if (model.amps >= rating && (!best || model.amps < best.amps)) best = model;
	}
	if (!best) return null;
	const { amps } = best;
	const series = models.find((model) => model.id === currentId)?.series;
	return series === undefined ? best : (models.find((model) => model.amps === amps && model.series === series) ?? best);
}

function fixFuseRating(node: DiagramNode, rating: number, library: ComponentLibrary | null): DiagramNode {
	const models = library ? fuseModels(library) : [];
	const model = modelFor(models, rating, node.modelId);
	const amps = model ? model.amps : rating;
	const value = `${amps}A`;
	const calculationInfo = { ratedCurrent: rating, calculatedMin: rating, source: 'Validation fix', wasAutoSized: false, userOverride: true };
	const withRating = (properties: ModelProperty[] | undefined): ModelProperty[] => {
		const list = [...(properties ?? [])];
		const index = list.findIndex(isRatedCurrent);
		if (index >= 0) list[index] = { ...(list[index] as ModelProperty), value, calculationInfo };
		else list.push({ id: RATED_CURRENT, name: 'Rated Current', value, visible: true, calculationInfo });
		return list;
	};
	const applied = model ? library?.models.find((candidate) => candidate.id === model.id) : undefined;
	if (applied) {
		const fitted = withModel(node, applied);
		const { modelWarning: _warning, ...data } = fitted.data;
		return { ...fitted, id: node.id, x: node.x, y: node.y, modelProperties: withRating(fitted.modelProperties), data: { ...data, rating: value } };
	}
	if (models.length > 0) {
		// Nothing in this part's range reaches it, so it stops claiming to be one of them.
		const { modelId: _modelId, subtitle: _subtitle, ...rest } = node;
		const largest = Math.max(...models.map((candidate) => candidate.amps));
		return {
			...rest,
			modelProperties: withRating(node.modelProperties),
			data: { ...node.data, rating: value, modelWarning: `No ${library?.title} model is rated for ${rating} A (largest catalogued is ${largest} A). Pick a different breaker.` }
		};
	}
	return { ...node, modelProperties: withRating(node.modelProperties), data: { ...node.data, rating: value } };
}

interface SlotFuse {
	amp?: string;
	calculationInfo?: Record<string, unknown>;
}

/** The engine's figure comes with no unit, which reads as mm² among AWG. This keeps to the diagram's unit, rounding up to a stocked gauge. */
function sizeIn(doc: DiagramDoc, mm2: number): Pick<DiagramWire, 'wireSize' | 'wireSizeUnit'> {
	const wireSizeUnit = sizingSettings(doc).preferredUnit;
	if (wireSizeUnit !== 'AWG') return { wireSize: mm2, wireSizeUnit };
	const gauges = tables.awgSizes.map((gauge) => gauge.area).sort((a, b) => a - b);
	return { wireSize: gauges.find((area) => area >= mm2) ?? mm2, wireSizeUnit };
}

/** Applies a fix to a diagram. A fuse fix needs its part's catalogue range to pick a real model. */
export function applyAutoFix(doc: DiagramDoc, fix: AutoFix, library: ComponentLibrary | null = null): DiagramDoc {
	const updateWires = (updates: Map<string, Partial<DiagramWire>>): DiagramDoc => ({
		...doc,
		wires: doc.wires.map((wire) => {
			const update = updates.get(wire.id);
			return update ? { ...wire, ...update } : wire;
		})
	});
	const updateNode = (nodeId: string, update: (node: DiagramNode) => DiagramNode): DiagramDoc => ({
		...doc,
		nodes: doc.nodes.map((node) => (node.id === nodeId ? update(node) : node))
	});
	switch (fix.type) {
		case 'set-wire-size':
			// "Owned" means the size follows from what's protecting the cable, so sizing leaves it be.
			return updateWires(new Map(fix.wireIds.map((wireId) => [wireId, { ...sizeIn(doc, fix.mm2), isAutoSized: fix.owned !== true }])));
		case 'set-wire-sizes':
			return updateWires(new Map(fix.fixes.map(({ wireId, mm2 }) => [wireId, { ...sizeIn(doc, mm2), isAutoSized: true }])));
		case 'set-fuse-rating':
			return updateNode(fix.nodeId, (node) => fixFuseRating(node, fix.rating, library));
		case 'set-distributor-fuse':
			return updateNode(fix.nodeId, (node) => {
				const fuses = [...((node.data['fuses'] as SlotFuse[] | undefined) ?? [])];
				const fuse = fuses[fix.slotIndex];
				if (!fuse) return node;
				fuses[fix.slotIndex] = {
					...fuse,
					amp: String(fix.rating),
					calculationInfo: { ratedCurrent: fix.rating, calculatedMin: fix.rating, source: 'Validation fix', ...fuse.calculationInfo, wasAutoSized: false, userOverride: true }
				};
				return { ...node, data: { ...node.data, fuses } };
			});
		case 'set-node-property':
			return updateNode(fix.nodeId, (node) => ({
				...node,
				modelProperties: (node.modelProperties ?? []).map((property) =>
					propertyMatches(property.id, fix.propertyId) ? { ...property, value: fix.value, userEdited: true } : property
				)
			}));
		case 'set-parallel-strand-count':
			return setParallelCount(doc, fix.wireId, fix.count);
		case 'open-cable-runs':
			return doc;
	}
}

/** Fetches what a fix needs from the catalogue. */
export async function libraryForFix(doc: DiagramDoc, fix: AutoFix): Promise<ComponentLibrary | null> {
	if (fix.type !== 'set-fuse-rating') return null;
	const node = doc.nodes.find((candidate) => candidate.id === fix.nodeId);
	if (!node?.hasModels) return null;
	return loadComponentLibrary(node.componentId).catch(() => null);
}
