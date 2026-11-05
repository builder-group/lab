import { Err, Ok, t, tAsync } from 'tuple-result';
import type { TCore } from '@/environment/core';
import { specta } from '@/environment/specta';
import type { THost, THostError, TMenuCommandId } from './types';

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
			let isStopped = false;
			let stop: (() => void) | null = null;
			void tAsync(
				specta.events.menuCommandEvent.listen((event) => {
					listener(event.payload.id as TMenuCommandId);
				})
			).then(([isListeningOk, , unlisten]) => {
				if (!isListeningOk) {
					return;
				}
				if (isStopped) {
					unlisten();
				} else {
					stop = unlisten;
				}
			});
			return () => {
				isStopped = true;
				stop?.();
			};
		}
	};
}

function fileError(error: specta.ProjectFileError): THostError {
	return error.kind === 'io'
		? { code: 'io', message: error.message }
		: { code: 'invalid-project', message: error.messages.join('\n') };
}
