import React from 'react';
import { errorMessage } from '../lib';

/**
 * Keeps a part's render error to that part: it shows `fallback` with the error's message in its place, so the rest of
 * the window stays. A change of `retryKey`, such as the part's new settings, renders it again.
 */
// Note: React catches render errors only in class components
export class ErrorBoundary extends React.Component<TErrorBoundaryProps, TErrorBoundaryState> {
	override state: TErrorBoundaryState = { error: null, retryKey: this.props.retryKey };

	static getDerivedStateFromError(error: unknown): Partial<TErrorBoundaryState> {
		return { error: errorMessage(error) };
	}

	static getDerivedStateFromProps(
		props: TErrorBoundaryProps,
		state: TErrorBoundaryState
	): TErrorBoundaryState | null {
		return props.retryKey === state.retryKey ? null : { error: null, retryKey: props.retryKey };
	}

	override componentDidCatch(error: unknown): void {
		console.error(error);
	}

	override render(): React.ReactNode {
		return this.state.error != null ? this.props.fallback(this.state.error) : this.props.children;
	}
}

export interface TErrorBoundaryProps {
	/** What shows in the part's place after it failed, given the error's message */
	fallback: (message: string) => React.ReactNode;
	/** Renders the part again when it changes */
	retryKey?: unknown;
	children: React.ReactNode;
}

interface TErrorBoundaryState {
	error: string | null;
	retryKey: unknown;
}
