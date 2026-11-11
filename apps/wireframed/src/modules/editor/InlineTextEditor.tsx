import React from 'react';
import { Button } from '@/components/ui';
import { labelFromEditor, MONO_FONT_STACK, richTextToHtml, type DiagramNode, type Point, type TextAlign } from '@/modules/diagram';

const ZONE_LABEL_SIZE = 12;
const ZONE_INSET = 4;
const FORMATS = [
	{ command: 'bold', label: 'Bold', short: 'B', className: 'font-bold' },
	{ command: 'italic', label: 'Italic', short: 'I', className: 'italic' },
	{ command: 'underline', label: 'Underline', short: 'U', className: 'underline' }
];
// The press that opened the editor must not count as a press outside it.
const OUTSIDE_PRESS_DELAY_MS = 100;
const TOUCH_SCROLL_DELAY_MS = 350;

/**
 * Types straight onto the canvas, over a text box or a zone's name. Clicking away, Esc and
 * Ctrl+Enter save and close, and so does Enter on a zone, whose name is one line.
 */
export function InlineTextEditor(props: { node: DiagramNode; scale: number; toScreen: (point: Point) => Point; onSave: (label: string) => void; onClose: () => void }) {
	const { node, scale, toScreen, onSave, onClose } = props;
	const boxRef = React.useRef<HTMLDivElement>(null);
	const editableRef = React.useRef<HTMLDivElement>(null);
	const isZone = node.type === 'area';

	const finish = React.useCallback(() => {
		const element = editableRef.current;
		if (!element) return;
		const label = labelFromEditor(element.innerHTML, isZone);
		if (label !== node.label) onSave(label);
		onClose();
	}, [isZone, node.label, onSave, onClose]);
	const finishRef = React.useRef(finish);
	React.useEffect(() => {
		finishRef.current = finish;
	}, [finish]);

	React.useEffect(() => {
		const element = editableRef.current;
		if (!element) return undefined;
		element.innerHTML = richTextToHtml(node.label);
		const frame = requestAnimationFrame(() => {
			element.focus();
			const range = document.createRange();
			range.selectNodeContents(element);
			const selection = window.getSelection();
			selection?.removeAllRanges();
			selection?.addRange(range);
		});
		const isTouchOnly = 'ontouchstart' in window && !window.matchMedia('(hover: hover) and (pointer: fine)').matches;
		const scroll = isTouchOnly ? window.setTimeout(() => element.scrollIntoView({ block: 'center', behavior: 'smooth' }), TOUCH_SCROLL_DELAY_MS) : undefined;
		return () => {
			cancelAnimationFrame(frame);
			window.clearTimeout(scroll);
		};
		// Only on opening. After that the editable holds its own caret.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	React.useEffect(() => {
		const pressed = (event: PointerEvent) => {
			if (boxRef.current && !boxRef.current.contains(event.target as Node)) finishRef.current();
		};
		const timer = window.setTimeout(() => document.addEventListener('pointerdown', pressed, true), OUTSIDE_PRESS_DELAY_MS);
		return () => {
			window.clearTimeout(timer);
			document.removeEventListener('pointerdown', pressed, true);
		};
	}, []);

	const format = (command: string) => {
		editableRef.current?.focus();
		// There's no replacement for this on a contenteditable.
		document.execCommand(command);
	};
	const handleKeyDown = (event: React.KeyboardEvent) => {
		event.stopPropagation();
		if (event.key === 'Escape' || (isZone && event.key === 'Enter' && !event.shiftKey)) {
			event.preventDefault();
			finish();
			return;
		}
		if (!event.metaKey && !event.ctrlKey) return;
		const shortcut = FORMATS.find(({ command }) => command[0] === event.key);
		if (shortcut) {
			event.preventDefault();
			format(shortcut.command);
		} else if (event.key === 'Enter') {
			event.preventDefault();
			finish();
		}
	};

	const inset = isZone ? ZONE_INSET : 0;
	const corner = toScreen({ x: node.x + inset, y: node.y + inset });
	const width = (node.width - inset * 2) * scale;
	const zoneSize = Number(node.data['labelFontSizePx']) || ZONE_LABEL_SIZE;
	const fontSize = (isZone ? zoneSize : Number(node.data['fontSize']) || 14) * scale;
	const strokeColor = String(node.data['strokeColor'] ?? '#3b82f6');
	const zoneStyle: React.CSSProperties = {
		width: 'auto',
		maxWidth: width,
		fontFamily: 'inherit',
		fontWeight: 600,
		color: '#fff',
		background: strokeColor,
		borderRadius: 4 * scale,
		padding: `${3 * scale}px ${6 * scale}px`,
		whiteSpace: 'nowrap',
		textAlign: 'left'
	};
	const boxStyle: React.CSSProperties = {
		width,
		minHeight: node.height * scale,
		fontFamily: MONO_FONT_STACK,
		color: String(node.data['fontColor'] ?? 'hsl(215 25% 15%)'),
		padding: `${4 * scale}px ${8 * scale}px`,
		lineHeight: 1.4,
		whiteSpace: 'pre-wrap',
		overflowWrap: 'break-word',
		textAlign: (node.data['textAlign'] as TextAlign | undefined) ?? 'left'
	};
	return (
		<div
			ref={boxRef}
			className="absolute z-40"
			style={{ left: corner.x, top: corner.y }}
			onPointerDown={(event) => event.stopPropagation()}
			onMouseDown={(event) => event.stopPropagation()}
			onContextMenu={(event) => event.stopPropagation()}
			onWheel={(event) => event.stopPropagation()}
		>
			{isZone ? null : (
				<div className="bg-card border-border absolute top-0 left-0 flex -translate-y-full gap-0.5 rounded-md border p-0.5 shadow-sm">
					{FORMATS.map(({ command, label, short, className }) => (
						<Button
							key={command}
							className={`h-6 w-6 px-0 text-xs ${className}`}
							aria-label={label}
							title={`${label} (Ctrl+${short})`}
							onMouseDown={(event) => {
								event.preventDefault();
								format(command);
							}}
						>
							{short}
						</Button>
					))}
				</div>
			)}
			<div
				ref={editableRef}
				role="textbox"
				aria-label={isZone ? 'Zone name' : 'Text on the canvas'}
				aria-multiline={!isZone}
				contentEditable
				suppressContentEditableWarning
				className="caret-primary box-border outline-none"
				style={{ fontSize, ...(isZone ? zoneStyle : boxStyle) }}
				onKeyDown={handleKeyDown}
				onPaste={(event) => {
					event.preventDefault();
					document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
				}}
			/>
		</div>
	);
}
