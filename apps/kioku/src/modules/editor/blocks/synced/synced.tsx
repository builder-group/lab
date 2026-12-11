import React from 'react';
import {
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
	EllipsisIcon,
	tellError,
	Toolbar,
	ToolbarButton
} from '@/components';
import { counted } from '@/lib';
import {
	APP_BLOCK_GROUP,
	BlockIcon,
	defineBlock,
	useBlockAction,
	type TBlockAction,
	type TBlockPartProps,
	type TReferencesCapability
} from '../../spec';

/*
 * Notion's synced block, as Kioku keeps it (see docs/decisions/synced-blocks-are-embeds.md): the original is a
 * `:::synced ^id` container in its page, and each copy is an embed of its anchor, `![[page#^id]]`, which shows the
 * original as it is now. Rust writes every change of what refers to a block, through the host's references.
 */

/** Copies the block as a copy that pastes into any page and stays synced, as Notion's Copy and sync */
const COPY_AND_SYNC = {
	id: 'copy-and-sync',
	label: 'Copy and sync',
	icon: 'copy'
} as const satisfies TBlockAction;

/** Notion's Unsync all, on the original: it and every copy become their own blocks */
const UNSYNC_ALL = {
	id: 'unsync',
	label: 'Unsync all',
	icon: 'refresh-cw-off'
} as const satisfies TBlockAction;

/** Notion's Unsync, on a copy: the original's blocks take its place */
const UNSYNC = { ...UNSYNC_ALL, label: 'Unsync' } as const satisfies TBlockAction;

/** Delete, which the block menu and keys send to a block with the `synced` trait, so it asks first */
const DELETE_ACTION = 'delete';

/**
 * The original's frame: Notion's bar over it, "Editing original" listing the pages showing it, then Copy and sync and
 * the block menu's ⋯, and the questions its actions ask. A synced block made here gets its anchor once it is written,
 * as every synced block has one.
 */
const SyncedHeader: React.FC<TBlockPartProps> = (props) => {
	const { host, anchor, isNew, readOnly, place, remove, openMenu } = props;
	const references = host.references;
	const ref = React.useRef<HTMLDivElement>(null);
	const [isAsking, setIsAsking] = React.useState(false);
	// How many pages show it, which Delete's question still says while it closes
	const [shownIn, setShownIn] = React.useState(0);

	const anchored = React.useCallback(async (): Promise<string | null> => {
		if (anchor != null) {
			return anchor;
		}
		return references != null ? references.anchor(place) : null;
	}, [anchor, place, references]);

	// Once, as the block is made here: a synced block is written only with its anchor
	const isAnchoringRef = React.useRef(isNew && anchor == null && !readOnly);
	React.useEffect(() => {
		if (!isAnchoringRef.current) {
			return;
		}
		isAnchoringRef.current = false;
		anchored().catch((error: unknown) => tellError("Couldn't make the synced block", error));
	}, [anchored]);

	const copy = (): void => {
		anchored()
			.then((written) => {
				if (written != null) {
					references?.copyLink({ anchor: written, isEmbed: true });
				}
			})
			.catch((error: unknown) => tellError("Couldn't copy the synced block", error));
	};

	useBlockAction(ref, (id) => {
		if (references == null || readOnly) {
			return false;
		}
		if (id === COPY_AND_SYNC.id) {
			copy();
			return true;
		}
		if (id === UNSYNC_ALL.id) {
			void unsync(references, place, anchor);
			return true;
		}
		if (id === DELETE_ACTION) {
			const asked = anchor != null ? references.shownIn(anchor) : Promise.resolve([]);
			asked
				.then((pages) => {
					if (pages.length === 0) {
						remove();
						return;
					}
					setShownIn(pages.length);
					setIsAsking(true);
				})
				.catch((error: unknown) => tellError("Couldn't delete the block", error));
			return true;
		}
		return false;
	});

	const deleteOriginal = async (): Promise<void> => {
		setIsAsking(false);
		if (anchor != null && references != null) {
			await references.deleteOriginal(place, anchor);
		}
	};

	return (
		<div ref={ref} className="kioku-synced-label">
			<Toolbar variant="block" aria-label="Synced block" className="empty:hidden">
				{anchor != null && references != null ? <references.ShownIn anchor={anchor} /> : null}
				{references != null && !readOnly ? <SyncedTools onCopy={copy} onMore={openMenu} /> : null}
			</Toolbar>
			<Dialog open={isAsking} onOpenChange={setIsAsking}>
				<DialogContent className="max-w-(--w-card) gap-1 p-3">
					<DialogTitle className="text-center text-sm">Delete original?</DialogTitle>
					<DialogDescription className="text-subtle mb-2 text-center text-sm">
						These blocks are synced in {counted(shownIn, 'other page', 'other pages')}. If you
						delete the original, the blocks will no longer be synced.
					</DialogDescription>
					<Button
						variant="soft"
						intent="error"
						autoFocus
						onClick={() =>
							void deleteOriginal().catch((error: unknown) =>
								tellError("Couldn't delete the block", error)
							)
						}
					>
						Delete and unsync copies
					</Button>
					<Button variant="ghost" onClick={() => setIsAsking(false)}>
						Cancel
					</Button>
				</DialogContent>
			</Dialog>
		</div>
	);
};

