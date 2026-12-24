import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
  ImageRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  Footer,
  PageNumber,
  LineNumberRestartFormat,
  UnderlineType,
  Math as DocxMath,
} from 'docx';
import { diffWordsWithSpace } from 'diff';
import type { LiteratureItem } from '../../types';
import {
  type CitationStyleId,
  formatInlineCitationLabel,
  formatBibliographyRuns,
} from '../../utils/citationEngine';
import {
  analyzeManuscriptHtml,
  resolveManuscriptHtmlForOutput,
  extractResolvedPlainText,
} from './manuscriptUtils';
import { buildWordDisplayEquation, latexToDocxMath } from './latexToOmml';

export interface ManuscriptExportOptions {
  title: string;
  authors?: string;
  subtitle?: string;
  html: string;
  literatureMap: Map<number, LiteratureItem>;
  citationStyle: CitationStyleId;
  lineSpacing: 1.15 | 1.5 | 2.0;
  fontFamily: 'Times New Roman' | 'Arial' | 'Calibri' | 'Yu Mincho';
  fontSizePt: 10.5 | 11 | 12;
  showLineNumbers: boolean;
  showPageNumbers: boolean;
  includeReferences: boolean;
  lightweightImages: boolean;
}

export interface MarkedUpExportOptions extends Omit<ManuscriptExportOptions, 'html'> {
  oldLabel: string;
  newLabel: string;
  oldHtml: string;
  newHtml: string;
  showDeletions: boolean;
}

interface LoadedImageInfo {
  dataUrl: string;
  uint8: Uint8Array;
  type: 'png' | 'jpg';
  width: number;
  height: number;
}

/**
 * Fetches an image and optionally compresses it on an offscreen Canvas
 * so PDF and DOCX exports stay lightweight without losing readability.
 */
async function loadImageForExport(src: string, lightweight: boolean): Promise<LoadedImageInfo | null> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const loaded = await new Promise<HTMLImageElement>((resolve, reject) => {
      img.onload = () => resolve(img);
      img.onerror = (e) => reject(e);
      img.src = src;
    });

    const origW = loaded.naturalWidth || 600;
    const origH = loaded.naturalHeight || 400;
    const maxDim = lightweight ? 1000 : 1800;
    const scale = Math.min(1, maxDim / Math.max(origW, origH));
    const targetW = Math.max(1, Math.round(origW * scale));
    const targetH = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // White background so transparent PNGs compress cleanly to JPEG in lightweight mode
    if (lightweight) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(loaded, 0, 0, targetW, targetH);

    const mime = lightweight ? 'image/jpeg' : 'image/png';
    const quality = lightweight ? 0.74 : 0.92;
    const dataUrl = canvas.toDataURL(mime, quality);
    const base64 = dataUrl.split(',')[1] || '';
    const binary = atob(base64);
    const uint8 = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      uint8[i] = binary.charCodeAt(i);
    }

    return {
      dataUrl,
      uint8,
      type: lightweight ? 'jpg' : 'png',
      width: targetW,
      height: targetH,
    };
  } catch (err) {
    console.warn('[ManuscriptExport] Failed to load image:', src, err);
    return null;
  }
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFileName(name: string): string {
  return (name || 'manuscript')
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
    .replace(/\s+/g, '_')
    .substring(0, 80);
}

interface InlineFormatState {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  sup?: boolean;
  sub?: boolean;
  color?: string;
}

function normalizeHexColor(cssColor?: string): string | undefined {
  if (!cssColor) return undefined;
  const trimmed = cssColor.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.slice(1).toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    return (
      trimmed[1]! + trimmed[1]! + trimmed[2]! + trimmed[2]! + trimmed[3]! + trimmed[3]!
    ).toUpperCase();
  }
  const rgbMatch = trimmed.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
  if (rgbMatch) {
    const hex = [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
      .map(v => Math.max(0, Math.min(255, parseInt(v!, 10))).toString(16).padStart(2, '0'))
      .join('');
    return hex.toUpperCase();
  }
  return undefined;
}

/**
 * Builds the publication-ready native .docx file and returns it as a Blob
 * (used both for direct download and for syncing to Local Folder / Google Drive).
 */
