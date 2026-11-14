import { describe, expect, it } from 'vitest';
import { assetDecorSource, builtInSource } from '@/modules/scene';
import { dragGhost, filmDropAction, isPastDragThreshold, previewPoint, type TFilmDrag } from './film-drag';

describe('isPastDragThreshold function', () => {
	it('should keep a press that moves under four pixels a click and make one that moves four a drag', () => {
		// Prepare
		const origin = { x: 100, y: 100 };

		// Act
		const isWobbleDrag = isPastDragThreshold(origin, { x: 102, y: 102 });
		const isMoveDrag = isPastDragThreshold(origin, { x: 100, y: 96 });

		// Assert
		expect(isWobbleDrag).toBe(false);
		expect(isMoveDrag).toBe(true);
	});
});

describe('previewPoint function', () => {
	const rect = { left: 40, top: 20, width: 200, height: 400 };

	it('should give the point in the preview in its pixels and in 0..1', () => {
		// Act
		const at = previewPoint(rect, { x: 90, y: 320 });

		// Assert
		expect(at).toEqual({ point: { x: 50, y: 300 }, u: 0.25, v: 0.75 });
	});

	it('should take the edges and give nothing outside or for an empty preview', () => {
		// Act
		const corner = previewPoint(rect, { x: 240, y: 420 });
		const outside = previewPoint(rect, { x: 39, y: 100 });
		const empty = previewPoint({ ...rect, width: 0 }, { x: 40, y: 20 });

		// Assert
		expect(corner).toEqual({ point: { x: 200, y: 400 }, u: 1, v: 1 });
		expect(outside).toBeNull();
		expect(empty).toBeNull();
	});
});

describe('filmDropAction function', () => {
	const asset = { id: 'asset-1', scope: 'project', packId: null };

	it('should place a built-in item, an effect too, without asking the Library', () => {
		// Prepare
		const drags: TFilmDrag[] = [
			{ kind: 'builtIn', source: builtInSource('decor:sphere') },
			{ kind: 'builtIn', source: builtInSource('decor:burst') }
		];

		// Act
		const actions = drags.map((drag) =>
			filmDropAction(drag, () => {
				throw new Error('A built-in item never asks the Library');
			})
		);

		// Assert
		expect(actions).toEqual([
			{ kind: 'place', source: builtInSource('decor:sphere') },
			{ kind: 'place', source: builtInSource('decor:burst') }
		]);
	});

	it('should place a Library item that is Decor and skin the piece with any other', () => {
		// Prepare
		const decor = assetDecorSource('asset-1', 'Gold Bauble', undefined);

		// Act
		const placed = filmDropAction({ kind: 'library', asset, ghost: decor }, () => decor);
		const skinned = filmDropAction({ kind: 'library', asset, ghost: null }, () => null);

		// Assert
		expect(placed).toEqual({ kind: 'place', source: decor });
		expect(skinned).toEqual({ kind: 'skin', asset });
	});
});

describe('dragGhost function', () => {
	it('should show a built-in item and Library Decor, and nothing for a skin', () => {
		// Prepare
		const decor = assetDecorSource('asset-1', 'Gold Bauble', undefined);
		const asset = { id: 'asset-1', scope: 'project' };

		// Act
		const builtIn = dragGhost({ kind: 'builtIn', source: builtInSource('decor:ring') });
		const library = dragGhost({ kind: 'library', asset, ghost: decor });
		const skin = dragGhost({ kind: 'library', asset, ghost: null });

		// Assert
		expect(builtIn).toEqual(builtInSource('decor:ring'));
		expect(library).toEqual(decor);
		expect(skin).toBeNull();
	});
});
