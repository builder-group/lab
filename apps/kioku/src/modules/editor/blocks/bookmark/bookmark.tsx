import React from 'react';
import {
	BookmarkIcon,
	copyText,
	ExternalLinkIcon,
	GlobeIcon,
	Link2Icon,
	PencilIcon,
	RefreshCwIcon
} from '@/components';
import {
	CAPTION_ACTION,
	defineBlock,
	safeHref,
	useBlockAction,
	type TBlockPartProps
} from '../../spec';
import { useLinkPreview } from '../media/link-preview';
import { MediaCaption } from '../media/MediaCaption';
import { MediaPlaceholder, type TMediaKind } from '../media/MediaPlaceholder';

/**
 * A web bookmark, Notion's card: the page's title, two lines of its description, its icon and address, and its
 * image on the right. It shows what its fence holds, fetched once as it was made, so it reads the same offline, and
 * a link whose page said nothing shows its host. A click opens the page in the browser.
 */
const BookmarkPart: React.FC<TBlockPartProps> = (props) => {
	const { host, readOnly, isNew, imageUrl, select } = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const [isEditing, setIsEditing] = React.useState(false);
	const [isCaptioning, setIsCaptioning] = React.useState(false);
	const preview = useLinkPreview(props, 'bookmark');
	const { settings, url } = preview;
	const text = (key: string): string => settings?.[key] ?? '';
	const caption = text('caption');

	useBlockAction(rootRef, (id) => {
		switch (id) {
			case 'open':
				if (url !== '') {
					host.openUrl(url);
				}
				return url !== '';
			case 'edit-link':
				setIsEditing(true);
				return true;
			case 'refresh':
				preview.refresh();
				return url !== '';
			case 'caption':
				setIsCaptioning(true);
				return url !== '';
			case 'copy-link':
				void copyText(url, 'link');
				return url !== '';
			default:
				return false;
		}
	});

	// Nothing until the fence's settings are read, so a block with a link never shows its empty state
	if (settings == null) {
		return <div ref={rootRef} className="kioku-media" />;
	}

	if (url === '' || isEditing) {
		return (
			<div ref={rootRef} className="kioku-media">
				<MediaPlaceholder
					kind={BOOKMARK_KIND}
					host={host}
					readOnly={readOnly}
					isNew={isNew || isEditing}
					initialLink={isEditing ? url : ''}
					onPick={(next) => {
						setIsEditing(false);
						if (next !== url) {
							preview.setLink(next);
						}
					}}
					onClose={isEditing ? () => setIsEditing(false) : undefined}
				/>
			</div>
		);
	}

	const title = text('title');
	const description = text('description');
	const image = text('image');
	const icon = text('icon');
	const siteHost = hostOf(url);
	return (
		<div ref={rootRef} className="kioku-media">
			<div className="kioku-media-box kioku-bookmark-box">
				<a
					href={safeHref(url) ?? undefined}
					className="kioku-bookmark"
					data-loading={preview.isLoading ? '' : undefined}
					draggable={false}
					onClick={(event) => {
						event.preventDefault();
						host.openUrl(url);
					}}
				>
					<span className="kioku-bookmark-text">
						<span className="kioku-bookmark-title">
							{title !== '' ? title : preview.isLoading ? 'Loading preview…' : siteHost}
						</span>
						{description !== '' ? (
							<span className="kioku-bookmark-description">{description}</span>
						) : null}
						<span className="kioku-bookmark-url">
							{icon !== '' ? (
								<img src={imageUrl(icon)} alt="" draggable={false} />
							) : (
								<GlobeIcon aria-hidden />
							)}
							<span>{url}</span>
						</span>
					</span>
					{image !== '' ? (
						<span className="kioku-bookmark-image">
							<img src={imageUrl(image)} alt="" draggable={false} />
						</span>
					) : null}
				</a>
				<MediaCaption
					value={caption}
					isEditing={isCaptioning}
					readOnly={readOnly}
					onDone={(next) => {
						setIsCaptioning(false);
						if (next !== caption) {
							preview.set({ caption: next });
						}
					}}
					onEscape={select}
				/>
			</div>
		</div>
	);
};

/** The host a card names for `url`, without `www.` */
function hostOf(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./, '');
	} catch {
		return url;
	}
}

const BOOKMARK_KIND: TMediaKind = {
	icon: BookmarkIcon,
	label: 'Add a web bookmark',
	width: 400,
	link: {
		placeholder: 'Paste in https://…',
		button: 'Create bookmark',
		hint: 'Creates a visual bookmark from any web link'
	}
};

/**
 * Bookmark: a ```` ```kioku-bookmark ```` fence with the link's `url:` and what its page said when the bookmark was
 * made, `title:`, `description:`, `image:` and `icon:`, the last two files beside the page, and a `caption:`
 */
export const bookmark = defineBlock({
	id: 'bookmark',
	label: 'Web bookmark',
	description: 'A web link shown as a card with what its page says about itself, fetched once.',
	examples: [
		'```kioku-bookmark@1\nurl: https://www.gov.uk/council-tax\ntitle: Council Tax - GOV.UK\ncaption: For the new flat\n```\n'
	],
	icon: BookmarkIcon,
	markdown: { fence: 'bookmark' },
	content: 'none',
	group: 'Media',
	slash: [{ id: 'bookmark', label: 'Web bookmark', keywords: ['link', 'preview', 'url', 'card'] }],
	actions: [
		{ id: 'open', label: 'Open in browser', icon: ExternalLinkIcon, hint: 'Space', primary: true },
		{ id: 'edit-link', label: 'Edit link', icon: PencilIcon },
		{ id: 'refresh', label: 'Refresh preview', icon: RefreshCwIcon },
		CAPTION_ACTION,
		{ id: 'copy-link', label: 'Copy link', icon: Link2Icon }
	],
	fromUrl: {
		label: () => 'Bookmark'
	},
	view: {
		className: 'kk-bookmark kk-media',
		preview: BookmarkPart,
		handle: { top: '.kioku-bookmark, .kioku-media-bar' }
	}
});
