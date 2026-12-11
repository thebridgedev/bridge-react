import type { HTMLAttributes, ReactNode } from 'react';

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
	variant?: 'error' | 'info' | 'success';
	children?: ReactNode;
	[data: `data-${string}`]: unknown;
}

export function Alert({ variant = 'error', children, ...rest }: AlertProps) {
	if (children === undefined || children === null || children === false) return null;
	return (
		<div data-variant={variant} data-bridge-alert="" role="alert" {...rest}>
			{children}
		</div>
	);
}
