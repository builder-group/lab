import React from 'react';
import { PopoverControlRow, Select } from '@/components';
import type { CardSize } from '@/environment';
import type { TLayoutSettingsProps } from '../types';

/**
 * A gallery's Card preview, from the page or a files property, and its Card size, rows of View settings › Layout as
 * in Notion's
 */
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
			<PopoverControlRow
				render={<div />}
				control={
					<Select
						kind="dropdown"
						variant="ghost"
						label="Card preview"
						value={preview}
						options={choices}
						onValueChange={(next) => views.updateView((v) => ({ ...v, preview: next }))}
					/>
				}
			>
				Card preview
			</PopoverControlRow>
			<PopoverControlRow
				render={<div />}
				control={
					<Select
						kind="dropdown"
						variant="ghost"
						label="Card size"
						value={size}
						options={SIZES}
						onValueChange={(next) =>
							views.updateView((v) => ({ ...v, cardSize: next === 'medium' ? null : next }))
						}
					/>
				}
			>
				Card size
			</PopoverControlRow>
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
