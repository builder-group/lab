import { Err, Ok, t, tAsync } from 'tuple-result';
import type { TCore } from '@/environment/core';
import { specta } from '@/environment/specta';
import type { TAgentBridge, TAgentToolCall, THost, THostError, TMenuCommandId, TRecoveryBridge, TWindowBridge } from './types';

export function createTauriHost(): THost {
	return {
		kind: 'tauri',
		async openProject() {
			const result = await specta.commands.projectOpen();
			return result.status === 'ok' ? Ok(result.data) : Err(fileError(result.error));
		},
		async saveProject(path, text) {
			if (path != null) {
				const result = await specta.commands.projectSave(path, text);
				return result.status === 'ok' ? Ok(path) : Err(fileError(result.error));
			}
			const result = await specta.commands.projectSaveAs('Untitled.yadori', text);
			return result.status === 'ok' ? Ok(result.data) : Err(fileError(result.error));
		},
		async loadPacks() {
			const result = await specta.commands.packsLoad();
			if (result.status === 'error') {
				return Err({ code: 'packs-unavailable', message: result.error });
			}
			const [isParsedOk, parsedErr, parsed] = t(() => JSON.parse(result.data) as TCore.PackLoad[]);
			if (!isParsedOk) {
				return Err({ code: 'packs-unavailable', message: String(parsedErr) });
			}
			return Ok(parsed);
		},
		onMenuCommand(listener) {
			return listenUntilStopped(
				specta.events.menuCommandEvent.listen((event) => {
					listener(event.payload.id as TMenuCommandId);
				})
			);
		},
		openWebLink(url) {
			void specta.commands.windowOpenLink(url);
		},
		agent: createAgentBridge(),
		window: createWindowBridge(),
		recovery: createRecoveryBridge()
	};
}

function createRecoveryBridge(): TRecoveryBridge {
	return {
		async write(name, path, text) {
			await specta.commands.recoveryWrite(name, path, text);
		},
		async clear() {
			await specta.commands.recoveryClear();
		},
		async offers() {
			const result = await specta.commands.recoveryOffers();
			return result.status === 'ok' ? result.data.map((offer) => ({ ...offer, savedAt: offer.savedAt ?? 0 })) : [];
		},
		async read(id) {
			const result = await specta.commands.recoveryRead(id);
			return result.status === 'ok' ? result.data : null;
		},
		async discard(id) {
			await specta.commands.recoveryDiscard(id);
		}
	};
}

function createWindowBridge(): TWindowBridge {
	return {
		onOpenFile(listener) {
			return listenUntilStopped(
				specta.events.openFileEvent.listen((event) => {
					listener(event.payload.path);
				})
			);
		},
		onCloseRequest(listener) {
			return listenUntilStopped(
				specta.events.closeRequestEvent.listen(() => {
					listener();
				})
			);
		},
		ready() {
			return specta.commands.windowFrontEndReady();
		},
		async readProject(path) {
			const result = await specta.commands.projectRead(path);
			return result.status === 'ok' ? Ok({ path, text: result.data }) : Err(fileError(result.error));
		},
		setDocument(name, path, isEdited) {
			void specta.commands.windowSetDocument(name, path, isEdited);
		},
		setMenuState(state) {
			void specta.commands.menuSetState(state);
		},
		noteRecent(path) {
			void specta.commands.windowNoteRecent(path);
		},
		askUnsaved(name) {
			return specta.commands.windowAskUnsaved(name);
		},
		showError(title, message) {
			return specta.commands.windowShowError(title, message);
		},
		close() {
			void specta.commands.windowClose();
		},
		hasMaterial() {
			return specta.commands.windowHasMaterial();
		}
	};
}

function createAgentBridge(): TAgentBridge {
	return {
		onToolCall(listener) {
			const listening = specta.events.mcpRequestEvent.listen((event) => {
				const { requestId, tool, argumentsJson, client } = event.payload;
				listener({ requestId, tool, arguments: parseArguments(argumentsJson), client } satisfies TAgentToolCall);
			});
			return listenUntilStopped(listening, () => void specta.commands.mcpFrontEndReady());
		},
		begin(requestId) {
			return specta.commands.mcpBegin(requestId);
		},
		async respond(requestId, reply) {
			await specta.commands.mcpRespond(requestId, JSON.stringify(reply));
		},
		onClients(listener) {
			return listenUntilStopped(
				specta.events.mcpClientsEvent.listen((event) => {
					listener(event.payload.clients);
				})
			);
		},
		async clients() {
			return (await specta.commands.mcpStatus()).clients;
		},
		onNotice(listener) {
			return listenUntilStopped(
				specta.events.mcpNoticeEvent.listen((event) => {
					listener(event.payload);
				})
			);
		},
		async readProject(path) {
			const result = await specta.commands.projectRead(path);
			return result.status === 'ok' ? Ok({ path, text: result.data }) : Err(fileError(result.error));
		},
		confirmReplace(path) {
			return specta.commands.projectConfirmReplace(path);
		}
	};
}

function parseArguments(json: string): unknown {
	const [isParsedOk, , parsed] = t(() => JSON.parse(json) as unknown);
	return isParsedOk ? parsed : {};
}

/** Tauri's listen is async, and a listener can be stopped before it has started */
function listenUntilStopped(listening: Promise<() => void>, onListening?: () => void): () => void {
	let isStopped = false;
	let stop: (() => void) | null = null;
	void tAsync(listening).then(([isListeningOk, , unlisten]) => {
		if (!isListeningOk) {
			return;
		}
		if (isStopped) {
			unlisten();
			return;
		}
		stop = unlisten;
		onListening?.();
	});
	return () => {
		isStopped = true;
		stop?.();
	};
}

function fileError(error: specta.ProjectFileError): THostError {
	return error.kind === 'io'
		? { code: 'io', message: error.message }
		: { code: 'invalid-project', message: error.messages.join('\n') };
}
