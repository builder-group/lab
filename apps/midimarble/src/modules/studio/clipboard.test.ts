import { describe, expect, it } from 'vitest';
import { applyProjectCommands, createProject, type TDecor, type TPiece } from '@/modules/project';
import { pasteFilmCommands } from './clipboard';
import { freePieces } from './duplicate';

describe('Copy and Paste', () => {
	it('should paste a Text beside where it was', () => {
		const text: TDecor = { id: 'text', name: 'Hi', source: 'text', position: { x: 1, y: 1 }, scale: 1, rotation: 0, text: { body: 'Hi', font: 'sans', size: 0.03 } };
		const once = pasteFilmCommands(createProject(), { decor: [text] });
		expect(once.decor[0]?.id).not.toBe('text');
		expect(once.decor[0]?.position.x).toBeGreaterThan(1);
		expect(once.decor[0]?.text?.body).toBe('Hi');
	});

	it('should keep a free piece as it is', () => {
		const piece = { id: 'bar', name: 'Platform 1', type: 'platform', params: {}, angle: 0, place: { kind: 'free', position: { x: 0, y: 0 } } } as TPiece;
		const [isOk, , project] = applyProjectCommands(createProject(), [{ type: 'addPiece', piece }]);
		expect(isOk).toBe(true);
		if (project != null) expect(freePieces(project, null, ['bar'])[0]?.id).toBe('bar');
	});
});
