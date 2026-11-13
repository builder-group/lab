import type { TProject } from '@/modules/project';
import { guideX, straightBand, type TFrameBand } from '@/modules/scene';

/**
 * Where a marble prefers to stay at height `y`, the release's height if none is given: the band's center is where to aim.
 * It follows the marble's guide line, straight down from the center below unless the marble stores a line. `simulate`
 * never reads this: the line is how the builder judges closeness, and a run only answers what happens.
 */
export function frameBand(project: TProject, marbleId: string, y?: number): TFrameBand {
	return bandAlongGuide(project, marbleId)(y ?? project.marbles[0]?.start.position.y ?? 0);
}

/** `frameBand` at any height, for what asks at many heights */
export function bandAlongGuide(project: TProject, marbleId: string): (y: number) => TFrameBand {
	const straight = straightBand(project, marbleId);
	const points = project.marbles.find((marble) => marble.id === marbleId)?.guide?.points;
	return points == null ? () => straight : (y) => ({ centerX: guideX(points, y), halfWidth: straight.halfWidth });
}
