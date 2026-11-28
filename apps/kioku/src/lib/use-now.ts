import React from 'react';

/** The time now, updated every `ms`, for relative times that stay current */
export function useNow(ms: number): number {
	const [now, setNow] = React.useState(() => Date.now());
	React.useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), ms);
		return () => window.clearInterval(timer);
	}, [ms]);
	return now;
}
