import React from 'react';
import { isComposingKey } from '@/lib';

/**
 * Notion's caption under a media block, edited in place: muted 14px text, "Write a caption…" while empty. It shows
 * while it has text, or once `isEditing` asks for it, with the caret at its end. Leaving it hands a new text
 * to `onChange`, and an empty caption goes away. Enter leaves it, and Escape leaves it with the block selected.
 */
export const MediaCaption: React.FC<TMediaCaptionProps> = (props) => {
	const { value, isEditing, readOnly, onChange, onDone, onEscape } = props;
	const ref = React.useRef<HTMLElement>(null);
	const isFocusedRef = React.useRef(false);

	// The text as written, unless it is being edited
	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element != null && !isFocusedRef.current && element.textContent !== value) {
			element.textContent = value;
		}
	});

	React.useEffect(() => {
		const element = ref.current;
		if (!isEditing || element == null) {
			return;
		}
		element.focus({ preventScroll: true });
		const range = document.createRange();
		range.selectNodeContents(element);
		range.collapse(false);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
	}, [isEditing]);

	if (value === '' && !isEditing) {
		return null;
	}
	return (
		<figcaption
			ref={ref}
			className="kioku-media-caption"
			contentEditable={readOnly ? false : 'plaintext-only'}
			suppressContentEditableWarning
			role="textbox"
			aria-label="Caption"
			data-placeholder="Write a caption…"
			spellCheck
			onFocus={() => {
				isFocusedRef.current = true;
			}}
			onBlur={(event) => {
				isFocusedRef.current = false;
				onDone();
				const text = (event.currentTarget.textContent ?? '').replace(/\s+/g, ' ').trim();
				if (text !== value) {
					onChange(text);
				}
			}}
			onKeyDown={(event) => {
				if (isComposingKey(event)) {
					return;
				}
				// WebKit's own select all would take the whole page, the editor being the outer editable
				if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
					event.preventDefault();
					window.getSelection()?.selectAllChildren(event.currentTarget);
				} else if (event.key === 'Enter') {
					event.preventDefault();
					event.currentTarget.blur();
				} else if (event.key === 'Escape') {
					event.preventDefault();
					event.currentTarget.blur();
					onEscape();
				}
			}}
		/>
	);
};

interface TMediaCaptionProps {
	value: string;
	/** Shows the caption, also while empty, and puts the caret in it */
	isEditing: boolean;
	readOnly: boolean;
	/** The caption's new text once the caret leaves it, without line breaks */
	onChange: (text: string) => void;
	/** The caret left it */
	onDone: () => void;
	onEscape: () => void;
}
