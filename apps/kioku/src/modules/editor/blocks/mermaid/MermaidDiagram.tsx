import React from 'react';
import {
	CheckIcon,
	CopyIcon,
	copyText,
	Dialog,
	DialogBody,
	DialogContent,
	DialogHeader,
	DialogTitle,
	Maximize2Icon,
	ToolbarButton,
	ToolbarSeparator
} from '@/components';
import type { TBlockAttrs, TChoiceOption } from '../../spec';
import { BlockToolbar, ToolbarOption } from '../media/BlockToolbar';
import { renderMermaid, type TMermaidResult } from './render-mermaid';

/**
 * A diagram's tools, Notion's hover toolbar in the card's top-right corner: its language, what it shows (Code, Preview
 * or Split), Expand into a dialog, Copy and the block menu
 */
export const MermaidToolbar: React.FC<TMermaidToolbarProps> = (props) => {
	const { source, show, onMore } = props;
	const [isExpanded, setIsExpanded] = React.useState(false);
	const [isCopied, setIsCopied] = React.useState(false);

	React.useEffect(() => {
		if (!isCopied) {
			return;
		}
		const timer = window.setTimeout(() => setIsCopied(false), 2000);
		return () => window.clearTimeout(timer);
	}, [isCopied]);

	return (
		<>
			<BlockToolbar variant="quiet" onMore={onMore}>
				{/* Its language, which can't change, as a toolbar's label at its buttons' text size */}
				<span className="text-muted px-2 text-sm select-none">Mermaid</span>
				<ToolbarSeparator />
				{show != null ? <ToolbarOption {...show} /> : null}
				<ToolbarButton label="Expand" onClick={() => setIsExpanded(true)}>
					<Maximize2Icon />
				</ToolbarButton>
				<ToolbarButton
					label={isCopied ? 'Copied' : 'Copy code'}
					onClick={() => void copyText(source).then(setIsCopied)}
				>
					{isCopied ? <CheckIcon /> : <CopyIcon />}
				</ToolbarButton>
			</BlockToolbar>
			<Dialog open={isExpanded} onOpenChange={setIsExpanded}>
				<DialogContent
					// size: the expanded view fills the window less a margin
					className="h-[calc(100dvh-3rem)] w-[calc(100dvw-3rem)] max-w-none"
				>
					<DialogHeader>
						<DialogTitle>Diagram</DialogTitle>
					</DialogHeader>
					<DialogBody className="min-h-0 flex-1 pt-0">
						<div className="kioku-mermaid-stage bg-base-200 border-separator min-h-0 flex-1 rounded-(--radius-card) border-[0.5px] p-4">
							<MermaidDiagram source={source} />
						</div>
					</DialogBody>
				</DialogContent>
			</Dialog>
		</>
	);
};

interface TMermaidToolbarProps {
	source: string;
	/** What the diagram shows, its option with the block's attributes; none while read only */
	show: {
		option: TChoiceOption;
		attrs: TBlockAttrs;
		setAttrs: (change: TBlockAttrs) => void;
	} | null;
	/** The block menu, from ⋯ */
	onMore?: (anchor: HTMLElement) => void;
}

/** A rendered diagram; `isDeferred` waits until it is within 300px of the screen */
export const MermaidDiagram: React.FC<{ source: string; isDeferred?: boolean }> = (props) => {
	const { source, isDeferred = false } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const isNear = useIsNearScreen(ref, isDeferred);
	const themeVersion = useThemeVersion();
	const [result, setResult] = React.useState<TMermaidResult | null>(null);

	React.useEffect(() => {
		if (!isNear || source.trim() === '') {
			return;
		}
		let isCurrent = true;
		// Typing renders once it pauses
		const timer = window.setTimeout(
			() => {
				void renderMermaid(source).then((next) => {
					if (isCurrent) {
						setResult(next);
					}
				});
			},
			result == null ? 0 : 250
		);
		return () => {
			isCurrent = false;
			window.clearTimeout(timer);
		};
		// Renders again only for new source, a theme change or coming near the screen
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [source, isNear, themeVersion]);

	// One element throughout, which the screen observer watches
	return (
		<div ref={ref} className="kioku-mermaid">
			{source.trim() === '' ? (
				<p className="kioku-mermaid-empty">Empty diagram</p>
			) : result?.error != null ? (
				<div className="kioku-mermaid-error">
					<p title={result.error}>{result.error.split('\n')[0]}</p>
					<pre>{source}</pre>
				</div>
			) : (
				<div className="kioku-mermaid-diagram">
					{result?.svg != null ? (
						// Mermaid's SVG, sanitized by Mermaid itself under `securityLevel: 'strict'`
						// eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml
						<div dangerouslySetInnerHTML={{ __html: result.svg }} />
					) : (
						<pre data-pending="">{source}</pre>
					)}
				</div>
			)}
		</div>
	);
};

/** Whether an element has come within 300px of the screen, once; always when not deferred */
function useIsNearScreen(ref: React.RefObject<HTMLElement | null>, isDeferred: boolean): boolean {
	const [isNear, setIsNear] = React.useState(!isDeferred);
	React.useEffect(() => {
		const element = ref.current;
		if (isNear || element == null) {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					setIsNear(true);
				}
			},
			{ rootMargin: '300px' }
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref, isNear]);
	return isNear;
}

/** Changes when the app switches between light and dark, which `.dark` on <html> follows */
function useThemeVersion(): number {
	const [version, setVersion] = React.useState(0);
	React.useEffect(() => {
		let isDark = document.documentElement.classList.contains('dark');
		const observer = new MutationObserver(() => {
			const next = document.documentElement.classList.contains('dark');
			if (next !== isDark) {
				isDark = next;
				setVersion((n) => n + 1);
			}
		});
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
		return () => observer.disconnect();
	}, []);
	return version;
}
