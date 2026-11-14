import { useFeatureState } from 'feature-react/state';
import { Blend, ChevronDown } from 'lucide-react';
import React from 'react';
import { MenuButton, type TMenuItem } from '@/components';
import type { StudioCx, TCommandId, TOverlays } from '@/modules/studio';

/**
 * Blender's viewport Overlays in the canvas corner: a toggle that hides the overlays this view draws and brings the same
 * ones back, and a chevron whose menu checks each one, the View menu's commands under the short names. `names` are the
 * overlays the view draws, in the order its menu lists them
 */
export const OverlaysControl: React.FC<TOverlaysControlProps> = (props) => {
	const { cx, names, shortcut } = props;
	const overlays = useFeatureState(cx.$overlays);
	// Pressed while any of them shows, as Blender's Overlays button is, so all off reads at a glance
	const isOn = names.some((name) => overlays[name]);
	const items: TMenuItem[] = names.map((name) => ({
		...cx.commands.item(OVERLAY_COMMANDS[name].id),
		label: OVERLAY_COMMANDS[name].label
	}));
	// With one overlay the toggle is the whole control, its tooltip naming it; the chevron's menu would only repeat it
	const [only] = names.length === 1 ? names : [];
	return (
		<div className="flex items-center" role="group" aria-label="Overlays">
			<button
				className="mm-tool-button !h-7 !w-7"
				data-active={isOn}
				aria-label="Overlays"
				aria-pressed={isOn}
				onClick={() => cx.toggleOverlays(names)}
				type="button"
			>
				<Blend size={14} strokeWidth={1.7} />
				<span className="mm-tooltip">
					{only != null ? `Overlays: ${OVERLAY_COMMANDS[only].label}` : 'Overlays'}
					{shortcut != null ? <kbd>{shortcut}</kbd> : null}
				</span>
			</button>
			{only != null ? null : (
				<MenuButton
					className="mm-tool-button !h-7 !w-4"
					title="Overlays"
					tooltip="Overlays"
					align="right"
					label={<ChevronDown size={11} strokeWidth={2} />}
					items={[{ section: 'Overlays' }, ...items]}
				/>
			)}
		</div>
	);
};

interface TOverlaysControlProps {
	cx: StudioCx;
	names: readonly (keyof TOverlays)[];
	/** The key of Toggle Overlays where the view has it */
	shortcut?: string;
}

const OVERLAY_COMMANDS: Record<keyof TOverlays, { id: TCommandId; label: string }> = {
	guideLines: { id: 'view.showGuideLines', label: 'Guide Lines' },
	runs: { id: 'view.showRuns', label: 'Runs' },
	hitboxes: { id: 'view.showHitboxes', label: 'Hitboxes' }
};
