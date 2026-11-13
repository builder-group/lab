import { CommitInput, Field, inputClass } from '@/components/ui';
import { setNodeData, updateNode, ZONE_COLOURS } from '@/modules/diagram';
import type { NodeSectionProps } from '../InspectorPanel';
import { ColorRow, SliderRow, ToggleRow } from './shared';

const ZONE_MAX_TEXT = 96;
const MIN_TEXT = 6;
export const DEFAULT_ZONE_OPACITY = 25;

/** A zone's name, colour, tint and border. Moving a zone moves what's inside it. */
export function ZoneSection(props: NodeSectionProps) {
	const { editor, node } = props;
	const data = (patch: Record<string, unknown>) => editor.apply((doc) => setNodeData(doc, node.id, patch));
	const fill = String(node.data['fillColor'] ?? '#dbeafe');
	const stroke = String(node.data['strokeColor'] ?? '#3b82f6');
	const isPreset = ZONE_COLOURS.some((colour) => colour.fill === fill);
	return (
		<div className="space-y-2">
			<ToggleRow label="Show name on canvas" checked={node.data['showLabel'] !== false} onChange={(showLabel) => data({ showLabel })} />
			<Field label="Name">
				<CommitInput placeholder="Name this zone…" value={node.label.replace(/<[^>]*>/g, '')} onCommit={(label) => editor.apply((doc) => updateNode(doc, node.id, { label }))} />
			</Field>
			<div>
				<span className="text-muted-foreground mb-1 block text-xs font-medium">Colour</span>
				<div className="flex flex-wrap items-center gap-1">
					{ZONE_COLOURS.map((colour) => (
						<button key={colour.name} type="button" title={colour.name} aria-label={colour.name} aria-pressed={colour.fill === fill} className={`h-6 w-6 rounded border-2 ${colour.fill === fill ? 'ring-primary ring-2' : ''}`} style={{ backgroundColor: colour.fill, borderColor: colour.stroke }} onClick={() => data({ fillColor: colour.fill, strokeColor: colour.stroke })} />
					))}
					<input type="color" title="Custom colour" aria-label="Custom colour" className={`h-6 w-8 ${isPreset ? '' : 'ring-primary ring-2'}`} value={stroke} onChange={(event) => data({ fillColor: event.target.value, strokeColor: event.target.value })} />
				</div>
			</div>
			<SliderRow label="Tint opacity" value={Number(node.data['opacity'] ?? DEFAULT_ZONE_OPACITY)} min={0} max={100} step={5} suffix="%" onChange={(opacity) => data({ opacity })} />
			<SliderRow label="Name text size" value={Number(node.data['labelFontSizePx']) || 12} min={MIN_TEXT} max={ZONE_MAX_TEXT} suffix="px" onChange={(labelFontSizePx) => data({ labelFontSizePx })} />
			<div className="grid grid-cols-2 gap-2">
				<Field label="Border">
					<select aria-label="Border" className={inputClass} value={String(node.data['strokeWidth'] ?? 2)} onChange={(event) => data({ strokeWidth: Number(event.target.value) })}>
						<option value="0">None</option>
						{[1, 2, 3, 4].map((width) => (
							<option key={width} value={width}>
								{width}px
							</option>
						))}
					</select>
				</Field>
				<Field label="Border style">
					<select aria-label="Border style" className={inputClass} value={String(node.data['strokeStyle'] ?? 'solid')} onChange={(event) => data({ strokeStyle: event.target.value })}>
						<option value="solid">Solid</option>
						<option value="dashed">Dashed</option>
					</select>
				</Field>
			</div>
			<ColorRow label="Border colour" value={stroke} onChange={(strokeColor) => data({ strokeColor })} />
			<p className="text-muted-foreground text-xs">Moving a zone moves what's inside it. Hold Alt and drag to move the zone alone.</p>
		</div>
	);
}
