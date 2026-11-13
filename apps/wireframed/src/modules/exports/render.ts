import { LAYERS } from './scene';
import { buildPdf } from '@/modules/costs/pdf';
import { storedCurrency } from '@/modules/costs/estimate';
import type { DiagramDoc, Rect, TitleBlock } from '@/modules/diagram/types';
import { getOrganisation, type Organisation } from '@/modules/organisation';
import { getViewSettings } from '@/modules/editor/viewSettings';
import { buildDiagramScene, type DrawingView } from './drawing';
import { sceneToDxf } from './dxf';
import { ExportCancelled, joinTiles, renderRaster, type RasterProgress } from './paint';
import { longEdgePixels, orientedSize, QUALITIES, SHEETS, type Orientation } from './paper';
import { drawnWidthMm } from './raster';
import type { Scene, SceneItem } from './scene';
import { FILE_KINDS, type SaveResult, type SaveTarget } from './save';
import { sceneToSvg, withPlainColours } from './svg-writer';
import { DEFAULT_WATERMARK_OPACITY, titleBlockItems, watermarkItem, type TitleBlockCompany } from './title-block';

export type DrawingFormat = 'pdf' | 'png' | 'svg' | 'dxf';

export const isVectorFormat = (format: DrawingFormat): boolean => format === 'svg' || format === 'dxf';

export interface ExportRequest {
	format: DrawingFormat;
	name: string;
	doc: DiagramDoc;
	frame: Rect;
	/** A sheet from paper.json, or null for no paper size. */
	sheetId: string | null;
	orientation: Orientation;
	/** Used when there's no sheet. */
	qualityId: string;
	includeGrid: boolean;
	titleBlock: TitleBlock | null;
	company: TitleBlockCompany | null;
	includePartsList: boolean;
	date?: Date;
}

export const companyFromOrganisation = (organisation: Organisation | null): TitleBlockCompany | null =>
	organisation
		? {
				name: organisation.name,
				contactName: organisation.contactName,
				email: organisation.email,
				phone: organisation.phone,
				website: organisation.website,
				address: organisation.address,
				registrationNumber: organisation.registrationNumber,
				...(organisation.logo ? { logo: organisation.logo } : {})
			}
		: null;

export async function loadCompany(): Promise<TitleBlockCompany | null> {
	try {
		return companyFromOrganisation(await getOrganisation());
	} catch {
		return null;
	}
}

/** Adds the sheet's own furniture to a drawing: the logo behind it, the title block over it. */
export function withSheetFurniture(scene: Scene, request: Pick<ExportRequest, 'name' | 'titleBlock' | 'company' | 'date'>): Scene {
	const { titleBlock, company, name } = request;
	if (!titleBlock) return scene;
	const items: SceneItem[] = [...scene.items];
	if (titleBlock.logoWatermark && company?.logo) {
		// In front of the background and grid, behind everything drawn.
		const behind = items.findIndex((item) => item.layer !== 'WF-BACKGROUND' && item.layer !== 'WF-GRID');
		const watermark = watermarkItem(company.logo, scene.bounds, titleBlock.watermarkOpacity ?? DEFAULT_WATERMARK_OPACITY);
		items.splice(behind < 0 ? items.length : behind, 0, watermark);
	}
	items.push(...titleBlockItems({ name, titleBlock, company, date: request.date ?? new Date() }, scene.bounds));
	if (titleBlock.showWatermark) {
		const size = Math.max(10, scene.bounds.width * 0.012);
		items.push({ kind: 'text', layer: LAYERS.titleBlock, x: scene.bounds.x + size, y: scene.bounds.y + scene.bounds.height - size, text: 'Built with Wireframed', size, color: '#8a8a8a' });
	}
	return { ...scene, items };
}

export function currentDrawingView(): DrawingView {
	const view = getViewSettings();
	return {
		showNames: view.componentNameMode === 'always',
		showSpecs: view.componentSpecsMode === 'always',
		showWireLabels: view.showWireLabels,
		showWireNumbers: view.showWireNumbers,
		wireLabelSize: view.wireLabelFontSize,
		wireLengthLabel: view.wireLengthLabel,
		portRadius: view.portRadius,
		portLabelStyle: view.portLabelStyle,
		showWiredPortLabels: view.showWiredPortLabels
	};
}

