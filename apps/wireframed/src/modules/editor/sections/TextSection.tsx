import React from 'react';
import { Button, CommitInput, Field } from '@/components/ui';
import { richTextToHtml, sanitizeRichText, setNodeData, updateNode, type TextAlign } from '@/modules/diagram';
import type { NodeSectionProps } from '../InspectorPanel';
import { ColorRow } from './shared';

const COMMANDS = [
	{ command: 'bold', label: 'Bold', title: 'Bold (Ctrl+B)', className: 'font-bold' },
	{ command: 'italic', label: 'Italic', title: 'Italic (Ctrl+I)', className: 'italic' },
	{ command: 'underline', label: 'Underline', title: 'Underline (Ctrl+U)', className: 'underline' }
];
const ALIGNMENTS: { value: TextAlign; title: string }[] = [
	{ value: 'left', title: 'Align left' },
	{ value: 'center', title: 'Align center' },
	{ value: 'right', title: 'Align right' }
];

/** A text box's words, with bold, italic and underline on any part of them. */
export function TextSection(props: NodeSectionProps) {
	const { editor, node } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const lastSaved = React.useRef(node.label);
	React.useEffect(() => {
		const element = ref.current;
		if (element && node.label !== lastSaved.current) {
			element.innerHTML = richTextToHtml(node.label);
			lastSaved.current = node.label;
		}
	}, [node.label]);
	React.useEffect(() => {
		if (ref.current) ref.current.innerHTML = richTextToHtml(node.label);
		// Only on mount. After that the editable holds its own caret.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	const save = () => {
		const html = sanitizeRichText(ref.current?.innerHTML ?? '');
		if (html === node.label) return;
		lastSaved.current = html;
		editor.apply((doc) => updateNode(doc, node.id, { label: html }));
	};
	const align = (node.data['textAlign'] as TextAlign | undefined) ?? 'left';
	return (
		<div className="space-y-2">
			<div className="flex flex-wrap gap-1">
				{COMMANDS.map(({ command, label, title, className }) => (
					<Button
						key={command}
						className={`h-7 px-2 text-xs ${className}`}
						title={title}
						aria-label={label}
						onMouseDown={(event) => {
							event.preventDefault();
							// There's no replacement for this on a contenteditable.
							document.execCommand(command);
							save();
						}}
					>
						{label[0]}
					</Button>
				))}
				{ALIGNMENTS.map(({ value, title }) => (
					<Button key={value} className="h-7 px-2 text-xs" title={title} aria-label={title} aria-pressed={align === value} variant={align === value ? 'primary' : 'secondary'} onClick={() => editor.apply((doc) => setNodeData(doc, node.id, { textAlign: value }))}>
						{value[0]?.toUpperCase()}
					</Button>
				))}
			</div>
			<div
				ref={ref}
				role="textbox"
				aria-label="Text"
				aria-multiline
				contentEditable
				suppressContentEditableWarning
				data-placeholder="Enter text…"
				className="border-border bg-card focus:ring-primary min-h-16 rounded-md border p-2 text-sm whitespace-pre-wrap focus:ring-2 focus:outline-none"
				onBlur={save}
			/>
			<div className="grid grid-cols-2 items-end gap-2">
				<Field label="Font size">
					<CommitInput type="number" placeholder="14" value={String(node.data['fontSize'] ?? 14)} onCommit={(value) => editor.apply((doc) => setNodeData(doc, node.id, { fontSize: Number(value) || 14 }))} />
				</Field>
				<ColorRow label="Color" value={String(node.data['fontColor'] ?? '#000000')} onChange={(fontColor) => editor.apply((doc) => setNodeData(doc, node.id, { fontColor }))} />
			</div>
		</div>
	);
}