export async function generateManuscriptDocxBlob(options: ManuscriptExportOptions): Promise<Blob> {
  const {
    title,
    authors,
    subtitle,
    html,
    literatureMap,
    citationStyle,
    lineSpacing,
    fontFamily,
    fontSizePt,
    showLineNumbers,
    showPageNumbers,
    includeReferences,
    lightweightImages,
  } = options;

  const analysis = analyzeManuscriptHtml(html, literatureMap, citationStyle);
  const halfPtSize = Math.round(fontSizePt * 2);
  const lineTwips = Math.round(lineSpacing * 240);

  const parser = new DOMParser();
  const docDom = parser.parseFromString(`<div>${html}</div>`, 'text/html');
  const root = docDom.body.firstElementChild as HTMLElement;

  const children: Array<Paragraph | Table> = [];

  // Title block
  if (title.trim()) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { after: 160, line: Math.round(1.25 * 240) },
        children: [
          new TextRun({
            text: title.trim(),
            bold: true,
            size: Math.round((fontSizePt + 5) * 2),
            font: fontFamily,
            color: '111827',
          }),
        ],
      })
    );
  }

  if (authors?.trim()) {
    children.push(
      new Paragraph({
        spacing: { after: 120, line: Math.round(1.3 * 240) },
        children: [
          new TextRun({
            text: authors.trim(),
            size: halfPtSize,
            font: fontFamily,
            color: '374151',
          }),
        ],
      })
    );
  }

  if (subtitle?.trim()) {
    children.push(
      new Paragraph({
        spacing: { after: 200, line: Math.round(1.3 * 240) },
        children: [
          new TextRun({
            text: subtitle.trim(),
            italics: true,
            size: Math.round((fontSizePt - 1) * 2),
            font: fontFamily,
            color: '4B5563',
          }),
        ],
      })
    );
  }

  const collectInlineRuns = (node: Node, fmt: InlineFormatState = {}): Array<TextRun | DocxMath> => {
    const runs: Array<TextRun | DocxMath> = [];
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || '';
      if (text) {
        runs.push(
          new TextRun({
            text,
            bold: fmt.bold,
            italics: fmt.italic,
            underline: fmt.underline ? { type: UnderlineType.SINGLE } : undefined,
            strike: fmt.strike,
            superScript: fmt.sup,
            subScript: fmt.sub,
            color: fmt.color,
            font: fontFamily,
            size: halfPtSize,
          })
        );
      }
      return runs;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return runs;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    if (tag === 'BR') {
      runs.push(new TextRun({ break: 1 }));
      return runs;
    }

    // Smart Citation node
    if (tag === 'SPAN' && el.getAttribute('data-type') === 'citation') {
      const raw = el.getAttribute('data-lit-ids') || '';
      const ids = raw
        .split(',')
        .map(s => parseInt(s.trim(), 10))
        .filter(n => !Number.isNaN(n) && n > 0);
      const label = formatInlineCitationLabel(ids, analysis.idToSeqMap, literatureMap, citationStyle);
      runs.push(
        new TextRun({
          text: label.text,
          superScript: label.isSuperscript,
          italics: label.isItalic || fmt.italic,
          bold: fmt.bold,
          font: fontFamily,
          size: halfPtSize,
        })
      );
      return runs;
    }

    // Cross-reference node (supports both Figures/Tables and Equations)
    if (tag === 'SPAN' && el.getAttribute('data-type') === 'cross-ref') {
      const targetId = el.getAttribute('data-target-fig-id') || '';
      const fig = analysis.figureMap.get(targetId);
      const eq = analysis.equationMap.get(targetId);
      runs.push(
        new TextRun({
          text: fig ? fig.shortLabel : eq ? eq.shortLabel : '[Ref?]',
          bold: fmt.bold,
          italics: fmt.italic,
          font: fontFamily,
          size: halfPtSize,
        })
      );
      return runs;
    }

    // Inline Word-editable OMML equation node
    if (tag === 'SPAN' && el.getAttribute('data-type') === 'math-inline') {
      const latex = el.getAttribute('data-latex') || el.textContent || '';
      if (latex.trim()) {
        runs.push(latexToDocxMath(latex));
      }
      return runs;
    }

    const nextFmt: InlineFormatState = { ...fmt };
    if (tag === 'STRONG' || tag === 'B') nextFmt.bold = true;
    if (tag === 'EM' || tag === 'I') nextFmt.italic = true;
    if (tag === 'U') nextFmt.underline = true;
    if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') nextFmt.strike = true;
    if (tag === 'SUP') nextFmt.sup = true;
    if (tag === 'SUB') nextFmt.sub = true;
    if (el.style?.color) {
      const hex = normalizeHexColor(el.style.color);
      if (hex) nextFmt.color = hex;
    }

    el.childNodes.forEach(child => {
      runs.push(...collectInlineRuns(child, nextFmt));
    });
    return runs;
  };

  const getAlignment = (el: HTMLElement) => {
    const ta = (el.style?.textAlign || '').toLowerCase();
    if (ta === 'center') return AlignmentType.CENTER;
    if (ta === 'right') return AlignmentType.RIGHT;
    if (ta === 'justify') return AlignmentType.JUSTIFIED;
    return AlignmentType.LEFT;
  };

  const processBlockElement = async (el: HTMLElement) => {
    const tag = el.tagName.toUpperCase();

    // Display Word-editable OMML equation block
    if (tag === 'DIV' && el.getAttribute('data-type') === 'math-block') {
      const eqId = el.getAttribute('data-eq-id') || '';
      const latex = el.getAttribute('data-latex') || el.textContent || '';
      const eq = analysis.equationMap.get(eqId);
      const eqNumber = eq?.numbered && eq.number > 0 ? eq.number : null;
      children.push(
        buildWordDisplayEquation({
          latex,
          eqNumber,
          fontFamily,
          halfPtSize,
        })
      );
      return;
    }

    if (/^H[1-4]$/.test(tag)) {
      const lvl = parseInt(tag[1]!, 10);
      const headingMap: Record<number, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = {
        1: HeadingLevel.HEADING_1,
        2: HeadingLevel.HEADING_2,
        3: HeadingLevel.HEADING_3,
        4: HeadingLevel.HEADING_4,
      };
      const sizeBonus = lvl === 1 ? 3 : lvl === 2 ? 2 : lvl === 3 ? 1 : 0;
      const text = (el.textContent || '').trim();
      children.push(
        new Paragraph({
          heading: headingMap[lvl],
          alignment: getAlignment(el),
          spacing: { before: 240, after: 100, line: lineTwips },
          children: [
            new TextRun({
              text,
              bold: true,
              font: fontFamily,
              size: Math.round((fontSizePt + sizeBonus) * 2),
              color: '111827',
            }),
          ],
        })
      );
      return;
    }

    if (tag === 'FIGURE' && el.getAttribute('data-type') === 'figure-block') {
      const figId = el.getAttribute('data-fig-id') || '';
      const fig = analysis.figureMap.get(figId);
      const src = el.getAttribute('data-src') || '';
      const caption = el.getAttribute('data-caption') || '';
      const widthPct = Math.max(30, Math.min(100, Number(el.getAttribute('data-width')) || 85));

      if (src) {
        const imgInfo = await loadImageForExport(src, lightweightImages);
        if (imgInfo) {
          const maxDocxWidth = Math.round((580 * widthPct) / 100);
          const ratio = imgInfo.height / imgInfo.width;
          const w = Math.min(maxDocxWidth, imgInfo.width);
          const h = Math.round(w * ratio);
          children.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 160, after: 80 },
              children: [
                new ImageRun({
                  data: imgInfo.uint8,
                  type: imgInfo.type,
                  transformation: { width: w, height: h },
                }),
              ],
            })
          );
        }
      }

      children.push(
        new Paragraph({
          spacing: { after: 200, line: Math.round(1.25 * 240) },
          children: [
            new TextRun({
              text: `${fig?.fullLabel || 'Figure'}. `,
              bold: true,
              font: fontFamily,
              size: Math.round((fontSizePt - 1) * 2),
            }),
            new TextRun({
              text: caption,
              font: fontFamily,
              size: Math.round((fontSizePt - 1) * 2),
            }),
          ],
        })
      );
      return;
    }

    if (tag === 'IMG') {
      const src = el.getAttribute('src') || '';
      if (src) {
        const imgInfo = await loadImageForExport(src, lightweightImages);
        if (imgInfo) {
          const w = Math.min(500, imgInfo.width);
          const h = Math.round((w * imgInfo.height) / imgInfo.width);
          children.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 120, after: 120 },
              children: [
                new ImageRun({
                  data: imgInfo.uint8,
                  type: imgInfo.type,
                  transformation: { width: w, height: h },
                }),
              ],
            })
          );
        }
      }
      return;
    }

    if (tag === 'UL' || tag === 'OL') {
      const items = Array.from(el.children).filter(c => c.tagName.toUpperCase() === 'LI');
      items.forEach((li, idx) => {
        const runs = collectInlineRuns(li);
        const prefix = tag === 'OL' ? `${idx + 1}. ` : '• ';
        children.push(
          new Paragraph({
            indent: { left: 420, hanging: 220 },
            spacing: { after: 60, line: lineTwips },
            children: [
              new TextRun({ text: prefix, font: fontFamily, size: halfPtSize }),
              ...runs,
            ],
          })
        );
      });
      return;
    }

    if (tag === 'BLOCKQUOTE') {
      const runs = collectInlineRuns(el, { italic: true, color: '4B5563' });
      children.push(
        new Paragraph({
          indent: { left: 540 },
          border: {
            left: { color: '9CA3AF', space: 8, style: BorderStyle.SINGLE, size: 12 },
          },
          spacing: { before: 100, after: 100, line: lineTwips },
          children: runs,
        })
      );
      return;
    }

    if (tag === 'TABLE') {
      const trEls = Array.from(el.querySelectorAll('tr'));
      if (trEls.length > 0) {
        const rows = trEls.map(tr => {
          const cellEls = Array.from(tr.children).filter(
            c => c.tagName.toUpperCase() === 'TD' || c.tagName.toUpperCase() === 'TH'
          );
          return new TableRow({
            children: cellEls.map(cell => {
              const isHeader = cell.tagName.toUpperCase() === 'TH';
              const cellRuns = collectInlineRuns(cell, { bold: isHeader });
              return new TableCell({
                shading: isHeader ? { fill: 'F1F5F9' } : undefined,
                margins: { top: 80, bottom: 80, left: 110, right: 110 },
                children: [
                  new Paragraph({
                    spacing: { line: Math.round(1.15 * 240) },
                    children: cellRuns.length > 0 ? cellRuns : [new TextRun({ text: '', font: fontFamily, size: halfPtSize })],
                  }),
                ],
              });
            }),
          });
        });
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows,
          })
        );
        children.push(new Paragraph({ spacing: { after: 120 } }));
      }
      return;
    }

    if (tag === 'HR') {
      children.push(
        new Paragraph({
          border: { bottom: { color: 'CBD5E1', space: 1, style: BorderStyle.SINGLE, size: 6 } },
          spacing: { before: 120, after: 120 },
        })
      );
      return;
    }

    // Default paragraph (check if it wraps an <img> directly)
    const directImgs = Array.from(el.querySelectorAll('img'));
    if (directImgs.length > 0 && !(el.textContent || '').trim()) {
      for (const imgEl of directImgs) {
        await processBlockElement(imgEl as HTMLElement);
      }
      return;
    }

    const runs = collectInlineRuns(el);
    children.push(
      new Paragraph({
        alignment: getAlignment(el),
        spacing: { after: 120, line: lineTwips },
        children: runs,
      })
    );
  };

  for (const child of Array.from(root.children)) {
    await processBlockElement(child as HTMLElement);
  }

  // Append References section automatically if citations exist
  if (includeReferences && analysis.bibliographyItems.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 320, after: 120, line: lineTwips },
        children: [
          new TextRun({
            text: 'References',
            bold: true,
            font: fontFamily,
            size: Math.round((fontSizePt + 2) * 2),
            color: '111827',
          }),
        ],
      })
    );

    for (const item of analysis.bibliographyItems) {
      if (item.lit) {
        const bibRuns = formatBibliographyRuns(item.displayNum, item.lit, citationStyle);
        children.push(
          new Paragraph({
            indent: { left: 360, hanging: 360 },
            spacing: { after: 80, line: Math.round(1.25 * 240) },
            children: bibRuns.map(
              r =>
                new TextRun({
                  text: r.text,
                  bold: r.bold,
                  italics: r.italic,
                  color: r.link ? '2563EB' : '111827',
                  font: fontFamily,
                  size: Math.round((fontSizePt - 0.5) * 2),
                })
            ),
          })
        );
      } else {
        children.push(
          new Paragraph({
            indent: { left: 360, hanging: 360 },
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: item.markdown,
                italics: true,
                color: 'B91C1C',
                font: fontFamily,
                size: Math.round((fontSizePt - 0.5) * 2),
              }),
            ],
          })
        );
      }
    }
  }

  const docxDoc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 }, // 1 inch margins
          },
          ...(showLineNumbers
            ? {
                lineNumbers: {
                  countBy: 1,
                  restart: LineNumberRestartFormat.CONTINUOUS,
                },
              }
            : {}),
        },
        footers: showPageNumbers
          ? {
              default: new Footer({
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                      new TextRun({ children: [PageNumber.CURRENT], font: fontFamily, size: 20, color: '6B7280' }),
                      new TextRun({ text: ' / ', font: fontFamily, size: 20, color: '6B7280' }),
                      new TextRun({ children: [PageNumber.TOTAL_PAGES], font: fontFamily, size: 20, color: '6B7280' }),
                    ],
                  }),
                ],
              }),
            }
          : undefined,
        children,
      },
    ],
  });

  return Packer.toBlob(docxDoc);
}

