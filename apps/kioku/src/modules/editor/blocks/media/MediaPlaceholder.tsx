import React from 'react';
import {
	Button,
	Input,
	Popover,
	PopoverContent,
	Tab,
	TabTrack,
	tellError,
	type TIcon
} from '@/components';
import { cn, focusOnMount } from '@/lib';
import type { TBlockHost } from '../../spec';

/**
 * Notion's empty media block: a tinted bar with the block's icon and what to add, the whole bar a button. A click
 * opens a popover under it with Upload and Link tabs, and a new block opens it at once. Upload saves the file beside
 * the page, as a pasted image is, and a file dropped on the bar does the same. Notion's Unsplash and GIPHY tabs
 * need their services' keys and aren't offered.
 */
export const MediaPlaceholder: React.FC<TMediaPlaceholderProps> = (props) => {
	const { kind, host, readOnly, isNew, initialLink = '', onPick, onOpen, onClose } = props;
	const barRef = React.useRef<HTMLButtonElement>(null);
	const inputRef = React.useRef<HTMLInputElement>(null);
	const add = host.files?.add;
	const canUpload = add != null && kind.upload != null;
	const tabs = (['upload', 'link'] as const).filter((tab) => tab === 'link' || canUpload);
	// A new block asks for its content at once, as Notion's does
	const [isOpen, setIsOpen] = React.useState(isNew && !readOnly && onOpen == null);
	const [tab, setTab] = React.useState<TTab>(tabs[0] ?? 'link');
	const [link, setLink] = React.useState(initialLink);
	const [isBusy, setIsBusy] = React.useState(false);

	const upload = async (file: File): Promise<void> => {
		if (add == null) {
			return;
		}
		setIsBusy(true);
		try {
			const src = await add(file);
			// A file refused, as one too large for the backup is, leaves the block as it was
			if (src != null) {
				setIsOpen(false);
				onPick(src);
			}
		} catch (error) {
			tellError(`Couldn't add ${file.name}`, error);
		} finally {
			setIsBusy(false);
		}
	};

	const embed = (): void => {
		const value = link.trim();
		if (value !== '') {
			setIsOpen(false);
			onPick(value);
		}
	};

	return (
		<div className="kioku-media-empty">
			<Popover
				open={isOpen}
				onOpenChange={(open) => {
					if (!readOnly) {
						setIsOpen(open);
					}
					if (!open) {
						onClose?.();
					}
				}}
			>
				<Button
					ref={barRef}
					variant="bare"
					size="auto"
					// media.css draws the bar
					className="kioku-media-bar justify-start border-0"
					isDisabled={readOnly}
					data-popup-open={isOpen ? '' : undefined}
					onClick={() => (onOpen != null ? onOpen() : setIsOpen(true))}
					onDragOver={(event) => {
						if (canUpload && event.dataTransfer.types.includes('Files')) {
							event.preventDefault();
						}
					}}
					onDrop={(event) => {
						const file = event.dataTransfer.files[0];
						if (canUpload && file != null) {
							event.preventDefault();
							event.stopPropagation();
							void upload(file);
						}
					}}
				>
					<kind.icon aria-hidden className="kioku-media-bar-icon" />
					<span>{isBusy ? 'Uploading…' : kind.label}</span>
				</Button>
				<PopoverContent
					anchor={barRef}
					align="center"
					sideOffset={4}
					data-block-chrome=""
					aria-label={kind.label}
					style={{ width: kind.width }}
					className="p-0"
					initialFocus={false}
				>
					{tabs.length > 1 ? (
						<div
							// size: the popover's header band around its tab track, a pane header's height
							className="border-separator flex h-10 shrink-0 items-center gap-0.5 border-b-[0.5px] px-1.5"
						>
							<TabTrack role="tablist">
								{tabs.map((value) => (
									<Tab
										key={value}
										role="tab"
										isCurrent={tab === value}
										aria-selected={tab === value}
										onClick={() => setTab(value)}
									>
										{value === 'upload' ? 'Upload' : 'Link'}
									</Tab>
								))}
							</TabTrack>
						</div>
					) : null}
					<div role="tabpanel" className="flex flex-col items-center gap-3 p-4">
						{tab === 'upload' && kind.upload != null ? (
							<Button
								variant="default"
								className="w-full"
								isDisabled={isBusy}
								onClick={() => inputRef.current?.click()}
							>
								{kind.upload.button}
							</Button>
						) : (
							<>
								<Input
									ref={focusOnMount}
									value={link}
									placeholder={kind.link.placeholder}
									aria-label={kind.link.placeholder}
									onChange={(event) => setLink(event.target.value)}
									onKeyDown={(event) => {
										if (event.key === 'Enter') {
											event.preventDefault();
											embed();
										}
									}}
								/>
								<Button
									variant="default"
									intent="primary"
									className={cn(kind.width > 400 ? 'w-(--w-menu-xl)' : 'w-full')}
									isDisabled={link.trim() === ''}
									onClick={embed}
								>
									{kind.link.button}
								</Button>
								<p className="text-subtle text-xs">{kind.link.hint}</p>
							</>
						)}
					</div>
				</PopoverContent>
			</Popover>
			{/* Outside the popover, so it stays mounted while the file dialog is open */}
			{canUpload ? (
				<input
					ref={inputRef}
					type="file"
					hidden
					aria-label={kind.upload?.button}
					accept={kind.upload?.accept || undefined}
					onChange={(event) => {
						const file = event.currentTarget.files?.[0];
						event.currentTarget.value = '';
						if (file != null) {
							void upload(file);
						}
					}}
				/>
			) : null}
		</div>
	);
};

type TTab = 'upload' | 'link';

interface TMediaPlaceholderProps {
	kind: TMediaKind;
	host: TBlockHost;
	readOnly: boolean;
	/** The block was just made, so the popover opens at once */
	isNew: boolean;
	/** What the Link tab's field starts with, such as the link an Edit link changes */
	initialLink?: string;
	/** The uploaded file's path or the pasted link */
	onPick: (src: string) => void;
	/** Opens the block's own editor instead of the popover, as an equation's */
	onOpen?: () => void;
	/** The popover closed without a pick, as Replace's does on Escape */
	onClose?: () => void;
}

/** What an empty media block says and offers */
export interface TMediaKind {
	icon: TIcon;
	/** The bar's text, such as "Add an image" */
	label: string;
	/** The popover's width, Notion's 540px for images and 300px for the rest */
	width: number;
	upload?: { button: string; accept: string };
	link: { placeholder: string; button: string; hint: string };
}