/** What the bar over a synced block or a copy ends in, as Notion's does: Copy and sync, then ⋯ for the block menu */
const SyncedTools: React.FC<{ onCopy: () => void; onMore: (anchor: HTMLElement) => void }> = (
	props
) => {
	const { onCopy, onMore } = props;
	return (
		<>
			<ToolbarButton label={COPY_AND_SYNC.label} onClick={onCopy}>
				<BlockIcon name={COPY_AND_SYNC.icon} />
			</ToolbarButton>
			<ToolbarButton label="More actions" onClick={(event) => onMore(event.currentTarget)}>
				<EllipsisIcon />
			</ToolbarButton>
		</>
	);
};

async function unsync(
	references: TReferencesCapability,
	place: TBlockPartProps['place'],
	anchor: string | null
): Promise<void> {
	try {
		await references.unsync(place, anchor);
	} catch (error) {
		tellError("Couldn't unsync the block", error);
	}
}

/**
 * Synced block: blocks other pages show as they are now, as Notion's. Its blocks edit here, in its own page, and each
 * copy is an embed of its anchor.
 */
export const synced = defineBlock({
	id: 'synced',
	label: 'Synced block',
	description:
		"Blocks other pages show as they are now, as Notion's synced block: the original, edited here, which each page shows through an embed of its anchor, `![[page#^id]]`.",
	examples: [':::synced ^read-my-commitment\n\n> [!tip] Read my commitment\n\n:::\n'],
	icon: 'refresh-cw',
	markdown: { directive: 'synced' },
	content: { line: 'richText', holds: 'blocks' },
	group: APP_BLOCK_GROUP,
	slash: [
		{
			id: 'synced',
			label: 'Synced block',
			about: 'The same content in several places.',
			keywords: ['sync', 'copy and sync', 'reuse']
		}
	],
	actions: [UNSYNC_ALL, COPY_AND_SYNC],
	traits: { synced: true },
	view: {
		className: 'kioku-synced',
		header: SyncedHeader,
		// As Notion's, its first line has its handle rather than the first block's
		handle: 'first-block',
		marksCaret: true
	}
});

/**
 * A copy: what its original shows, through the host's references, with its actions, Copy and sync and Unsync. Without
 * references, as in a page's part in review, it shows its line.
 */
const EmbeddedPart: React.FC<TBlockPartProps> = (props) => {
	const { host, attrs, isSelected, readOnly, setAttrs, place, openMenu } = props;
	const references = host.references;
	const ref = React.useRef<HTMLDivElement>(null);
	const target = String(attrs['target'] ?? '');
	const block = String(attrs['block'] ?? '') || null;
	const copy = (): void => references?.copyLink({ anchor: block, isEmbed: true, target });

	useBlockAction(ref, (id) => {
		if (references == null) {
			return false;
		}
		if (id === COPY_AND_SYNC.id) {
			copy();
			return true;
		}
		if (id === UNSYNC.id && !readOnly) {
			void unsync(references, place, null);
			return true;
		}
		return false;
	});

	const Embed = references?.Embed;
	return (
		<div ref={ref}>
			{Embed != null ? (
				<Embed
					target={target}
					block={block}
					isSelected={isSelected}
					readOnly={readOnly}
					tools={readOnly ? null : <SyncedTools onCopy={copy} onMore={openMenu} />}
					onPoint={(next) => setAttrs({ target: next })}
				/>
			) : (
				<p className="kioku-embedded-line">{`![[${target}${block != null ? `#^${block}` : ''}]]`}</p>
			)}
		</div>
	);
};

/**
 * An embed: another page, or a block of one by its anchor, shown here as it is now. A synced block's copies are
 * embeds, so it shows as one, Notion's synced block in another page.
 */
export const embedded = defineBlock({
	id: 'embedded',
	label: 'Synced block',
	description:
		"A page, or a block of a page by its anchor, shown here as it is now, as a synced block's copy: `![[page]]` or `![[page#^id]]` on a line of its own, holding none of what it shows.",
	examples: ['![[van/wiring#^fuses]]\n', '![[van/wiring]]\n'],
	icon: 'refresh-cw',
	markdown: { native: 'embed' },
	content: 'none',
	attrs: { target: { type: 'string' }, block: { type: 'string' } },
	group: APP_BLOCK_GROUP,
	actions: [UNSYNC, COPY_AND_SYNC],
	view: { className: 'kioku-embedded', preview: EmbeddedPart, handle: { top: ':scope' } }
});
