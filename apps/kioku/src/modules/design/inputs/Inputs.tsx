import type React from 'react';
import {
	Button,
	Calendar,
	Checkbox,
	DatePicker,
	DatePickerRow,
	DragHandle,
	EmojiPicker,
	GutterHint,
	IconButton,
	Input,
	InputGroup,
	Picker,
	SearchList,
	SegmentedControl,
	Select,
	Switch,
	SwitchMark,
	Textarea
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
		Input,
		InputGroup,
		Textarea,
		Select,
		SegmentedControl,
		Switch,
		SwitchMark,
		Checkbox,
		DatePicker,
		DatePickerRow,
		Calendar,
		EmojiPicker,
		SearchList,
		Picker,
		DragHandle,
		GutterHint
	]
};
