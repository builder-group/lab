/**
 * How long a page waits after typing pauses before it saves, the page editor and Markdown mode alike. On a long page,
 * placing a save's answer redraws every block below the edit, so saves between keys would hold up the keys.
 */
export const TYPING_SAVE_MS = 300;
