import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { partLook, type TCore } from '@/environment/core';
import { cn } from '@/lib';
import { useProjectCx } from '@/modules/project';

const artUrls = new Map<string, string>();

/** A drawing as an image, so it can't run anything and a list of hundreds costs one decoded bitmap each */
export function artUrl(svg: string): string {
	const cached = artUrls.get(svg);
	if (cached != null) {
		return cached;
	}
	const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
	artUrls.set(svg, url);
	return url;
}

/** The drawing of a part: its own copy, then its pack, then any pack holding this definition */
export function findArt(packs: TCore.Pack[], definition: TCore.PartDefinition, origin: TCore.PartOrigin | null): string | null {
	// A part pinned to a project can carry its drawing, so it shows without its pack
	const embedded = (definition as { artSvg?: string | null }).artSvg;
	if (embedded != null) {
		return embedded;
	}
	if (definition.art == null) {
		return null;
	}
	const own = origin != null ? packs.find((pack) => pack.manifest.id === origin.packId) : undefined;
	const fromOwn = own?.art[definition.art];
	if (fromOwn != null) {
		return fromOwn;
	}
	for (const pack of packs) {
		if (pack.parts.includes(definition)) {
			return pack.art[definition.art] ?? null;
		}
	}
	return null;
}

/**
 * A small drawing. A dashed box says the size is unknown, as it does on the canvas, so it never passes as to scale. A
 * plain hairline box is a part with a size and no drawing.
 */
export const PartThumb: React.FC<TPartThumbProps> = (props) => {
	const { definition, origin = null, width = 28, height = 22, className } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);

	const look = partLook(definition);
	const art = findArt(packs, definition, origin);
	const picture = art != null ? artUrl(art) : definition.image;

	// What's sold by length or area has no outline to know, so a dashed box would say something untrue
	if (picture == null && (definition.material != null || definition.unit !== 'piece')) {
		return (
			<span
				className={cn('text-ink-3 inline-flex shrink-0 items-center justify-center', className)}
				style={{ width, height }}
			>
				<svg
					aria-hidden
					fill="none"
					height={Math.min(16, height)}
					stroke="currentColor"
					strokeWidth="1.25"
					viewBox="0 0 16 16"
					width={Math.min(16, width)}
				>
					{definition.material != null ? (
						<>
							<circle
								cx="8"
								cy="8"
								r="6"
							/>
							<circle
								cx="8"
								cy="8"
								r="2"
							/>
						</>
					) : (
						<path d="M2.5 5h11M2.5 8h11M2.5 11h11" />
					)}
				</svg>
			</span>
		);
	}

	return (
		<span
			className={cn('relative inline-flex shrink-0 items-center justify-center', !look.isTrueScale && 'border-ink-3 rounded-xs border border-dashed', look.isTrueScale && picture == null && 'border-line-strong rounded-xs border', className)}
			style={{ width, height }}
		>
			{picture != null ? (
				<img
					alt=""
					className={cn('max-h-full max-w-full object-contain', !look.isTrueScale && 'p-[2px]')}
					draggable={false}
					src={picture}
				/>
			) : null}
		</span>
	);
};

interface TPartThumbProps {
	definition: TCore.PartDefinition;
	origin?: TCore.PartOrigin | null;
	width?: number;
	height?: number;
	className?: string;
}

/** The status glyphs: hollow Needed, half Ordered, filled tick Bought */
export const StatusGlyph: React.FC<{ status: TCore.PurchaseStatus; size?: number }> = (props) => {
	const { status, size = 14 } = props;

	return (
		<svg
			aria-hidden
			className={cn('shrink-0', status === 'needed' ? 'text-ink-2' : 'text-ink')}
			fill="none"
			height={size}
			viewBox="0 0 14 14"
			width={size}
		>
			<circle
				cx="7"
				cy="7"
				r="5.75"
				stroke="currentColor"
				strokeWidth="1.25"
			/>
			{status === 'ordered' ? (
				<path
					d="M7 1.25a5.75 5.75 0 0 1 0 11.5Z"
					fill="currentColor"
				/>
			) : null}
			{status === 'bought' ? (
				<>
					<circle
						cx="7"
						cy="7"
						fill="currentColor"
						r="6.25"
					/>
					<path
						className="stroke-canvas"
						d="m4.4 7.2 1.8 1.8 3.5-3.8"
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth="1.5"
					/>
				</>
			) : null}
		</svg>
	);
};

/** In the sidebar: a hollow ring not placed, a dot placed, a half dot partly placed, a dash list only */
export const PlacedGlyph: React.FC<{ kind: 'not-placed' | 'on-canvas' | 'partly' | 'list-only' | 'material' }> = (props) => {
	const { kind } = props;

	return (
		<svg
			aria-hidden
			className="text-ink-2 shrink-0"
			fill="none"
			height="10"
			viewBox="0 0 10 10"
			width="10"
		>
			{kind === 'not-placed' ? (
				<circle
					cx="5"
					cy="5"
					r="3.5"
					stroke="currentColor"
					strokeWidth="1.25"
				/>
			) : null}
			{kind === 'on-canvas' || kind === 'material' ? (
				<circle
					cx="5"
					cy="5"
					fill="currentColor"
					r="3"
				/>
			) : null}
			{kind === 'partly' ? (
				<>
					<circle
						cx="5"
						cy="5"
						r="3.5"
						stroke="currentColor"
						strokeWidth="1"
					/>
					<path
						d="M5 1.5a3.5 3.5 0 0 1 0 7Z"
						fill="currentColor"
					/>
				</>
			) : null}
			{kind === 'list-only' ? (
				<path
					d="M2 5h6"
					stroke="currentColor"
					strokeWidth="1.25"
				/>
			) : null}
		</svg>
	);
};
