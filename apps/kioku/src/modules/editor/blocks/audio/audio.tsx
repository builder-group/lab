import React from 'react';
import {
	AudioLinesIcon,
	CaptionsIcon,
	copyText,
	ExternalLinkIcon,
	FolderOpenIcon,
	Link2Icon,
	ReplaceIcon
} from '@/components';
import { fileName, keysLabel } from '@/lib';
import { CAPTION_ACTION, defineBlock, useBlockAction, type TBlockPartProps } from '../../spec';
import { BlockToolbar, ToolbarButton } from '../media/BlockToolbar';
import { isWebLink } from '../media/file-kinds';
import { FileFacts, useFileInfo } from '../media/FileFacts';
import { MediaCaption } from '../media/MediaCaption';
import { MediaPlaceholder, type TMediaKind } from '../media/MediaPlaceholder';

/**
 * A recording or a song, as Notion's audio block: the window's own player, which seeks through `kioku-file:`'s byte
 * ranges, in a quiet card under the file's name and size. On hover, the toolbar has Caption and Reveal in Finder.
 */
const AudioPart: React.FC<TBlockPartProps> = (props) => {
	const { attrs, setAttrs, host, readOnly, isNew, imageUrl, openMenu, select } = props;
	const rootRef = React.useRef<HTMLElement>(null);
	const [isReplacing, setIsReplacing] = React.useState(false);
	const [isCaptioning, setIsCaptioning] = React.useState(false);
	const src = String(attrs['src'] ?? '');
	const alt = String(attrs['alt'] ?? '');
	const title = String(attrs['title'] ?? '');
	const url = src !== '' ? imageUrl(src) : '';
	const isRemote = isWebLink(src);
	const name = alt !== '' ? alt : fileName(src);
	const info = useFileInfo(host, src);

	const reveal = (): boolean => {
		if (isRemote) {
			host.openUrl(src);
			return true;
		}
		host.revealFile?.(src);
		return host.revealFile != null;
	};

	useBlockAction(rootRef, (id) => {
		switch (id) {
			case 'reveal':
				return reveal();
			case 'caption':
				setIsCaptioning(true);
				return src !== '';
			case 'replace':
				setIsReplacing(true);
				return true;
			case 'copy-path':
				void copyText(src, 'path');
				return true;
			default:
				return false;
		}
	});

	if (url === '' || isReplacing) {
		return (
			<figure ref={rootRef} className="kioku-media">
				<MediaPlaceholder
					kind={AUDIO_KIND}
					host={host}
					readOnly={readOnly}
					isNew={isNew || isReplacing}
					onPick={(next) => {
						setIsReplacing(false);
						setAttrs({ src: next, alt: alt !== '' ? alt : fileName(next) });
					}}
					onClose={isReplacing ? () => setIsReplacing(false) : undefined}
				/>
			</figure>
		);
	}

	return (
		<figure ref={rootRef} className="kioku-media">
			<div className="kioku-media-box kioku-audio-box">
				<div className="kioku-media-frame kioku-audio-frame">
					<div className="kioku-audio-head">
						<AudioLinesIcon aria-hidden className="kioku-file-icon" />
						<span className="kioku-file-name">{name}</span>
						<FileFacts info={info} />
					</div>
					<audio src={url} controls preload="metadata" aria-label={name} />
					<BlockToolbar onMore={readOnly ? undefined : openMenu}>
						{!readOnly ? (
							<ToolbarButton
								label="Caption"
								shortcut={keysLabel(CAPTION_ACTION.keys)}
								onClick={() => setIsCaptioning(true)}
							>
								<CaptionsIcon />
							</ToolbarButton>
						) : null}
						{isRemote ? (
							<ToolbarButton label="View original" onClick={reveal}>
								<ExternalLinkIcon />
							</ToolbarButton>
						) : host.revealFile != null ? (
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
		</figure>
	);
};

/** Audio files a `![…](…)` names, which show as a player */
const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac'];

const AUDIO_KIND: TMediaKind = {
	icon: AudioLinesIcon,
	label: 'Embed or upload audio',
	width: 300,
	upload: { button: 'Choose an audio file', accept: 'audio/*' },
	link: {
		placeholder: 'Paste in https://…',
		button: 'Embed audio',
		hint: 'Works with audio files on the web, or a path in the workspace'
	}
};

/** Audio: an image's form naming an audio file, `![memo.m4a](Page/memo.m4a "caption")`, shown as a player */
export const audio = defineBlock({
	id: 'audio',
	label: 'Audio',
	description: 'An audio file in a player, written as an image whose file is audio.',
	examples: ['![Birdsong](Trip/birdsong.mp3)\n'],
	icon: AudioLinesIcon,
	markdown: { native: 'image', extensions: AUDIO_EXTENSIONS },
	content: 'none',
	attrs: {
		src: { type: 'string', default: '' },
		alt: { type: 'string', default: '' },
		title: { type: 'string', default: '' }
	},
	group: 'Media',
	slash: [
		{ id: 'audio', label: 'Audio', keywords: ['sound', 'music', 'recording', 'mp3', 'voice'] }
	],
	actions: [
		{ id: 'reveal', label: 'Reveal in Finder', icon: FolderOpenIcon },
		CAPTION_ACTION,
		{ id: 'replace', label: 'Replace', icon: ReplaceIcon },
		{ id: 'copy-path', label: 'Copy path', icon: Link2Icon }
	],
	files: {
		accept: ['audio/*', ...AUDIO_EXTENSIONS.map((ext) => `.${ext}`)].join(','),
		attrsFor: (src) => ({ src, alt: fileName(src) })
	},
	view: {
		className: 'kk-audio kk-media',
		preview: AudioPart,
		handle: { top: '.kioku-media-box, .kioku-media-bar' }
	}
});
