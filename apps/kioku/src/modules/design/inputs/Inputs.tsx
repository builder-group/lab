import type React from 'react';
import {
	Button,
	Calendar,
	Checkbox,
	ChoiceTiles,
	DatePicker,
	DragHandle,
	EmojiCell,
	EmojiPicker,
	GutterHint,
	IconButton,
	Input,
	InputGroup,
	NavButton,
	Picker,
	SearchField,
	SearchFieldButton,
	SearchList,
	SegmentedControl,
	Select,
	Slider,
	SliderEnds,
	SortableHandle,
	SortableItem,
	SortableList,
	SplitButton,
	Switch,
	SwitchMark,
	Textarea,
	ToolbarCapsule
} from '@/components';
import type { TCategoryContent } from '../categories';
import { Buttons } from './Buttons';
import { Fields } from './Fields';
import { Pickers } from './Pickers';
import { Sortables } from './Sortables';

const Inputs: React.FC = () => (
	<>
		<Buttons />
		<Fields />
		<Pickers />
		<Sortables />
	</>
);

export const INPUTS: TCategoryContent = {
	Examples: Inputs,
	covers: [
		Button,
		IconButton,
		NavButton,
		SplitButton,
		ToolbarCapsule,
		Input,
		InputGroup,
		SearchField,
		SearchFieldButton,
		Textarea,
		Select,
		SegmentedControl,
		ChoiceTiles,
		Slider,
		SliderEnds,
		Switch,
		SwitchMark,
		Checkbox,
		DatePicker,
		Calendar,
		EmojiPicker,
		EmojiCell,
		SearchList,
		Picker,
		DragHandle,
		GutterHint,
		SortableList,
		SortableItem,
		SortableHandle
	]
};
