import React from 'react';

/**
 * Notion's new card, at a board's column's foot and in a gallery's "New page": type a name and Enter adds it and
 * starts the next one, so keys typed on are never lost. Escape or leaving it adds what is typed and ends it; an empty
 * name adds nothing.
 */
export const NewCard: React.FC<{ onCreate: (title: string) => void; onDone: () => void }> = (
	props
) => {
	const { onCreate, onDone } = props;
	const [title, setTitle] = React.useState('');
	// Escape ends it once; the blur that follows as it goes away doesn't add the name again
	const isDoneRef = React.useRef(false);
	const add = (): void => {
		const name = title.trim();
		setTitle('');
		if (name !== '') {
			onCreate(name);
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
		<div className="bg-base-100 shadow-card rounded-(--radius-card) border-[0.5px] border-(--card-edge) px-2.5 py-2">
			<input
				autoFocus
				value={title}
				onChange={(e) => setTitle(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
						e.preventDefault();
						add();
					}
					if (e.key === 'Escape') {
						e.stopPropagation();
						finish();
					}
				}}
				onBlur={finish}
				placeholder="Type a name…"
				aria-label="New page name"
				className="text-base-content placeholder:text-faint w-full bg-transparent text-(length:--content-card-title) leading-(--content-card-title-line) font-medium outline-none"
			/>
		</div>
	);
};
