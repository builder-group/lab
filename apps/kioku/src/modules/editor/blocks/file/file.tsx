import React from 'react';
import {
	copyText,
	DownloadIcon,
	FileIcon,
	FileTextIcon,
	FileUpIcon,
	Link2Icon,
	ReplaceIcon
} from '@/components';
import { defineBlock, useBlockAction, type TBlockPartProps } from '../../spec';
import { MediaPlaceholder, type TMediaKind } from '../media/MediaPlaceholder';

/**
 * A file beside the page, as Notion's file block: one row with the file's icon and name, tinted on hover, which a
 * click shows in Finder; empty, Notion's "Upload or embed a file" bar
 */
const FilePart: React.FC<TBlockPartProps> = (props) => {
	const { attrs, setAttrs, host, readOnly, isNew } = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const [isReplacing, setIsReplacing] = React.useState(false);
	const src = String(attrs['src'] ?? '');
	const name = String(attrs['name'] ?? '');
	const isRemote = /^[a-z][a-z\d+.-]*:/i.test(src);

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
			case 'replace':
				setIsReplacing(true);
				return true;
			case 'reveal':
				return reveal();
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
	const isPdf = /\.pdf$/i.test(src.split(/[?#]/)[0] ?? '');
	const Icon = isPdf ? FileTextIcon : FileIcon;
	return (
		<div ref={rootRef} className="kioku-media">
			<button
				type="button"
				className="kioku-file-row"
				title={src}
				data-type={isPdf ? 'pdf' : undefined}
				onClick={reveal}
			>
				<Icon aria-hidden className="kioku-file-icon" />
				<span className="truncate">{label}</span>
			</button>
		</div>
	);
};

/** The name a path shows, its last segment without URL escapes */
function fileName(src: string): string {
	const last = src.split(/[?#]/)[0]?.split('/').pop() ?? src;
	try {
		return decodeURIComponent(last);
	} catch {
		return last;
	}
}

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
 * File: a paragraph holding only a link to a file beside the page, `[report.pdf](Page/report.pdf)`, as Notion's export
 * writes attachments
 */
export const file = defineBlock({
	id: 'file',
	label: 'File',
	icon: FileIcon,
	markdown: { native: 'file' },
	content: 'none',
	attrs: {
		src: { type: 'string', default: '' },
		name: { type: 'string', default: '' }
	},
	group: 'Media',
	slash: [{ id: 'file', label: 'File', keywords: ['attachment', 'upload', 'pdf'] }],
	actions: [
		{ id: 'replace', label: 'Replace', icon: ReplaceIcon },
		{ id: 'reveal', label: 'Reveal in Finder', icon: DownloadIcon },
		{ id: 'copy-path', label: 'Copy path', icon: Link2Icon }
	],
	files: { accept: '*', attrsFor: (src) => ({ src, name: fileName(src) }) },
	view: { className: 'kk-file kk-media', preview: FilePart, handle: { center: '.kioku-file-row' } }
});
