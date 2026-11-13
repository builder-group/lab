import { createDiagram, listDiagrams } from '@/modules/diagram';
import { loadEngine } from '@/modules/engine';
import { generateSystem, GenerateSystemDialog, type SystemSpec } from '@/modules/generator';
import { offerTourOnFirstDiagram } from '@/modules/tour/progress';

/** The generator's form from inside the editor. The system opens as a diagram of its own. */
export function GenerateDialog(props: { onClose: () => void; onOpenDiagram: (id: string) => void }) {
	const { onClose, onOpenDiagram } = props;
	const generate = async (spec: SystemSpec) => {
		await loadEngine();
		const { doc, headline, advisories } = await generateSystem(spec);
		const record = await createDiagram(headline, advisories.length > 0 ? { ...doc, notes: advisories } : doc);
		offerTourOnFirstDiagram(record.id, await listDiagrams());
		onClose();
		onOpenDiagram(record.id);
	};
	return <GenerateSystemDialog onGenerate={generate} onClose={onClose} />;
}
