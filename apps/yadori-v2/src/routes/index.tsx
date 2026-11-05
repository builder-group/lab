import { createFileRoute } from '@tanstack/react-router';
import type React from 'react';
import { Canvas, CanvasProvider, ToolRail } from '@/modules/canvas';
import { EmptySlot, Shell, type TShellSlots } from '@/modules/shell';

export const Route = createFileRoute('/')({
	component: RouteComponent
});

function RouteComponent() {
	return (
		<CanvasProvider>
			<Shell slots={SLOTS} />
		</CanvasProvider>
	);
}

const emptySlot = (label: string): React.FC => {
	const Slot: React.FC = () => <EmptySlot label={label} />;
	return Slot;
};

/** What fills the window. Replace an empty slot with its real panel here. */
const SLOTS: TShellSlots = {
	partsPanel: emptySlot('Parts on this project'),
	catalogPanel: emptySlot('Catalog'),
	partsList: emptySlot('Parts list'),
	canvas: Canvas,
	toolRail: ToolRail,
	rightPanel: {
		selection: emptySlot('Selection'),
		checks: emptySlot('Checks'),
		guide: emptySlot('Guide'),
		peek: emptySlot('Peek'),
		simulate: emptySlot('Loads'),
		agent: emptySlot('Agent')
	}
};
