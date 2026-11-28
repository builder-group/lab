import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib';

/**
 * Capy's alert: a card with a coloured icon, a title and a description, and actions at its end. Compose it as
 * `<Alert color="attention"><Icon /><AlertTitle /><AlertAction /></Alert>`.
 */
export const Alert: React.FC<TAlertProps> = (props) => {
	const { color, className, ...rest } = props;
	return <div data-slot="alert" className={cn(alertVariants({ color }), className)} {...rest} />;
};

export type TAlertProps = Omit<React.ComponentProps<'div'>, 'color'> &
	VariantProps<typeof alertVariants>;

const alertVariants = cva(
	'bg-card border-border-1 shadow-card text-foreground relative grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-(--radius-card) border-[0.5px] p-4 text-sm [&>svg]:absolute [&>svg]:top-4 [&>svg]:left-4 [&>svg]:size-(--icon-base) [&>svg]:text-[var(--alert-tint,var(--muted-foreground-1))] [&>svg~*:not([data-slot=alert-action])]:pl-6.5',
	{
		variants: {
			color: {
				neutral: '',
				attention: '[--alert-tint:var(--attention)]',
				danger: '[--alert-tint:var(--destructive)]',
				accent: '[--alert-tint:var(--primary-ink)]'
			}
		},
		defaultVariants: { color: 'neutral' }
	}
);

export const AlertTitle: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return (
		<div
			data-slot="alert-title"
			className={cn('col-start-1 min-w-0 font-medium', className)}
			{...rest}
		/>
	);
};

export const AlertDescription: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return (
		<div
			data-slot="alert-description"
			className={cn('text-muted-foreground-1 col-start-1 mt-0.5 min-w-0', className)}
			{...rest}
		/>
	);
};

/** Buttons at the alert's end, centred against its text */
export const AlertAction: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return (
		<div
			data-slot="alert-action"
			className={cn(
				'col-start-2 row-span-2 row-start-1 -my-1.5 flex items-center gap-1',
				className
			)}
			{...rest}
		/>
	);
};
