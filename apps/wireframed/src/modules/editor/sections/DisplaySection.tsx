import { CommitInput, Field, inputClass } from '@/components/ui';
import { setNodeData, updateNode, type LabelPosition } from '@/modules/diagram';
import type { NodeSectionProps } from '../InspectorPanel';
import { DisplayedProperties } from './PropertiesSection';
import { SliderRow, ToggleRow } from './shared';

const POSITIONS: { value: LabelPosition; label: string }[] = [
	{ value: 'top', label: 'Top' },
	{ value: 'left', label: 'Left' },
	{ value: 'center', label: 'Center' },
	{ value: 'right', label: 'Right' },
	{ value: 'bottom', label: 'Bottom' }
];
const ANGLES = [0, 90, 270];
const MIN_TEXT = 6;
const MAX_TEXT = 36;
const OLD_SIZES: Record<string, number> = { small: 9, large: 14 };
const DEFAULT_LABEL_SIZE = 11;
const DEFAULT_META_SIZE = 10;

export const labelSizeOf = (data: Record<string, unknown>): number =>
	Number(data['labelFontSizePx']) || OLD_SIZES[String(data['labelFontSize'])] || DEFAULT_LABEL_SIZE;

/** How a part's words appear: what shows, how big, and where the label sits. */
export function DisplaySection(props: NodeSectionProps) {
	const { editor, node } = props;
	const data = (patch: Record<string, unknown>) => editor.apply((doc) => setNodeData(doc, node.id, patch));
	const override = node.data.labelPositionOverride;
	const isAuto = !override && !node.data.labelOffset;
	return (
		<div className="space-y-2">
			<ToggleRow label="Show label on canvas" checked={node.data['showLabel'] !== false} onChange={(showLabel) => data({ showLabel })} />
			<ToggleRow label="Show subtitle on canvas" checked={node.data['showSubtitle'] === true} onChange={(showSubtitle) => data({ showSubtitle })} />
			<Field label="Subtitle">
				<CommitInput placeholder="Add a subtitle" value={node.subtitle ?? ''} onCommit={(subtitle) => editor.apply((doc) => updateNode(doc, node.id, subtitle ? { subtitle } : { subtitle: undefined }))} />
			</Field>
			<ToggleRow label="Show brand on canvas" checked={node.data['showBrand'] !== false} onChange={(showBrand) => data({ showBrand })} />
			<Field label="Brand">
				<CommitInput placeholder="Enter brand name" value={typeof node.data['customBrand'] === 'string' ? node.data['customBrand'] : node.brand} onCommit={(customBrand) => data({ customBrand: customBrand && customBrand !== node.brand ? customBrand : undefined })} />
			</Field>
			<SliderRow label="Label text size" value={labelSizeOf(node.data)} min={MIN_TEXT} max={MAX_TEXT} suffix="px" onChange={(labelFontSizePx) => data({ labelFontSizePx, labelFontSize: undefined })} />
			<SliderRow label="Metadata text size" value={Number(node.data['metadataFontSize']) || DEFAULT_META_SIZE} min={MIN_TEXT} max={MAX_TEXT} suffix="px" onChange={(metadataFontSize) => data({ metadataFontSize })} />
			<Field label="Label position">
				<select
					aria-label="Label position"
					className={inputClass}
					value={override ?? (isAuto ? '' : 'manual')}
					onChange={(event) => {
						const next = event.target.value;
						data({ labelPositionOverride: next || undefined, labelOffset: undefined });
					}}
				>
					<option value="">Auto</option>
					{POSITIONS.map((position) => (
						<option key={position.value} value={position.value}>
							{position.label}
						</option>
					))}
					{!isAuto && !override ? <option value="manual">Moved by hand</option> : null}
				</select>
			</Field>
			<Field label="Label angle">
				<select aria-label="Label angle" className={inputClass} value={Number(node.data['labelRotation']) || 0} onChange={(event) => data({ labelRotation: Number(event.target.value) })}>
					{ANGLES.map((angle) => (
						<option key={angle} value={angle}>
							{angle}°
						</option>
					))}
				</select>
			</Field>
			<DisplayedProperties {...props} />
		</div>
	);
}
