import { describe, expect, it } from 'vitest';
import { createProject, type TDecorPattern, type TProject } from '@/modules/project';
import { apply } from '@/modules/project/test-helpers';
import { builtInSource } from '@/modules/scene';
import { applyDecorPatternCommands, newArrayPattern } from './decor-patterns';

const sphere = builtInSource('decor:sphere');
const scatter: TDecorPattern = { kind: 'scatter', sources: [sphere.source], density: 0.5, seed: 1 };
const zigzag = newArrayPattern('zigzag', [sphere], { position: { x: 0, y: 0 }, scale: 1 });
const placements = [{ source: sphere, position: { x: 0, y: 0 }, scale: 1, rotation: 0 }];

function made(project: TProject, pattern: TDecorPattern, name?: string): TProject {
	return apply(project, applyDecorPatternCommands(project, { id: 'pattern', ...(name != null ? { name } : {}) }, pattern, placements).commands);
}

describe('Array and Scatter names', () => {
	it('should name an Array and a Scatter for what they are, whatever the Layout', () => {
		const project = made(createProject({ title: 'Decor' }), scatter);
		expect(project.film.decorGroups[0]?.name).toBe('Scatter');
		expect(made(project, zigzag).film.decorGroups[0]?.name).toBe('Array');
		expect(made(createProject({ title: 'Decor' }), zigzag).film.decorGroups[0]?.name).toBe('Array');
	});

	it('should keep a name the person typed', () => {
		const project = made(createProject({ title: 'Decor' }), scatter, 'Baubles');
		expect(made(project, zigzag).film.decorGroups[0]?.name).toBe('Baubles');
	});
});
