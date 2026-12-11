import React from 'react';
import { ActorMark } from '../../source-control';
import { Row, Section } from '../kit/Section';
import { shortName, themeRoleNames, useTokens } from '../kit/tokens';

/** Kioku's own colors, beside the library's roles: the page's text and backgrounds, a database option's, and authors' */
export const KiokuColors: React.FC = () => {
	const [element, setElement] = React.useState<HTMLDivElement | null>(null);
	const content = useTokens(element, '--content-', themeRoleNames);
	const options = useTokens(element, '--option-', themeRoleNames);
	return (
		<div ref={setElement} className="contents">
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
					rule="A database option's fill and text, and a status's dot, which keeps its color in dark"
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
										className="flex items-center gap-1.25 rounded-(--radius-inline) px-1.5 text-sm"
										style={{ color: `var(--option-${hue}-fg)`, background: `var(${token.name})` }}
									>
										<span
											className="size-2 rounded-full"
											style={{ background: `var(--option-${hue}-dot)` }}
										/>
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
