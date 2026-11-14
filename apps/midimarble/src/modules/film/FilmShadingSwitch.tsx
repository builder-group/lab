import { useFeatureState } from 'feature-react/state';
import { Box, Sparkles } from 'lucide-react';
import React from 'react';
import type { StudioCx } from '@/modules/studio';

/**
 * Film's shading, as Blender's viewport header has it: Solid, the app's own drawing, instant for timing and layout, or
 * Rendered, Blender's frames filling in from the playhead. In the canvas corner as Track's view switch is
 */
export const FilmShadingSwitch: React.FC<{ cx: StudioCx; canRender: boolean }> = (props) => {
	const { cx, canRender } = props;
	const isRendered = useFeatureState(cx.film.live.$enabled) && canRender;
	const choices = [
		{ id: 'solid', label: 'Solid', Icon: Box, tooltip: "Solid: the app's own drawing, instant", isOn: !isRendered, isEnabled: true },
		{ id: 'rendered', label: 'Rendered', Icon: Sparkles, tooltip: canRender ? "Rendered: Blender's frames, filling in from the playhead" : 'Rendered needs Blender', isOn: isRendered, isEnabled: canRender }
	];
	return (
		<div className="mm-floating mm-canvas-corner absolute top-3 right-3 z-30 flex items-center gap-0.5 p-[3px]" role="radiogroup" aria-label="Shading">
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
	);
};
