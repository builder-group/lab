import { specificationSections, type SpecSection, type SystemSpecification } from './spec';

// Layout for the handover PDF, in points on A4.

type Pdf = InstanceType<typeof import('jspdf').jsPDF>;
type Rgb = [number, number, number];

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const HEADER_LINE = 56;
const FOOTER_SPACE = 56;
const WIDTH = PAGE_WIDTH - MARGIN * 2;
const INK: Rgb = [17, 24, 39];
const MUTED: Rgb = [107, 114, 128];
const FAINT: Rgb = [156, 163, 175];
const RULE: Rgb = [229, 231, 235];
const ACCENT: Rgb = [37, 99, 235];
const LABEL_WIDTH = 170;
const ROW_HEIGHT = 18;

const DISCLAIMER =
	'This document is a design specification only. Final installation must be carried out by a competent person and verified against all relevant local regulations (e.g. BS 7671, BS EN 1648-2, NEC Article 551). All ratings, fuse sizes and cable selections must be cross-checked on site.';
const FOOTER = 'For installation by competent persons only - verify all values on site.';

export interface SpecDocument {
	documentTitle: string;
	clientName: string;
	projectName: string;
	jobReference: string;
	revision: string;
	date: string;
	preparedBy: string;
	projectInfo: string;
	designerNotes: string;
	organisationName: string;
	contactName: string;
	email: string;
	phone: string;
	website: string;
	logo?: string;
}

const setText = (pdf: Pdf, color: Rgb): void => {
	pdf.setTextColor(color[0], color[1], color[2]);
};
const setDraw = (pdf: Pdf, color: Rgb): void => {
	pdf.setDrawColor(color[0], color[1], color[2]);
};
const setFill = (pdf: Pdf, color: Rgb): void => {
	pdf.setFillColor(color[0], color[1], color[2]);
};

// The built-in PDF fonts cover Latin-1, and jsPDF garbles the rest.
const printable = (text: string): string =>
	text
		.replace(/[\u202F\u00A0]/gu, ' ')
		.replace(/[–—]/g, '-')
		.replace(/[→↔]/g, '-')
		.replace(/[₀-₉]/g, (digit) => String(digit.charCodeAt(0) - 8320))
		.replace(/²/g, '2')
		.replace(/[^\x20-\xFF]/g, '');

function drawHeader(pdf: Pdf, doc: SpecDocument): void {
	const baseline = HEADER_LINE - 24;
	let x = MARGIN;
	if (doc.logo) {
		try {
			const format = doc.logo.startsWith('data:image/png') ? 'PNG' : 'JPEG';
			const tall = HEADER_LINE - 14;
			const properties = pdf.getImageProperties(doc.logo);
			const ratio = properties.width / properties.height;
			const width = 60 / ratio <= tall ? 60 : tall * ratio;
			const height = 60 / ratio <= tall ? 60 / ratio : tall;
			pdf.addImage(doc.logo, format, MARGIN, Math.max(8, (HEADER_LINE - height) / 2), width, height, undefined, 'FAST');
			x = MARGIN + width + 10;
		} catch {
			// A logo jsPDF can't read is left out, as it isn't worth losing the document for.
		}
	}
	pdf.setFont('helvetica', 'bold');
	pdf.setFontSize(10);
	setText(pdf, INK);
	pdf.text(printable(doc.organisationName), x, baseline + 4);
	pdf.setFont('helvetica', 'normal');
	pdf.setFontSize(8);
	setText(pdf, MUTED);
	const contact = [doc.contactName, doc.email, doc.phone, doc.website].filter(Boolean).join(' · ');
	if (contact) pdf.text(printable(contact), x, baseline + 16);
	pdf.setFont('helvetica', 'bold');
	pdf.setFontSize(9);
	setText(pdf, ACCENT);
	pdf.text('SYSTEM SPECIFICATION', PAGE_WIDTH - MARGIN, baseline + 4, { align: 'right' });
	pdf.setFont('helvetica', 'normal');
	pdf.setFontSize(8);
	setText(pdf, MUTED);
	const reference = [doc.jobReference && `Ref ${doc.jobReference}`, doc.revision && `Rev ${doc.revision}`, doc.date].filter(Boolean).join(' · ');
	if (reference) pdf.text(printable(reference), PAGE_WIDTH - MARGIN, baseline + 16, { align: 'right' });
	setDraw(pdf, RULE);
	pdf.setLineWidth(0.5);
	pdf.line(MARGIN, HEADER_LINE, PAGE_WIDTH - MARGIN, HEADER_LINE);
}

