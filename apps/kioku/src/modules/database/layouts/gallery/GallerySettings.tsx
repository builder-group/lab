import React from 'react';
import {
	ImageIcon,
	LayoutGridIcon,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSubContent,
	MenuSubmenu,
	MenuSubTrigger
} from '@/components';
import type { CardSize } from '@/environment';
import type { TLayoutSettingsProps } from '../types';

/** A gallery's Card preview, from the page or a files property, and its Card size, as in Notion's Layout */
export const GallerySettings: React.FC<TLayoutSettingsProps> = (props) => {
	const { views, properties } = props;
	const preview = views.view.preview ?? 'content';
	const size = views.view.cardSize ?? 'medium';
	const choices = [
		...PREVIEWS,
		...properties.filter((p) => p.type === 'files').map((p) => ({ value: p.name, label: p.name }))
	];
	return (
		<>
			<MenuSubmenu>
				<MenuSubTrigger value={choices.find((c) => c.value === preview)?.label ?? preview}>
					<ImageIcon />
					Card preview
				</MenuSubTrigger>
				<MenuSubContent>
					<MenuRadioGroup
						value={preview}
						onValueChange={(next: string) => views.updateView((v) => ({ ...v, preview: next }))}
					>
						{choices.map((choice) => (
							<MenuRadioItem key={choice.value} value={choice.value} closeOnClick>
								{choice.label}
							</MenuRadioItem>
						))}
					</MenuRadioGroup>
				</MenuSubContent>
			</MenuSubmenu>
			<MenuSubmenu>
				<MenuSubTrigger value={SIZES.find((s) => s.value === size)?.label}>
					<LayoutGridIcon />
					Card size
				</MenuSubTrigger>
				<MenuSubContent>
					<MenuRadioGroup
						value={size}
						onValueChange={(next: CardSize) =>
							views.updateView((v) => ({ ...v, cardSize: next === 'medium' ? null : next }))
						}
					>
						{SIZES.map((choice) => (
							<MenuRadioItem key={choice.value} value={choice.value} closeOnClick>
								{choice.label}
							</MenuRadioItem>
						))}
					</MenuRadioGroup>
				</MenuSubContent>
			</MenuSubmenu>
		</>
	);
};

// Notion's Card preview choices; a files property's name follows them
const PREVIEWS: { value: string; label: string }[] = [
	{ value: 'none', label: 'None' },
	{ value: 'cover', label: 'Page cover' },
	{ value: 'content', label: 'Page content' }
];

const SIZES: { value: CardSize; label: string }[] = [
	{ value: 'small', label: 'Small' },
	{ value: 'medium', label: 'Medium' },
	{ value: 'large', label: 'Large' }
];
