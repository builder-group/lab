import { Check, Copy, Maximize2, Workflow } from 'lucide-react';
import React from 'react';
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogHeader,
	DialogTitle,
	IconButton
} from '@/components';
import type { TPortalView } from '../../kit/BlockPortals';
import { sourceBlock, type TSourceViewProps } from '../../kit/source-block';
import type { TBlockSpec } from '../../types';
import { renderMermaid, type TMermaidResult } from './render-mermaid';

/**
 * Mermaid: a diagram from a ` ```mermaid ` fence, in Capy's card with Expand and Copy. It renders once it comes
 * near the screen, again as its source changes and when the theme changes, and shows its source with the error's
 * first line when Mermaid can't read it.
 */
export const mermaidBlock: TBlockSpec = sourceBlock({
	id: 'mermaid',
	label: 'Mermaid diagram',
	icon: Workflow,
	node: 'mermaid',
	fence: 'mermaid',
	header: (props) => <MermaidHeader {...props} />,
	preview: (props) => <MermaidDiagram source={props.source} isDeferred />,
	menu: { group: 'Media', keywords: ['diagram', 'chart', 'flowchart', 'sequence'] }
});

export const MermaidHeader: TPortalView<TSourceViewProps> = (props) => {
	const { source } = props;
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
			<span className="kioku-code-language">mermaid</span>
			<div className="flex items-center gap-0.5">
				<IconButton label="Expand" size="xs" onClick={() => setIsExpanded(true)}>
					<Maximize2 />
				</IconButton>
				<IconButton
					label={isCopied ? 'Copied' : 'Copy code'}
					size="xs"
					onClick={() => void navigator.clipboard.writeText(source).then(() => setIsCopied(true))}
				>
					{isCopied ? <Check /> : <Copy />}
				</IconButton>
			</div>
			<Dialog open={isExpanded} onOpenChange={setIsExpanded}>
				<DialogContent className="h-[calc(100dvh-3rem)] w-[calc(100dvw-3rem)] max-w-none">
					<DialogHeader>
						<DialogTitle>Diagram</DialogTitle>
					</DialogHeader>
					<DialogBody className="min-h-0 flex-1 pt-0">
						<div className="kioku-mermaid-stage bg-panel border-border-1 min-h-0 flex-1 rounded-(--radius-card) border-[0.5px] p-4">
							<MermaidDiagram source={source} />
						</div>
					</DialogBody>
				</DialogContent>
			</Dialog>
		</>
	);
};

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
