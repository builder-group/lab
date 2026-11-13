import { describe, expect, it } from 'vitest';
import { createProject, type TDecorPattern, type TProject } from '@/modules/project';
import { apply } from '@/modules/project/test-helpers';
import { builtInSource } from '@/modules/scene';
import { applyDecorPatternCommands, newLinePattern } from './decor-patterns';

const sphere = builtInSource('decor:sphere');
const scatter: TDecorPattern = { kind: 'scatter', sources: [sphere.source], density: 0.5, seed: 1 };
const zigzag = newLinePattern('zigzag', [sphere], { position: { x: 0, y: 0 }, scale: 1 });
const placements = [{ source: sphere, position: { x: 0, y: 0 }, scale: 1, rotation: 0 }];

function made(project: TProject, pattern: TDecorPattern, name?: string): TProject {
	return apply(project, applyDecorPatternCommands(project, { id: 'pattern', ...(name != null ? { name } : {}) }, pattern, placements).commands);
}

describe('Decor Pattern names', () => {
	it('should follow the Layout while the name is the one it was given', () => {
		const project = made(createProject({ title: 'Decor' }), scatter);
		expect(project.film.decorGroups[0]?.name).toBe('Scatter');
		expect(made(project, zigzag).film.decorGroups[0]?.name).toBe('Zigzag');
	});

	it('should keep a name the person typed when the Layout changes', () => {
		const project = made(createProject({ title: 'Decor' }), scatter, 'Baubles');
		expect(made(project, zigzag).film.decorGroups[0]?.name).toBe('Baubles');
	});
});
