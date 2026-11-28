import { useEventCallback } from 'feature-react/state';
import React from 'react';
import { toasts } from '@/components';
import { cn } from '@/lib';
import {
	BlockGutter,
	BlockMenu,
	SlashMenu,
	type TBlockEdit,
	type TBlockHost,
	type TMoved,
	type TPagePickerProps
} from '../blocks';
import { BASIC_BLOCKS } from './blocks/basic';
import { KernelChromeCx } from './chrome/KernelChromeCx';
import { KernelSlashCx } from './chrome/KernelSlashCx';
import { KernelEditorCx } from './KernelEditorCx';
import { markdownHost } from './markdown/host';
import { BlockRegistry } from './spec/registry';
import './kernel.css';

/**
 * A page's text on Kioku's own editor kernel, in place of `MarkdownEditor` while `kioku.editor=kernel` is set (see
 * `flag.ts`). It takes the same props, reuses the block chrome's gutter, block menu and `/` menu, and stays mounted
 * when the page's text changes on disk: a new `initial` is applied as an outside change. See
 * `docs/architecture.md`, "Editor".
 */
export const KernelEditor: React.FC<TKernelEditorProps> = (props) => {
	const {
		initial,
		path,
		readOnly,
		onChange,
		lastEdit,
		moveTo,
		handleRef,
		PagePicker = NoPagePicker
	} = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const frameRef = React.useRef<HTMLDivElement>(null);
	const readOnlyRef = React.useRef(readOnly);
	readOnlyRef.current = readOnly;
	const handleChange = useEventCallback(onChange);
	const handleLastEdit = useEventCallback(lastEdit);
	const handleMoveTo = useEventCallback(moveTo);
	const [isReady, setIsReady] = React.useState(false);

	const [slash] = React.useState(() => new KernelSlashCx(REGISTRY));
	const editorRef = React.useRef<KernelEditorCx | null>(null);
	const [chrome] = React.useState(
		() =>
			new KernelChromeCx(
				slash,
				{
					source: (blocks) => blocks.markdown,
					lastEdit: async () => null,
					moveTo: (target, markdown) => handleMoveTo(target, markdown),
					PagePicker
				},
				REGISTRY,
				{
					bytesOf: (blocks) => editorRef.current?.bytesOf(blocks.map((b) => b.node)) ?? null,
					writeBlocks: (blocks) =>
						editorRef.current?.writeBlocks(blocks.map((b) => b.node)) ?? Promise.resolve(''),
					lastEdit: async (blocks) => {
						const lines = editorRef.current?.linesOf(blocks.map((b) => b.node));
						return lines != null ? handleLastEdit(lines.text, lines.from, lines.to) : null;
					}
				}
			)
	);

	React.useEffect(() => {
		const frame = frameRef.current;
		return frame != null ? chrome.mount(frame) : undefined;
	}, [chrome]);

	// The editor is made once per page; a new `initial` reaches it as an outside change, below
	React.useEffect(() => {
		const root = rootRef.current;
		if (root == null) {
			return;
		}
		const editor = new KernelEditorCx({
			registry: REGISTRY,
			host: markdownHost,
			path,
			label: 'Page text',
			plugins: [slash.kernelPlugin(), chrome.kernelPlugin()],
			isReadOnly: () => readOnlyRef.current,
			onChange: (text) => handleChange(text),
			onError: (error) =>
				toasts.add({
					title: "Couldn't save this page",
					description: error instanceof Error ? error.message : String(error),
					type: 'error'
				})
		});
		editorRef.current = editor;
		const mounted = editor.mount(root, initial);
		const handle: TKernelEditorHandle = {
			currentText: () => editor.currentText(),
			focus: (at) => editor.focus(at),
			settle: () => editor.settle()
		};
		let isCurrent = true;
		void mounted.ready.then(() => {
			if (!isCurrent) {
				return;
			}
			setIsReady(true);
			if (handleRef != null) {
				handleRef.current = handle;
			}
		});
		return () => {
			isCurrent = false;
			if (handleRef != null && handleRef.current === handle) {
				handleRef.current = null;
			}
			mounted.unmount();
			if (editorRef.current === editor) {
				editorRef.current = null;
			}
		};
		// One editor per page: the page view keys this component by path
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	React.useEffect(() => {
		editorRef.current?.receive(initial);
	}, [initial]);

	React.useEffect(() => {
		editorRef.current?.refresh();
	}, [readOnly]);

	return (
		<>
			<div ref={frameRef} className="relative">
				<div
					ref={rootRef}
					data-ready={isReady ? '' : undefined}
					className={cn(
						'milkdown kioku-kernel min-h-[50vh]',
						'duration-fast opacity-0 transition-opacity data-ready:opacity-100'
					)}
				/>
				<BlockGutter chrome={chrome} />
			</div>
			<BlockMenu chrome={chrome} />
			<SlashMenu slash={slash} />
		</>
	);
};

/** `MarkdownEditor`'s props, and the page search Move to opens */
export interface TKernelEditorProps {
	initial: string;
	path: string;
	readOnly: boolean;
	onChange: (markdown: string) => void;
	onOpenLink: (value: string) => void;
	watchLinkIcon: TBlockHost['watchLinkIcon'];
	mediaUrl: (path: string) => string;
	lastEdit: (body: string, from: number, to: number) => Promise<TBlockEdit | null>;
	moveTo: (path: string, markdown: string) => Promise<TMoved>;
	handleRef?: React.RefObject<TKernelEditorHandle | null>;
	PagePicker?: React.FC<TPagePickerProps>;
}

export interface TKernelEditorHandle {
	/** The text as last saved, `null` before the person changed anything */
	currentText: () => string | null;
	focus: (at: { text: string; offset: number } | 'end' | null) => void;
	/** Waits until the changes typed so far are saved, as a flush before the page closes needs */
	settle?: () => Promise<void>;
}

const REGISTRY = new BlockRegistry(BASIC_BLOCKS);

const NoPagePicker: React.FC<TPagePickerProps> = () => null;
