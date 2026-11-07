import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { cn } from '@/lib';
import { searchCatalog } from '@/modules/catalog/catalog-search';
import { Popover } from '@/modules/inspector/kit';
import { useProjectCx } from '@/modules/project';
import { IconPlus } from '@/modules/shell';
import type { PartsListCx } from './PartsListCx';
import { PartThumb } from './PartThumb';

/**
 * Fast add: type a name and press Enter for a plain line, or pick a match from the Catalog with the arrows. It keeps
 * focus, so several lines go in one after another.
 */
export const AddField: React.FC<TAddFieldProps> = (props) => {
	const { partsList, status, category, onAdded, onLeave, className, hasAutoFocus = false } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);

	const [text, setText] = React.useState('');
	const [active, setActive] = React.useState(-1);
	const ref = React.useRef<HTMLInputElement>(null);

	const matches = React.useMemo(() => (text.trim().length >= 2 ? searchCatalog(packs, text).slice(0, 6) : []), [packs, text]);

	React.useEffect(() => {
		if (hasAutoFocus) {
			ref.current?.focus();
		}
	}, [hasAutoFocus]);

	const addTyped = (): void => {
		const id = partsList.addTyped(text, status, category);
		if (id != null) {
			setText('');
			setActive(-1);
			onAdded(id);
		}
	};

	const addMatch = (pack: TCore.Pack, part: TCore.PartDefinition): void => {
		const id = partsList.addCatalogPart(pack, part);
		if (id != null) {
			setText('');
			setActive(-1);
			onAdded(id);
		}
		ref.current?.focus();
	};

	const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
		event.stopPropagation();
		switch (event.key) {
			case 'Enter': {
				event.preventDefault();
				const match = matches[active];
				if (match != null) {
					addMatch(match.pack, match.part);
				} else {
					addTyped();
				}
				break;
			}
			case 'ArrowDown':
				if (matches.length > 0) {
					event.preventDefault();
					setActive((active + 1) % matches.length);
				}
				break;
			case 'ArrowUp':
				event.preventDefault();
				if (matches.length > 0 && active >= 0) {
					setActive(active - 1);
				} else if (text === '') {
					onLeave();
				}
				break;
			case 'Escape':
				event.preventDefault();
				setText('');
				setActive(-1);
				onLeave();
				break;
			default:
		}
	};

	return (
		<div className={cn('flex items-center gap-3', className)}>
			<span className="text-ink-3 grid w-[28px] shrink-0 place-items-center">
				<IconPlus size={14} />
			</span>
			<input
				aria-label="Type a part name to add"
				className="text-body text-ink placeholder:text-ink-3 h-full min-w-0 flex-1 bg-transparent outline-none!"
				data-add-input
				data-testid="add-part"
				onChange={(event) => {
					setText(event.target.value);
					setActive(-1);
				}}
				onKeyDown={onKeyDown}
				placeholder="Type a part name to add"
				ref={ref}
				value={text}
			/>
			{matches.length > 0 ? (
				<Popover
					anchorRef={ref}
					label="Matches in the Catalog"
					onClose={() => {
						setActive(-1);
					}}
					testId="add-matches"
					width={320}
				>
					<div className="p-1">
						<div className="text-micro text-ink-2 px-2 py-1">Enter adds “{text.trim()}”. Arrows pick from the Catalog.</div>
						{matches.map((match, index) => (
							<button
								className={cn('text-ui text-ink flex h-[34px] w-full items-center gap-2 rounded-sm px-2 text-left', index === active && 'bg-hover')}
								key={`${match.pack.manifest.id}/${match.part.id}`}
								onClick={() => {
									addMatch(match.pack, match.part);
								}}
								onPointerMove={() => {
									setActive(index);
								}}
								type="button"
							>
								<PartThumb
									definition={match.part}
									origin={{ packId: match.pack.manifest.id, version: match.pack.manifest.version }}
								/>
								<span className="min-w-0 flex-1 truncate">{match.part.name}</span>
							</button>
						))}
					</div>
				</Popover>
			) : null}
		</div>
	);
};

interface TAddFieldProps {
	partsList: PartsListCx;
	status: TCore.PurchaseStatus;
	category: string | null;
	onAdded: (partId: string) => void;
	onLeave: () => void;
	className?: string;
	hasAutoFocus?: boolean;
}
