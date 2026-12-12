import React from 'react';
import { isoDay } from '@/components';
import { commands, type AppLogEntry, type Database } from '@/environment';
import { useFilesChanged } from '../workspace';
import { answer, type TFrameEnv } from './host-api';

/*
 * An app's page in the window: Kioku's shell from Rust's loopback server, which frames the app's page with
 * `sandbox="allow-scripts"` and no `allow-same-origin` and passes it the MessagePort this part makes. The shell keeps
 * its own origin, the loopback server's, so the app's page may name it in `frame-ancestors`; it is sandboxed against
 * popups, forms and moving the window, and can't reach the window, whose origin it doesn't share. Every
 * call over that port is answered by `host-api.ts`; the page's height, for a block, and its console, for `kioku mcp`'s
 * `app_logs`, come over it too. The page gets Kioku's theme as `--kioku-*` variables. See docs/apps.md.
 */

export const AppFrame: React.FC<TAppFrameProps> = (props) => {
	const { env, entry, fitsContent, initialHeight, title, changeKey } = props;
	const { workspace, app } = env;
	// The frame's address for the app's files as they are now, `null` while Rust makes it
	const urlKey = `${app.id}:${app.hash}:${entry}`;
	const [made, setMade] = React.useState<
		{ key: string; url: string } | { key: string; error: string } | null
	>(null);
	const url = made?.key === urlKey ? made : null;
	const [height, setHeight] = React.useState(initialHeight);
	const frameRef = React.useRef<HTMLIFrameElement>(null);
	const portRef = React.useRef<MessagePort | null>(null);
	// Read at each call, so the frame follows the block and its database as they change
	const envRef = React.useRef(env);
	React.useEffect(() => {
		envRef.current = env;
	});

	React.useEffect(() => {
		let isLive = true;
		// The app's files changed: a new frame loads them
		commands
			.appFrameUrl(workspace.root, app.id, entry)
			.then((next) => isLive && setMade({ key: urlKey, url: `${next}&scheme=${schemeShown()}` }))
			.catch((error: unknown) => isLive && setMade({ key: urlKey, error: messageOf(error) }));
		return () => {
			isLive = false;
		};
	}, [workspace.root, app.id, entry, urlKey]);

	const sendContext = React.useCallback(() => {
		void contextOf(envRef.current).then((context) =>
			portRef.current?.postMessage({ type: 'context', context })
		);
	}, []);

	const connect = React.useCallback(() => {
		const frame = frameRef.current;
		if (frame?.contentWindow == null) {
			return;
		}
		portRef.current?.close();
		const channel = new MessageChannel();
		const port = channel.port1;
		portRef.current = port;
		let logs: AppLogEntry[] = [];
		let logTimer: number | undefined;
		port.onmessage = (event: MessageEvent) => {
			const message = event.data as TFrameMessage;
			if (message.type === 'hello') {
				sendContext();
			} else if (message.type === 'call') {
				void withTimeout(answer(envRef.current, message.method, message.params)).then((result) =>
					port.postMessage({ type: 'result', id: message.id, result })
				);
			} else if (message.type === 'height' && fitsContent) {
				setHeight(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, message.height)));
			} else if (message.type === 'undo') {
				// ⌘Z in the app's page, outside its fields, is the window's, as it is outside the frame
				const { history } = envRef.current.workspace;
				void (message.isRedo ? history.redo() : history.undo());
			} else if (message.type === 'log') {
				logs = [...logs, ...message.entries].slice(-100);
				window.clearTimeout(logTimer);
				logTimer = window.setTimeout(() => {
					void commands.appLog(workspace.root, app.id, logs).catch(() => {});
					logs = [];
				}, 500);
			}
		};
		frame.contentWindow.postMessage({ kioku: 'connect', api: 1 }, '*', [channel.port2]);
	}, [fitsContent, sendContext, workspace.root, app.id]);

	// The shell says when the app's page loaded again, such as after a reload of its own, and takes a new port
	React.useEffect(() => {
		const onMessage = (event: MessageEvent): void => {
			if (
				event.source === frameRef.current?.contentWindow &&
				(event.data as { kioku?: string } | null)?.kioku === 'loaded'
			) {
				connect();
			}
		};
		window.addEventListener('message', onMessage);
		return () => window.removeEventListener('message', onMessage);
	}, [connect]);

	React.useEffect(() => () => portRef.current?.close(), []);

	// The theme follows the window's, the frames' scheme first; the context, the database and the block's place
	React.useEffect(() => {
		const observer = new MutationObserver(() => {
			frameRef.current?.contentWindow?.postMessage({ kioku: 'scheme', scheme: schemeShown() }, '*');
			sendContext();
		});
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
		return () => observer.disconnect();
	}, [sendContext]);
	const blockId = env.instance.kind === 'block' ? env.instance.id : null;
	const connectedKey = env.databases.map((entry) => `${entry.key}=${entry.folder}`).join(',');
	React.useEffect(() => {
		sendContext();
	}, [sendContext, connectedKey, env.readOnly, blockId]);

	// What the page shows changed elsewhere: the block's data, or rows of its database
	const isFirstRef = React.useRef(true);
	React.useEffect(() => {
		if (isFirstRef.current) {
			isFirstRef.current = false;
			return;
		}
		portRef.current?.postMessage({
			type: 'changed',
			what: envRef.current.block != null ? { data: true } : { rows: true }
		});
	}, [changeKey]);
	useFilesChanged((change) => {
		const folders = envRef.current.databases.map((entry) => entry.folder);
		if (
			change.paths.some(
				(path) =>
					path === '' || folders.some((folder) => path === folder || path.startsWith(`${folder}/`))
			)
		) {
			portRef.current?.postMessage({ type: 'changed', what: { rows: true } });
		}
	});

	if (url == null) {
		return <div className="kioku-app-frame" style={{ height }} aria-busy />;
	}
	if ('error' in url) {
		return <p className="kioku-app-error">{url.error}</p>;
	}
	return (
		<iframe
			ref={frameRef}
			className="kioku-app-frame"
			title={title}
			src={url.url}
			// The shell is Kioku's, on the loopback server's origin, never the window's, so keeping its origin gives it no
			// reach into the window; the app's page inside it has neither
			// eslint-disable-next-line @eslint-react/dom-no-unsafe-iframe-sandbox
			sandbox="allow-scripts allow-same-origin"
			referrerPolicy="no-referrer"
			style={fitsContent ? { height } : undefined}
			onLoad={connect}
		/>
	);
};

