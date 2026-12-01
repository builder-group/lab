import React from 'react';
import {
	BookmarkIcon,
	CaptionsIcon,
	copyText,
	ExternalLinkIcon,
	GlobeIcon,
	Link2Icon,
	PencilIcon,
	RefreshCwIcon
} from '@/components';
import { defineBlock, useBlockAction, type TBlockPartProps } from '../../spec';
import { useLinkPreview } from '../media/link-preview';
import { MediaCaption } from '../media/MediaCaption';
import { MediaPlaceholder, type TMediaKind } from '../media/MediaPlaceholder';
import { writeSettings } from '../media/settings';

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
	const preview = useLinkPreview(props, 'bookmark', ORDER);
	const { settings, url } = preview;
	const text = (key: string): string => {
		const value = settings[key];
		return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
	};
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
					href={url}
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

// The order Kioku writes a bookmark's keys in
const ORDER = ['url', 'title', 'description', 'image', 'icon', 'caption'];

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
	icon: BookmarkIcon,
	markdown: { fence: 'bookmark' },
	content: 'none',
	group: 'Media',
	slash: [{ id: 'bookmark', label: 'Web bookmark', keywords: ['link', 'preview', 'url', 'card'] }],
	actions: [
		{ id: 'open', label: 'Open in browser', icon: ExternalLinkIcon, hint: 'Space', primary: true },
		{ id: 'edit-link', label: 'Edit link', icon: PencilIcon },
		{ id: 'refresh', label: 'Refresh preview', icon: RefreshCwIcon },
		{ id: 'caption', label: 'Caption', icon: CaptionsIcon, hint: '⌘⌥M', keys: 'Mod-Alt-m' },
		{ id: 'copy-link', label: 'Copy link', icon: Link2Icon }
	],
	fromUrl: {
		label: () => 'Bookmark',
		source: (url) => writeSettings('', { url }, ORDER)
	},
	view: {
		className: 'kk-bookmark kk-media',
		preview: BookmarkPart,
		handle: { top: '.kioku-bookmark, .kioku-media-bar' }
	}
});
