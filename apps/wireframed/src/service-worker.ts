// Only a production build gets the worker. Under `vite dev` it would serve stale modules.
export function registerServiceWorker(): void {
	if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
	navigator.serviceWorker.register('/sw.js').catch((cause: unknown) => {
		console.warn('The app could not be set up to work offline:', cause);
	});
}
