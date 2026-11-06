import React from 'react';

/** Small stroke icons on a 16 grid, in the weight of the system's symbols */
const Icon: React.FC<TIconProps & { children: React.ReactNode }> = (props) => {
	const { size = 16, className, children } = props;

	return (
		<svg
			aria-hidden
			className={className}
			fill="none"
			height={size}
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth={1.25}
			viewBox="0 0 16 16"
			width={size}
		>
			{children}
		</svg>
	);
};

export interface TIconProps {
	size?: number;
	className?: string;
}

export const IconSelect: React.FC<TIconProps> = (props) => (
	<Icon {...props}>
		<path d="M3.5 2.5 12.5 7 8.3 8.3 7 12.5Z" fill="currentColor" />
	</Icon>
);

export const IconHand: React.FC<TIconProps> = (props) => (
	<Icon {...props}>
		<path d="M5 8V3.5a1 1 0 0 1 2 0V7m0-.5v-4a1 1 0 0 1 2 0V7m0-3.5a1 1 0 0 1 2 0V8m0-3a1 1 0 0 1 2 0v4.5c0 2.5-1.5 4-4 4H8.5c-1.5 0-2.4-.6-3.2-1.6L2.8 9.6a1 1 0 0 1 1.5-1.3L5 9" />
	</Icon>
);

export const IconFrame: React.FC<TIconProps> = (props) => (
	<Icon {...props}>
		<path d="M3 5.5V3h2.5M10.5 3H13v2.5M13 10.5V13h-2.5M5.5 13H3v-2.5" />
	</Icon>
);

export const IconNote: React.FC<TIconProps> = (props) => (
	<Icon {...props}>
		<path d="M3.5 4.5V3h9v1.5M8 3v10M6.5 13h3" />
	</Icon>
);

export const IconPlus: React.FC<TIconProps> = (props) => (
	<Icon {...props}>
		<path d="M8 3.5v9M3.5 8h9" />
	</Icon>
);

export const IconSidebar: React.FC<TIconProps> = (props) => (
	<Icon {...props}>
		<rect height="10" rx="2" width="12" x="2" y="3" />
		<path d="M6.5 3v10" />
	</Icon>
);

export const IconPlay: React.FC<TIconProps> = (props) => (
	<Icon {...props}>
		<path d="M5 3.5v9l7.5-4.5Z" fill="currentColor" />
	</Icon>
);

export const IconStop: React.FC<TIconProps> = (props) => (
	<Icon {...props}>
		<rect fill="currentColor" height="8" rx="1" width="8" x="4" y="4" />
	</Icon>
);

export const IconClose: React.FC<TIconProps> = (props) => (
	<Icon {...props}>
		<path d="m4.5 4.5 7 7M11.5 4.5l-7 7" />
	</Icon>
);

export const IconMinus: React.FC<TIconProps> = (props) => (
	<Icon {...props}>
		<path d="M3.5 8h9" />
	</Icon>
);
