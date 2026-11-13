import { loadComponentLibrary } from '@/modules/catalog';
import { applyModel, defaultPlugModelId, type DiagramDoc, type DiagramNode } from '@/modules/diagram';

/** A connector just placed takes its default model once the library has loaded. */
export function settlePlacedPlug(node: DiagramNode, amend: (update: (current: DiagramDoc) => DiagramDoc) => void): void {
	const modelId = node.modelId ? undefined : defaultPlugModelId(node.componentId);
	if (!modelId) return;
	loadComponentLibrary(node.componentId)
		.then((library) => {
			const model = library.models.find((candidate) => candidate.id === modelId);
			if (model) amend((current) => (current.nodes.some((candidate) => candidate.id === node.id) ? applyModel(current, node.id, model) : current));
		})
		.catch(() => undefined);
}
