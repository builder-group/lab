import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';

/**
 * Stands in for the Tauri app in a plain browser: Tauri's IPC mock sends each generated command to `kioku serve`,
 * the same command table over HTTP, so the web build and the e2e tests run the real Rust code through the same
 * client as the app. See src-tauri/src/app/bridge.rs.
 *
 * - Events the Rust side sends, such as an import's progress, arrive on the bridge's `/events` stream and go to the
 *   generated `events` listeners through the mock's event bus.
 * - Media URLs from `convertFileSrc` point at the bridge's `/file/`.
 * - Native dialogs answer as if the person cancelled, since a browser has none. Callers use a file input instead.
 * - A `?workspace=<folder>` in the page URL is the folder to open on launch.
 */
export function connectBridge(bridgeUrl: string): void {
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
			const response = await fetch(`${bridgeUrl}/invoke/${command}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(args ?? {})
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
		const stream = new EventSource(`${bridgeUrl}/events`);
		stream.onmessage = (message: MessageEvent<string>) => {
			const { event, payload } = JSON.parse(message.data) as { event: string; payload: unknown };
			void emit(event, payload);
		};
	}
}

interface TInternals {
	convertFileSrc: (filePath: string, protocol?: string) => string;
}
