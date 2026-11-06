import React from 'react';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { useShellCx } from '@/modules/shell';

/** How other panels send someone to add a part: the add panel, beside what was pressed, or the Catalog tab */
export function useCatalogFocus(): (event: React.MouseEvent<HTMLElement>) => void {
	const { catalog, canvas } = usePanels();
	const shell = useShellCx();
	return React.useCallback(
		(event) => {
			if (shell.$appearance.value.adding === 'panel') {
				const box = event.currentTarget.getBoundingClientRect();
				canvas.addToList({ x: box.left - 14, y: box.bottom + 32 });
			} else {
				catalog.focusSearch();
			}
		},
		[canvas, catalog, shell]
	);
}
