import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { watchBusy } from '@/lib';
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
 *   the other pages it opens, and the bridge never touches the app's settings. Home's tour is the profile's own too.
 */
export function connectBridge(bridgeUrl: string): void {
	const profile = settingsProfile();
	// Calls on their way, the most events Rust had sent by an answer, and the last event the stream brought
	let calls = 0;
	let answered = 0;
	let heard = -1;
	watchBusy('calls to Rust', () => calls > 0);
	watchBusy('events Rust sent', () => heard < answered);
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
			const sent = PROFILE_COMMANDS.has(command) ? { ...(args as object), profile } : args;
			calls += 1;
			try {
				const response = await fetch(`${bridgeUrl}/invoke/${command}`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(sent ?? {})
				});
				answered = Math.max(answered, Number(response.headers.get('X-Kioku-Events') ?? 0));
				const body: unknown = await response.json();
				if (!response.ok) {
					// Rejects with the command's error as Tauri does, for `typedError` in ./errors.ts
					throw (body as { error?: unknown } | null)?.error ?? `${command} failed`;
				}
				return body;
			} finally {
				calls -= 1;
			}
		},
		{ shouldMockEvents: true }
	);

	const internals = (window as unknown as { __TAURI_INTERNALS__: TInternals }).__TAURI_INTERNALS__;
	internals.convertFileSrc = (filePath) => `${bridgeUrl}/file/${encodeURIComponent(filePath)}`;

	if (typeof EventSource !== 'undefined') {
		const stream = new EventSource(`${bridgeUrl}/events?profile=${profile}`);
		// The stream's first message has no event, only the number of events sent before it opened
		stream.onmessage = (message: MessageEvent<string>) => {
			const { event, payload, seq } = JSON.parse(message.data) as {
				event?: string;
				payload?: unknown;
				seq: number;
			};
			const told = event != null ? emit(event, payload) : Promise.resolve();
			void told.finally(() => (heard = Math.max(heard, seq)));
		};
	}
}

// The commands the bridge answers per browser profile: the settings, and the tour kept beside them
const PROFILE_COMMANDS = new Set(['device_settings', 'set_device_setting', 'tour_folder']);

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
