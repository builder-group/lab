/** The app's version, "0.0.1", from its package; empty in the unit tests */
export const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

/**
 * Which build this is, as "0.0.1 (a0e7f997)", with "dev" from a dev server. Vite defines the values at build time;
 * the unit tests run without them
 */
export const BUILD = ((): string => {
	const commit = typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : 'unknown';
	return `${VERSION}${import.meta.env.DEV ? ' dev' : ''} (${commit})`.trim();
})();
