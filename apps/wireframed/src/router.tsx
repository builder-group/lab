import { createRouter } from '@tanstack/react-router';
import { NotFoundPage } from './components/NotFoundPage';
import { routeTree } from './routeTree.gen';

export function getRouter() {
	const router = createRouter({
		routeTree,
		defaultPreload: 'intent',
		defaultNotFoundComponent: NotFoundPage,
		scrollRestoration: true
	});

	return router;
}

declare module '@tanstack/react-router' {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
