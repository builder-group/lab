/**
 * Which floating bar shows when several want to, `FloatingBar`'s `priority`: the mode the person entered over what it
 * hides, then what they selected, then what waits for them, the most pressing first
 */
export const BAR_PRIORITY = {
	/** An old version shown in place of the page, which hides everything else on it */
	version: 40,
	/** Selected rows in a database */
	selection: 30,
	/** The open page changed on this Mac and on another device */
	conflict: 20,
	/** A text as typed isn't in its file, such as a database's YAML that doesn't read */
	problem: 10
} as const;
