import { useFeatureState } from 'feature-react/state';
import { Box, Sparkles } from 'lucide-react';
import React from 'react';
import { OverlaysControl } from '@/modules/canvas';
import type { StudioCx, TOverlays } from '@/modules/studio';

/**
 * Film's shading, as Blender's viewport header has it: Solid, the app's own drawing, instant for timing and layout, or
 * Rendered, Blender's frames filling in from the playhead. In the canvas corner as Track's view switch is, with Overlays
 * beside it as in Blender's header: Film draws the selection and Hitboxes
 */
export const FilmShadingSwitch: React.FC<{ cx: StudioCx; canRender: boolean }> = (props) => {
	const { cx, canRender } = props;
	const isRendered = useFeatureState(cx.film.live.$enabled) && canRender;
	const choices = [
		{ id: 'solid', label: 'Solid', Icon: Box, tooltip: "Solid: the app's look, instant", isOn: !isRendered, isEnabled: true },
		{ id: 'rendered', label: 'Rendered', Icon: Sparkles, tooltip: canRender ? "Rendered: Blender's frames, filling in from the playhead" : 'Rendered needs Blender', isOn: isRendered, isEnabled: canRender }
	];
	return (
		<div className="mm-floating mm-canvas-corner absolute top-3 right-3 z-30 flex items-center p-[3px]">
			<OverlaysControl cx={cx} names={FILM_OVERLAYS} />
			<span className="mm-corner-divider" aria-hidden />
			<div className="flex items-center gap-0.5" role="radiogroup" aria-label="Shading">
				{choices.map((item) => (
					<button
						key={item.id}
						className="mm-tool-button !h-7 !w-7"
						role="radio"
						aria-checked={item.isOn}
						aria-label={item.label}
						data-active={item.isOn}
						disabled={!item.isEnabled}
						onClick={() => cx.film.live.setEnabled(item.id === 'rendered')}
						type="button"
					>
						<item.Icon size={14} strokeWidth={1.7} />
						<span className="mm-tooltip">{item.tooltip}</span>
					</button>
				))}
			</div>
		</div>
	);
};

/** What Film draws over the frame, in its Overlays menu's order */
const FILM_OVERLAYS: readonly (keyof TOverlays)[] = ['selection', 'hitboxes'];
