import type { DiagramRecord } from '@/modules/diagram';
import { useEngineStatus } from '@/modules/engine';
import { highlightsOf } from './highlights';

/** What a system is, at a glance on its card (`template-client`:2607). */
export function CardHighlights(props: { record: DiagramRecord }) {
	const { record } = props;
	const engine = useEngineStatus();
	if (engine.state !== 'ready') return null;
	let highlights: { label: string; value: string }[] = [];
	try {
		highlights = highlightsOf(record.doc);
	} catch {
		// A card still works without them.
	}
	if (highlights.length === 0) return null;
	return (
		<ul aria-label="What's in this system" className="mt-2 flex flex-wrap gap-1">
			{highlights.map((highlight) => (
				<li key={highlight.label} className="bg-muted rounded px-1.5 py-0.5 text-xs">
					{highlight.value}
				</li>
			))}
		</ul>
	);
}
