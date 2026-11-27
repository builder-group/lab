import { Crepe } from '@milkdown/crepe';
import { editorViewOptionsCtx, remarkStringifyOptionsCtx } from '@milkdown/kit/core';
import { useEventCallback } from 'feature-react/state';
import React from 'react';

/**
 * Notion-style block editor over Markdown. Recreate it with a new `key` to load other content.
 *
 * Note: the editor normalizes Markdown when it serializes (list markers, escapes, spacing), and plugins adjust the
 * document right after loading. Until the person types or clicks in the editor, updates only move the baseline, and
 * while the output equals that baseline `onChange` reports the original text. Opening a page never rewrites the file.
 */
export const MarkdownEditor: React.FC<TMarkdownEditorProps> = (props) => {
	const { initial, readOnly, onChange } = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const crepeRef = React.useRef<Crepe | null>(null);
	const handleChange = useEventCallback(onChange);

	React.useEffect(() => {
		const root = rootRef.current;
		if (root == null) {
			return;
		}
		let isDisposed = false;
		let baseline: string | null = null;
		let hasUserInput = false;
		const markInput = (): void => {
			hasUserInput = true;
		};
		const inputEvents = ['keydown', 'pointerdown', 'paste', 'drop'] as const;
		inputEvents.forEach((name) => root.addEventListener(name, markInput, true));
		const crepe = new Crepe({
			root,
			defaultValue: initial,
			features: {
				[Crepe.Feature.AI]: false,
				[Crepe.Feature.Latex]: false,
				[Crepe.Feature.TopBar]: false
			},
			featureConfigs: {
				[Crepe.Feature.Placeholder]: { text: 'Write, or press / for blocks', mode: 'block' }
			}
		});
		// Match the list style most Markdown, and most agents, write
		crepe.editor.config((ctx) => {
			ctx.update(remarkStringifyOptionsCtx, (prev) => ({ ...prev, bullet: '-' as const }));
			ctx.update(editorViewOptionsCtx, (prev) => ({
				...prev,
				attributes: { 'role': 'textbox', 'aria-multiline': 'true', 'aria-label': 'Page text' }
			}));
		});
		crepe.on((listener) => {
			listener.markdownUpdated((_ctx, markdown) => {
				if (baseline == null || !hasUserInput) {
					baseline = markdown;
					return;
				}
				handleChange(markdown === baseline ? initial : markdown);
			});
		});
		void crepe.create().then(() => {
			if (isDisposed) {
				void crepe.destroy();
				return;
			}
			baseline = crepe.getMarkdown();
			crepeRef.current = crepe;
			crepe.setReadonly(readOnly);
		});
		return () => {
			isDisposed = true;
			inputEvents.forEach((name) => root.removeEventListener(name, markInput, true));
			if (crepeRef.current === crepe) {
				crepeRef.current = null;
				void crepe.destroy();
			}
		};
		// The editor is created once per key, later prop changes go through the effects below
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	React.useEffect(() => {
		crepeRef.current?.setReadonly(readOnly);
	}, [readOnly]);

	return <div ref={rootRef} className="min-h-[50vh]" />;
};

interface TMarkdownEditorProps {
	initial: string;
	readOnly: boolean;
	onChange: (markdown: string) => void;
}
