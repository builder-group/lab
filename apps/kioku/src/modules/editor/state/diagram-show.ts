import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { deviceRecord, isOneOf } from '@/environment';

/*
 * What a page's Mermaid diagrams show, Notion's Code, Preview or Split: Split, the code beside the diagram, unless the
 * person picked another for the page on this device. It is how one person reads the page, so it is device state per
 * page, never written to the file, as open toggles are.
 */

export const DIAGRAM_SHOWS = ['code', 'preview', 'split'] as const;
export type TDiagramShow = (typeof DIAGRAM_SHOWS)[number];

const DIAGRAM_SHOW = deviceRecord<TDiagramShow>({
	name: 'diagram-show',
	version: 1,
	is: isOneOf(DIAGRAM_SHOWS),
	fallback: 'split'
});

// The choices made this session by page, so every diagram the page shows follows a change at once
const $picked = createState<Readonly<Record<string, TDiagramShow>>>({});

/** What the diagrams of the page `page` show, and how to change it for the page on this device */
export function useDiagramShow(page: string): {
	show: TDiagramShow;
	setShow: (show: TDiagramShow) => void;
} {
	const picked = useFeatureState($picked);
	return {
		show: picked[page] ?? DIAGRAM_SHOW.at(page).read(),
		setShow: (show) => {
			$picked.set({ ...$picked.get(), [page]: show });
			DIAGRAM_SHOW.at(page).write(show);
		}
	};
}
