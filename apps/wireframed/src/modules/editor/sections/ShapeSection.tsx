import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { setNodeData, updateNode } from '@/modules/diagram';
import { compressImageFile } from '../images';
import type { NodeSectionProps } from '../InspectorPanel';
import { ColorRow, SliderRow, ToggleRow } from './shared';

const SWATCHES = [
	{ name: 'White', color: '#ffffff' },
	{ name: 'Light gray', color: '#f5f5f5' },
	{ name: 'Soft gray', color: '#e8e8e8' },
	{ name: 'Cream', color: '#fffbeb' },
	{ name: 'Soft yellow', color: '#fef9c3' },
	{ name: 'Pale orange', color: '#ffedd5' },
	{ name: 'Blush pink', color: '#fce7f3' },
	{ name: 'Soft rose', color: '#ffe4e6' },
	{ name: 'Lavender', color: '#f3e8ff' },
	{ name: 'Soft purple', color: '#ede9fe' },
	{ name: 'Pale blue', color: '#dbeafe' },
	{ name: 'Sky blue', color: '#e0f2fe' },
	{ name: 'Soft cyan', color: '#cffafe' },
	{ name: 'Mint', color: '#d1fae5' },
	{ name: 'Soft green', color: '#dcfce7' },
	{ name: 'Sage', color: '#ecfccb' }
];
const LINE_WIDTHS = [
	{ value: 1, label: 'Thin (1px)' },
	{ value: 2, label: 'Normal (2px)' },
	{ value: 3, label: 'Medium (3px)' },
	{ value: 4, label: 'Thick (4px)' },
	{ value: 6, label: 'Extra thick (6px)' },
	{ value: 8, label: 'Heavy (8px)' }
];

function StrokeStyle(props: { value: string; onChange: (value: string) => void }) {
	return (
		<Field label="Stroke style">
			<select aria-label="Stroke style" className={inputClass} value={props.value} onChange={(event) => props.onChange(event.target.value)}>
				<option value="solid">Solid</option>
				<option value="dashed">Dashed</option>
			</select>
		</Field>
	);
}

/** Fill, opacity, stroke and dash for rectangles, circles and triangles. */
export function ShapeStyleSection(props: NodeSectionProps) {
	const { editor, node } = props;
	const data = (patch: Record<string, unknown>) => editor.apply((doc) => setNodeData(doc, node.id, patch));
	const fill = String(node.data['fillColor'] ?? '#ffffff');
	return (
		<div className="space-y-2">
			<div>
				<span className="text-muted-foreground mb-1 block text-xs font-medium">Fill color</span>
				<div className="flex flex-wrap gap-1">
					{SWATCHES.map((swatch) => (
						<button key={swatch.name} type="button" title={swatch.name} aria-label={swatch.name} aria-pressed={fill === swatch.color} className={`border-border h-5 w-5 rounded border ${fill === swatch.color ? 'ring-primary ring-2' : ''}`} style={{ backgroundColor: swatch.color }} onClick={() => data({ fillColor: swatch.color })} />
					))}
				</div>
			</div>
			<ColorRow label="Custom fill" value={fill} onChange={(fillColor) => data({ fillColor })} />
			<SliderRow label="Opacity" value={Number(node.data['opacity'] ?? 100)} min={0} max={100} step={5} suffix="%" onChange={(opacity) => data({ opacity })} />
			<ColorRow label="Stroke" value={String(node.data['strokeColor'] ?? '#888888')} onChange={(strokeColor) => data({ strokeColor })} />
			<div className="grid grid-cols-2 gap-2">
				<Field label="Stroke width">
					<select aria-label="Stroke width" className={inputClass} value={String(node.data['strokeWidth'] ?? 1)} onChange={(event) => data({ strokeWidth: Number(event.target.value) })}>
						<option value="0">None</option>
						{[1, 2, 3, 4].map((width) => (
							<option key={width} value={width}>
								{width}px
							</option>
						))}
					</select>
				</Field>
				<StrokeStyle value={String(node.data['strokeStyle'] ?? 'solid')} onChange={(strokeStyle) => data({ strokeStyle })} />
			</div>
		</div>
	);
}

