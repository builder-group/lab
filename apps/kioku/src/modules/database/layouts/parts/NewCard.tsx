import React from 'react';
import type { TLineEdit, TLineEditorHandle } from '../../../editor';
import { LineField } from '../../../links';
import { isBlankTitle, joinPath, type TTypedTitle } from '../../../workspace';

/**
 * Notion's new card, at a board's column's foot: type a name, with the `@` and `[[` menu a page's title has, and Enter
 * adds it and starts the next one, so keys typed on are never lost. Escape or leaving it adds what is typed and ends
 * it; an empty name adds nothing.
 */
export const NewCard: React.FC<TNewCardProps> = (props) => {
	const { folder, onCreate, onDone } = props;
	const lineRef = React.useRef<TLineEditorHandle>(null);
	const typedRef = React.useRef<TLineEdit | null>(null);
	// Escape ends it once; the blur that follows as it goes away doesn't add the name again
	const isDoneRef = React.useRef(false);
	const add = (): void => {
		const typed = typedRef.current;
		typedRef.current = null;
		lineRef.current?.clear();
		if (typed != null && !isBlankTitle(typed)) {
			onCreate({ text: typed.text?.trim() ?? null, content: typed.content });
		}
	};
	const finish = (): void => {
		if (isDoneRef.current) {
			return;
		}
		isDoneRef.current = true;
		add();
		onDone();
	};
	return (
		<div
			onKeyDown={(e) => {
				if (e.key === 'Escape' && e.currentTarget.contains(e.target as Node)) {
					e.stopPropagation();
				}
			}}
			className="shadow-card text-base-content cursor-text rounded-(--radius-card) border-[0.5px] border-(--card-edge) bg-(--card-fill,var(--base-100)) px-2.5 py-2 text-(length:--content-card-title) leading-(--content-card-title-line) font-medium"
		>
			<LineField
				line={EMPTY}
				path={joinPath(folder, 'untitled.md')}
				placeholder="Type a name…"
				label="New page name"
				autoFocus="end"
				handleRef={lineRef}
				onChange={(edit) => {
					typedRef.current = edit;
				}}
				onLeave={finish}
				onEnter={add}
				onEscape={finish}
			/>
		</div>
	);
};

const EMPTY = { text: '' };

interface TNewCardProps {
	/** The database's folder, where the card's page will be */
	folder: string;
	onCreate: (title: TTypedTitle) => void;
	onDone: () => void;
}