function drawCover(pdf: Pdf, doc: SpecDocument): void {
	drawHeader(pdf, doc);
	let y = 180;
	const title = printable(doc.documentTitle || 'System Specification');
	setText(pdf, INK);
	pdf.setFont('helvetica', 'bold');
	let size = 28;
	pdf.setFontSize(size);
	let lines = pdf.splitTextToSize(title, WIDTH) as string[];
	while (lines.length > 2 && size > 18) {
		size -= 2;
		pdf.setFontSize(size);
		lines = pdf.splitTextToSize(title, WIDTH) as string[];
	}
	pdf.text(lines, MARGIN, y);
	const titleHeight = lines.length * (size + 4);
	pdf.setFont('helvetica', 'normal');
	pdf.setFontSize(11);
	setText(pdf, MUTED);
	pdf.text('Technical handover document', MARGIN, y + titleHeight - 6);
	y += titleHeight + 50;
	setDraw(pdf, RULE);
	setFill(pdf, [249, 250, 251]);
	pdf.setLineWidth(0.5);
	pdf.roundedRect(MARGIN, y, WIDTH, 160, 6, 6, 'FD');
	const pad = 20;
	const column = (WIDTH - pad * 3) / 2;
	const field = (label: string, value: string, x: number, at: number): void => {
		pdf.setFont('helvetica', 'bold');
		pdf.setFontSize(7.5);
		setText(pdf, MUTED);
		pdf.text(label.toUpperCase(), x, at);
		pdf.setFont('helvetica', 'normal');
		pdf.setFontSize(11);
		setText(pdf, INK);
		pdf.text(printable(value) || '-', x, at + 14);
	};
	let row = y + 28;
	field('Client', doc.clientName, MARGIN + pad, row);
	field('Project', doc.projectName, MARGIN + pad + column + pad, row);
	row += 44;
	field('Reference', doc.jobReference, MARGIN + pad, row);
	field('Revision', doc.revision || '1.0', MARGIN + pad + column + pad, row);
	row += 44;
	field('Date', doc.date, MARGIN + pad, row);
	field('Prepared by', doc.preparedBy, MARGIN + pad + column + pad, row);
	y += 184;
	if (doc.projectInfo) {
		pdf.setFont('helvetica', 'bold');
		pdf.setFontSize(8);
		setText(pdf, MUTED);
		pdf.text('PROJECT NOTES', MARGIN, y);
		pdf.setFont('helvetica', 'normal');
		pdf.setFontSize(10);
		setText(pdf, INK);
		pdf.text(pdf.splitTextToSize(printable(doc.projectInfo), WIDTH) as string[], MARGIN, y + 16);
	}
	const boxTop = PAGE_HEIGHT - FOOTER_SPACE - 90;
	setFill(pdf, [254, 252, 232]);
	setDraw(pdf, [253, 230, 138]);
	pdf.roundedRect(MARGIN, boxTop, WIDTH, 60, 4, 4, 'FD');
	pdf.setFont('helvetica', 'bold');
	pdf.setFontSize(8);
	setText(pdf, [120, 53, 15]);
	pdf.text('Important', MARGIN + 12, boxTop + 16);
	pdf.setFont('helvetica', 'normal');
	setText(pdf, [146, 64, 14]);
	pdf.text(pdf.splitTextToSize(DISCLAIMER, WIDTH - 24) as string[], MARGIN + 12, boxTop + 30);
}

interface Cursor {
	y: number;
}

function ensureRoom(pdf: Pdf, cursor: Cursor, needed: number, doc: SpecDocument): void {
	if (cursor.y + needed > PAGE_HEIGHT - FOOTER_SPACE - 8) {
		pdf.addPage();
		drawHeader(pdf, doc);
		cursor.y = HEADER_LINE + 18;
	}
}

