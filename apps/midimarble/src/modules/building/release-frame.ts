import { tieOf, type TMarble, type TProject } from '@/modules/project';
import { releaseColumn, stageAlongGuide } from '@/modules/scene';
import { frameBand } from './frame-band';

// Stored positions are rounded, so marbles set exactly a band apart never read as past the edge
const EDGE_TOLERANCE = 1e-4;

/** What the releases alone say about the frame, before a build places anything */
export interface TReleaseFrame {
	/** Why the marbles' first notes can't all lie in the frame, naming the fix; null when they can */
	refusal: string | null;
	/** Releases in the frame with less room to its edge than their marble's band needs, in words */
	risks: string[];
}

interface TReleaseRoom {
	marble: TMarble;
	/** From the release's column to the middle of the stage at the release's height */
	offset: number;
	/** The stage's half width there */
	holds: number;
}

/**
 * Whether the frame holds every release whose first note a build would place. A marble falls straight from its release,
 * or its start rail's landing, to its first note, so that note lies at the release's column, and a dot outside the stage
 * is refused (`outsideBand`) whatever the build tries. The stage holds every marble for the whole film, so marbles that
 * play at different times need it just the same. A release in the stage but nearer its edge than the marble's band is
 * wide is only a risk: the marble must work its way inward.
 */
export function releaseFrame(project: TProject): TReleaseFrame {
	const opening = project.marbles.filter((marble) => {
		const [first] = marble.hits;
		return first != null && !project.track.pieces.some((piece) => tieOf(piece)?.marbleId === marble.id && tieOf(piece)?.hitId === first.id);
	});
	const rooms = opening.map((marble) => releaseRoom(project, marble));
	const outside = rooms.filter((room) => room.offset > room.holds + EDGE_TOLERANCE);
	if (outside.length > 0) return { refusal: outsideWords(project, outside), risks: [] };
	if (project.marbles.length <= 1) return { refusal: null, risks: [] };
	const risks = rooms.flatMap((room) => {
		const needs = frameBand(project, room.marble.id).halfWidth;
		const left = room.holds - room.offset;
		return left < needs - EDGE_TOLERANCE ? [`${room.marble.name}'s release is ${cm(left)} inside the frame's edge, less than the ${cm(needs)} its band needs, so the build may stall near the edge. A release nearer the others leaves it room.`] : [];
	});
	return { refusal: null, risks };
}

/** The fix for a note of this marble outside the frame: its release when that lies outside, else the piece that sent it there */
export function outsideFrameFix(project: TProject, marbleId: string): string {
	const marble = project.marbles.find((item) => item.id === marbleId);
	const room = marble != null ? releaseRoom(project, marble) : null;
	if (room != null && room.offset > room.holds + EDGE_TOLERANCE) return outsideWords(project, [room]);
	return 'Turn the piece before it toward the middle of the frame.';
}

function releaseRoom(project: TProject, marble: TMarble): TReleaseRoom {
	const stage = stageAlongGuide(project)(marble.start.position.y);
	return { marble, offset: Math.abs(releaseColumn(project, marble) - stage.centerX), holds: stage.halfWidth };
}

/** "Melody and Bass are released 80 cm apart…", naming the marbles furthest apart, or the release furthest out */
function outsideWords(project: TProject, outside: TReleaseRoom[]): string {
	const names = outside.map((room) => room.marble.name);
	const notes = names.length === 1 ? `${names[0] ?? ''}'s first note` : `the first notes of ${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
	const columns = project.marbles.map((marble) => ({ marble, x: releaseColumn(project, marble) })).sort((a, b) => a.x - b.x);
	const [leftmost, rightmost] = [columns[0], columns.at(-1)];
	const [furthest] = [...outside].sort((a, b) => b.offset - a.offset);
	const apart = 2 * (furthest?.holds ?? 0);
	if (leftmost != null && rightmost != null && leftmost !== rightmost && rightmost.x - leftmost.x > apart + EDGE_TOLERANCE) {
		const others = project.marbles.length === 2 ? 'the other' : 'the others';
		return `${leftmost.marble.name} and ${rightmost.marble.name} are released ${cm(rightmost.x - leftmost.x)} apart, and the frame holds marbles at most ${cm(apart)} apart, so ${notes} would lie outside the frame. Move a release nearer ${others}, to within ${cm(apart)}.`;
	}
	if (furthest == null) return '';
	return `${furthest.marble.name}'s release lies ${cm(furthest.offset)} from the middle of the frame, which holds ${cm(furthest.holds)} either side, so ${notes} would lie outside the frame. Move the release nearer the middle.`;
}

function cm(meters: number): string {
	return `${Math.round(meters * 100)} cm`;
}
