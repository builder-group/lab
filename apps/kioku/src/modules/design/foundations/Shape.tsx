import React from 'react';
import { Button, RotateCcwIcon } from '@/components';
import { cn } from '@/lib';
import { Row, Section } from '../kit/Section';
import { shortName, useTokens, type TToken } from '../kit/tokens';

/** Radii, heights, widths and shadows, then motion, layers and focus, each read from the stylesheets */
export const ShapeFoundations: React.FC = () => {
	const [element, setElement] = React.useState<HTMLDivElement | null>(null);
	const radii = useTokens(element, '--radius-');
	const heights = useTokens(element, '--h-').filter((token) => token.value.endsWith('px'));
	const widths = useTokens(element, '--w-');
	const shadows = useTokens(element, '--sh-').filter((token) => token.value.includes(' '));
	const durations = useTokens(element, '--duration-');
	const animations = useTokens(element, '--animate-');
	const layers = useTokens(element, '--z-').sort((a, b) => Number(a.value) - Number(b.value));
	return (
		<div ref={setElement} className="contents">
			<Section
				title="Shape and size"
				doc="Radii grow with what they round; heights are the density every row and control keeps"
			>
				<Row
					label="Radii"
					rule="Marks, inline code, small targets, then controls and rows (bare rounded), cards, a page's boxes and panels"
					isWide
				>
					<div className="flex flex-wrap gap-3">
						{radii.map((token) => (
							<Labeled key={token.name} token={token} prefix="--radius-">
								<span
									className="border-separator-strong bg-fill-subtle size-12 border-t border-l"
									style={{ borderTopLeftRadius: `var(${token.name})` }}
								/>
							</Labeled>
						))}
					</div>
				</Row>
				<Row
					label="Heights"
					rule="At the default size: controls 20, 24, 28 and 36, fields 26; rows 24, 28 and 32, a menu's 24, the sidebar's 32, ⌘K's 40; a pane's header 44; badges 16 to 24"
					isWide
				>
					<div className="flex flex-wrap items-end gap-3">
						{heights.map((token) => (
							<Labeled key={token.name} token={token} prefix="--h-">
								<span
									className="bg-primary/20 w-8 rounded-(--radius-inner)"
									style={{ height: `var(${token.name})` }}
								/>
							</Labeled>
						))}
					</div>
				</Row>
				<Row
					label="Widths"
					rule="Floating surfaces by what they hold, dialogs, then the page's and Settings' columns"
					isWide
				>
					<div className="flex w-full flex-col gap-1">
						{widths.map((token) => (
							<div key={token.name} className="flex items-center gap-3">
								<span className="text-subtle w-36 shrink-0 truncate text-xs">
									{shortName(token, '--w-')} · {token.value}
								</span>
								<span
									className="bg-primary/20 h-2 max-w-full min-w-px rounded-full"
									// A quarter of the width, so the widest still fits beside its name
									style={{ width: `calc(var(${token.name}) / 4)` }}
								/>
							</div>
						))}
					</div>
				</Row>
				<Row
					label="Shadows"
					rule="Stacked low layers: a card's edge, a raised plate, then what floats; dark goes deeper"
					isWide
				>
					<div className="flex flex-wrap gap-4">
						{shadows.map((token) => (
							<Labeled key={token.name} token={token} prefix="--sh-">
								<span
									className="bg-base-100 size-14 rounded-(--radius-card)"
									style={{ boxShadow: `var(${token.name})` }}
								/>
							</Labeled>
						))}
					</div>
				</Row>
			</Section>
			<Section
				title="Motion"
				doc="Short and eased out: things arrive fast and settle, nothing bounces"
			>
				<Row
					label="Durations"
					rule="Three tiers: what the pointer or keys move is instant, popups fade in by 100ms and out by 80ms, and moves that show where something went take 150 to 220ms and close faster"
				>
					{durations.map((token) => (
						<Replay key={token.name} label={`${shortName(token, '--duration-')} · ${token.value}`}>
							<span
								className="bg-primary block size-3 rounded-full"
								style={{ animation: `fade-in var(${token.name}) var(--ease-out) both` }}
							/>
						</Replay>
					))}
				</Row>
				<Row
					label="Animations"
					rule="Popups, tooltips and floating bars only fade, slow work fades in after a moment"
					isWide
				>
					<div className="flex flex-wrap gap-3">
						{animations.map((token) => (
							<Replay key={token.name} label={shortName(token, '--animate-')}>
								<span
									className="bg-overlay border-separator shadow-overlay block h-8 w-16 rounded border-[0.5px]"
									style={{ animation: `var(${token.name})` }}
								/>
							</Replay>
						))}
					</div>
				</Row>
			</Section>
			<Section
				title="Layers and focus"
				doc="What sits over what across the window, and the one way focus shows"
			>
				<Row
					label="Layers"
					rule="The top bar, sidebar, dialogs, Base UI's popups, the editor's own popups, toasts, what the pointer carries, then tooltips"
					isWide
				>
					<ol className="flex w-full flex-col gap-1">
						{layers.map((token, index) => (
							<li key={token.name} className="flex items-center gap-3">
								<span
									className="bg-fill-subtle border-separator h-5 rounded-(--radius-inner) border-[0.5px]"
									style={{ width: `${String(16 + index * 20)}px` }}
								/>
								<span className="text-base-content text-xs">{shortName(token, '--z-')}</span>
								<span className="text-subtle text-xs tabular-nums">{token.value}</span>
							</li>
						))}
					</ol>
				</Row>
				<Row
					label="Focus"
					rule="2px of primary, only from the keyboard: outside buttons, inside rows and cells, 1px inside a field with the caret"
				>
					{FOCUS.map((ring) => (
						<span
							key={ring.label}
							className={cn(
								'bg-base-100 border-separator flex h-(--h-control-large) items-center rounded border-[0.5px] px-2.5 text-xs',
								ring.className
							)}
						>
							{ring.label}
						</span>
					))}
				</Row>
			</Section>
		</div>
	);
};

/** A token's example over its short name and value */
const Labeled: React.FC<{ token: TToken; prefix: string; children: React.ReactNode }> = (props) => {
	const { token, prefix, children } = props;
	return (
		<span className="flex flex-col items-start gap-1.5" title={token.value}>
			{children}
			<span className="text-base-content text-xs">{shortName(token, prefix)}</span>
			<span className="text-subtle text-xs">{token.value}</span>
		</span>
	);
};

/** An example that plays its motion once, and again on Replay */
const Replay: React.FC<{ label: string; children: React.ReactNode }> = (props) => {
	const { label, children } = props;
	const [round, setRound] = React.useState(0);
	return (
		<span className="flex items-center gap-2">
			<span key={round} className="flex h-8 w-20 items-center">
				{children}
			</span>
			<Button variant="ghost" size="regular" onClick={() => setRound((n) => n + 1)}>
				<RotateCcwIcon />
				{label}
			</Button>
		</span>
	);
};

const FOCUS = [
	{ label: 'outline-ring', className: 'outline-ring' },
	{ label: 'outline-ring-inset', className: 'outline-ring-inset' },
	{ label: 'outline-field', className: 'outline-field' }
] as const;