interface TAppFrameProps {
	env: TFrameEnv;
	/** The app's page, relative to its folder */
	entry: string;
	/** A block's height follows its page's content; a view fills its place */
	fitsContent: boolean;
	initialHeight: number;
	title: string;
	/** Changes when the block's data or the view's query changed, which the page hears */
	changeKey: string;
}

type TFrameMessage =
	| { type: 'hello' }
	| { type: 'call'; id: number; method: string; params: unknown }
	| { type: 'height'; height: number }
	| { type: 'log'; entries: AppLogEntry[] }
	| { type: 'undo'; isRedo: boolean };

const MIN_HEIGHT = 32;
const MAX_HEIGHT = 2400;
const CALL_TIMEOUT_MS = 9000;

function withTimeout<T>(
	run: Promise<T>
): Promise<T | { ok: false; code: 'timeout'; message: string }> {
	return Promise.race([
		run,
		new Promise<{ ok: false; code: 'timeout'; message: string }>((resolve) =>
			window.setTimeout(
				() => resolve({ ok: false, code: 'timeout', message: 'Kioku took too long to answer.' }),
				CALL_TIMEOUT_MS
			)
		)
	]);
}

/** The theme the window shows, which its frames' `color-scheme` follows */
export function schemeShown(): 'light' | 'dark' {
	return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

/** What the page's `kioku.context` holds, with the theme's values as `--kioku-*` variables */
export async function contextOf(env: TFrameEnv): Promise<Record<string, unknown>> {
	const { workspace, app, instance, databases, readOnly, pagePath } = env;
	const read = await Promise.all(
		databases.map(async (entry) => {
			const schema = await commands.readDatabase(workspace.root, entry.folder).catch(() => null);
			return [entry.key, schema != null ? shownDatabase(schema) : null] as const;
		})
	);
	const byKey = Object.fromEntries(read.filter(([, shown]) => shown != null));
	return {
		api: 1,
		app: { id: app.id, name: app.name, version: app.manifest?.version ?? '' },
		instance,
		page: pagePath != null ? { id: pagePath, title: workspace.tree.titleOf(pagePath) } : null,
		database: read[0]?.[1] ?? null,
		databases: byKey,
		theme: schemeShown(),
		readOnly,
		today: isoDay(new Date()),
		tokens: themeTokens()
	};
}

/** A database as an app's page reads it in its context: its properties by their real names, with their options */
function shownDatabase(schema: Database): Record<string, unknown> {
	return {
		id: schema.folder,
		name: schema.title,
		properties: schema.properties.map((property) => ({
			name: property.name,
			type: property.type,
			...(property.options != null ? { options: property.options } : {}),
			...(property.groups != null ? { groups: property.groups } : {})
		}))
	};
}

/**
 * The window's theme as an app's page reads it: each public variable from the library's role it stands for, colors
 * resolved to the theme shown now, so the page needs no `light-dark()` of its own
 */
function themeTokens(): Record<string, string> {
	const probe = document.createElement('span');
	probe.style.display = 'none';
	document.body.append(probe);
	const style = getComputedStyle(document.documentElement);
	const tokens: Record<string, string> = {};
	for (const [name, role] of Object.entries(COLOR_TOKENS)) {
		probe.style.color = `var(${role})`;
		tokens[name] = getComputedStyle(probe).color;
	}
	for (const [name, role] of Object.entries(VALUE_TOKENS)) {
		const value = style.getPropertyValue(role).trim();
		if (value !== '') {
			tokens[name] = value;
		}
	}
	probe.remove();
	return tokens;
}

/** The public color variables and the library's roles behind them, see `runtime/app.css` */
const COLOR_TOKENS: Record<string, string> = {
	'--kioku-bg': '--color-base-100',
	'--kioku-bg-subtle': '--color-fill-subtle',
	'--kioku-text': '--color-base-content',
	'--kioku-text-muted': '--color-muted',
	'--kioku-text-faint': '--color-faint',
	'--kioku-line': '--color-separator',
	'--kioku-fill-hover': '--color-fill-hover',
	'--kioku-fill-control': '--color-fill-control',
	'--kioku-accent': '--color-primary',
	'--kioku-accent-text': '--color-primary-content',
	'--kioku-success': '--color-success',
	'--kioku-warning': '--color-warning',
	'--kioku-error': '--color-error',
	'--kioku-link': '--color-link'
};

const VALUE_TOKENS: Record<string, string> = {
	'--kioku-font': '--font-sans',
	'--kioku-font-mono': '--font-mono',
	'--kioku-text-size': '--content-body',
	'--kioku-small-size': '--text-sm',
	'--kioku-radius': '--radius',
	'--kioku-radius-box': '--radius-content-box',
	'--kioku-control-h': '--control-h'
};

function messageOf(error: unknown): string {
	return typeof error === 'object' && error != null && 'message' in error
		? String((error as { message: unknown }).message)
		: String(error);
}