export function LineSection(props: NodeSectionProps) {
	const { editor, node } = props;
	const data = (patch: Record<string, unknown>) => editor.apply((doc) => setNodeData(doc, node.id, patch));
	return (
		<div className="space-y-2">
			<ColorRow label="Color" value={String(node.data['strokeColor'] ?? '#888888')} onChange={(strokeColor) => data({ strokeColor })} />
			<Field label="Thickness">
				<select aria-label="Thickness" className={inputClass} value={String(node.data['strokeWidth'] ?? 2)} onChange={(event) => data({ strokeWidth: Number(event.target.value) })}>
					{LINE_WIDTHS.map((width) => (
						<option key={width.value} value={width.value}>
							{width.label}
						</option>
					))}
				</select>
			</Field>
			<StrokeStyle value={String(node.data['strokeStyle'] ?? 'solid')} onChange={(strokeStyle) => data({ strokeStyle })} />
			<ToggleRow label="Arrow at start" checked={node.data['arrowStart'] === true} onChange={(arrowStart) => data({ arrowStart })} />
			<ToggleRow label="Arrow at end" checked={node.data['arrowEnd'] === true} onChange={(arrowEnd) => data({ arrowEnd })} />
		</div>
	);
}

const ACCEPTED = 'image/png,image/jpeg,image/svg+xml,image/webp';

function useImagePicker(onPicked: (dataUrl: string, width: number, height: number) => void, onError: (message: string) => void) {
	const ref = React.useRef<HTMLInputElement>(null);
	const input = (
		<input
			ref={ref}
			type="file"
			accept={ACCEPTED}
			aria-label="Choose image file"
			className="hidden"
			onChange={(event) => {
				const file = event.target.files?.[0];
				event.target.value = '';
				if (!file) return;
				compressImageFile(file)
					.then(({ dataUrl, width, height }) => onPicked(dataUrl, width, height))
					.catch((cause: Error) => onError(cause.message));
			}}
		/>
	);
	return { input, open: () => ref.current?.click() };
}

/** An image part: choose, replace, remove. Pictures are shrunk to 400 px so diagrams stay small. */
export function PictureSection(props: NodeSectionProps) {
	const { editor, node, onNotice } = props;
	const hasImage = typeof node.data['imageData'] === 'string';
	const { input, open } = useImagePicker(
		(imageData, width, height) => editor.apply((doc) => updateNode(doc, node.id, { width, height, data: { ...node.data, imageData } })),
		onNotice
	);
	return (
		<div className="space-y-2">
			{input}
			<div className="flex flex-wrap gap-2">
				<Button onClick={open}>{hasImage ? 'Replace' : 'Choose image file'}</Button>
				{hasImage ? <Button variant="danger" onClick={() => editor.apply((doc) => setNodeData(doc, node.id, { imageData: undefined }))}>Remove image</Button> : null}
			</div>
			<p className="text-muted-foreground text-xs">You can also paste an image onto the canvas.</p>
		</div>
	);
}

/** A custom part's picture, drawn in place of its plain box. */
export function CustomImageSection(props: NodeSectionProps) {
	const { editor, node, onNotice } = props;
	const image = node.data['customImage'];
	const { input, open } = useImagePicker((customImage) => editor.apply((doc) => setNodeData(doc, node.id, { customImage })), onNotice);
	return (
		<div className="space-y-2">
			{input}
			{typeof image === 'string' ? <img src={image} alt="Custom component" className="border-border bg-muted aspect-video w-full rounded border object-contain" /> : <p className="text-muted-foreground text-xs">Add a custom image to replace the default placeholder shape.</p>}
			<div className="flex flex-wrap gap-2">
				<Button onClick={open}>{typeof image === 'string' ? 'Replace' : 'Choose image file'}</Button>
				{typeof image === 'string' ? <Button variant="danger" aria-label="Remove image" onClick={() => editor.apply((doc) => setNodeData(doc, node.id, { customImage: undefined }))}>Remove</Button> : null}
			</div>
		</div>
	);
}
