import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { deviceRecord, isString } from '../device-storage';

/**
 * Stands in for the Tauri app in a plain browser: Tauri's IPC mock sends each generated command to `kioku serve`,
 * the same command table over HTTP, so the web build and the e2e tests run the real Rust code through the same
 * client as the app. See src-tauri/src/app/bridge.rs.
 *
 * - Events the Rust side sends, such as an import's progress, arrive on the bridge's `/events` stream and go to the
 *   generated `events` listeners through the mock's event bus.
 * - Media URLs from `convertFileSrc` point at the bridge's `/file/`.
 * - Native dialogs answer as if the person canceled, since a browser has none. Callers use a file input instead.
 * - A `?workspace=<folder>` in the page URL is the folder to open on launch.
 * - The person's settings are the browser profile's own: the bridge keeps a settings file for each profile, named by
 *   an id kept in this browser's storage, and sends a change only to that profile's pages. So each e2e test, a
 *   browser context of its own, starts from the defaults, keeps its settings across a reload and shares them with
 *   the other pages it opens, and the bridge never touches the app's settings.
 */
export function connectBridge(bridgeUrl: string): void {
	const profile = settingsProfile();
	mockIPC(
		async (command, args) => {
			if (command.startsWith('plugin:dialog|')) {
				return null;
			}
			if (command === 'launch_workspace') {
				const folder = new URLSearchParams(window.location.search).get('workspace');
				if (folder != null) {
					return folder;
				}
			}
			const sent = SETTINGS_COMMANDS.has(command) ? { ...(args as object), profile } : args;
			const response = await fetch(`${bridgeUrl}/invoke/${command}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(sent ?? {})
			});
			const body: unknown = await response.json();
			if (!response.ok) {
				// Rejects with the command's error as Tauri does, for `typedError` in ./errors.ts
				throw (body as { error?: unknown } | null)?.error ?? `${command} failed`;
			}
			return body;
		},
		{ shouldMockEvents: true }
	);

	const internals = (window as unknown as { __TAURI_INTERNALS__: TInternals }).__TAURI_INTERNALS__;
	internals.convertFileSrc = (filePath) => `${bridgeUrl}/file/${encodeURIComponent(filePath)}`;

	if (typeof EventSource !== 'undefined') {
		const stream = new EventSource(`${bridgeUrl}/events?profile=${profile}`);
		stream.onmessage = (message: MessageEvent<string>) => {
			const { event, payload } = JSON.parse(message.data) as { event: string; payload: unknown };
			void emit(event, payload);
		};
	}
}

const SETTINGS_COMMANDS = new Set(['device_settings', 'set_device_setting']);

const SETTINGS_PROFILE = deviceRecord({
	name: 'settings-profile',
	version: 1,
	is: (value): value is string => isString(value) && /^[A-Za-z0-9-]{1,64}$/.test(value),
	fallback: ''
});

/** This browser profile's id for its settings, made on its first visit */
function settingsProfile(): string {
	const kept = SETTINGS_PROFILE.read();
	if (kept !== '') {
		return kept;
	}
	const made = crypto.randomUUID();
	SETTINGS_PROFILE.write(made);
	return made;
}

interface TInternals {
	convertFileSrc: (filePath: string, protocol?: string) => string;
}
