import { describe, expect, it } from 'vitest';
import { applyProjectCommands, createProject, type TDecor, type TPiece } from '@/modules/project';
import { keptDecorTimes, pasteFilmCommands } from './clipboard';
import { freePieces } from './duplicate';

describe('Copy and Paste', () => {
	it('should paste a Text beside where it was', () => {
		const text: TDecor = { id: 'text', name: 'Hi', source: 'text', position: { x: 1, y: 1 }, scale: 1, rotation: 0, text: { body: 'Hi', font: 'sans', size: 0.03 } };
		const once = pasteFilmCommands(createProject(), { decor: [text], decorTimes: {} });
		expect(once.decor[0]?.id).not.toBe('text');
		expect(once.decor[0]?.position.x).toBeGreaterThan(1);
		expect(once.decor[0]?.text?.body).toBe('Hi');
	});

	it('should paste a Decor without the Marker, body and source that are gone, at the seconds it stood at', () => {
		const star: TDecor = { id: 'star', name: 'Star', source: 'decor:star', position: { x: 0, y: 0 }, scale: 1, rotation: 0, in: { markerId: 'drop', offset: 0.5 }, out: 4, follows: { kind: 'piece', id: 'bar' }, reactsTo: { kind: 'body' } };
		const piece = { id: 'bar', name: 'Platform 1', type: 'platform', params: {}, angle: 0, place: { kind: 'free', position: { x: 0, y: 0 } } } as TPiece;
		const [, , project] = applyProjectCommands(createProject(), [{ type: 'addMarker', marker: { id: 'drop', name: 'Drop', time: 2 } }, { type: 'addPiece', piece }, { type: 'updateFilm', film: { decor: [star] } }]);
		if (project == null) throw new Error('fixture');
		const kept = { decor: [star], decorTimes: keptDecorTimes(project, [star]) };

		// With all of it there the copy keeps its anchor, body and source
		const whole = pasteFilmCommands(project, kept);
		expect(whole.changed).toEqual([]);
		expect(whole.decor[0]).toMatchObject({ in: { markerId: 'drop', offset: 0.5 }, follows: { kind: 'piece', id: 'bar' }, reactsTo: { kind: 'body' } });

		// In another film, or after they were deleted, it stands alone and the edit applies
		const bare = pasteFilmCommands(createProject(), kept);
		expect(bare.changed).toEqual(['Star']);
		expect(bare.decor[0]).toMatchObject({ in: 2.5, out: 4 });
		expect(bare.decor[0]?.follows).toBeUndefined();
		expect(bare.decor[0]?.reactsTo).toBeUndefined();
		const [isOk, , pasted] = applyProjectCommands(createProject(), bare.commands);
		expect(isOk).toBe(true);
		expect(pasted?.film.decor.map((item) => item.id)).toEqual([bare.decor[0]?.id]);
	});

	it('should keep a free piece as it is', () => {
		const piece = { id: 'bar', name: 'Platform 1', type: 'platform', params: {}, angle: 0, place: { kind: 'free', position: { x: 0, y: 0 } } } as TPiece;
		const [isOk, , project] = applyProjectCommands(createProject(), [{ type: 'addPiece', piece }]);
		expect(isOk).toBe(true);
		if (project != null) expect(freePieces(project, null, ['bar'])[0]?.id).toBe('bar');
	});
});