function drawSection(pdf: Pdf, section: SpecSection, cursor: Cursor, doc: SpecDocument): void {
	ensureRoom(pdf, cursor, 50, doc);
	pdf.setFont('helvetica', 'bold');
	pdf.setFontSize(13);
	setText(pdf, INK);
	pdf.text(section.title, MARGIN, cursor.y);
	setDraw(pdf, ACCENT);
	pdf.setLineWidth(1.2);
	pdf.line(MARGIN, cursor.y + 4, MARGIN + 28, cursor.y + 4);
	cursor.y += 18;
	pdf.setFontSize(9.5);
	const valueWidth = WIDTH - LABEL_WIDTH - 12;
	section.lines.forEach((line, index) => {
		pdf.setFont('helvetica', 'bold');
		const value = pdf.splitTextToSize(printable(line.value || '-'), valueWidth) as string[];
		const height = ROW_HEIGHT + (value.length - 1) * 11;
		ensureRoom(pdf, cursor, height + 2, doc);
		if (index % 2 === 0) {
			setFill(pdf, [249, 250, 251]);
			pdf.rect(MARGIN - 4, cursor.y - 12, WIDTH + 8, height, 'F');
		}
		pdf.setFont('helvetica', 'normal');
		setText(pdf, MUTED);
		pdf.text(line.label, MARGIN, cursor.y);
		pdf.setFont('helvetica', 'bold');
		setText(pdf, INK);
		pdf.text(value, MARGIN + LABEL_WIDTH, cursor.y);
		cursor.y += height;
	});
	if (section.notes?.length) {
		ensureRoom(pdf, cursor, 30, doc);
		cursor.y += 6;
		setFill(pdf, [239, 246, 255]);
		pdf.setFontSize(8);
		const wrapped = section.notes.map((note) => pdf.splitTextToSize(`- ${printable(note)}`, WIDTH) as string[]);
		const height = 22 + wrapped.reduce((sum, lines) => sum + lines.length * 11, 0);
		pdf.rect(MARGIN - 4, cursor.y - 4, WIDTH + 8, height, 'F');
		pdf.setFont('helvetica', 'bold');
		setText(pdf, ACCENT);
		pdf.text('NOTES', MARGIN, cursor.y + 8);
		pdf.setFont('helvetica', 'normal');
		setText(pdf, INK);
		let at = cursor.y + 22;
		for (const lines of wrapped) {
			pdf.text(lines, MARGIN, at);
			at += lines.length * 11;
		}
		cursor.y = at + 4;
	}
	cursor.y += 14;
}

/** The finished document. It has a cover, the sections, then any designer notes. */
export async function buildSpecPdf(spec: SystemSpecification, doc: SpecDocument): Promise<Blob> {
	const { jsPDF } = await import('jspdf');
	const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
	pdf.setProperties({ title: doc.documentTitle || 'System Specification', creator: 'Wireframed' });
	drawCover(pdf, doc);
	pdf.addPage();
	drawHeader(pdf, doc);
	const cursor: Cursor = { y: HEADER_LINE + 18 };
	for (const section of specificationSections(spec)) drawSection(pdf, section, cursor, doc);
	if (doc.designerNotes.trim()) {
		ensureRoom(pdf, cursor, 80, doc);
		pdf.setFont('helvetica', 'bold');
		pdf.setFontSize(13);
		setText(pdf, INK);
		pdf.text('Designer Notes', MARGIN, cursor.y);
		setDraw(pdf, ACCENT);
		pdf.setLineWidth(1.2);
		pdf.line(MARGIN, cursor.y + 4, MARGIN + 28, cursor.y + 4);
		cursor.y += 22;
		pdf.setFont('helvetica', 'normal');
		pdf.setFontSize(10);
		setText(pdf, INK);
		for (const line of pdf.splitTextToSize(printable(doc.designerNotes), WIDTH) as string[]) {
			ensureRoom(pdf, cursor, 14, doc);
			pdf.text(line, MARGIN, cursor.y);
			cursor.y += 13;
		}
	}
	const pages = pdf.getNumberOfPages();
	for (let page = 1; page <= pages; page++) {
		pdf.setPage(page);
		setDraw(pdf, RULE);
		pdf.setLineWidth(0.5);
		pdf.line(MARGIN, PAGE_HEIGHT - FOOTER_SPACE, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - FOOTER_SPACE);
		pdf.setFont('helvetica', 'normal');
		pdf.setFontSize(7.5);
		setText(pdf, FAINT);
		pdf.text(FOOTER, MARGIN, PAGE_HEIGHT - FOOTER_SPACE + 24);
		pdf.text(`Page ${page} of ${pages}`, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - FOOTER_SPACE + 24, { align: 'right' });
	}
	return pdf.output('blob');
}
