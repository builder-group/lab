import type React from 'react';
import {
	Button,
	Calendar,
	Checkbox,
	ChoiceTiles,
	DatePicker,
	DragHandle,
	EmojiPicker,
	GutterHint,
	IconButton,
	Input,
	InputGroup,
	Picker,
	SearchField,
	SearchFieldButton,
	SearchList,
	SegmentedControl,
	Select,
	Switch,
	SwitchMark,
	Textarea,
	ToolbarCapsule
} from '@/components';
import type { TCategoryContent } from '../categories';
import { Buttons } from './Buttons';
import { Fields } from './Fields';
import { Pickers } from './Pickers';

const Inputs: React.FC = () => (
	<>
		<Buttons />
		<Fields />
		<Pickers />
	</>
);

export const INPUTS: TCategoryContent = {
	Examples: Inputs,
	covers: [
		Button,
		IconButton,
		ToolbarCapsule,
		Input,
		InputGroup,
		SearchField,
		SearchFieldButton,
		Textarea,
		Select,
		SegmentedControl,
		ChoiceTiles,
		Switch,
		SwitchMark,
		Checkbox,
		DatePicker,
		Calendar,
		EmojiPicker,
		SearchList,
		Picker,
		DragHandle,
		GutterHint
	]
};
