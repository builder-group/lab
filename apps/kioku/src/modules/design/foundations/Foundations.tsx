import type React from 'react';
import type { TCategoryContent } from '../categories';
import { ColorFoundations } from './Color';
import { ShapeFoundations } from './Shape';
import { ICONS, TypeFoundations } from './Type';

const Foundations: React.FC = () => (
	<>
		<ColorFoundations />
		<TypeFoundations />
		<ShapeFoundations />
	</>
);

export const FOUNDATIONS: TCategoryContent = {
	Examples: Foundations,
	covers: ICONS.map(([, icon]) => icon)
};
