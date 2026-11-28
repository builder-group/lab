/**
 * Which build this is, as "0.0.1 (a0e7f997)", with "dev" from a dev server. Vite defines the values at build time;
 * the unit tests run without them
 */
export const BUILD = ((): string => {
	const version = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';
	const commit = typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : 'unknown';
	return `${version}${import.meta.env.DEV ? ' dev' : ''} (${commit})`.trim();
})();
