import React from 'react';
import { getOrganisation, listClients, type Client, type Organisation } from './store';

export function useOrganisation() {
	const [organisation, setOrganisation] = React.useState<Organisation | null>(null);
	const [isLoading, setIsLoading] = React.useState(true);
	const refresh = React.useCallback(() => {
		getOrganisation()
			.then(setOrganisation)
			.catch(() => setOrganisation(null))
			.finally(() => setIsLoading(false));
	}, []);
	React.useEffect(refresh, [refresh]);
	return { organisation, isLoading, refresh };
}

export function useClients() {
	const [clients, setClients] = React.useState<Client[]>([]);
	const [isLoading, setIsLoading] = React.useState(true);
	const refresh = React.useCallback(() => {
		listClients()
			.then(setClients)
			.catch(() => setClients([]))
			.finally(() => setIsLoading(false));
	}, []);
	React.useEffect(refresh, [refresh]);
	return { clients, isLoading, refresh };
}
