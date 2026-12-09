import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, CopyIcon, copyText, GlobeIcon, IconButton, PopupSurface } from '@/components';
import type { LinkCardCx, TLinkCard } from './LinkCardCx';

/**
 * Notion's card under a web link: its address, which opens it, Copy and Edit. It sits under the link, inside the
 * content area sideways, and above it only without room below.
 */
export const LinkCard: React.FC<TLinkCardProps> = (props) => {
	const { card, onOpenUrl } = props;
	const state = useFeatureState(card.$card);
	if (state == null) {
		return null;
	}
	return (
		<CardPopup key={`${state.from}:${state.url}`} card={card} state={state} onOpenUrl={onOpenUrl} />
	);
};

interface TLinkCardProps {
	card: LinkCardCx;
	onOpenUrl: (url: string) => void;
}

const CardPopup: React.FC<{
	card: LinkCardCx;
	state: TLinkCard;
	onOpenUrl: (url: string) => void;
}> = (props) => {
	const { card, state, onOpenUrl } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const [place, setPlace] = React.useState<{ top: number; left: number } | null>(null);

	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element == null) {
			return;
		}
		const { line, bounds } = state;
		const below = line.bottom + GAP;
		const isBelow = below + element.offsetHeight <= window.innerHeight;
		setPlace({
			top: isBelow ? below : line.top - GAP - element.offsetHeight,
			left: Math.max(bounds.left, Math.min(line.left, bounds.right - element.offsetWidth))
		});
	}, [state]);

	return (
		<PopupSurface
			ref={ref}
			placement="fixed"
			layer="overlay"
			role="dialog"
			aria-label="Link"
			data-block-chrome=""
			style={place ?? { top: state.line.bottom, left: state.line.left, visibility: 'hidden' }}
			onPointerEnter={() => card.hold()}
			onPointerLeave={() => card.release()}
			// The editor keeps its focus and selection
			onMouseDown={(event) => event.preventDefault()}
			// size: a link's card is a bar of its address and small buttons, 32 as Notion's, not a row of a menu
			className="flex h-(--h-row-lg) max-w-(--w-popover) items-center gap-0.5 px-1"
		>
			<Button
				variant="ghost"
				title={state.url}
				onClick={() => onOpenUrl(state.url)}
				className="text-muted min-w-0"
			>
				<GlobeIcon className="text-faint" />
				<span className="truncate">{state.url.replace(/^mailto:/i, '')}</span>
			</Button>
			<IconButton
				label="Copy link"
				onClick={() => void copyText(state.url, 'link')}
				className="text-faint shrink-0"
			>
				<CopyIcon />
			</IconButton>
			{state.isEditable ? (
				<Button variant="ghost" onClick={() => card.edit()} className="shrink-0">
					Edit
				</Button>
			) : null}
		</PopupSurface>
	);
};

const GAP = 4;
