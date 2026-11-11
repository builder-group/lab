import { estimateCost, formatMoney } from '@/modules/costs/estimate';
import type { DiagramRecord } from '@/modules/diagram';
import { useEngineStatus } from '@/modules/engine';
import { usePriceBook } from '@/modules/pricebook';
import { useDiagramDefaults } from '@/modules/settings';

/** Loaded on its own, since the estimate brings the schedule tables with it. The card is usable until then. */
export function CardCost(props: { record: DiagramRecord }) {
	const { record } = props;
	const { currency } = useDiagramDefaults();
	// Costs need the engine to name cable sizes.
	const engine = useEngineStatus();
	usePriceBook();
	if (engine.state !== 'ready') return null;
	let cost: string | null = null;
	try {
		const estimate = estimateCost(record.doc);
		cost = estimate.pricedCount > 0 ? formatMoney(estimate.total, currency) : null;
	} catch {
		// A card still works without its cost.
	}
	return cost ? <span>est. {cost}</span> : null;
}
