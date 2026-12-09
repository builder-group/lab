import { cn } from '../lib/cn';

/*
 * The one look for choosing among a few, macOS 27's segmented control and Safari's tab bar without glass: a track on the
 * control fill, at its place's control height, a capsule in a bar, and its options as plates inside it, each
 * `--group-inset` in from the track's edge with its corner less the inset. The current one is raised, on its own fill
 * with a plate's shadow and its label in the label color; the others keep their label in the secondary tone and take a
 * fill under the pointer that is half the current one's, `fill-current-hover`, on the same plate, so a hovered option
 * never reads as the current one. No accent: blue stays for on, checked, focused and selected. Plates are pseudo
 * elements, so hover and the current option never move anything. `SegmentedControl` picks a value with it, `Tab` and
 * `TabTrack` switch what a pane shows, and `WINDOW_TAB` is the window's own tabs on it.
 */
export const TRACK =
	'bg-fill-control inline-flex h-(--control-h) shrink-0 items-stretch rounded-(--control-radius)';

export const TRACK_ITEM = cn(
	'relative isolate inline-flex shrink-0 items-center justify-center gap-1.5 rounded-(--control-radius) px-[calc(var(--control-px)-2px)] text-sm font-normal whitespace-nowrap transition-colors duration-100 outline-none select-none',
	"before:absolute before:inset-(--group-inset) before:-z-1 before:rounded-[calc(var(--control-radius)-var(--group-inset))] before:transition-colors before:duration-100 before:content-['']",
	'text-muted not-data-selected:hover:text-base-content not-data-selected:hover:before:bg-fill-current-hover not-data-selected:active:before:bg-fill-hover',
	'data-selected:text-base-content data-selected:before:bg-fill-raised data-selected:before:shadow-plate',
	// A glyph beside the label at its place's control icon, as a button's, unless it sets its own; a page's icon in a
	// window tab keeps its own box
	"[&>svg]:[--icon-stroke:var(--control-icon-stroke)] [&>svg:not([class*='size-'])]:size-(--control-icon)",
	'focus-visible:outline-ring-inset [&_svg]:pointer-events-none [&_svg]:shrink-0',
	'disabled:text-disabled data-disabled:text-disabled disabled:pointer-events-none'
);
