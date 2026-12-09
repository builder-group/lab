import React from 'react';
import { cn } from '@/components';
import { Row, Section } from '../kit/Section';
import { shortName, themeRoleNames, useTokens, type TToken } from '../kit/tokens';

/**
 * Color, from the themes' own blocks: the roles components draw with, the quieter text tiers, and the opacity ladder of
 * `base-content`, each in the theme of the half it shows in
 */
export const ColorFoundations: React.FC = () => {
	const [element, setElement] = React.useState<HTMLDivElement | null>(null);
	const roles = useTokens(element, '--', themeRoleNames).filter(isShellRole);
	const fills = roles.filter((role) => !/-(content|ink)$/.test(role.name));
	// A link is ink too, set once for both themes by macOS's link color rather than in each theme's block
	const link = useTokens(element, '--link').filter((role) => role.name === '--link');
	const inks = [...roles.filter((role) => /-ink$/.test(role.name)), ...link];
	return (
		<div ref={setElement} className="contents">
			<Section
				title="Color roles"
				doc="Components use roles only, never the palette, so a theme is the two theme blocks of the library's tokens.css"
			>
				<Row
					label="Fills"
					rule="Each role with its -content text on it, where it has one; surfaces lightest to darkest"
					isWide
				>
					<div className="grid w-full grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
						{fills.map((role) => (
							<Swatch
								key={role.name}
								role={role}
								hasText={roles.some((r) => r.name === `${role.name}-content`)}
							/>
						))}
					</div>
				</Row>
				<Row
					label="Ink"
					rule="A role as text on a surface, where its fill doesn't read; lighter in dark"
				>
					{inks.map((role) => (
						<span
							key={role.name}
							title={role.value}
							className="text-sm font-medium"
							style={{ color: `var(${role.name})` }}
						>
							{shortName(role, '--')}
						</span>
					))}
				</Row>
				<Row
					label="Text tiers"
					rule="Worked out from base-content and base-300 in every theme: secondary text, hints and meta, then icons and placeholders"
				>
					{TEXT_TIERS.map((tier) => (
						<span key={tier.label} className={cn('text-sm', tier.className)}>
							{tier.label}
						</span>
					))}
				</Row>
				<Row
					label="States and edges"
					rule="AppKit's system fills, black in light and white in dark at one strength each, then macOS's selected content, separators and focus ring; one token per state, never an opacity of its own"
					isWide
				>
					<div className="flex flex-wrap gap-2">
						{STATES.map((step) => (
							<span key={step.label} className="flex w-24 flex-col gap-1">
								<span className={cn('h-8 rounded', step.className)} />
								<span className="text-base-content text-xs">{step.label}</span>
								<span className="text-subtle text-xs">{step.use}</span>
							</span>
						))}
					</div>
				</Row>
			</Section>
		</div>
	);
};

/** A role's fill, with "Aa" in its `-content` color when it has one */
const Swatch: React.FC<{ role: TToken; hasText: boolean }> = (props) => {
	const { role, hasText } = props;
	return (
		<span className="flex min-w-0 flex-col gap-1" title={role.value}>
			<span
				className="border-separator flex h-10 items-center justify-center rounded border-[0.5px] text-sm font-medium"
				style={{
					background: `var(${role.name})`,
					color: hasText ? `var(${role.name}-content)` : undefined
				}}
			>
				{hasText ? 'Aa' : null}
			</span>
			<span className="text-base-content truncate text-xs">{shortName(role, '--')}</span>
		</span>
	);
};

/**
 * The shell's own roles among a theme's: not the page's colors, the options', shadows, an agent's lightness, the text
 * tiers' strengths, the drop line or the states, which have rows of their own
 */
function isShellRole(token: TToken): boolean {
	return !/^--(content|option|sh|agent|card-edge|fill-ink|separator|selection|text-|focus-ring|drop-indicator)/.test(
		token.name
	);
}

const TEXT_TIERS = [
	{ label: 'base-content', className: 'text-base-content' },
	{ label: 'muted', className: 'text-muted' },
	{ label: 'subtle', className: 'text-subtle' },
	{ label: 'faint', className: 'text-faint' }
] as const;

const STATES = [
	{ label: 'fill-subtle', className: 'bg-fill-subtle', use: 'A quiet static fill, 2.7%' },
	{ label: 'fill-hover', className: 'bg-fill-hover', use: 'Hover, 4.7%' },
	{ label: 'fill-pressed', className: 'bg-fill-pressed', use: 'Pressed, an open popup, 7.8%' },
	{ label: 'fill-selected', className: 'bg-fill-selected', use: 'Selected, 9.8%' },
	{ label: 'selection', className: 'bg-selection', use: 'A highlighted menu row' },
	{ label: 'separator', className: 'border-separator border', use: 'Rows, cards, popups' },
	{
		label: 'separator-strong',
		className: 'border-separator-strong border',
		use: 'Fields, check boxes'
	},
	{ label: 'focus-ring', className: 'outline-ring', use: 'Keyboard focus, a field' }
] as const;
