import React from 'react';
import { usePanels } from '@/modules/inspector/PanelsProvider';

/** How other panels send someone to the Catalog */
export function useCatalogFocus(): () => void {
	const { catalog } = usePanels();
	return React.useCallback(() => {
		catalog.focusSearch();
	}, [catalog]);
}
