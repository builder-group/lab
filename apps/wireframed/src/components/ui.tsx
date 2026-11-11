import { cn } from '@/lib';
import { Link } from '@tanstack/react-router';
import React from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
	primary: 'bg-primary text-primary-foreground hover:bg-primary-hover font-medium',
	secondary: 'border-border bg-card hover:bg-muted border',
	ghost: 'hover:bg-secondary',
	danger: 'text-destructive border-border bg-card hover:bg-muted border'
};

export const buttonClass = (variant: ButtonVariant = 'secondary'): string =>
	cn(
		'focus-visible:ring-primary inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40',
		BUTTON_VARIANTS[variant]
	);

export function Button(props: React.ComponentProps<'button'> & { variant?: ButtonVariant }) {
	const { variant, className, ...rest } = props;
	return <button type="button" className={cn(buttonClass(variant), className)} {...rest} />;
}

export const inputClass =
	'border-border bg-card focus:ring-primary h-8 w-full min-w-0 rounded-md border px-2 text-sm focus:ring-2 focus:outline-none';

export function Field(props: { label: string; hint?: string; children: React.ReactNode }) {
	const { label, hint, children } = props;
	return (
		<label className="block">
			<span className="text-muted-foreground mb-1 block text-xs font-medium">{label}</span>
			{children}
			{hint ? <span className="text-muted-foreground mt-1 block text-xs">{hint}</span> : null}
		</label>
	);
}

/** Text input that commits on blur or Enter, so one edit is one undo step. */
export function CommitInput(props: {
	value: string;
	onCommit: (value: string) => void;
	type?: 'text' | 'number';
	className?: string;
	'aria-label'?: string;
	placeholder?: string;
	list?: string;
}) {
	const { value, onCommit, type = 'text', className, placeholder, list } = props;
	const [draft, setDraft] = React.useState(value);
	React.useEffect(() => setDraft(value), [value]);

	const commit = () => {
		if (draft !== value) onCommit(draft);
	};
	return (
		<input
			aria-label={props['aria-label']}
			type={type}
			step="any"
			placeholder={placeholder}
			list={list}
			value={draft}
			className={cn(inputClass, className)}
			onChange={(event) => setDraft(event.target.value)}
			onBlur={commit}
			onKeyDown={(event) => {
				if (event.key === 'Enter') event.currentTarget.blur();
				if (event.key === 'Escape') {
					setDraft(value);
					event.currentTarget.blur();
				}
			}}
		/>
	);
}

export function AppHeader(props: { current: 'dashboard' | 'calculators' | 'settings' }) {
	const { current } = props;
	const linkClass = (active: boolean) =>
		cn('rounded-md px-3 py-1.5 text-sm', active ? 'bg-secondary font-medium' : 'text-muted-foreground hover:bg-muted');
	return (
		<header className="border-border bg-card border-b">
			<div className="mx-auto flex h-14 max-w-5xl items-center gap-6 px-4">
				<Link to="/dashboard" aria-label="Wireframed home" className="flex items-center gap-2">
					<img src="/logo512.png" alt="" className="h-7 w-7" />
					<span className="font-display text-lg font-semibold tracking-tight">wireframed</span>
				</Link>
				<nav className="flex gap-1">
					<Link to="/dashboard" className={linkClass(current === 'dashboard')}>
						Diagrams
					</Link>
					<Link to="/calculators" className={linkClass(current === 'calculators')}>
						Calculators
					</Link>
					<Link to="/settings" className={linkClass(current === 'settings')}>
						Settings
					</Link>
				</nav>
			</div>
		</header>
	);
}
