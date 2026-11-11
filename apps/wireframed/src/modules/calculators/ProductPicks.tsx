import React from 'react';
import { inputClass } from '@/components/ui';
import { loadComponentLibrary, loadPalette, type ComponentLibrary } from '@/modules/catalog';
import { brandCounts, brandLabel, pickKey, visiblePicks, type RankedPick } from './logic/picks';
import { Tile } from './shell';

const libraries = new Map<string, Promise<ComponentLibrary | null>>();

function libraryFor(componentId: string): Promise<ComponentLibrary | null> {
	let library = libraries.get(componentId);
	if (!library) {
		library = loadComponentLibrary(componentId).catch(() => null);
		libraries.set(componentId, library);
	}
	return library;
}

async function artworkFor(componentId: string, modelId: string): Promise<string | null> {
	const library = await libraryFor(componentId);
	const shape = library?.models.find((model) => model.id === modelId)?.resolved?.shape;
	if (shape) return shape;
	const palette = await loadPalette().catch(() => []);
	return palette.find((entry) => entry.id === componentId)?.shape ?? null;
}

function DevicePicture(props: { componentId: string; modelId: string; brand: string }) {
	const { componentId, modelId, brand } = props;
	const [shape, setShape] = React.useState<string | null>(null);
	React.useEffect(() => {
		let cancelled = false;
		void artworkFor(componentId, modelId).then((found) => {
			if (!cancelled) setShape(found);
		});
		return () => {
			cancelled = true;
		};
	}, [componentId, modelId]);
	return (
		<span className="border-border bg-background flex h-13 w-13 shrink-0 items-center justify-center rounded border p-1">
			{shape ? (
				<img src={`/shapes/${shape}.svg`} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />
			) : (
				<span aria-hidden className="text-muted-foreground font-display text-lg font-semibold">
					{brandLabel(brand).charAt(0)}
				</span>
			)}
		</span>
	);
}

export interface PicksState<T extends RankedPick['entry']> {
	brand: string;
	setBrand: (brand: string) => void;
	list: RankedPick<T>[];
	selected: RankedPick<T> | null;
	select: (pick: RankedPick<T>) => void;
}

/** The brand filter and chosen pick over a ranked list. With `autoSelect`, the closest fit starts chosen. */
export function useProductPicks<T extends RankedPick['entry']>(ranked: RankedPick<T>[], options: { autoSelect?: boolean } = {}): PicksState<T> {
	const { autoSelect = true } = options;
	const [chosenBrand, setChosenBrand] = React.useState('all');
	const [selectedKey, setSelectedKey] = React.useState<string | null>(null);
	const brand = chosenBrand !== 'all' && !ranked.some((pick) => pick.entry.brand === chosenBrand) ? 'all' : chosenBrand;
	const list = React.useMemo(() => visiblePicks(ranked, brand, selectedKey), [ranked, brand, selectedKey]);
	const selected = list.find((pick) => pickKey(pick) === selectedKey) ?? (autoSelect ? list[0] : undefined) ?? null;
	return {
		brand,
		setBrand: (next) => {
			setChosenBrand(next);
			setSelectedKey(null);
		},
		list,
		selected,
		select: (pick) => setSelectedKey(pickKey(pick))
	};
}

export function ProductPicks<T extends RankedPick['entry']>(props: {
	title: React.ReactNode;
	ranked: RankedPick<T>[];
	state: PicksState<T>;
	empty: React.ReactNode;
	/** One more tile after the picks. */
	children?: React.ReactNode;
}) {
	const { title, ranked, state, empty, children } = props;
	const brands = brandCounts(ranked);
	const total = ranked.length;
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
				<span className="text-muted-foreground text-xs font-medium">{title}</span>
				{brands.length > 1 ? (
					<label className="flex items-center gap-1.5 text-xs">
						<span className="text-muted-foreground">Brand</span>
						<select value={state.brand} onChange={(event) => state.setBrand(event.target.value)} className={`${inputClass} w-auto`}>
							<option value="all">All brands ({total})</option>
							{brands.map(({ brand, count }) => (
								<option key={brand} value={brand}>
									{brandLabel(brand)} ({count})
								</option>
							))}
						</select>
					</label>
				) : null}
			</div>
			{state.list.length > 0 ? (
				<>
					<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
						{state.list.map((pick) => (
							<Tile
								key={pickKey(pick)}
								selected={!!state.selected && pickKey(state.selected) === pickKey(pick)}
								onSelect={() => state.select(pick)}
								picture={<DevicePicture componentId={pick.entry.componentId} modelId={pick.modelId} brand={pick.entry.brand} />}
								overline={
									<>
										{brandLabel(pick.entry.brand)}
										{pick.best ? <span className="text-primary"> · closest fit</span> : null}
									</>
								}
								value={pick.headline}
								caption={pick.entry.name}
								meta={pick.note}
							/>
						))}
						{children}
					</div>
					<p className="text-muted-foreground text-xs">
						Closest fit of {total} {total === 1 ? 'model that suits' : 'models that suit'} this. Figures are the makers', from Wireframed's parts catalogue. Check the current
						datasheet before you buy. A listing is not an endorsement.
					</p>
				</>
			) : (
				<>
					<p className="text-muted-foreground text-xs">{empty}</p>
					{children ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{children}</div> : null}
				</>
			)}
		</div>
	);
}
