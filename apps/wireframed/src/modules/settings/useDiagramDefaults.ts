import React from 'react';
import { getDiagramDefaults, SERVER_DEFAULTS, subscribeDiagramDefaults, type DiagramDefaults } from './store';

export function useDiagramDefaults(): DiagramDefaults {
	return React.useSyncExternalStore(subscribeDiagramDefaults, getDiagramDefaults, () => SERVER_DEFAULTS);
}
