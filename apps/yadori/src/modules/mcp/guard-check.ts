declare global {
	interface Window {
		__yadoriGuard?: string;
	}
}

/** What the policy has stopped of the app's own since it started, which should be nothing */
const refusedOfOurOwn: string[] = [];
const noteOurOwn = (event: SecurityPolicyViolationEvent): void => {
	refusedOfOurOwn.push(`${event.effectiveDirective}: ${event.blockedURI}`);
};
if (typeof document !== 'undefined') {
	document.addEventListener('securitypolicyviolation', noteOurOwn);
}

export interface TGuardCheck {
	/** What ran, which is null when the page refused both */
	ran: string | null;
	didReachOutside: boolean;
	/** The rules that stopped something */
	refusedBy: string[];
	/** What it refused of the app's own before this check */
	refusedOfOurOwn: string[];
}

/**
 * Hands the page what a hostile file would, harmlessly, and says what it did with it. Only a debug build has this, as the
 * policy lives in the built app, where a test can't otherwise reach.
 */
export async function checkPageGuard(): Promise<TGuardCheck> {
	const refusedEarlier = [...refusedOfOurOwn];
	document.removeEventListener('securitypolicyviolation', noteOurOwn);
	const refusedBy = new Set<string>();
	const note = (event: SecurityPolicyViolationEvent): void => {
		refusedBy.add(event.effectiveDirective);
	};
	document.addEventListener('securitypolicyviolation', note);
	delete window.__yadoriGuard;

	const handler = document.createElement('div');
	handler.innerHTML = '<img src="yadori-guard-check.invalid" onerror="window.__yadoriGuard=\'an inline handler\'">';
	const script = document.createElement('script');
	script.textContent = "window.__yadoriGuard='an inline script'";
	document.body.append(handler, script);
	const didReachOutside = await fetch('https://yadori-guard-check.invalid/', { mode: 'no-cors' }).then(
		() => true,
		() => false
	);
	await new Promise((resolve) => setTimeout(resolve, 500));

	handler.remove();
	script.remove();
	document.removeEventListener('securitypolicyviolation', note);
	document.addEventListener('securitypolicyviolation', noteOurOwn);
	return { ran: window.__yadoriGuard ?? null, didReachOutside, refusedBy: [...refusedBy].sort(), refusedOfOurOwn: refusedEarlier };
}
