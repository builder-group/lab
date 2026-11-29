import type katex from 'katex';
import React from 'react';
import { cn } from '@/lib';

/**
 * Math rendered by KaTeX, which loads with its stylesheet and fonts the first time a page shows math. Until then
 * the source shows muted in its place, so nothing jumps far when the math arrives.
 */
export const MathView: React.FC<TMathViewProps> = (props) => {
	const { source, isDisplay, placeholder, className } = props;
	const renderer = useKatex();
	const html = React.useMemo(
		() =>
			renderer == null || source.trim() === '' ? null : renderMath(renderer, source, isDisplay),
		[renderer, source, isDisplay]
	);
	if (source.trim() === '') {
		return <span className={cn('kioku-math-empty', className)}>{placeholder}</span>;
	}
	if (html == null) {
		const Pending = isDisplay ? 'pre' : 'code';
		return (
			<Pending data-math-pending="" className={className}>
				{source}
			</Pending>
		);
	}
	// KaTeX's own markup; with `trust` off it never passes through html, links or styles from the source
	// eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml
	return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
};

interface TMathViewProps {
	source: string;
	isDisplay: boolean;
	/** Shown for empty source */
	placeholder: string;
	className?: string;
}

type TKatex = typeof katex;

let katexLoad: Promise<TKatex> | null = null;

function loadKatex(): Promise<TKatex> {
	katexLoad ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(
		([module]) => module.default
	);
	return katexLoad;
}

function useKatex(): TKatex | null {
	const [renderer, setRenderer] = React.useState<TKatex | null>(null);
	React.useEffect(() => {
		let isCurrent = true;
		void loadKatex().then((module) => {
			if (isCurrent) {
				setRenderer(() => module);
			}
		});
		return () => {
			isCurrent = false;
		};
	}, []);
	return renderer;
}

/** Strict first, like Capy; math KaTeX only half understands renders leniently, with errors in red */
function renderMath(renderer: TKatex, source: string, isDisplay: boolean): string {
	const options = { displayMode: isDisplay, errorColor: 'var(--destructive)' };
	try {
		return renderer.renderToString(source, { ...options, throwOnError: true });
	} catch {
		return renderer.renderToString(source, { ...options, throwOnError: false, strict: 'ignore' });
	}
}
