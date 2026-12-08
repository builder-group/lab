import type React from 'react';
import {
	Avatar,
	AVATAR_SIZES,
	Badge,
	BADGE_COLORS,
	BADGE_SIZES,
	BADGE_VARIANTS,
	Chip,
	EMPTY_STATE_VARIANTS,
	EmptyState,
	FileTextIcon,
	Kbd,
	KBD_VARIANTS,
	PathText,
	ProgressRing,
	Spinner,
	StarIcon
} from '@/components';
import { IconGlyph, PageIcon } from '../../workspace';
import type { TCategoryContent } from '../categories';
import { Matrix, Row, Section } from '../kit/Section';

const Display: React.FC = () => (
	<>
		<Section title="Badge" doc="A pill in a color role, for a state or a short value beside a name">
			<Row
				label="Shipped"
				rule="tint xs for a quiet mark such as a template's Default; a database's options, ghost sm in their own colors, are under Database surfaces"
			>
				<Badge size="xs" variant="tint">
					Default
				</Badge>
			</Row>
			<Row
				label="Sizes"
				rule="base 24, sm 20, xs 18, count 16 for a number on an icon, auto for a pill inside text"
			>
				{BADGE_SIZES.map((size) => (
					<Badge key={size} size={size} variant="tint" color="primary">
						{size === 'count' ? '3' : size}
					</Badge>
				))}
			</Row>
			<Row
				label="Variants by color"
				rule="The library's whole range, closed axes from Badge itself; a combination modules don't use yet is a choice to make, not a default"
				isWide
			>
				<Matrix
					rows={BADGE_COLORS}
					columns={BADGE_VARIANTS}
					cell={(color, variant) => (
						<Badge variant={variant} color={color} size="sm">
							<StarIcon />
							Aa
						</Badge>
					)}
				/>
			</Row>
		</Section>
		<Section
			title="Chip"
			doc="A thing named in a value, such as a related page: its icon and title on a quiet fill"
		>
			<Row
				label="Kinds"
				rule="Shows, opens what it names with an underline on hover, or comes off with ×; muted for a link to no page"
			>
				<Chip
					title="Field notes"
					icon={<PageIcon path="design-preview/Field notes.md" size="link" />}
				/>
				<Chip
					title="Field notes"
					icon={<PageIcon path="design-preview/Field notes.md" size="link" />}
					onOpen={() => undefined}
				/>
				<Chip title="Errands" onRemove={() => undefined} />
				<Chip
					title="Gone page"
					isMuted
					icon={<FileTextIcon className="text-faint size-(--icon-link)" />}
				/>
			</Row>
			<Row
				label="Long titles"
				rule="Cut at the end, but a last part in brackets stays whole; the whole title on hover"
			>
				<span className="flex w-40">
					<Chip title="A very long page title that runs on (other device)" />
				</span>
			</Row>
		</Section>
		<Section
			title="PathText"
			doc="A path as Finder and Xcode show one: the home folder as ~, cut in its middle to the width it has"
			props="path, isTitled"
		>
			<Row
				label="Widths"
				rule="Its folders give way first and its own name stays whole, then the name's middle goes, keeping its end; the whole path on hover"
			>
				<span className="text-muted flex w-64 flex-col gap-1 text-xs">
					<PathText path="/Users/ada/Documents/Notes" />
					<PathText path="/Users/ada/Documents/Projects/Garden/Notes on the vegetable garden" />
					<PathText path="/Volumes/Archive/Kioku workspaces from the old laptop and their backups/A very long workspace folder name indeed" />
				</span>
			</Row>
		</Section>
		<Section title="Kbd" doc="A key or a shortcut, as the menus and tooltips show it">
			{KBD_VARIANTS.map((variant) => (
				<Row key={variant} label={variant} rule={KBD_RULES[variant]}>
					<span
						className={
							variant === 'onFill'
								? 'bg-primary text-primary-content flex rounded px-2 py-1'
								: 'flex'
						}
					>
						<Kbd variant={variant}>⌘K</Kbd>
					</span>
				</Row>
			))}
		</Section>
		<Section
			title="Avatar"
			doc="A person, an agent or a workspace: a rounded square, never a circle, initials on the muted fill"
		>
			<Row
				label="Sizes"
				rule="10, 16, 20, 24, 32 and 64: 2xs in a dense mark, xs to md beside text and in rows, base in a header, lg on its own; every size rounds at a quarter of its side with letters at 45% of it, avatarTile, which an agent's logo tile shares"
			>
				{AVATAR_SIZES.map((size) => (
					<Avatar key={size} size={size} name="Ada Lovelace" />
				))}
			</Row>
		</Section>
		<Section
			title="Page icons"
			doc="A page's emoji or image, or its kind's glyph, sized by where it sits so it matches the icons beside it"
		>
			<Row
				label="Emoji"
				rule="inline, row, crumb, link, title and header; an emoji reads as big as a Lucide icon of its box"
			>
				{GLYPH_SIZES.map((size) => (
					<IconGlyph
						key={size}
						icon={{ value: '🌱', isFile: false }}
						owner="Garden.md"
						size={size}
					/>
				))}
			</Row>
			<Row label="Without an icon" rule="The kind's faint glyph: a page, a database, a folder">
				<PageIcon path="design-preview/Page.md" kind="page" />
				<PageIcon path="design-preview/Tasks" kind="database" />
				<PageIcon path="design-preview/Notes" kind="folder" />
			</Row>
		</Section>
		<Section
			title="Waiting and empty"
			doc="What shows while work runs, and in place of an empty list"
		>
			<Row label="Spinner" rule="14px and faint; on a button it takes the button's color">
				<Spinner />
			</Row>
			<Row
				label="ProgressRing"
				rule="Work that knows how far it is, in an icon's place: the track in the selected fill, the part done in the accent from the top, clockwise"
			>
				{[0, 1, 3, 4].map((done) => (
					<ProgressRing key={done} value={done} max={4} label="Steps done" />
				))}
			</Row>
			{EMPTY_STATE_VARIANTS.map((variant) => (
				<Row
					key={variant}
					label={`EmptyState ${variant}`}
					rule={EMPTY_RULES[variant]}
					isWide={variant === 'pane'}
				>
					{variant === 'pane' ? (
						<div className="bg-base-200 border-separator flex h-32 w-full rounded border-[0.5px]">
							<EmptyState
								variant="pane"
								title="Choose a change or a version in the sidebar to see it here."
							/>
						</div>
					) : (
						<EmptyState variant={variant} title="No deleted pages yet" className="w-64">
							{variant === 'boxed' ? 'Pages you move to Trash show here.' : null}
						</EmptyState>
					)}
				</Row>
			))}
			<Row
				label="EmptyState loading"
				rule="isLoading: a spinner where the empty line would be, after a moment, so a quick load shows nothing; loading and empty share one place"
			>
				<EmptyState variant="list" isLoading className="w-64" />
			</Row>
		</Section>
	</>
);

const KBD_RULES: Record<(typeof KBD_VARIANTS)[number], string> = {
	default: 'Plain muted text in menus and the palette',
	chip: 'A small chip in tooltips and sidebar rows',
	onFill: 'On a primary button, in its own color',
	value: "A shortcut that is a setting's value, as in Shortcuts: macOS's 13pt key equivalents"
};

const EMPTY_RULES: Record<(typeof EMPTY_STATE_VARIANTS)[number], string> = {
	list: 'Inside a list, where its rows would be',
	panel: 'Centered in a panel with room around it',
	pane: 'A whole pane with nothing to show: centered both ways, at a readable width that keeps a sentence on one line',
	boxed: 'With a hairline, where the empty space needs an edge, and a line on what to do'
};

const GLYPH_SIZES = ['inline', 'row', 'crumb', 'link', 'title', 'header'] as const;

export const DISPLAY: TCategoryContent = {
	Examples: Display,
	covers: [Badge, Chip, PathText, Kbd, Avatar, Spinner, ProgressRing, EmptyState]
};
