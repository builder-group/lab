/* The offline worker. vite.config.ts writes this out as /sw.js for each production build,
   filling in the build's id and its code files, so a new build installs a new worker. */
const BUILD_ID = '__BUILD_ID__';
const BUILD_FILES = '__BUILD_FILES__';

// Every page renders in the browser, so any page can start from this one document.
const SHELL_URL = '/dashboard';
const APP_FILES = [
	SHELL_URL,
	'/engine/wireframed_engine.js',
	'/engine/wireframed_engine_bg.wasm',
	'/data/palette.json',
	'/data/report.json',
	'/manifest.json',
	'/logo192.png',
	'/logo512.png'
];

const BUILD_CACHE = `wireframe-build-${BUILD_ID}`;
// Artwork files are named by their content, so they never go stale and can outlive a build.
const SHAPES_CACHE = 'wireframe-shapes';
// The rest of the catalogue is too big to fetch up front. It's kept as it's used, and refreshed.
const DATA_CACHE = 'wireframe-data';

const NAVIGATION_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches.open(BUILD_CACHE).then((cache) => cache.addAll([...APP_FILES, ...BUILD_FILES].map((url) => new Request(url, { cache: 'reload' }))))
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const names = await caches.keys();
			const stale = names.filter((name) => name.startsWith('wireframe-build-') && name !== BUILD_CACHE);
			await Promise.all(stale.map((name) => caches.delete(name)));
			await self.clients.claim();
		})()
	);
});

function networkWithin(request, milliseconds) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), milliseconds);
	return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function respondToNavigation(request) {
	try {
		const response = await networkWithin(request, NAVIGATION_TIMEOUT_MS);
		if (response.status < 500) return response;
		throw new Error(`Server error ${response.status}`);
	} catch {
		const cache = await caches.open(BUILD_CACHE);
		const shell = await cache.match(SHELL_URL);
		return shell ?? Response.error();
	}
}

async function keepIfGood(cacheName, request, response) {
	if (response.ok) {
		const cache = await caches.open(cacheName);
		await cache.put(request, response.clone());
	}
	return response;
}

async function cacheFirst(cacheName, request) {
	const cache = await caches.open(cacheName);
	const cached = await cache.match(request);
	return cached ?? keepIfGood(cacheName, request, await fetch(request));
}

/** Answers from the cache straight away when it can, and updates the cache behind it. */
async function staleWhileRevalidate(cacheName, request, event) {
	const cache = await caches.open(cacheName);
	const cached = await cache.match(request);
	const fresh = fetch(request).then((response) => keepIfGood(cacheName, request, response));
	if (!cached) return fresh;
	event.waitUntil(fresh.catch(() => undefined));
	return cached;
}

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;

	if (request.mode === 'navigate') {
		event.respondWith(respondToNavigation(request));
		return;
	}
	event.respondWith(
		(async () => {
			const built = await (await caches.open(BUILD_CACHE)).match(url.pathname);
			if (built) return built;
			if (url.pathname.startsWith('/shapes/')) return cacheFirst(SHAPES_CACHE, request);
			return staleWhileRevalidate(DATA_CACHE, request, event);
		})()
	);
});
