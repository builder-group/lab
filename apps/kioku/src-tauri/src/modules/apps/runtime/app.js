/*
 * Kioku's runtime in an app's page, served at /_kioku/app.js and put first in the page's <head> by Kioku, so an app
 * never imports it. It defines the global `kioku`, the app's whole API, typed in kioku-app.d.ts: each call is a
 * message over the MessagePort the window hands the page through Kioku's shell, answered with a result, never a
 * throw, and given up with `timeout` after 10 seconds. It also sends the page's height for a block, its console and
 * uncaught errors for `kioku mcp`'s `app_logs`, and applies the window's theme as the `--kioku-*` variables.
 */
(() => {
	'use strict';
	const CALL_TIMEOUT_MS = 10_000;
	const CONNECT_TIMEOUT_MS = 10_000;

	let port = null;
	let context = null;
	let nextId = 1;
	const pending = new Map();
	const queued = [];
	const listeners = { context: new Set(), changed: new Set() };
	let resolveReady;
	const ready = new Promise((resolve) => {
		resolveReady = resolve;
	});

	function post(message) {
		if (port != null) {
			port.postMessage(message);
		} else {
			queued.push(message);
		}
	}

	function call(method, params) {
		return new Promise((resolve) => {
			const id = nextId++;
			const timer = setTimeout(() => {
				pending.delete(id);
				resolve({ ok: false, code: 'timeout', message: `Kioku didn't answer ${method} in time.` });
			}, CALL_TIMEOUT_MS);
			pending.set(id, (result) => {
				clearTimeout(timer);
				resolve(result);
			});
			post({ type: 'call', id, method, params: params ?? null });
		});
	}

	// The scheme the shell framed the page with, until the context's theme: the frame stays transparent only while
	// the page's scheme is its frame's
	document.documentElement.style.colorScheme =
		new URLSearchParams(location.search).get('scheme') === 'dark' ? 'dark' : 'light';

	function applyTheme(next) {
		const root = document.documentElement;
		root.dataset.theme = next.theme;
		root.style.colorScheme = next.theme;
		for (const [name, value] of Object.entries(next.tokens ?? {})) {
			root.style.setProperty(name, value);
		}
	}

	function receive(event) {
		const message = event.data;
		if (message == null || typeof message !== 'object') {
			return;
		}
		if (message.type === 'result') {
			const done = pending.get(message.id);
			if (done != null) {
				pending.delete(message.id);
				done(message.result);
			}
			return;
		}
		if (message.type === 'context') {
			const { tokens, ...shown } = message.context;
			applyTheme(message.context);
			const isFirst = context == null;
			context = Object.freeze(shown);
			if (isFirst) {
				resolveReady(context);
			}
			for (const listener of listeners.context) {
				listener(context);
			}
			return;
		}
		if (message.type === 'changed') {
			for (const listener of listeners.changed) {
				listener(message.what ?? {});
			}
		}
	}

	window.addEventListener('message', (event) => {
		const data = event.data;
		if (port != null || data == null || data.kioku !== 'connect' || event.ports[0] == null) {
			return;
		}
		port = event.ports[0];
		port.onmessage = receive;
		port.postMessage({ type: 'hello', api: 1 });
		for (const message of queued.splice(0)) {
			port.postMessage(message);
		}
	});

	setTimeout(() => {
		if (port == null) {
			console.error(
				'Kioku never connected to this page. Open it from a block or view in Kioku, not on its own.'
			);
		}
	}, CONNECT_TIMEOUT_MS);

	// MARK: - The console and errors, for app_logs

	let logs = [];
	let logTimer = null;
	function log(level, args) {
		const message = args
			.map((arg) => {
				if (typeof arg === 'string') {
					return arg;
				}
				if (arg instanceof Error) {
					return arg.stack ?? `${arg.name}: ${arg.message}`;
				}
				try {
					return JSON.stringify(arg);
				} catch {
					return String(arg);
				}
			})
			.join(' ');
		logs.push({ level, message: message.slice(0, 4000), time: Date.now() });
		logTimer ??= setTimeout(() => {
			logTimer = null;
			post({ type: 'log', entries: logs });
			logs = [];
		}, 250);
	}
	for (const level of ['log', 'info', 'warn', 'error']) {
		const original = console[level].bind(console);
		console[level] = (...args) => {
			original(...args);
			log(level, args);
		};
	}
	window.addEventListener('error', (event) => {
		log('error', [event.error ?? event.message]);
	});
	window.addEventListener('unhandledrejection', (event) => {
		log('error', ['Unhandled rejection:', event.reason]);
	});
	document.addEventListener('securitypolicyviolation', (event) => {
		log('error', [
			`Refused ${event.effectiveDirective} ${event.blockedURI || ''}: apps load only their own files and reach the web through kioku.fetch.`
		]);
	});

	// MARK: - Height, for a block

	let lastHeight = 0;
	function sendHeight() {
		const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
		if (height !== lastHeight) {
			lastHeight = height;
			post({ type: 'height', height });
		}
	}
	document.addEventListener('DOMContentLoaded', () => {
		new ResizeObserver(sendHeight).observe(document.documentElement);
		sendHeight();
	});

	// MARK: - The API

	function withJson(result) {
		if (!result.ok) {
			return result;
		}
		const { status, headers, body } = result.value;
		return {
			ok: true,
			value: {
				status,
				headers,
				text: body,
				json() {
					return JSON.parse(body);
				}
			}
		};
	}

	const kioku = Object.freeze({
		api: 1,
		ready: () => ready,
		get context() {
			return context;
		},
		on(event, listener) {
			const set = listeners[event];
			if (set == null) {
				throw new Error(`kioku.on: no event "${event}"; use "context" or "changed"`);
			}
			set.add(listener);
			return () => set.delete(listener);
		},
		settings: () => call('settings'),
		block: Object.freeze({
			data: () => call('block.data'),
			setData: (data) => call('block.setData', { data }),
			id: () => call('block.id')
		}),
		rows: Object.freeze({
			query: (query) => call('rows.query', { query: query ?? {} }),
			get: (id, options) => call('rows.get', { id, database: options?.database ?? null }),
			update: (id, values, options) =>
				call('rows.update', { id, values, database: options?.database ?? null }),
			create: (values, options) =>
				call('rows.create', {
					values: values ?? {},
					title: options?.title ?? null,
					database: options?.database ?? null
				})
		}),
		open: (id) => call('open', { id }),
		fetch: async (url, init) =>
			withJson(
				await call('fetch', {
					url: String(url),
					method: init?.method ?? null,
					headers: init?.headers ?? null,
					body: init?.body ?? null
				})
			),
		storage: Object.freeze({
			get: (key) => call('storage.get', { key }),
			set: (key, value) => call('storage.set', { key, value }),
			remove: (key) => call('storage.set', { key, value: null })
		})
	});
	Object.defineProperty(window, 'kioku', { value: kioku, enumerable: true });
})();
