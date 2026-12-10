import React from 'react';
import { BookmarkIcon, copyText, GlobeIcon } from '@/components';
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
 * image on the right. It shows what the file holds, fetched once as it was made, so it reads the same offline,
 * and a link whose page said nothing shows its host. A click opens the page in the browser.
 */
const BookmarkPart: React.FC<TBlockPartProps> = (props) => {
	const { attrs, setAttrs, host, readOnly, isNew, imageUrl, select } = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const [isEditing, setIsEditing] = React.useState(false);
	const [isCaptioning, setIsCaptioning] = React.useState(false);
	const preview = useLinkPreview(props, 'card');
	const { url } = preview;
	const text = (key: string): string => String(attrs[key] ?? '');
	const caption = text('caption');

	useBlockAction(rootRef, (id) => {
		switch (id) {
			case 'open':
				if (url !== '') {
					host.links.openUrl(url);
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

	const title = text('name');
	const description = text('title');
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
						host.links.openUrl(url);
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
							setAttrs({ caption: next });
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
 * Bookmark: a link alone in its paragraph with `{show=card}`. The link's text and title are what its page said of
 * itself when the bookmark was made, its title and description, and `image` and `icon` files beside the page.
 */
export const bookmark = defineBlock({
	id: 'bookmark',
	label: 'Web bookmark',
	description: 'A web link shown as a card with what its page says about itself, fetched once.',
	examples: [
		'[Council Tax](https://www.gov.uk/council-tax "Bands and how to pay") {show=card image="lisbon/gov.uk council-tax.png" caption="For the new flat"}\n'
	],
	icon: 'bookmark',
	markdown: { native: 'link', show: 'card' },
	content: 'none',
	attrs: {
		src: { type: 'string' },
		name: { type: 'string' },
		title: { type: 'string' },
		image: { type: 'string' },
		icon: { type: 'string' },
		caption: { type: 'string' }
	},
	group: 'Media',
	slash: [{ id: 'bookmark', label: 'Web bookmark', keywords: ['link', 'preview', 'url', 'card'] }],
	actions: [
		{ id: 'open', label: 'Open in browser', icon: 'external-link', hint: 'Space', primary: true },
		{ id: 'edit-link', label: 'Edit link', icon: 'pencil' },
		{ id: 'refresh', label: 'Refresh preview', icon: 'refresh-cw' },
		CAPTION_ACTION,
		{ id: 'copy-link', label: 'Copy link', icon: 'link-2' }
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
