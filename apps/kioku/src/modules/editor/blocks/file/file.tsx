import React from 'react';
import {
	Button,
	copyText,
	ExternalLinkIcon,
	FileUpIcon,
	FolderOpenIcon,
	ToolbarButton
} from '@/components';
import { fileName } from '@/lib';
import { CAPTION_ACTION, defineBlock, useBlockAction, type TBlockPartProps } from '../../spec';
import { BlockToolbar } from '../media/BlockToolbar';
import { fileKind, isWebLink } from '../media/file-kinds';
import { FileFacts, FileKindIcon, useFileInfo } from '../media/FileFacts';
import { MediaCaption } from '../media/MediaCaption';
import { MediaPlaceholder, type TMediaKind } from '../media/MediaPlaceholder';

/**
 * A file beside the page, as Notion's file block: one row with an icon by the file's kind, its name and its size,
 * tinted on hover, which a click opens in its default app. On hover, Reveal in Finder and ⋯ show on the row's right,
 * as a row's actions do, and a file too large for GitHub says it stays on this Mac. Empty, Notion's "Upload or embed a file" bar.
 */
const FilePart: React.FC<TBlockPartProps> = (props) => {
	const { attrs, setAttrs, host, readOnly, isNew, openMenu, select } = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const [isReplacing, setIsReplacing] = React.useState(false);
	const [isCaptioning, setIsCaptioning] = React.useState(false);
	const src = String(attrs['src'] ?? '');
	const name = String(attrs['name'] ?? '');
	const title = String(attrs['title'] ?? '');
	const isRemote = isWebLink(src);
	const info = useFileInfo(host, src);

	const open = (): boolean => {
		if (isRemote) {
			host.links.openUrl(src);
			return true;
		}
		host.files?.open?.(src);
		return host.files?.open != null;
	};

	const reveal = (): boolean => {
		if (isRemote) {
			host.links.openUrl(src);
			return true;
		}
		host.files?.reveal?.(src);
		return host.files?.reveal != null;
	};

	useBlockAction(rootRef, (id) => {
		switch (id) {
			case 'open':
				return open();
			case 'replace':
				setIsReplacing(true);
				return true;
			case 'reveal':
				return reveal();
			case 'caption':
				setIsCaptioning(true);
				return src !== '';
			case 'copy-path':
				void copyText(src, 'path');
				return true;
			default:
				return false;
		}
	});

	if (src === '' || isReplacing) {
		return (
			<div ref={rootRef} className="kioku-media">
				<MediaPlaceholder
					kind={FILE_KIND}
					host={host}
					readOnly={readOnly}
					isNew={isNew || isReplacing}
					onPick={(next) => {
						setIsReplacing(false);
						setAttrs({ src: next, name: fileName(next) });
					}}
					onClose={isReplacing ? () => setIsReplacing(false) : undefined}
				/>
			</div>
		);
	}
	const label = name !== '' ? name : fileName(src);
	const kind = fileKind(src);
	return (
		<div ref={rootRef} className="kioku-media">
			<div className="kioku-media-box kioku-file-box">
				<div className="kioku-media-frame kioku-file-frame">
					<Button
						variant="bare"
						size="auto"
						// file.css draws the row
						className="kioku-file-row justify-start border-0 whitespace-normal"
						aria-label={label}
						data-kind={kind}
						onClick={open}
					>
						<FileKindIcon kind={kind} className="kioku-file-icon" />
						<span className="kioku-file-name">{label}</span>
						<FileFacts info={info} />
					</Button>
					<BlockToolbar variant="bare" onMore={readOnly ? undefined : openMenu}>
						{isRemote ? (
							<ToolbarButton label="View original" onClick={reveal}>
								<ExternalLinkIcon />
							</ToolbarButton>
						) : host.files?.reveal != null ? (
							<ToolbarButton label="Reveal in Finder" onClick={reveal}>
								<FolderOpenIcon />
							</ToolbarButton>
						) : null}
					</BlockToolbar>
				</div>
				<MediaCaption
					value={title}
					isEditing={isCaptioning}
					readOnly={readOnly}
					onDone={(text) => {
						setIsCaptioning(false);
						if (text !== title) {
							setAttrs({ title: text });
						}
					}}
					onEscape={select}
				/>
			</div>
		</div>
	);
};

const FILE_KIND: TMediaKind = {
	icon: FileUpIcon,
	label: 'Upload or embed a file',
	width: 300,
	upload: { button: 'Choose a file', accept: '' },
	link: {
		placeholder: 'Paste a path in the workspace…',
		button: 'Embed file',
		hint: 'Works with a file in the workspace'
	}
};

/**
 * File: a paragraph holding only a link to a file beside the page, `[report.zip](Page/report.zip "caption")`, as
 * Notion's export writes attachments. The link's title is the caption.
 */
export const file = defineBlock({
	id: 'file',
	label: 'File',
	description: 'A file beside the page, shown as a row with its name, kind and size.',
	examples: ['[report.pdf](Work/report.pdf)\n'],
	icon: 'file',
	markdown: { native: 'file' },
	content: 'none',
	attrs: {
		src: { type: 'string', default: '' },
		name: { type: 'string', default: '' },
		title: { type: 'string', default: '' }
	},
	group: 'Media',
	slash: [{ id: 'file', label: 'File', keywords: ['attachment', 'upload', 'zip', 'document'] }],
	actions: [
		{ id: 'open', label: 'Open', icon: 'external-link', hint: 'Space', primary: true },
		{ id: 'reveal', label: 'Reveal in Finder', icon: 'folder-open' },
		CAPTION_ACTION,
		{ id: 'replace', label: 'Replace', icon: 'replace' },
		{ id: 'copy-path', label: 'Copy path', icon: 'link-2' }
	],
	files: { accept: '*', nameAs: 'name' },
	view: { className: 'kk-file kk-media', preview: FilePart, handle: { center: '.kioku-file-row' } }
});
