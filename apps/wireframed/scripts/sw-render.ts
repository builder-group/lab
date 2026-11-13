const PLACEHOLDER = /__BUILD_[A-Z_]*__/;

/**
 * Fills in the offline worker's template. Each placeholder is a quoted string in the template, so
 * it can't be confused with a mention in a comment, and it stays valid to lint. A placeholder that
 * survives would stop the worker from starting and leave the app with no offline at all, so that
 * fails the build here instead.
 */
export function renderServiceWorker(template: string, build: { id: string; files: string[] }): string {
	const files = JSON.stringify(build.files);
	const worker = template
		.replaceAll("'__BUILD_ID__'", () => JSON.stringify(build.id))
		.replaceAll("'__BUILD_FILES__'", () => files);
	const left = PLACEHOLDER.exec(worker);
	if (left) throw new Error(`The offline worker's template still has ${left[0]} after filling it in.`);
	return worker;
}
