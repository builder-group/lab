import { open } from '@tauri-apps/plugin-dialog';
import React from 'react';
import { Button, FileIcon, IconButton, PlusIcon, tellError, XIcon } from '@/components';
import { isNative, openLink } from '@/environment';
import { cn, focusOnMount } from '@/lib';
import { imagePath, useWorkspace } from '../../workspace';
import { readList } from './format';

/*
 * Notion's Files & media property: a list of files, each a workspace path relative to the row's folder, such as
 * `Trip/ticket.pdf`, or a web address. Uploading copies the file beside the row, as a pasted image is. Images show
 * as thumbnails, other files as chips with their names.
 */

const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif|heic)$/i;

/** A file's name as it shows: the last part of its path or address, without `%` escapes */
export function fileName(file: string): string {
	const last = file.split(/[?#]/)[0]?.split('/').filter(Boolean).pop() ?? file;
	try {
		return decodeURIComponent(last);
	} catch {
		return last;
	}
}

/** Whether `file` names an image, by its extension */
export function isImageFile(file: string): boolean {
	return IMAGE.test(file.split(/[?#]/)[0] ?? '');
}

/** The URL that loads `file` of the row at `rowPath`: a web address as it is, a workspace file through the app */
export function useFileUrl(): (rowPath: string, file: string) => string {
	const workspace = useWorkspace();
	return React.useCallback(
		(rowPath: string, file: string): string => {
			const path = imagePath(rowPath, file);
			return path == null ? file : workspace.media.url(path);
		},
		[workspace]
	);
}

/** The files as chips, an image with a thumbnail, each opening the file */
export const FilesValue: React.FC<TFilesValueProps> = (props) => {
	const { value, rowPath, isWrapped, className } = props;
	const fileUrl = useFileUrl();
	const files = readList(value);
	if (!files.length) {
		return null;
	}
	return (
		<span
			className={cn(
				'flex min-w-0 items-center gap-1',
				isWrapped ? 'flex-wrap' : 'overflow-hidden',
				className
			)}
		>
			{files.map((file) => (
				<FileChip key={file} file={file} url={rowPath == null ? null : fileUrl(rowPath, file)} />
			))}
		</span>
	);
};

interface TFilesValueProps {
	value: unknown;
	/** The row the paths are relative to; without it images show as chips */
	rowPath?: string;
	isWrapped: boolean;
	className?: string;
}

const FileChip: React.FC<{ file: string; url: string | null }> = (props) => {
	const { file, url } = props;
	const name = fileName(file);
	return (
		<button
			type="button"
			title={file}
			aria-label={`Open ${name}`}
			onClick={(e) => {
				e.stopPropagation();
				if (url != null) {
					openLink('url', url);
				}
			}}
			className="bg-base-content/7 hover:bg-base-content/10 text-base-content flex h-5 max-w-40 shrink-0 items-center gap-1 rounded px-1 text-xs"
		>
			{url != null && isImageFile(file) ? (
				<img
					src={url}
					alt=""
					className="size-(--icon-sm) shrink-0 rounded-(--radius-handle) object-cover"
				/>
			) : (
				<FileIcon className="text-faint size-(--icon-sm) shrink-0" />
			)}
			<span className="truncate">{name}</span>
		</button>
	);
};

/**
 * Notion's file picker for the property: the files with a × each, Upload, which copies a file beside the row, and a
 * field that takes a web address on Enter
 */
export const FilesEditor: React.FC<TFilesEditorProps> = (props) => {
	const { value, rowPath, onChange } = props;
	const workspace = useWorkspace();
	const inputRef = React.useRef<HTMLInputElement>(null);
	const [link, setLink] = React.useState('');
	const files = readList(value);
	const set = (next: string[]): void => onChange(next.length > 0 ? next : null);

	const add = async (
		file: { source: string } | { name: string; bytes: Uint8Array }
	): Promise<void> => {
		try {
			set([...files, await workspace.media.addImage(rowPath, file)]);
		} catch (error) {
			tellError("Couldn't add the file", error);
		}
	};
	const pick = (): void => {
		if (!isNative) {
			inputRef.current?.click();
			return;
		}
		void open({ multiple: false }).then((source) =>
			typeof source === 'string' ? add({ source }) : undefined
		);
	};

	return (
		<div className="flex flex-col gap-1 p-1">
			{files.map((file) => (
				<div key={file} className="flex h-7 items-center gap-1.5 px-1.5 text-sm">
					<FileIcon className="text-faint size-(--icon-sm) shrink-0" />
					<span className="flex-1 truncate" title={file}>
						{fileName(file)}
					</span>
					<IconButton
						label={`Remove ${fileName(file)}`}
						size="2xs"
						onClick={() => set(files.filter((f) => f !== file))}
					>
						<XIcon />
					</IconButton>
				</div>
			))}
			<Button variant="ghost" size="sm" onClick={pick} className="justify-start">
				<PlusIcon />
				Add a file or image
			</Button>
			<input
				// The editor opens on the link field, as Notion's opens on Upload, so Enter never removes a file
				ref={focusOnMount}
				value={link}
				onChange={(e) => setLink(e.target.value)}
				onKeyDown={(e) => {
					const url = link.trim();
					if (e.key === 'Enter' && url !== '') {
						e.preventDefault();
						setLink('');
						set([...files, url]);
					}
				}}
				placeholder="Paste a link…"
				aria-label="Paste a link"
				className="text-base-content placeholder:text-faint h-7 bg-transparent px-1.5 text-sm outline-none"
			/>
			{isNative ? null : (
				<input
					ref={inputRef}
					type="file"
					hidden
					aria-label="Upload a file"
					onChange={(e) => {
						const file = e.currentTarget.files?.[0];
						e.currentTarget.value = '';
						if (file != null) {
							void file
								.arrayBuffer()
								.then((buffer) => add({ name: file.name, bytes: new Uint8Array(buffer) }));
						}
					}}
				/>
			)}
		</div>
	);
};

interface TFilesEditorProps {
	value: unknown;
	/** The row's page, beside which an upload is saved */
	rowPath: string;
	onChange: (value: unknown) => void;
}
