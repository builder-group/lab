import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { TrackCanvas } from '@/modules/track';
import { FilmView, filmPickSelection } from '@/modules/film';
import { mountNativeMenu } from './native-menu';
import { Studio } from './Studio';
import { StudioCx } from './StudioCx';

export { StudioCx };

/** The studio's lifecycle, which runs from launch: the start window has the macOS menu bar and an open project restores */
export function mountStudio(cx: StudioCx): () => void {
	const unmountCx = cx.mount();
	const unmountMenu = mountNativeMenu(cx);
	return () => {
		unmountCx();
		unmountMenu();
	};
}

/** The window of an open project. This module and what it imports load after the start window shows (`StartCx`). */
export const StudioWindow: React.FC<{ cx: StudioCx }> = (props) => {
	const { cx } = props;
	const history = useFeatureState(cx.$history);
	const workspace = useFeatureState(cx.$workspace);

	if (history == null) return null;
	return (
		<Studio
			cx={cx}
			canvas={
				workspace === 'track' ? (
					<TrackCanvas cx={cx} />
				) : (
					<FilmView
						cx={cx.film}
						studio={cx}
						frame={history.present.format}
						onPick={(picked, shiftKey, isDeep = false) => {
							const selection = cx.$selection.get();
							const keys = picked == null ? [] : cx.project != null ? filmPickSelection(cx.project, picked, isDeep, selection) : [picked];
							const [first] = keys;
							if (!shiftKey) cx.$selection.set(keys);
							else if (first != null) cx.$selection.set(selection.includes(first) ? selection.filter((item) => !keys.includes(item)) : [...new Set([...selection, ...keys])]);
						}}
						onPlace={(u, v) => cx.placeText(u, v)}
						onDropAsset={(id, asset) => {
							const item = cx.library.$projectItems.get().find((candidate) => candidate.id === asset.id && candidate.scope === asset.scope);
							if (item == null) return;
							cx.$selection.set([id]);
							void cx.library.applySkin(item, { kind: 'targets', targets: [{ kind: 'piece', id }] });
						}}
					/>
				)
			}
		/>
	);
};
