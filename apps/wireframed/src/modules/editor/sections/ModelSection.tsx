import React from 'react';
import { Button, inputClass } from '@/components/ui';
import { applyModel, applyOwnSpecs, currentPolarity, polarityOptions, setPolarity, updateNode } from '@/modules/diagram';
import type { NodeSectionProps } from '../InspectorPanel';
import { ModelPickerDialog } from './ModelPickerDialog';
import { ReplaceDialog } from './ReplaceDialog';

/** The part's exact model, picked from the full range, and swapping it for another part. */
export function ModelSection(props: NodeSectionProps) {
	const { editor, node, library, onNotice } = props;
	const [isPicking, setIsPicking] = React.useState(false);
	const [isReplacing, setIsReplacing] = React.useState(false);
	const selected = library?.models.find((model) => model.id === node.modelId);
	const hasModels = !!library && library.models.length > 0;
	return (
		<div className="space-y-2">
			{hasModels ? (
				<>
					{typeof node.data['modelWarning'] === 'string' ? <p className="text-warning text-xs">{node.data['modelWarning']}</p> : null}
					<Button className={`h-auto w-full flex-col items-start py-1.5 ${node.modelId ? '' : 'border-primary text-primary'}`} title={node.modelId ? 'Change the model' : 'Pick the exact model'} onClick={() => setIsPicking(true)}>
						<span className="text-muted-foreground text-xs">Model ({library.models.length} available)</span>
						<span className="w-full truncate text-left font-medium">{selected?.name ?? node.subtitle ?? 'Choose model…'}</span>
					</Button>
					{selected?.discontinued ? <p className="text-warning text-xs">No longer made or sold.</p> : null}
					{selected?.summary ? <p className="text-sm">{selected.summary}</p> : null}
					{selected?.datasheetUrl ? (
						<a href={selected.datasheetUrl} target="_blank" rel="noreferrer" className="block text-sm underline underline-offset-2">
							Product page
						</a>
					) : null}
				</>
			) : null}
			<Button onClick={() => setIsReplacing(true)}>Replace component…</Button>
			{isPicking && library ? (
				<ModelPickerDialog
					library={library}
					currentModelId={node.modelId}
					onClose={() => setIsPicking(false)}
					onSelect={(model) => {
						editor.apply((doc) => applyModel(doc, node.id, model, library.models.find((candidate) => candidate.id === node.modelId)));
						setIsPicking(false);
					}}
					onApplyCustom={(values) => {
						editor.apply((doc) => updateNode(doc, node.id, applyOwnSpecs(node, values)));
						setIsPicking(false);
					}}
				/>
			) : null}
			{isReplacing ? <ReplaceDialog node={node} getDoc={editor.getDoc} apply={(next) => editor.apply(() => next)} onNotice={onNotice} onClose={() => setIsReplacing(false)} /> : null}
		</div>
	);
}

export function PolaritySection(props: NodeSectionProps) {
	const { editor, node } = props;
	const options = polarityOptions(node);
	if (!options) return null;
	return (
		<label className="block">
			<span className="text-muted-foreground mb-1 block text-xs font-medium">Polarity</span>
			<select aria-label="Polarity" className={inputClass} value={currentPolarity(node)} onChange={(event) => editor.apply((doc) => setPolarity(doc, node.id, event.target.value))}>
				{options.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
		</label>
	);
}
