import React from 'react';
import { cn } from '@/lib';
import { ActorMark } from '../../source-control';
import { Row, Section } from '../kit/Section';
import { shortName, themeRoleNames, useTokens, type TToken } from '../kit/tokens';

/**
 * Color, from the themes' own blocks: the roles components draw with, the quieter text tiers, the opacity ladder of
 * `base-content`, and the page's and options' colors, each in the theme of the half it shows in
 */
export const ColorFoundations: React.FC = () => {
	const [element, setElement] = React.useState<HTMLDivElement | null>(null);
	const roles = useTokens(element, '--', themeRoleNames).filter(isShellRole);
	const fills = roles.filter(
		(role) => !/-(content|ink)$/.test(role.name) && role.name !== '--link'
	);
	const inks = roles.filter((role) => /-ink$/.test(role.name) || role.name === '--link');
	const content = useTokens(element, '--content-', themeRoleNames);
	const options = useTokens(element, '--option-', themeRoleNames);
	return (
		<div ref={setElement} className="contents">
			<Section
				title="Color roles"
				doc="Components use roles only, never the palette, so a fork rethemes Kioku by editing the two theme blocks in styles.css"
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
					label="Washes and borders"
					rule="base-content with an opacity works on any surface: hovers, highlights and fills, then hairlines between rows, around controls and where an edge must hold"
					isWide
				>
					<div className="flex flex-wrap gap-2">
						{ALPHA_LADDER.map((step) => (
							<span key={step.label} className="flex w-24 flex-col gap-1">
								<span className={cn('h-8 rounded', step.className)} />
								<span className="text-base-content text-xs">{step.label}</span>
								<span className="text-subtle text-xs">{step.use}</span>
							</span>
						))}
					</div>
				</Row>
			</Section>
			<Section
				title="Page colors"
				doc="The ten colors pages store by Notion's names, a text color and a background each, apart from the shell's roles"
			>
				<Row
					label="Text and background"
					rule="Text reads at 4.5:1 on the page; body text on a background at 9:1"
					isWide
				>
					<div className="flex flex-wrap gap-1.5">
						{content
							.filter(
								(token) =>
									/^--content-[a-z]+$/.test(token.name) &&
									content.some((t) => t.name === `${token.name}-bg`)
							)
							.map((token) => (
								<span
									key={token.name}
									title={token.value}
									className="rounded-(--radius-inline) px-1.5 py-0.5 text-sm"
									style={{ color: `var(${token.name})`, background: `var(${token.name}-bg)` }}
								>
									{shortName(token, '--content-')}
								</span>
							))}
					</div>
				</Row>
				<Row
					label="Options"
					rule="A database option's own fill and text, kept per hue in dark rather than mixed with the page"
					isWide
				>
					<div className="flex flex-wrap gap-1.5">
						{options
							.filter((token) => token.name.endsWith('-bg'))
							.map((token) => {
								const hue = token.name.slice('--option-'.length, -'-bg'.length);
								return (
									<span
										key={token.name}
										className="rounded-(--radius-inline) px-1.5 text-sm"
										style={{ color: `var(--option-${hue}-fg)`, background: `var(${token.name})` }}
									>
										{hue}
									</span>
								);
							})}
					</div>
				</Row>
				<Row
					label="Authors"
					rule="You, a person, agents in their own hue or logo, Notion and a change made outside Kioku, all one rounded tile"
				>
					{AUTHORS.map((author) => (
						<ActorMark
							key={author.kind === 'outside' ? author.kind : author.name}
							author={author}
							size="header"
						/>
					))}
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
				className="border-base-content/8 flex h-10 items-center justify-center rounded border-[0.5px] text-sm font-medium"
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

/** The shell's own roles among a theme's: not the page's colors, the options', shadows or an agent's lightness */
function isShellRole(token: TToken): boolean {
	return !/^--(content|option|sh|agent|card-edge)/.test(token.name);
}

const TEXT_TIERS = [
	{ label: 'base-content', className: 'text-base-content' },
	{ label: 'muted', className: 'text-muted' },
	{ label: 'subtle', className: 'text-subtle' },
	{ label: 'faint', className: 'text-faint' }
] as const;

const ALPHA_LADDER = [
	{ label: '/4', className: 'bg-base-content/4', use: 'Menu highlight' },
	{ label: '/5', className: 'bg-base-content/5', use: 'Hover, soft fill' },
	{ label: '/8', className: 'bg-base-content/8', use: 'Selected, rules' },
	{ label: '/11', className: 'border-base-content/11 border', use: 'Controls, cards' },
	{ label: '/15', className: 'border-base-content/15 border', use: 'Edges that hold' },
	{ label: '/72', className: 'border-base-content/72 border', use: 'Checkbox' }
] as const;

const AUTHORS = [
	{ kind: 'you', name: 'Ada Lovelace' },
	{ kind: 'person', name: 'Grace Hopper' },
	{ kind: 'agent', name: 'Claude Code' },
	{ kind: 'agent', name: 'Codex' },
	{ kind: 'agent', name: 'notes-script' },
	{ kind: 'agent', name: 'sync-bot' },
	{ kind: 'service', name: 'Notion' },
	{ kind: 'outside' }
] as const;