/**
 * Exports the manuscript to a publication-ready native .docx file and triggers browser download.
 */
export async function exportManuscriptToDocx(options: ManuscriptExportOptions): Promise<void> {
  const blob = await generateManuscriptDocxBlob(options);
  downloadBlob(blob, `${sanitizeFileName(options.title)}.docx`);
}

/**
 * Exports a Revise Marked-up Manuscript (.docx) highlighting word-level changes
 * between an older version and a newer version (red underline for additions, red strikethrough for deletions).
 */
export async function exportMarkedUpDiffToDocx(options: MarkedUpExportOptions): Promise<void> {
  const {
    title,
    authors,
    oldLabel,
    newLabel,
    oldHtml,
    newHtml,
    literatureMap,
    citationStyle,
    lineSpacing,
    fontFamily,
    fontSizePt,
    showLineNumbers,
    showPageNumbers,
    includeReferences,
    showDeletions,
  } = options;

  const halfPtSize = Math.round(fontSizePt * 2);
  const lineTwips = Math.round(lineSpacing * 240);

  const oldPlain = extractResolvedPlainText(oldHtml, literatureMap, citationStyle);
  const newPlain = extractResolvedPlainText(newHtml, literatureMap, citationStyle);
  const analysisNew = analyzeManuscriptHtml(newHtml, literatureMap, citationStyle);

  const oldParas = oldPlain.split(/\n{2,}/);
  const newParas = newPlain.split(/\n{2,}/);
  const diffs = diffWordsWithSpace(oldParas.join('\n\n'), newParas.join('\n\n'));

  const children: Paragraph[] = [
    new Paragraph({
      spacing: { after: 100 },
      children: [
        new TextRun({
          text: `${title} — Marked-up Revision (${oldLabel} → ${newLabel})`,
          bold: true,
          size: Math.round((fontSizePt + 3) * 2),
          font: fontFamily,
          color: '111827',
        }),
      ],
    }),
  ];

  if (authors?.trim()) {
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [
          new TextRun({ text: authors.trim(), size: halfPtSize, font: fontFamily, color: '374151' }),
        ],
      })
    );
  }

  // Legend
  children.push(
    new Paragraph({
      spacing: { after: 200 },
      border: { bottom: { color: 'CBD5E1', space: 6, style: BorderStyle.SINGLE, size: 6 } },
      children: [
        new TextRun({ text: 'Legend: ', bold: true, size: 18, font: fontFamily, color: '4B5563' }),
        new TextRun({
          text: 'Added text',
          color: 'DC2626',
          underline: { type: UnderlineType.SINGLE },
          size: 18,
          font: fontFamily,
        }),
        ...(showDeletions
          ? [
              new TextRun({ text: '   |   ', size: 18, font: fontFamily, color: '9CA3AF' }),
              new TextRun({
                text: 'Deleted text',
                color: '991B1B',
                strike: true,
                size: 18,
                font: fontFamily,
              }),
            ]
          : []),
      ],
    })
  );

  // Convert diff stream into paragraphs split by double newlines
  let currentRuns: TextRun[] = [];
  const flushPara = () => {
    if (currentRuns.length > 0) {
      children.push(
        new Paragraph({
          spacing: { after: 140, line: lineTwips },
          children: currentRuns,
        })
      );
      currentRuns = [];
    }
  };

  for (const part of diffs) {
    if (part.removed && !showDeletions) continue;
    const segments = part.value.split(/\n{2,}/);
    segments.forEach((seg, idx) => {
      if (idx > 0) flushPara();
      const cleaned = seg.replace(/\n/g, ' ');
      if (!cleaned) return;
      if (part.added) {
        currentRuns.push(
          new TextRun({
            text: cleaned,
            color: 'DC2626',
            underline: { type: UnderlineType.SINGLE },
            font: fontFamily,
            size: halfPtSize,
          })
        );
      } else if (part.removed) {
        currentRuns.push(
          new TextRun({
            text: cleaned,
            color: '991B1B',
            strike: true,
            font: fontFamily,
            size: halfPtSize,
          })
        );
      } else {
        currentRuns.push(
          new TextRun({
            text: cleaned,
            color: '111827',
            font: fontFamily,
            size: halfPtSize,
          })
        );
      }
    });
  }
  flushPara();

  if (includeReferences && analysisNew.bibliographyItems.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 300, after: 120 },
        children: [
          new TextRun({
            text: 'References',
            bold: true,
            font: fontFamily,
            size: Math.round((fontSizePt + 2) * 2),
          }),
        ],
      })
    );
    for (const item of analysisNew.bibliographyItems) {
      if (item.lit) {
        const bibRuns = formatBibliographyRuns(item.displayNum, item.lit, citationStyle);
        children.push(
          new Paragraph({
            indent: { left: 360, hanging: 360 },
            spacing: { after: 80, line: Math.round(1.25 * 240) },
            children: bibRuns.map(
              r =>
                new TextRun({
                  text: r.text,
                  bold: r.bold,
                  italics: r.italic,
                  font: fontFamily,
                  size: Math.round((fontSizePt - 0.5) * 2),
                })
            ),
          })
        );
      }
    }
  }

  const docxDoc = new Document({
    sections: [
      {
        properties: {
          page: { margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
          ...(showLineNumbers
            ? { lineNumbers: { countBy: 1, restart: LineNumberRestartFormat.CONTINUOUS } }
            : {}),
        },
        footers: showPageNumbers
          ? {
              default: new Footer({
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                      new TextRun({ children: [PageNumber.CURRENT], font: fontFamily, size: 20, color: '6B7280' }),
                    ],
                  }),
                ],
              }),
            }
          : undefined,
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(docxDoc);
  downloadBlob(blob, `${sanitizeFileName(title)}_marked_up_${sanitizeFileName(oldLabel)}_to_${sanitizeFileName(newLabel)}.docx`);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates an ultra-lightweight vector PDF using an isolated print iframe.
 * - Text stays 100% vector (crisp, selectable, searchable, tens of KB).
 * - Embedded images are optionally downscaled/JPEG-compressed to keep total PDF size tiny.
 * - Supports both normal manuscript and Marked-up revision diff output.
 */
export async function exportLightweightPdf(
  options: ManuscriptExportOptions & {
    markedUp?: { oldLabel: string; newLabel: string; oldHtml: string; showDeletions: boolean };
  }
): Promise<void> {
  const {
    title,
    authors,
    subtitle,
    html,
    literatureMap,
    citationStyle,
    lineSpacing,
    fontFamily,
    fontSizePt,
    showLineNumbers,
    showPageNumbers,
    includeReferences,
    lightweightImages,
    markedUp,
  } = options;

  let bodyHtml = '';
  let bibliographyItems: ReturnType<typeof analyzeManuscriptHtml>['bibliographyItems'] = [];

  if (markedUp) {
    const oldPlain = extractResolvedPlainText(markedUp.oldHtml, literatureMap, citationStyle);
    const newPlain = extractResolvedPlainText(html, literatureMap, citationStyle);
    const analysisNew = analyzeManuscriptHtml(html, literatureMap, citationStyle);
    bibliographyItems = analysisNew.bibliographyItems;

    const diffs = diffWordsWithSpace(oldPlain, newPlain);
    const paraChunks: string[] = [];
    let currentChunk = '';
    for (const part of diffs) {
      if (part.removed && !markedUp.showDeletions) continue;
      const segs = part.value.split(/\n{2,}/);
      segs.forEach((seg, idx) => {
        if (idx > 0) {
          if (currentChunk.trim()) paraChunks.push(`<p>${currentChunk}</p>`);
          currentChunk = '';
        }
        const safe = escapeHtml(seg.replace(/\n/g, ' '));
        if (!safe) return;
        if (part.added) {
          currentChunk += `<ins class="diff-add">${safe}</ins>`;
        } else if (part.removed) {
          currentChunk += `<del class="diff-del">${safe}</del>`;
        } else {
          currentChunk += safe;
        }
      });
    }
    if (currentChunk.trim()) paraChunks.push(`<p>${currentChunk}</p>`);

    bodyHtml = `
      <div class="diff-banner">
        <strong>Marked-up Revision:</strong> ${escapeHtml(markedUp.oldLabel)} &rarr; ${escapeHtml(markedUp.newLabel)}
        <span style="margin-left:16px;">
          <ins class="diff-add">Added text</ins>
          ${markedUp.showDeletions ? '&nbsp;&nbsp;<del class="diff-del">Deleted text</del>' : ''}
        </span>
      </div>
      ${paraChunks.join('\n')}
    `;
  } else {
    const resolved = resolveManuscriptHtmlForOutput(html, literatureMap, citationStyle);
    bibliographyItems = resolved.analysis.bibliographyItems;
    let processedHtml = resolved.resolvedHtml;

    // Optionally optimize/compress embedded images for lightweight PDF
    if (lightweightImages) {
      const parser = new DOMParser();
      const dom = parser.parseFromString(`<div>${processedHtml}</div>`, 'text/html');
      const imgs = Array.from(dom.querySelectorAll('img'));
      for (const imgEl of imgs) {
        const src = imgEl.getAttribute('src');
        if (src) {
          const info = await loadImageForExport(src, true);
          if (info) {
            imgEl.setAttribute('src', info.dataUrl);
          }
        }
      }
      processedHtml = (dom.body.firstElementChild as HTMLElement).innerHTML;
    }

    bodyHtml = processedHtml;
  }

  const referencesHtml =
    includeReferences && bibliographyItems.length > 0
      ? `
        <section class="ms-references">
          <h2>References</h2>
          <div class="ref-list">
            ${bibliographyItems.map(item => `<div class="ref-item">${item.html}</div>`).join('\n')}
          </div>
        </section>
      `
      : '';

  const cssFont =
    fontFamily === 'Times New Roman'
      ? '"Times New Roman", "Yu Mincho", "Hiragino Mincho ProN", serif'
      : fontFamily === 'Yu Mincho'
      ? '"Yu Mincho", "Hiragino Mincho ProN", "Times New Roman", serif'
      : fontFamily === 'Arial'
      ? 'Arial, "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif'
      : 'Calibri, "Segoe UI", "Yu Gothic", sans-serif';

  // Collect KaTeX stylesheet links/styles from current document so PDF equations render identically offline
  const katexStyleTags = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .filter(node => {
      if (node.tagName === 'LINK') {
        const href = (node as HTMLLinkElement).href || '';
        return href.includes('katex') || href.includes('/assets/');
      }
      return (node.textContent || '').includes('.katex');
    })
    .map(node => node.outerHTML)
    .join('\n');

  const printDocumentHtml = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title || 'Manuscript')}</title>
  ${katexStyleTags}
  <style>
    @page {
      size: A4 portrait;
      margin: 22mm 20mm 22mm ${showLineNumbers ? '24mm' : '20mm'};
      ${
        showPageNumbers
          ? `@bottom-center { content: counter(page) " / " counter(pages); font-size: 9pt; color: #6b7280; font-family: ${cssFont}; }`
          : ''
      }
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #111827;
      font-family: ${cssFont};
      font-size: ${fontSizePt}pt;
      line-height: ${lineSpacing};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .ms-title {
      font-size: ${fontSizePt + 5}pt;
      font-weight: 700;
      line-height: 1.25;
      margin: 0 0 8px 0;
      color: #0f172a;
    }
    .ms-authors {
      font-size: ${fontSizePt}pt;
      color: #334155;
      margin: 0 0 6px 0;
      line-height: 1.35;
    }
    .ms-subtitle {
      font-size: ${fontSizePt - 1}pt;
      font-style: italic;
      color: #475569;
      margin: 0 0 18px 0;
      line-height: 1.35;
    }
    .ms-body {
      counter-reset: msline;
    }
    h1 { font-size: ${fontSizePt + 3}pt; margin: 18px 0 8px 0; page-break-after: avoid; }
    h2 { font-size: ${fontSizePt + 2}pt; margin: 16px 0 6px 0; page-break-after: avoid; }
    h3 { font-size: ${fontSizePt + 1}pt; margin: 12px 0 4px 0; page-break-after: avoid; }
    h4 { font-size: ${fontSizePt}pt; margin: 10px 0 4px 0; page-break-after: avoid; }
    p {
      margin: 0 0 10px 0;
      text-align: justify;
      orphans: 3;
      widows: 3;
    }
    ${
      showLineNumbers
        ? `
      .ms-body p, .ms-body h1, .ms-body h2, .ms-body h3, .ms-body li {
        position: relative;
        counter-increment: msline;
      }
      .ms-body p::before, .ms-body h1::before, .ms-body h2::before, .ms-body h3::before, .ms-body li::before {
        content: counter(msline);
        position: absolute;
        left: -14mm;
        top: 0;
        width: 10mm;
        text-align: right;
        font-size: 8pt;
        font-family: ui-monospace, monospace;
        color: #94a3b8;
        font-weight: 400;
      }
      `
        : ''
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 12px 0;
      font-size: ${Math.max(9, fontSizePt - 1)}pt;
      line-height: 1.3;
      page-break-inside: avoid;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 5px 8px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #f1f5f9;
      font-weight: 600;
    }
    blockquote {
      border-left: 3px solid #94a3b8;
      margin: 10px 0;
      padding: 4px 12px;
      color: #475569;
      font-style: italic;
    }
    img {
      max-width: 100%;
      height: auto;
      page-break-inside: avoid;
    }
    figure.ms-print-figure {
      margin: 14px auto;
      page-break-inside: avoid;
    }
    .ms-print-equation {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin: 12px 0;
      page-break-inside: avoid;
    }
    .ms-print-equation-body {
      flex: 1;
      text-align: center;
      overflow: hidden;
    }
    .ms-print-equation-num {
      min-width: 36px;
      text-align: right;
      font-size: ${fontSizePt}pt;
      color: #111827;
    }
    .ms-print-math-inline {
      display: inline;
    }
    .ms-references {
      margin-top: 24px;
      padding-top: 12px;
      border-top: 1px solid #cbd5e1;
    }
    .ms-references h2 {
      margin-top: 0;
    }
    .ref-item {
      font-size: ${Math.max(8.5, fontSizePt - 1)}pt;
      line-height: 1.35;
      margin-bottom: 6px;
      padding-left: 18px;
      text-indent: -18px;
    }
    .ref-item a {
      color: #2563eb;
      text-decoration: none;
    }
    .diff-banner {
      background: #fef2f2;
      border: 1px solid #fecaca;
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 16px;
      font-size: 9.5pt;
      color: #7f1d1d;
    }
    ins.diff-add {
      color: #dc2626;
      text-decoration: underline;
      background: #fef2f2;
    }
    del.diff-del {
      color: #991b1b;
      text-decoration: line-through;
      background: #fee2e2;
    }
  </style>
</head>
<body>
  ${title ? `<div class="ms-title">${escapeHtml(title)}</div>` : ''}
  ${authors ? `<div class="ms-authors">${escapeHtml(authors)}</div>` : ''}
  ${subtitle ? `<div class="ms-subtitle">${escapeHtml(subtitle)}</div>` : ''}
  <main class="ms-body">
    ${bodyHtml}
  </main>
  ${referencesHtml}
</body>
</html>`;

  // Use an isolated hidden iframe for crisp native vector PDF output
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!iframeDoc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    throw new Error('PDF印刷フレームの作成に失敗しました');
  }

  iframeDoc.open();
  iframeDoc.write(printDocumentHtml);
  iframeDoc.close();

  // Wait for images to finish decoding
  await new Promise<void>(resolve => {
    const imgs = Array.from(iframeDoc.querySelectorAll('img'));
    if (imgs.length === 0) {
      setTimeout(resolve, 150);
      return;
    }
    let settled = 0;
    const done = () => {
      settled++;
      if (settled >= imgs.length) setTimeout(resolve, 150);
    };
    imgs.forEach(img => {
      if (img.complete) done();
      else {
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    });
    setTimeout(resolve, 2500);
  });

  iframe.contentWindow.focus();
  iframe.contentWindow.print();

  setTimeout(() => {
    if (document.body.contains(iframe)) {
      document.body.removeChild(iframe);
    }
  }, 5000);
}