export const buildExportScene = async (request: ExportRequest): Promise<Scene> =>
	withSheetFurniture(await buildDiagramScene(request.doc, { bounds: request.frame, includeGrid: request.includeGrid, view: currentDrawingView() }), request);

export interface ExportResult {
	result: SaveResult;
	summary: string;
}

const sizeLabel = (bytes: number): string =>
	bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;

/** Millimetres per drawing unit, when a sheet gives the drawing a real size. */
export function sheetUnitScale(frame: Rect, sheet: { widthMm: number; heightMm: number } | null): number | undefined {
	if (!sheet) return undefined;
	return Math.min(sheet.widthMm / frame.width, sheet.heightMm / frame.height);
}

export interface ExportControls {
	save: SaveTarget;
	signal?: AbortSignal;
	onStage?: (stage: string) => void;
	onProgress?: (progress: RasterProgress) => void;
}

export async function runExport(request: ExportRequest, controls: ExportControls): Promise<ExportResult> {
	const { format, frame, name, doc, sheetId, orientation } = request;
	const { save, signal, onStage, onProgress } = controls;
	const check = (): void => {
		if (signal?.aborted) throw new ExportCancelled();
	};
	const sheetEntry = SHEETS.find((candidate) => candidate.id === sheetId);
	const sheet = sheetEntry ? orientedSize(sheetEntry, orientation) : null;
	onStage?.('Tracing the diagram');
	const scene = await buildExportScene(request);
	check();
	const finish = async (blob: Blob, summary: string): Promise<ExportResult> => {
		check();
		return { result: await save(blob), summary };
	};
	const quality = QUALITIES.find((candidate) => candidate.id === request.qualityId);
	const raster = { ...(signal ? { signal } : {}), ...(onProgress ? { onProgress } : {}) };
	switch (format) {
		case 'svg': {
			onStage?.('Writing SVG');
			const display = sheet ? { width: `${sheet.widthMm}mm`, height: `${sheet.heightMm}mm` } : undefined;
			const svg = withPlainColours(sceneToSvg(scene, display ? { displaySize: display } : {}));
			const blob = new Blob([svg], { type: FILE_KINDS.svg.mime });
			return finish(blob, `Exported as SVG, ${sizeLabel(blob.size)}`);
		}
		case 'dxf': {
			onStage?.('Writing DXF');
			const unitScale = sheetUnitScale(frame, sheet);
			const written = sceneToDxf(scene, unitScale ? { unitScale } : {});
			const blob = new Blob([written.dxf], { type: FILE_KINDS.dxf.mime });
			return finish(blob, `Exported as DXF, ${written.entities} entities, ${sizeLabel(blob.size)}`);
		}
		case 'png': {
			const rendered = await renderRaster(scene, {
				format: 'png',
				...(sheet ? { pageWidthMm: drawnWidthMm(sheet.widthMm, 'png') } : quality ? { targetLongPx: longEdgePixels(quality) } : {}),
				...raster
			});
			check();
			onStage?.('Joining the image');
			const blob = await joinTiles(rendered);
			if (!blob) throw new Error(`This browser can't hold a ${rendered.width}x${rendered.height} px image. Choose a smaller sheet.`);
			return finish(blob, `Exported as PNG, ${rendered.width} x ${rendered.height} px, ${sizeLabel(blob.size)}`);
		}
		case 'pdf': {
			const built = await buildPdf(
				{
					name,
					doc,
					scene,
					sheet,
					...(quality && !sheet ? { targetLongPx: longEdgePixels(quality) } : {}),
					includePartsList: request.includePartsList,
					currency: storedCurrency()
				},
				raster
			);
			return finish(built.blob, `Exported as PDF at ${built.dpi} DPI, ${sizeLabel(built.blob.size)}`);
		}
	}
}
