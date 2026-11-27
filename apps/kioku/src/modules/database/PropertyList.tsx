import {
	ArrowUpRight,
	Calendar,
	CalendarClock,
	CheckSquare,
	ChevronDown,
	CircleDot,
	Clock,
	Hash,
	Link,
	Mail,
	Phone,
	Sigma,
	SquareFunction,
	Tags,
	Type
} from 'lucide-react';
import React from 'react';
import { Badge, Picker } from '@/components';
import { cn } from '@/lib';
import {
	COMPUTED_TYPES,
	formatValue,
	parseInput,
	type TDatabaseSchema,
	type TProperty,
	type TPropertyType
} from './database';

/** Notion-style property rows under a page title */
export const PropertyList: React.FC<TPropertyListProps> = (props) => {
	const { schema, values, readOnly, onChange } = props;
	return (
		<div className="mt-4 flex flex-col gap-0.5">
			{schema.properties.map((property) => {
				const Icon = ICONS[property.type];
				return (
					<div key={property.name} className="flex min-h-8 items-center">
						<div className="text-muted-2 [&_svg]:text-icon flex w-36 shrink-0 items-center gap-1.5 text-sm">
							<Icon className="size-3.5" />
							{property.name}
						</div>
						<PropertyInput
							property={property}
							value={values[property.name]}
							readOnly={readOnly}
							onChange={(value) => onChange(property.name, value)}
							className="hover:bg-secondary focus:bg-secondary h-8 flex-1 rounded-md px-2"
						/>
					</div>
				);
			})}
		</div>
	);
};

interface TPropertyListProps {
	schema: TDatabaseSchema;
	values: Record<string, unknown>;
	readOnly: boolean;
	onChange: (name: string, value: unknown) => void;
}

const ICONS: Record<TPropertyType, React.FC<{ className?: string }>> = {
	text: Type,
	number: Hash,
	select: ChevronDown,
	multi_select: Tags,
	status: CircleDot,
	date: Calendar,
	checkbox: CheckSquare,
	url: Link,
	email: Mail,
	phone: Phone,
	created: CalendarClock,
	edited: Clock,
	relation: ArrowUpRight,
	rollup: Sigma,
	formula: SquareFunction
};

/** One property value, edited in place. Text commits on blur so typing doesn't write every key. */
export const PropertyInput: React.FC<TPropertyInputProps> = (props) => {
	const { property, value, readOnly, onChange, className } = props;
	const text = formatValue(value, property);
	const [draft, setDraft] = React.useState(text);
	const [draftFor, setDraftFor] = React.useState(text);
	const [isFocused, setIsFocused] = React.useState(false);
	// Start over from the stored value when it changes on disk
	if (draftFor !== text) {
		setDraftFor(text);
		setDraft(text);
	}
	const base = cn(
		'text-fg placeholder:text-muted-3 bg-transparent text-sm outline-none',
		className
	);

	if (property.type === 'checkbox') {
		return (
			<span className={cn(base, 'flex items-center')}>
				<input
					type="checkbox"
					checked={value === true}
					disabled={readOnly}
					onChange={(e) => onChange(e.target.checked)}
					className="accent-primary"
				/>
			</span>
		);
	}
	// Note: computed values and relations show as text until they get their own editors
	if (COMPUTED_TYPES.has(property.type)) {
		return (
			<span className={cn(base, 'flex items-center truncate', text === '' && 'text-fg-3')}>
				{text}
			</span>
		);
	}
	if (property.type === 'select' || property.type === 'status') {
		return (
			<Picker
				value={text === '' ? null : text}
				options={property.options ?? []}
				disabled={readOnly}
				onValueChange={onChange}
				trigger={
					<button type="button" className={cn(base, 'flex items-center text-left')}>
						{text === '' ? <span className="text-muted-3">Empty</span> : <Badge>{text}</Badge>}
					</button>
				}
			/>
		);
	}
	return (
		<input
			// WebKit shows today's date in an empty date input, so empty dates stay text until focused
			type={property.type === 'date' && (draft !== '' || isFocused) ? 'date' : 'text'}
			inputMode={property.type === 'number' ? 'decimal' : undefined}
			value={draft}
			readOnly={readOnly}
			placeholder="Empty"
			onChange={(e) => setDraft(e.target.value)}
			onFocus={() => setIsFocused(true)}
			onBlur={() => {
				setIsFocused(false);
				if (draft !== text) {
					onChange(parseInput(property.type, draft));
				}
			}}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					e.currentTarget.blur();
				}
			}}
			className={base}
		/>
	);
};

interface TPropertyInputProps {
	property: TProperty;
	value: unknown;
	readOnly: boolean;
	onChange: (value: unknown) => void;
	className?: string;
}
