import type { TMarkStatus, TStatusAction } from '@/components';
import type { TTimingStatus } from './timing-status';

// The mark and its popover live with the shared components, so Film's panels draw the same mark
export { InspectorStatus, StatusDetails, StatusGlyph, StatusGlyphShape, StatusMark, toneColor, type TMarkStatus, type TStatusAction } from '@/components';

/**
 * A status as the mark shows it, from the words of a timing status: a popover for anything that needs attention or has
 * something to do, and for On Time to confirm it; what's open or waiting says so in its tooltip
 */
export function markStatus(status: TTimingStatus, actions: TStatusAction[] = []): TMarkStatus {
	const words = status.detail ?? null;
	const hasDetails = actions.length > 0 || (status.tone !== 'neutral' && words != null);
	return { tone: status.tone, label: status.label, words, actions, hasDetails, isTip: status.isTip };
}
