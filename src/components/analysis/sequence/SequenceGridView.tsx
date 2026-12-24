import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, BookmarkPlus, ArrowRight, ArrowLeft, Dna, Sparkles, Plus, Replace, Trash2, Check, X, Languages, Search } from 'lucide-react';
import type {
  PrimerBindingHit,
  RestrictionSiteHit,
  SelectionRange,
  SeqAnnotation,
  SequenceTopology,
  SequenceType,
} from './sequenceTypes';
import {
  calcDnaMolecularWeight,
  calcGcPercent,
  calcNearestNeighborTm,
  cleanDna,
  cleanProtein,
  CODON_TABLE,
  complementDna,
  extractSubsequence,
  reverseComplementDna,
  type SequenceEditOperation,
  type SequenceSearchMatch,
} from './bioinformaticsEngine';

interface SequenceGridViewProps {
  sequence: string;
  seqType: SequenceType;
  topology: SequenceTopology;
  annotations: SeqAnnotation[];
  restrictionSites: RestrictionSiteHit[];
  primerHits: PrimerBindingHit[];
  searchMatches: SequenceSearchMatch[];
  selection: SelectionRange | null;
  showComplement: boolean;
  translationFrame: 0 | 1 | 2 | 3; // 0 = off, 1..3 = frame
  showRestrictionSites: boolean;
  uniqueCuttersOnly: boolean;
  onSelectRange: (range: SelectionRange | null) => void;
  onCreateAnnotationFromSelection: () => void;
  onCreateTranslationAnnotation?: (payload: {
    start: number;
    end: number;
    strand: 1 | -1;
    frames: Array<1 | 2 | 3>;
    name: string;
  }) => void;
  onCreatePrimerFromSelection: (strand: 1 | -1) => void;
  onEditSelection: (operation: SequenceEditOperation, inputText?: string) => void;
  onTranslateSelectionToProtein?: (dnaSubseq: string) => void;
  onRunBlast?: (payload: {
    sequence: string;
    seqType: 'dna' | 'protein';
    program: 'blastn' | 'blastp' | 'blastx';
    label: string;
  }) => void;
  onCopyText: (text: string, label: string) => void;
}

const CHARS_PER_ROW = 60;
const CHAR_WIDTH_PX = 10;
const GROUP_GAP_PX = 8;
const TOP_STRAND_H = 20;
const INTER_STRAND_GAP = 4;
const BOT_STRAND_H = 20;

function getCharLeftX(offset: number): number {
  return offset * CHAR_WIDTH_PX + Math.floor(offset / 10) * GROUP_GAP_PX;
}

function getRowWidthPx(sliceLen: number): number {
  if (sliceLen <= 0) return 0;
  return getCharLeftX(sliceLen - 1) + CHAR_WIDTH_PX;
}

/**
 * X coordinate of a 1-based cut boundary (cut occurs immediately BEFORE base `cutPos1`).
 * Valid range for a row is [rowStart, rowEnd + 1].
 */
function getCutBoundaryX(cutPos1: number, rowStart: number, sliceLen: number): number {
  const offset = cutPos1 - rowStart;
  if (offset <= 0) return 0.5;
  if (offset >= sliceLen) return getRowWidthPx(sliceLen) - 0.5;
  if (offset % 10 === 0) {
    return getCharLeftX(offset) - GROUP_GAP_PX / 2;
  }
  return getCharLeftX(offset);
}

/**
 * Returns 1-based recognition spans [start, end] for a restriction hit (handles circular wrap).
 */
function getRecognitionSpans(
  hit: RestrictionSiteHit,
  seqLen: number,
  isCircular: boolean
): Array<{ start: number; end: number }> {
  const start = hit.position;
  const rawEnd = start + hit.enzyme.site.length - 1;
  if (rawEnd <= seqLen) {
    return [{ start, end: rawEnd }];
  }
  if (isCircular) {
    return [
      { start, end: seqLen },
      { start: 1, end: rawEnd - seqLen },
    ];
  }
  return [{ start, end: seqLen }];
}

const AA_THREE_LETTER: Record<string, string> = {
  A: 'Ala', R: 'Arg', N: 'Asn', D: 'Asp', C: 'Cys',
  E: 'Glu', Q: 'Gln', G: 'Gly', H: 'His', I: 'Ile',
  L: 'Leu', K: 'Lys', M: 'Met', F: 'Phe', P: 'Pro',
  S: 'Ser', T: 'Thr', W: 'Trp', Y: 'Tyr', V: 'Val',
  '*': 'Stop', X: 'Xaa',
};

interface RowCodonCell {
  codonIndex: number; // 1-based aa index
  codon: string;
  aa: string;
  codonStart: number; // 1-based min genomic coord
  codonEnd: number;   // 1-based max genomic coord
  visStart: number;   // clipped to [rowStart, rowEnd]
  visEnd: number;     // clipped to [rowStart, rowEnd]
  showLabel: boolean; // true on the row containing the codon's center base
}

function computeRowTranslationCodons(
  sequence: string,
  annStartRaw: number,
  annEndRaw: number,
  strand: 1 | -1,
  frame: 1 | 2 | 3,
  rowStart: number,
  rowEnd: number,
  aaOffset = 0
): RowCodonCell[] {
  const s = Math.max(1, Math.min(annStartRaw, annEndRaw));
  const e = Math.min(sequence.length, Math.max(annStartRaw, annEndRaw));
  if (e - s + 1 < 3) return [];

  const frameOff = frame - 1;
  const cells: RowCodonCell[] = [];

  if (strand === 1) {
    const firstCodonStart = s + frameOff;
    if (firstCodonStart + 2 > e) return [];
    // Compute first k whose codonEnd >= rowStart
    const minK = Math.max(0, Math.floor((rowStart - 2 - firstCodonStart) / 3));
    for (let k = minK; ; k++) {
      const cStart = firstCodonStart + k * 3;
      const cEnd = cStart + 2;
      if (cEnd > e || cStart > rowEnd) break;
      if (cEnd < rowStart) continue;
      const codon = sequence.slice(cStart - 1, cEnd).toUpperCase().replace(/U/g, 'T');
      const aa = CODON_TABLE[codon] || 'X';
      const midPos = cStart + 1;
      cells.push({
        codonIndex: aaOffset + k + 1,
        codon,
        aa,
        codonStart: cStart,
        codonEnd: cEnd,
        visStart: Math.max(rowStart, cStart),
        visEnd: Math.min(rowEnd, cEnd),
        showLabel: midPos >= rowStart && midPos <= rowEnd,
      });
    }
  } else {
    // Reverse complement translation: 5' starts at e - frameOff and steps left by 3
    const firstCodon5Prime = e - frameOff;
    if (firstCodon5Prime - 2 < s) return [];
    // Codon k covers [cStart, cEnd] = [firstCodon5Prime - k*3 - 2, firstCodon5Prime - k*3]
    // Find range of k overlapping [rowStart, rowEnd]
    const minK = Math.max(0, Math.floor((firstCodon5Prime - 2 - rowEnd) / 3));
    for (let k = minK; ; k++) {
      const cEnd = firstCodon5Prime - k * 3;
      const cStart = cEnd - 2;
      if (cStart < s || cEnd < rowStart) break;
      if (cStart > rowEnd) continue;
      const fwdTriplet = sequence.slice(cStart - 1, cEnd);
      const codon = reverseComplementDna(fwdTriplet).toUpperCase().replace(/U/g, 'T');
      const aa = CODON_TABLE[codon] || 'X';
      const midPos = cStart + 1;
      cells.push({
        codonIndex: aaOffset + k + 1,
        codon,
        aa,
        codonStart: cStart,
        codonEnd: cEnd,
        visStart: Math.max(rowStart, cStart),
        visEnd: Math.min(rowEnd, cEnd),
        showLabel: midPos >= rowStart && midPos <= rowEnd,
      });
    }
  }

  return cells;
}

const SequenceGridViewInner: React.FC<SequenceGridViewProps> = ({
  sequence,
  seqType,
  topology,
  annotations,
  restrictionSites,
  primerHits,
  searchMatches,
  selection,
  showComplement,
  translationFrame,
  showRestrictionSites,
  uniqueCuttersOnly,
  onSelectRange,
  onCreateAnnotationFromSelection,
  onCreateTranslationAnnotation,
  onCreatePrimerFromSelection,
  onEditSelection,
  onTranslateSelectionToProtein,
  onRunBlast,
  onCopyText,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const isCircular = seqType === 'dna' && topology === 'circular';
  const [dragAnchor, setDragAnchor] = useState<number | null>(null);
  const [dragSelection, setDragSelection] = useState<SelectionRange | null>(null);
  const dragSelectionRef = useRef<SelectionRange | null>(null);
  const [inlineEditMode, setInlineEditMode] = useState<'insert_before' | 'insert_after' | 'replace' | null>(null);
  const [inlineEditInput, setInlineEditInput] = useState('');
  const [showTransAnnBar, setShowTransAnnBar] = useState(false);
  const [transAnnStrand, setTransAnnStrand] = useState<1 | -1>(1);
  const [transAnnFrames, setTransAnnFrames] = useState<Array<1 | 2 | 3>>([1, 2, 3]);
  const [transAnnName, setTransAnnName] = useState('');
  const [hoveredSiteKey, setHoveredSiteKey] = useState<string | null>(null);

  // Virtual scroll state
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);
  const rafScrollRef = useRef<number | null>(null);

  // Effective selection uses local dragSelection while dragging so parent tree doesn't re-render per base
  const activeSelection = dragSelection || selection;

  const cleanedInlinePreview = useMemo(() => {
    if (!inlineEditInput) return '';
    return seqType === 'protein' ? cleanProtein(inlineEditInput) : cleanDna(inlineEditInput);
  }, [inlineEditInput, seqType]);

  // Reset inline editor if selection is cleared
  useEffect(() => {
    if (!selection) {
      setInlineEditMode(null);
      setInlineEditInput('');
      setShowTransAnnBar(false);
    }
  }, [selection]);

  const totalRows = Math.ceil(sequence.length / CHARS_PER_ROW);

  // Track viewport height for virtual windowing
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateHeight = () => {
      if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    };
    updateHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, []);

  const handleScroll = useCallback(() => {
    if (rafScrollRef.current !== null) return;
    rafScrollRef.current = requestAnimationFrame(() => {
      rafScrollRef.current = null;
      const el = scrollContainerRef.current;
      if (el) setScrollTop(el.scrollTop);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafScrollRef.current !== null) cancelAnimationFrame(rafScrollRef.current);
    };
  }, []);

  // Global mouseup commits drag selection once to parent (avoids 60fps whole-app re-renders while dragging)
  useEffect(() => {
    if (dragAnchor === null) return;
    const onUp = () => {
      const finalSel = dragSelectionRef.current;
      setDragAnchor(null);
      setDragSelection(null);
      dragSelectionRef.current = null;
      if (finalSel) {
        onSelectRange(finalSel);
      }
    };
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, [dragAnchor, onSelectRange]);

  const filteredSites = useMemo(() => {
    if (!showRestrictionSites || seqType !== 'dna') return [];
    return uniqueCuttersOnly ? restrictionSites.filter(s => s.cutCount === 1) : restrictionSites;
  }, [restrictionSites, showRestrictionSites, uniqueCuttersOnly, seqType]);

  // Precompute full complement once instead of per row on every render
  const fullComplement = useMemo(() => {
    if (seqType !== 'dna' || !showComplement) return '';
    return complementDna(sequence);
  }, [sequence, seqType, showComplement]);

  // Pre-bucket sites, overlay sites, annotations, and primers by row in O(N) for O(1) lookup per visible row
  const rowSitesMap = useMemo(() => {
    const map = new Map<number, RestrictionSiteHit[]>();
    for (const s of filteredSites) {
      const r = Math.floor((s.position - 1) / CHARS_PER_ROW);
      let arr = map.get(r);
      if (!arr) {
        arr = [];
        map.set(r, arr);
      }
      arr.push(s);
    }
    return map;
  }, [filteredSites]);

  const rowOverlaySitesMap = useMemo(() => {
    const map = new Map<number, RestrictionSiteHit[]>();
    if (seqType !== 'dna' || filteredSites.length === 0 || sequence.length === 0) return map;
    const seqLen = sequence.length;
    const addToRow = (r: number, hit: RestrictionSiteHit) => {
      if (r < 0 || r >= totalRows) return;
      let arr = map.get(r);
      if (!arr) {
        arr = [];
        map.set(r, arr);
      }
      if (arr[arr.length - 1] !== hit) arr.push(hit);
    };
    for (const hit of filteredSites) {
      const touched = new Set<number>();
      const spans = getRecognitionSpans(hit, seqLen, isCircular);
      for (const sp of spans) {
        const r0 = Math.floor((sp.start - 1) / CHARS_PER_ROW);
        const r1 = Math.floor((sp.end - 1) / CHARS_PER_ROW);
        for (let r = r0; r <= r1; r++) touched.add(r);
      }
      const addCutRow = (c: number) => {
        if (c >= 1 && c <= seqLen) touched.add(Math.floor((c - 1) / CHARS_PER_ROW));
        if (c > 1 && (c - 1) % CHARS_PER_ROW === 0) touched.add(Math.floor((c - 2) / CHARS_PER_ROW));
      };
      addCutRow(hit.cutTop);
      addCutRow(hit.cutBottom);
      const minCut = Math.min(hit.cutTop, hit.cutBottom);
      const maxCut = Math.max(hit.cutTop, hit.cutBottom);
      if (maxCut - minCut <= 30) {
        const r0 = Math.floor(Math.max(0, minCut - 1) / CHARS_PER_ROW);
        const r1 = Math.floor(Math.min(seqLen - 1, maxCut - 1) / CHARS_PER_ROW);
        for (let r = r0; r <= r1; r++) touched.add(r);
      }
      touched.forEach(r => addToRow(r, hit));
    }
    return map;
  }, [filteredSites, seqType, sequence.length, isCircular, totalRows]);

  const rowAnnsMap = useMemo(() => {
    const map = new Map<number, SeqAnnotation[]>();
    if (annotations.length === 0 || totalRows === 0) return map;
    for (const a of annotations) {
      const s = Math.max(1, Math.min(a.start, a.end));
      const e = Math.min(sequence.length, Math.max(a.start, a.end));
      const r0 = Math.floor((s - 1) / CHARS_PER_ROW);
      const r1 = Math.floor((e - 1) / CHARS_PER_ROW);
      for (let r = r0; r <= r1; r++) {
        let arr = map.get(r);
        if (!arr) {
          arr = [];
          map.set(r, arr);
        }
        arr.push(a);
      }
    }
    return map;
  }, [annotations, sequence.length, totalRows]);

  const rowPrimersMap = useMemo(() => {
    const map = new Map<number, PrimerBindingHit[]>();
    if (primerHits.length === 0 || totalRows === 0) return map;
    for (const p of primerHits) {
      const s = Math.max(1, Math.min(p.start, p.end));
      const e = Math.min(sequence.length, Math.max(p.start, p.end));
      const r0 = Math.floor((s - 1) / CHARS_PER_ROW);
      const r1 = Math.floor((e - 1) / CHARS_PER_ROW);
      for (let r = r0; r <= r1; r++) {
        let arr = map.get(r);
        if (!arr) {
          arr = [];
          map.set(r, arr);
        }
        arr.push(p);
      }
    }
    return map;
  }, [primerHits, sequence.length, totalRows]);

  // Estimate row heights and prefix offsets for smooth virtualized scrolling of 100kb+ sequences
  const rowLayout = useMemo(() => {
    const offsets = new Float64Array(totalRows + 1);
    const hasComp = seqType === 'dna' && showComplement;
    const hasGlobalTrans = seqType === 'dna' && translationFrame > 0;
    const baseRowH = (hasComp ? 44 : 22) + (hasGlobalTrans ? 22 : 0) + 22; // strands + border/margin

    let y = 0;
    for (let r = 0; r < totalRows; r++) {
      offsets[r] = y;
      let h = baseRowH;
      const sites = rowSitesMap.get(r);
      if (sites && sites.length > 0) {
        h += 24 * Math.min(3, Math.ceil(sites.length / 4));
      }
      const anns = rowAnnsMap.get(r);
      if (anns && anns.length > 0) {
        let normalCount = 0;
        for (const a of anns) {
          if (a.type === 'translation' && seqType === 'dna') {
            const fCount = a.translationFrames && a.translationFrames.length > 0 ? a.translationFrames.length : 3;
            h += 28 + fCount * 20;
          } else {
            normalCount++;
          }
        }
        if (normalCount > 0) h += 6 + normalCount * 18;
      }
      const primers = rowPrimersMap.get(r);
      if (primers && primers.length > 0) {
        h += 4 + primers.length * 16;
      }
      y += h;
    }
    offsets[totalRows] = y;
    return { offsets, totalHeight: y };
  }, [totalRows, seqType, showComplement, translationFrame, rowSitesMap, rowAnnsMap, rowPrimersMap]);

  // Scroll smoothly when selection jumps to a row outside current viewport (only on external selection change)
  useEffect(() => {
    if (!selection || dragAnchor !== null) return;
    const el = scrollContainerRef.current;
    if (!el || totalRows === 0) return;
    const targetRow = Math.max(0, Math.min(totalRows - 1, Math.floor((selection.start - 1) / CHARS_PER_ROW)));
    const targetTop = rowLayout.offsets[targetRow] ?? 0;
    const targetBottom = rowLayout.offsets[targetRow + 1] ?? targetTop + 80;
    if (targetTop < el.scrollTop || targetBottom > el.scrollTop + el.clientHeight) {
      el.scrollTo({
        top: Math.max(0, targetTop - Math.floor(el.clientHeight * 0.25)),
        behavior: 'smooth',
      });
    }
  }, [selection?.start, selection?.end, totalRows, rowLayout, dragAnchor]);

  // Compute visible virtual row window [startRow .. endRow] via binary search
  const { startRow, endRow, topSpacerHeight, bottomSpacerHeight } = useMemo(() => {
    if (totalRows === 0) {
      return { startRow: 0, endRow: -1, topSpacerHeight: 0, bottomSpacerHeight: 0 };
    }
    const { offsets, totalHeight } = rowLayout;
    const OVERSCAN = 6;

    // Binary search first row with offsets[r+1] >= scrollTop
    let lo = 0;
    let hi = totalRows - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((offsets[mid + 1] ?? 0) < scrollTop) lo = mid + 1;
      else hi = mid;
    }
    const firstVisible = lo;
    const viewBottom = scrollTop + Math.max(300, viewportHeight);
    let lastVisible = firstVisible;
    while (lastVisible < totalRows - 1 && (offsets[lastVisible + 1] ?? totalHeight) < viewBottom) {
      lastVisible++;
    }

    const sRow = Math.max(0, firstVisible - OVERSCAN);
    const eRow = Math.min(totalRows - 1, lastVisible + OVERSCAN);
    const topH = offsets[sRow] ?? 0;
    const renderedEndY = offsets[eRow + 1] ?? totalHeight;
    const botH = Math.max(0, totalHeight - renderedEndY);

    return {
      startRow: sRow,
      endRow: eRow,
      topSpacerHeight: topH,
      bottomSpacerHeight: botH,
    };
  }, [totalRows, rowLayout, scrollTop, viewportHeight]);

  const isPosSelected = (pos1: number): boolean => {
    if (!activeSelection) return false;
    if (activeSelection.start <= activeSelection.end) {
      return pos1 >= activeSelection.start && pos1 <= activeSelection.end;
    }
    if (isCircular) {
      return pos1 >= activeSelection.start || pos1 <= activeSelection.end;
    }
    return pos1 >= activeSelection.end && pos1 <= activeSelection.start;
  };

  const searchHighlightSet = useMemo(() => {
    const set = new Set<number>();
    for (const m of searchMatches) {
      const s = Math.min(m.start, m.end);
      const e = Math.max(m.start, m.end);
      for (let p = s; p <= e && set.size < 4000; p++) set.add(p);
    }
    return set;
  }, [searchMatches]);

  const selectedSubseq = useMemo(() => {
    if (!activeSelection || !sequence.length) return '';
    return extractSubsequence(sequence, activeSelection.start, activeSelection.end, isCircular);
  }, [activeSelection, sequence, isCircular]);

  const selectionStats = useMemo(() => {
    if (!selectedSubseq) return null;
    if (seqType === 'protein') {
      return {
        length: selectedSubseq.length,
        unit: 'aa',
      };
    }
    return {
      length: selectedSubseq.length,
      unit: 'bp',
      gc: calcGcPercent(selectedSubseq),
      tm: calcNearestNeighborTm(selectedSubseq),
      mw: calcDnaMolecularWeight(selectedSubseq, true),
    };
  }, [selectedSubseq, seqType]);

  const rows = useMemo(() => {
    const list: number[] = [];
    for (let r = startRow; r <= endRow; r++) list.push(r);
    return list;
  }, [startRow, endRow]);

  if (!sequence.length) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-gray-500 p-8">
        {isEn ? 'Enter or import a sequence to view' : '配列を入力またはインポートしてください'}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-[#0b111d] rounded-xl border border-white/10 overflow-hidden">
      {/* Selection Action Bar + Inline Insert/Replace/Delete Editor */}
      {activeSelection && selectionStats && (
        <div className="bg-teal-950/70 border-b border-teal-500/30 text-xs flex-shrink-0">
          <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5 text-teal-100 font-mono">
              <span className="font-bold text-teal-300">
                {activeSelection.start}..{activeSelection.end}
              </span>
              <span>
                {selectionStats.length.toLocaleString()} {selectionStats.unit}
              </span>
              {'gc' in selectionStats && (
                <>
                  <span>GC: {selectionStats.gc}%</span>
                  <span>Tm: {selectionStats.tm}°C</span>
                  <span className="text-gray-400 text-[11px]">
                    {(selectionStats.mw! / 1000).toFixed(1)} kDa
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Direct Sequence Editing: Insert / Replace / Delete */}
              <button
                type="button"
                onClick={() => {
                  setInlineEditMode(prev =>
                    prev === 'insert_after' || prev === 'insert_before' ? null : 'insert_after'
                  );
                  setInlineEditInput('');
                }}
                className={`px-2 py-1 rounded border text-[11px] font-semibold flex items-center gap-1 ${
                  inlineEditMode === 'insert_after' || inlineEditMode === 'insert_before'
                    ? 'bg-emerald-600 border-emerald-300 text-white'
                    : 'bg-emerald-500/20 hover:bg-emerald-500/35 border-emerald-400/40 text-emerald-200'
                }`}
                title={
                  isEn
                    ? 'Insert bases/residues before or after selection (annotation coordinates auto-adjust)'
                    : '選択位置の前または後ろに塩基・アミノ酸を挿入（アノテーション座標は自動追従）'
                }
              >
                <Plus className="w-3 h-3" />
                <span>{isEn ? 'Insert' : '挿入'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (inlineEditMode === 'replace') {
                    setInlineEditMode(null);
                  } else {
                    setInlineEditMode('replace');
                    setInlineEditInput(selectedSubseq.length <= 200 ? selectedSubseq : '');
                  }
                }}
                className={`px-2 py-1 rounded border text-[11px] font-semibold flex items-center gap-1 ${
                  inlineEditMode === 'replace'
                    ? 'bg-sky-600 border-sky-300 text-white'
                    : 'bg-sky-500/20 hover:bg-sky-500/35 border-sky-400/40 text-sky-200'
                }`}
                title={
                  isEn
                    ? 'Replace selected range with another sequence (annotation coordinates auto-adjust)'
                    : '選択範囲を別の配列で置換（アノテーション座標は自動追従）'
                }
              >
                <Replace className="w-3 h-3" />
                <span>{isEn ? 'Replace' : '置換'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const len = selectionStats.length;
                  if (len >= 30) {
                    if (
                      !window.confirm(
                        isEn
                          ? `Delete selected range (${selection.start}..${selection.end}, ${len.toLocaleString()} ${selectionStats.unit})?\n(You can restore it with "Undo" in the top toolbar)`
                          : `選択範囲 (${selection.start}..${selection.end}, ${len.toLocaleString()} ${selectionStats.unit}) を削除しますか？\n（削除後も上部の「元に戻す」で復元できます）`
                      )
                    ) {
                      return;
                    }
                  }
                  setInlineEditMode(null);
                  setInlineEditInput('');
                  onEditSelection('delete');
                }}
                className="px-2 py-1 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-200 text-[11px] font-semibold flex items-center gap-1"
                title={
                  isEn
                    ? 'Delete selected range (annotation coordinates auto-adjust)'
                    : '選択範囲を削除（アノテーション座標は自動追従）'
                }
              >
                <Trash2 className="w-3 h-3" />
                <span>{isEn ? 'Delete' : '削除'}</span>
              </button>

              <div className="h-3.5 w-px bg-white/15 mx-0.5" />

              <button
                type="button"
                onClick={onCreateAnnotationFromSelection}
                className="px-2 py-1 rounded bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-semibold flex items-center gap-1"
              >
                <BookmarkPlus className="w-3 h-3" />
                <span>{isEn ? 'Annotate' : 'アノテーション'}</span>
              </button>
              {seqType === 'dna' && onCreateTranslationAnnotation && (
                <button
                  type="button"
                  onClick={() => {
                    setInlineEditMode(null);
                    setShowTransAnnBar(prev => {
                      const next = !prev;
                      if (next && selection) {
                        setTransAnnName(
                          `Translation (${Math.min(selection.start, selection.end)}..${Math.max(selection.start, selection.end)})`
                        );
                      }
                      return next;
                    });
                  }}
                  className={`px-2 py-1 rounded border text-[11px] font-semibold flex items-center gap-1 ${
                    showTransAnnBar
                      ? 'bg-emerald-600 border-emerald-300 text-white'
                      : 'bg-emerald-500/20 hover:bg-emerald-500/35 border-emerald-400/40 text-emerald-200'
                  }`}
                  title={
                    isEn
                      ? 'Add a 3-frame translation annotation track below the sequence (Fwd/Rev selectable)'
                      : '選択範囲の3つの読み枠（Fwd/Rev選択可）のアミノ酸翻訳を配列下に表示する特殊アノテーションを追加'
                  }
                >
                  <Languages className="w-3 h-3" />
                  <span>{isEn ? '3-Frame Trans' : '3枠翻訳アノテ'}</span>
                </button>
              )}
              {seqType === 'dna' && (
                <>
                  <button
                    type="button"
                    onClick={() => onCreatePrimerFromSelection(1)}
                    className="px-2 py-1 rounded bg-cyan-600/30 hover:bg-cyan-600/50 border border-cyan-400/40 text-cyan-200 text-[11px] font-semibold flex items-center gap-1"
                  >
                    <ArrowRight className="w-3 h-3" />
                    <span>Fwd</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCreatePrimerFromSelection(-1)}
                    className="px-2 py-1 rounded bg-pink-600/30 hover:bg-pink-600/50 border border-pink-400/40 text-pink-200 text-[11px] font-semibold flex items-center gap-1"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    <span>Rev</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(reverseComplementDna(selectedSubseq), isEn ? 'Reverse complement' : '逆相補配列')
                    }
                    className="px-2 py-1 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200 text-[11px] flex items-center gap-1"
                  >
                    <Dna className="w-3 h-3" />
                    <span>RevComp</span>
                  </button>
                  {onTranslateSelectionToProtein && selectedSubseq.length >= 9 && (
                    <button
                      type="button"
                      onClick={() => onTranslateSelectionToProtein(selectedSubseq)}
                      className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[11px] flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{isEn ? 'Save AA' : '翻訳保存'}</span>
                    </button>
                  )}
                  {onRunBlast && selectedSubseq.length >= 11 && (
                    <button
                      type="button"
                      onClick={() =>
                        onRunBlast({
                          sequence: selectedSubseq,
                          seqType: 'dna',
                          program: 'blastn',
                          label: `${selection.start}..${selection.end} (${selectedSubseq.length} bp)`,
                        })
                      }
                      className="px-2 py-1 rounded bg-sky-600/30 hover:bg-sky-600/50 border border-sky-400/45 text-sky-100 text-[11px] font-semibold flex items-center gap-1"
                      title={isEn ? 'Search selected DNA with NCBI BLASTn' : '選択範囲のDNAを NCBI BLASTn で検索'}
                    >
                      <Search className="w-3 h-3" />
                      <span>BLASTn</span>
                    </button>
                  )}
                  {onRunBlast && selectedSubseq.length >= 18 && (
                    <button
                      type="button"
                      onClick={() =>
                        onRunBlast({
                          sequence: selectedSubseq,
                          seqType: 'dna',
                          program: 'blastp',
                          label: `${selection.start}..${selection.end} (Translated AA)`,
                        })
                      }
                      className="px-2 py-1 rounded bg-emerald-600/30 hover:bg-emerald-600/50 border border-emerald-400/45 text-emerald-100 text-[11px] font-semibold flex items-center gap-1"
                      title={
                        isEn
                          ? 'Translate selected DNA to amino acids and run NCBI BLASTp'
                          : '選択範囲をアミノ酸へ自動翻訳して NCBI BLASTp で検索'
                      }
                    >
                      <Search className="w-3 h-3" />
                      <span>{isEn ? 'AA→BLASTp' : '翻訳BLASTp'}</span>
                    </button>
                  )}
                </>
              )}
              {seqType === 'protein' && onRunBlast && selectedSubseq.length >= 6 && (
                <button
                  type="button"
                  onClick={() =>
                    onRunBlast({
                      sequence: selectedSubseq,
                      seqType: 'protein',
                      program: 'blastp',
                      label: `${selection.start}..${selection.end} (${selectedSubseq.length} aa)`,
                    })
                  }
                  className="px-2 py-1 rounded bg-sky-600/30 hover:bg-sky-600/50 border border-sky-400/45 text-sky-100 text-[11px] font-semibold flex items-center gap-1"
                  title={isEn ? 'Search selected amino acids with NCBI BLASTp' : '選択範囲のアミノ酸を NCBI BLASTp で検索'}
                >
                  <Search className="w-3 h-3" />
                  <span>BLASTp</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onCopyText(selectedSubseq, isEn ? 'Selected sequence' : '選択配列')}
                className="px-2 py-1 rounded bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200 text-[11px] flex items-center gap-1"
              >
                <Copy className="w-3 h-3" />
                <span>{isEn ? 'Copy' : 'コピー'}</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectRange(null)}
                className="px-1.5 py-1 rounded text-gray-400 hover:text-white text-[11px]"
              >
                {isEn ? 'Clear' : '解除'}
              </button>
            </div>
          </div>

          {/* Inline 3-Frame Translation Annotation Bar */}
          {showTransAnnBar && seqType === 'dna' && onCreateTranslationAnnotation && (
            <form
              onSubmit={e => {
                e.preventDefault();
                if (!selection) return;
                onCreateTranslationAnnotation({
                  start: Math.min(selection.start, selection.end),
                  end: Math.max(selection.start, selection.end),
                  strand: transAnnStrand,
                  frames: transAnnFrames.length > 0 ? transAnnFrames : [1, 2, 3],
                  name: transAnnName,
                });
                setShowTransAnnBar(false);
                setTransAnnName('');
              }}
              className="px-3 py-2 bg-black/35 border-t border-emerald-500/30 flex flex-wrap items-center gap-2"
            >
              <span className="text-[11px] font-semibold text-emerald-300 whitespace-nowrap">
                {isEn ? '3-Frame Translation Annotation:' : '3枠翻訳アノテーション:'}
              </span>

              {/* Direction selector */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTransAnnStrand(1)}
                  className={`px-2 py-0.5 rounded border text-[10.5px] font-semibold ${
                    transAnnStrand === 1
                      ? 'bg-emerald-600 border-emerald-300 text-white'
                      : 'bg-white/5 border-white/10 text-gray-300 hover:text-white'
                  }`}
                >
                  → Fwd (5&apos;→3&apos;)
                </button>
                <button
                  type="button"
                  onClick={() => setTransAnnStrand(-1)}
                  className={`px-2 py-0.5 rounded border text-[10.5px] font-semibold ${
                    transAnnStrand === -1
                      ? 'bg-purple-600 border-purple-300 text-white'
                      : 'bg-white/5 border-white/10 text-gray-300 hover:text-white'
                  }`}
                >
                  ← Rev (3&apos;→5&apos;)
                </button>
              </div>

              {/* 3 Reading frame toggles */}
              <div className="flex items-center gap-1">
                <span className="text-[10.5px] text-gray-400">{isEn ? 'Frames:' : '読み枠:'}</span>
                {([1, 2, 3] as const).map(f => {
                  const active = transAnnFrames.includes(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => {
                        setTransAnnFrames(prev => {
                          if (prev.includes(f)) {
                            const next = prev.filter(x => x !== f);
                            return next.length > 0 ? next : [f];
                          }
                          return [...prev, f].sort() as Array<1 | 2 | 3>;
                        });
                      }}
                      className={`px-2 py-0.5 rounded border font-mono text-[10.5px] font-semibold ${
                        active
                          ? 'bg-teal-600/80 border-teal-300 text-white'
                          : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                      }`}
                    >
                      {transAnnStrand === 1 ? `+${f}` : `-${f}`}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                value={transAnnName}
                onChange={e => setTransAnnName(e.target.value)}
                placeholder={isEn ? 'Label name (optional)' : 'ラベル名 (任意)'}
                className="flex-1 min-w-[140px] bg-black/50 border border-white/20 rounded-lg px-2 py-1 text-xs text-white placeholder:text-gray-500 outline-none focus:border-emerald-400"
              />

              <button
                type="submit"
                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isEn ? 'Add' : '追加'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTransAnnBar(false)}
                className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          )}

          {/* Inline Insert / Replace Input Bar */}
          {inlineEditMode && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!cleanedInlinePreview) return;
                onEditSelection(inlineEditMode, cleanedInlinePreview);
                setInlineEditMode(null);
                setInlineEditInput('');
              }}
              className="px-3 py-2 bg-black/35 border-t border-teal-500/25 flex flex-wrap items-center gap-2"
            >
              {inlineEditMode === 'replace' ? (
                <span className="text-[11px] font-semibold text-sky-300 whitespace-nowrap">
                  {isEn ? 'Replace' : '置換'} ({selection.start}..{selection.end}, {selectionStats.length}{selectionStats.unit} → {cleanedInlinePreview.length}{selectionStats.unit}):
                </span>
              ) : (
                <div className="flex items-center gap-1 text-[11px]">
                  <span className="font-semibold text-emerald-300">{isEn ? 'Insert at:' : '挿入位置:'}</span>
                  <button
                    type="button"
                    onClick={() => setInlineEditMode('insert_before')}
                    className={`px-2 py-0.5 rounded border text-[10.5px] ${
                      inlineEditMode === 'insert_before'
                        ? 'bg-emerald-600 border-emerald-300 text-white font-semibold'
                        : 'bg-white/5 border-white/10 text-gray-300'
                    }`}
                  >
                    {isEn
                      ? `Before ${Math.min(selection.start, selection.end)}`
                      : `${Math.min(selection.start, selection.end)} の前`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInlineEditMode('insert_after')}
                    className={`px-2 py-0.5 rounded border text-[10.5px] ${
                      inlineEditMode === 'insert_after'
                        ? 'bg-emerald-600 border-emerald-300 text-white font-semibold'
                        : 'bg-white/5 border-white/10 text-gray-300'
                    }`}
                  >
                    {isEn
                      ? `After ${Math.max(selection.start, selection.end)}`
                      : `${Math.max(selection.start, selection.end)} の後`}
                  </button>
                </div>
              )}

              <input
                type="text"
                autoFocus
                value={inlineEditInput}
                onChange={(e) => setInlineEditInput(e.target.value)}
                placeholder={
                  seqType === 'protein'
                    ? isEn
                      ? 'Amino acid sequence to insert/replace (e.g., HHHHHH)'
                      : '挿入/置換するアミノ酸配列 (例: HHHHHH)'
                    : isEn
                    ? 'DNA sequence to insert/replace (e.g., GGTCTCA / ATGC...)'
                    : '挿入/置換するDNA配列 (例: GGTCTCA / ATGC...)'
                }
                className="flex-1 min-w-[200px] bg-black/50 border border-white/20 rounded-lg px-2.5 py-1 font-mono text-xs text-white placeholder:text-gray-500 outline-none focus:border-teal-400"
              />

              <span className="text-[10.5px] font-mono text-gray-400 whitespace-nowrap">
                {isEn ? 'Valid:' : '有効:'} {cleanedInlinePreview.length} {selectionStats.unit}
              </span>

              <button
                type="submit"
                disabled={cleanedInlinePreview.length === 0}
                className="px-3 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-[11px] font-semibold flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {inlineEditMode === 'replace'
                    ? isEn
                      ? 'Apply Replace'
                      : '置換を適用'
                    : isEn
                    ? 'Apply Insert'
                    : '挿入を適用'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setInlineEditMode(null);
                  setInlineEditInput('');
                }}
                className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          )}
        </div>
      )}

      {/* Subtle restriction legend when enzymes are displayed */}
      {filteredSites.length > 0 && (
        <div className="px-3 py-1 bg-white/[0.02] border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[10px] font-sans text-gray-400 flex-shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3.5 h-2 rounded-[2px] bg-sky-400/20 border border-sky-400/70" />
              <span>{isEn ? 'Recognition site (unique cutter)' : '認識配列 (単一切断)'}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3.5 h-2 rounded-[2px] bg-amber-400/20 border border-amber-400/80" />
              <span>{isEn ? 'Recognition site (Type IIS: BsaI/BbsI, etc.)' : '認識配列 (Type IIS: BsaI/BbsI等)'}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <svg width="20" height="12" viewBox="0 0 20 12" className="inline-block">
                <path
                  d="M4 1 L4 6 L16 6 L16 11"
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="1.5"
                  strokeDasharray="2.5 1.8"
                />
              </svg>
              <span>{isEn ? 'Cut site (dashed line)' : '切断箇所（点線）'}</span>
            </span>
          </div>
          <span className="text-[9.5px] text-gray-500">
            {isEn
              ? 'Hover an enzyme chip to highlight its recognition site and dashed cut line'
              : '酵素名にカーソルを合わせると認識配列と切断点線を強調表示'}
          </span>
        </div>
      )}

      {/* Scrollable Virtualized Sequence Rows */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-auto custom-scrollbar p-3 font-mono text-[12px] leading-relaxed select-none"
      >
        {topSpacerHeight > 0 && <div style={{ height: `${topSpacerHeight}px` }} aria-hidden="true" />}
        {rows.map(rowIdx => {
          const rowStart = rowIdx * CHARS_PER_ROW + 1;
          const rowEnd = Math.min(sequence.length, rowStart + CHARS_PER_ROW - 1);
          const slice = sequence.slice(rowStart - 1, rowEnd);
          const compSlice = fullComplement ? fullComplement.slice(rowStart - 1, rowEnd) : '';
          const rowWidthPx = getRowWidthPx(slice.length);
          const svgHeight = compSlice ? TOP_STRAND_H + INTER_STRAND_GAP + BOT_STRAND_H : TOP_STRAND_H + 4;
          const midY = compSlice ? TOP_STRAND_H + INTER_STRAND_GAP / 2 : TOP_STRAND_H + 1.5;

          const rowSites = rowSitesMap.get(rowIdx) || [];
          const rowOverlaySites = rowOverlaySitesMap.get(rowIdx) || [];
          const rowAnns = rowAnnsMap.get(rowIdx) || [];
          const rowPrimers = rowPrimersMap.get(rowIdx) || [];

          // Build translation row for selected reading frame (1..3)
          let translationChars: string[] = [];
          if (seqType === 'dna' && translationFrame > 0) {
            translationChars = Array.from({ length: slice.length }, (_, offset) => {
              const globalIdx = rowStart - 1 + offset;
              const frameOff = translationFrame - 1;
              if (globalIdx >= frameOff && (globalIdx - frameOff) % 3 === 1 && globalIdx + 1 < sequence.length) {
                const codon = sequence.slice(globalIdx - 1, globalIdx + 2).replace(/U/g, 'T');
                return CODON_TABLE[codon] || ' ';
              }
              return ' ';
            });
          }

          return (
            <div
              key={rowIdx}
              className="mb-3 pb-2 border-b border-white/[0.04]"
            >
              {/* Restriction enzyme chips above row */}
              {rowSites.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-1.5 pl-14">
                  {rowSites.map((hit, idx) => {
                    const siteKey = `${hit.enzyme.name}-${hit.position}-${hit.strand}`;
                    const isHovered = hoveredSiteKey === siteKey;
                    const cutLabel =
                      hit.cutTop === hit.cutBottom
                        ? `cut ${hit.cutTop}`
                        : `cut ${hit.cutTop}/${hit.cutBottom}`;
                    return (
                      <button
                        key={`${siteKey}-${idx}`}
                        type="button"
                        onMouseEnter={() => setHoveredSiteKey(siteKey)}
                        onMouseLeave={() => setHoveredSiteKey(prev => (prev === siteKey ? null : prev))}
                        onClick={() =>
                          onSelectRange({
                            start: hit.position,
                            end: Math.min(sequence.length, hit.position + hit.enzyme.site.length - 1),
                          })
                        }
                        title={
                          isEn
                            ? `${hit.enzyme.name} (${hit.enzyme.site}, ${hit.strand === 1 ? 'Fwd' : 'Rev'})\nRecognition: ${hit.position}..${Math.min(sequence.length, hit.position + hit.enzyme.site.length - 1)}\nCut site: Top ${hit.cutTop} / Bottom ${hit.cutBottom} (${hit.overhangType})`
                            : `${hit.enzyme.name} (${hit.enzyme.site}, ${hit.strand === 1 ? 'Fwd' : 'Rev'})\n認識位置: ${hit.position}..${Math.min(sequence.length, hit.position + hit.enzyme.site.length - 1)}\n切断箇所: Top ${hit.cutTop} / Bottom ${hit.cutBottom} (${hit.overhangType})`
                        }
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-sans font-semibold border transition-all inline-flex items-center gap-1 ${
                          hit.enzyme.isTypeIIS
                            ? isHovered
                              ? 'bg-amber-500/35 border-amber-300 text-amber-100 shadow-sm shadow-amber-500/30'
                              : 'bg-amber-500/15 border-amber-400/40 text-amber-300 hover:bg-amber-500/25'
                            : hit.cutCount === 1
                            ? isHovered
                              ? 'bg-sky-500/35 border-sky-300 text-sky-100 shadow-sm shadow-sky-500/30'
                              : 'bg-sky-500/15 border-sky-400/40 text-sky-300 hover:bg-sky-500/25'
                            : isHovered
                            ? 'bg-slate-500/35 border-slate-300 text-white'
                            : 'bg-white/5 border-white/10 text-gray-400 hover:text-gray-200'
                        }`}
                      >
                        <span>{hit.enzyme.name}</span>
                        <span className="opacity-75 font-mono text-[9px]">
                          ({hit.position} · {cutLabel})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Strands + Restriction Recognition & Dashed Cut-Line SVG Overlay */}
              <div className="flex items-start">
                {/* Left coordinate gutter */}
                <div className="w-14 pr-2 flex flex-col items-end flex-shrink-0">
                  <span className="h-[20px] leading-[20px] text-[10.5px] text-gray-500">
                    {rowStart}
                  </span>
                  {compSlice && (
                    <span className="mt-[4px] h-[20px] leading-[20px] text-[9.5px] text-gray-600">
                      3&apos;
                    </span>
                  )}
                </div>

                {/* Fixed-pitch sequence tracks + aligned SVG overlay */}
                <div className="relative flex-shrink-0" style={{ width: `${rowWidthPx}px` }}>
                  {/* Top strand (5'->3' or Protein) */}
                  <div className="flex flex-nowrap h-[20px] leading-[20px]">
                    {slice.split('').map((ch, idx) => {
                      const pos1 = rowStart + idx;
                      const selected = isPosSelected(pos1);
                      const searched = searchHighlightSet.has(pos1);
                      const groupGapStyle = idx > 0 && idx % 10 === 0 ? { marginLeft: `${GROUP_GAP_PX}px` } : undefined;

                      const baseColor =
                        seqType === 'dna'
                          ? ch === 'A'
                            ? 'text-emerald-300'
                            : ch === 'T' || ch === 'U'
                            ? 'text-rose-300'
                            : ch === 'G'
                            ? 'text-amber-300'
                            : ch === 'C'
                            ? 'text-sky-300'
                            : 'text-gray-400'
                          : 'text-gray-100';

                      return (
                        <span
                          key={pos1}
                          style={{ width: `${CHAR_WIDTH_PX}px`, ...groupGapStyle }}
                          onMouseDown={() => {
                            const nextSel = { start: pos1, end: pos1 };
                            setDragAnchor(pos1);
                            setDragSelection(nextSel);
                            dragSelectionRef.current = nextSel;
                          }}
                          onMouseEnter={() => {
                            if (dragAnchor !== null) {
                              const nextSel = {
                                start: Math.min(dragAnchor, pos1),
                                end: Math.max(dragAnchor, pos1),
                              };
                              setDragSelection(nextSel);
                              dragSelectionRef.current = nextSel;
                            }
                          }}
                          className={`inline-block flex-shrink-0 text-center cursor-text rounded-[2px] ${
                            selected
                              ? 'bg-teal-500/45 text-white font-bold'
                              : searched
                              ? 'bg-amber-400/35 text-amber-100 font-bold'
                              : `${baseColor} hover:bg-white/10`
                          }`}
                        >
                          {ch}
                        </span>
                      );
                    })}
                  </div>

                  {/* Complement strand (3'->5') */}
                  {compSlice && (
                    <div
                      className="flex flex-nowrap h-[20px] leading-[20px] opacity-65"
                      style={{ marginTop: `${INTER_STRAND_GAP}px` }}
                    >
                      {compSlice.split('').map((ch, idx) => {
                        const pos1 = rowStart + idx;
                        const selected = isPosSelected(pos1);
                        const groupGapStyle = idx > 0 && idx % 10 === 0 ? { marginLeft: `${GROUP_GAP_PX}px` } : undefined;
                        return (
                          <span
                            key={`c-${pos1}`}
                            style={{ width: `${CHAR_WIDTH_PX}px`, ...groupGapStyle }}
                            className={`inline-block flex-shrink-0 text-center ${
                              selected ? 'bg-teal-500/25 text-teal-100' : 'text-gray-400'
                            }`}
                          >
                            {ch}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* SVG Overlay: Recognition sequence highlights + Dashed restriction cut lines */}
                  {seqType === 'dna' && rowOverlaySites.length > 0 && (
                    <svg
                      width={rowWidthPx}
                      height={svgHeight}
                      viewBox={`0 0 ${rowWidthPx} ${svgHeight}`}
                      className="absolute inset-0 pointer-events-none overflow-visible"
                    >
                      {rowOverlaySites.map((hit, idx) => {
                        const siteKey = `${hit.enzyme.name}-${hit.position}-${hit.strand}`;
                        const isHovered = hoveredSiteKey === siteKey;
                        const isDimmed = hoveredSiteKey !== null && !isHovered;
                        const isTypeIIS = Boolean(hit.enzyme.isTypeIIS);
                        const isUnique = hit.cutCount === 1;
                        const strokeColor = isTypeIIS
                          ? '#FBBF24'
                          : isUnique
                          ? '#38BDF8'
                          : '#94A3B8';
                        const fillTint = isTypeIIS
                          ? 'rgba(251, 191, 36, 0.14)'
                          : isUnique
                          ? 'rgba(56, 189, 248, 0.12)'
                          : 'rgba(148, 163, 184, 0.09)';

                        const spans = getRecognitionSpans(hit, sequence.length, isCircular);

                        // Determine whether cutTop / cutBottom belong to this row
                        const minCut = Math.min(hit.cutTop, hit.cutBottom);
                        const maxCut = Math.max(hit.cutTop, hit.cutBottom);
                        const isSmallOverhang = maxCut - minCut <= 30;
                        const keepEndOnThisRow =
                          isSmallOverhang &&
                          maxCut === rowEnd + 1 &&
                          minCut >= rowStart &&
                          minCut <= rowEnd;

                        const topInRow =
                          (hit.cutTop >= rowStart && hit.cutTop <= rowEnd) ||
                          (hit.cutTop === rowEnd + 1 &&
                            (keepEndOnThisRow || rowEnd === sequence.length));
                        const botInRow =
                          (hit.cutBottom >= rowStart && hit.cutBottom <= rowEnd) ||
                          (hit.cutBottom === rowEnd + 1 &&
                            (keepEndOnThisRow || rowEnd === sequence.length));

                        // Avoid duplicating a cut at rowStart if previous row kept it via keepEndOnThisRow
                        const prevRowStart = rowStart - CHARS_PER_ROW;
                        const handledByPrevRow =
                          rowIdx > 0 &&
                          isSmallOverhang &&
                          maxCut === rowStart &&
                          minCut >= prevRowStart &&
                          minCut < rowStart;

                        const drawTop = topInRow && !(handledByPrevRow && hit.cutTop === rowStart);
                        const drawBot = botInRow && !(handledByPrevRow && hit.cutBottom === rowStart);

                        const xTop = drawTop ? getCutBoundaryX(hit.cutTop, rowStart, slice.length) : null;
                        const xBot = drawBot ? getCutBoundaryX(hit.cutBottom, rowStart, slice.length) : null;

                        // Build dashed cut path
                        let cutPath = '';
                        const topY0 = 0.5;
                        const botY1 = compSlice ? svgHeight - 0.5 : midY;

                        if (xTop !== null && xBot !== null) {
                          if (Math.abs(xTop - xBot) < 0.5) {
                            // Blunt cut: single vertical dashed line through both strands
                            cutPath = `M ${xTop} ${topY0} L ${xTop} ${botY1}`;
                          } else if (compSlice) {
                            // Sticky-end stepped dashed cut line (top vertical -> mid horizontal -> bottom vertical)
                            cutPath = `M ${xTop} ${topY0} L ${xTop} ${midY} L ${xBot} ${midY} L ${xBot} ${botY1}`;
                          } else {
                            // Single-strand view: top vertical dashed cut + horizontal dashed overhang to bottom cut tick
                            cutPath = `M ${xTop} ${topY0} L ${xTop} ${midY} L ${xBot} ${midY} L ${xBot} ${midY - 4}`;
                          }
                        } else if (xTop !== null && isSmallOverhang) {
                          // Cut wraps onto adjacent row
                          const edgeX = hit.cutBottom > rowEnd ? rowWidthPx : 0;
                          cutPath = `M ${xTop} ${topY0} L ${xTop} ${midY} L ${edgeX} ${midY}`;
                        } else if (xBot !== null && isSmallOverhang) {
                          const edgeX = hit.cutTop < rowStart ? 0 : rowWidthPx;
                          cutPath = compSlice
                            ? `M ${edgeX} ${midY} L ${xBot} ${midY} L ${xBot} ${botY1}`
                            : `M ${edgeX} ${midY} L ${xBot} ${midY} L ${xBot} ${midY - 4}`;
                        } else if (xTop !== null) {
                          cutPath = `M ${xTop} ${topY0} L ${xTop} ${midY}`;
                        } else if (xBot !== null && compSlice) {
                          cutPath = `M ${xBot} ${midY} L ${xBot} ${botY1}`;
                        }

                        // Optional faint guide connecting Type IIS recognition site to its external cut site (same row)
                        let typeIISConnector: { x1: number; x2: number } | null = null;
                        if (isTypeIIS && (xTop !== null || xBot !== null)) {
                          const visibleSpan = spans.find(sp => sp.end >= rowStart && sp.start <= rowEnd);
                          if (visibleSpan) {
                            const sOff = Math.max(rowStart, visibleSpan.start) - rowStart;
                            const eOff = Math.min(rowEnd, visibleSpan.end) - rowStart;
                            const recLeft = getCharLeftX(sOff);
                            const recRight = getCharLeftX(eOff) + CHAR_WIDTH_PX;
                            const cutNearest =
                              xTop !== null && xBot !== null
                                ? hit.strand === 1
                                  ? Math.min(xTop, xBot)
                                  : Math.max(xTop, xBot)
                                : (xTop ?? xBot)!;
                            if (cutNearest > recRight + 1) {
                              typeIISConnector = { x1: recRight, x2: cutNearest };
                            } else if (cutNearest < recLeft - 1) {
                              typeIISConnector = { x1: cutNearest, x2: recLeft };
                            }
                          }
                        }

                        const groupOpacity = isDimmed ? 0.25 : isHovered ? 1 : 0.9;

                        return (
                          <g key={`re-ov-${siteKey}-${idx}`} opacity={groupOpacity}>
                            {/* Recognition sequence band */}
                            {spans.map((sp, sIdx) => {
                              if (sp.end < rowStart || sp.start > rowEnd) return null;
                              const sOff = Math.max(rowStart, sp.start) - rowStart;
                              const eOff = Math.min(rowEnd, sp.end) - rowStart;
                              const rx = getCharLeftX(sOff);
                              const rw = getCharLeftX(eOff) + CHAR_WIDTH_PX - rx;
                              return (
                                <g key={`rec-${sIdx}`}>
                                  <rect
                                    x={rx}
                                    y={1}
                                    width={rw}
                                    height={TOP_STRAND_H - 2}
                                    rx={2}
                                    fill={fillTint}
                                    stroke={strokeColor}
                                    strokeOpacity={isHovered ? 0.95 : 0.55}
                                    strokeWidth={isHovered ? 1.2 : 0.8}
                                  />
                                  {compSlice && (
                                    <rect
                                      x={rx}
                                      y={TOP_STRAND_H + INTER_STRAND_GAP + 1}
                                      width={rw}
                                      height={BOT_STRAND_H - 2}
                                      rx={2}
                                      fill={fillTint}
                                      fillOpacity={0.5}
                                    />
                                  )}
                                </g>
                              );
                            })}

                            {/* Subtle dotted connector for Type IIS recognition -> external cut */}
                            {typeIISConnector && (
                              <line
                                x1={typeIISConnector.x1}
                                y1={midY}
                                x2={typeIISConnector.x2}
                                y2={midY}
                                stroke={strokeColor}
                                strokeWidth={isHovered ? 1.2 : 0.9}
                                strokeDasharray="1.5 2.5"
                                strokeOpacity={isHovered ? 0.85 : 0.45}
                              />
                            )}

                            {/* Dashed cut line (点線) */}
                            {cutPath && (
                              <>
                                <path
                                  d={cutPath}
                                  fill="none"
                                  stroke={strokeColor}
                                  strokeWidth={isHovered ? 2.2 : 1.5}
                                  strokeDasharray="2.5 2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                                {/* Small triangular nick tips at top & bottom cut points */}
                                {xTop !== null && (
                                  <polygon
                                    points={`${xTop - 2.4},0 ${xTop + 2.4},0 ${xTop},3.2`}
                                    fill={strokeColor}
                                  />
                                )}
                                {xBot !== null && compSlice && (
                                  <polygon
                                    points={`${xBot - 2.4},${svgHeight} ${xBot + 2.4},${svgHeight} ${xBot},${svgHeight - 3.2}`}
                                    fill={strokeColor}
                                  />
                                )}
                              </>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  )}
                </div>
              </div>

              {/* Translation track */}
              {translationChars.length > 0 && (
                <div className="flex items-start mt-0.5">
                  <span className="w-14 pr-2 text-right text-[9.5px] text-amber-400/70 flex-shrink-0">
                    +{translationFrame}
                  </span>
                  <div className="flex flex-nowrap flex-shrink-0" style={{ width: `${rowWidthPx}px` }}>
                    {translationChars.map((aa, idx) => {
                      const groupGapStyle = idx > 0 && idx % 10 === 0 ? { marginLeft: `${GROUP_GAP_PX}px` } : undefined;
                      return (
                        <span
                          key={`tr-${rowStart + idx}`}
                          style={{ width: `${CHAR_WIDTH_PX}px`, ...groupGapStyle }}
                          className={`inline-block flex-shrink-0 text-center text-[10.5px] font-bold ${
                            aa === 'M'
                              ? 'text-emerald-400'
                              : aa === '*'
                              ? 'text-rose-400'
                              : 'text-amber-200/85'
                          }`}
                        >
                          {aa === ' ' ? '\u00A0' : aa}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Special 3-Frame Translation Annotation Tracks */}
              {seqType === 'dna' &&
                rowAnns
                  .filter(ann => ann.type === 'translation')
                  .map(ann => {
                    const frames =
                      ann.translationFrames && ann.translationFrames.length > 0
                        ? ann.translationFrames
                        : ([1, 2, 3] as Array<1 | 2 | 3>);
                    const accent = ann.color || (ann.strand === 1 ? '#22C55E' : '#A855F7');
                    const dirSign = ann.strand === 1 ? '+' : '-';
                    const dirArrow = ann.strand === 1 ? '→' : '←';

                    return (
                      <div
                        key={`tr-ann-${ann.id}`}
                        className="mt-1.5 pt-1 border-t border-white/[0.06] space-y-0.5"
                      >
                        <div className="pl-14 flex items-center gap-1.5 font-sans">
                          <button
                            type="button"
                            onClick={() => onSelectRange({ start: ann.start, end: ann.end })}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-semibold text-white/95 hover:brightness-110 transition"
                            style={{
                              backgroundColor: `${accent}33`,
                              border: `1px solid ${accent}88`,
                            }}
                            title={
                              isEn
                                ? `${ann.name} (${ann.start}..${ann.end}, ${ann.strand === 1 ? "Fwd 5'→3'" : "Rev 3'→5'"}, Frames: ${frames.map(f => `${dirSign}${f}`).join(', ')})`
                                : `${ann.name} (${ann.start}..${ann.end}, ${ann.strand === 1 ? "Fwd 5'→3'" : "Rev 3'→5'"}, 枠: ${frames.map(f => `${dirSign}${f}`).join(', ')})`
                            }
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                              style={{ backgroundColor: accent }}
                            />
                            <span>{ann.name}</span>
                            <span className="opacity-80 font-mono">
                              {dirArrow} ({ann.strand === 1 ? "5'→3'" : "3'→5'"})
                            </span>
                          </button>
                        </div>

                        {frames.map(frame => {
                          const codons = computeRowTranslationCodons(
                            sequence,
                            ann.start,
                            ann.end,
                            ann.strand,
                            frame,
                            rowStart,
                            rowEnd,
                            frames.length === 1 ? (ann.translationAaOffset || 0) : 0
                          );
                          return (
                            <div key={`tr-ann-${ann.id}-f${frame}`} className="flex items-center">
                              <span
                                className="w-14 pr-2 text-right text-[9.5px] font-mono font-bold flex-shrink-0"
                                style={{ color: accent }}
                                title={
                                  isEn
                                    ? `Reading frame ${dirSign}${frame} (${ann.strand === 1 ? "5'→3'" : "3'→5'"})`
                                    : `読み枠 ${dirSign}${frame} (${ann.strand === 1 ? "5'→3'" : "3'→5'"})`
                                }
                              >
                                {dirSign}
                                {frame} {dirArrow}
                              </span>
                              <div
                                className="relative h-[18px] flex-shrink-0"
                                style={{ width: `${rowWidthPx}px` }}
                              >
                                {codons.map(cell => {
                                  const leftPx = getCharLeftX(cell.visStart - rowStart);
                                  const rightPx = getCharLeftX(cell.visEnd - rowStart) + CHAR_WIDTH_PX;
                                  const widthPx = Math.max(CHAR_WIDTH_PX, rightPx - leftPx);
                                  const isStart = cell.aa === 'M';
                                  const isStop = cell.aa === '*';
                                  const altBg =
                                    cell.codonIndex % 2 === 0
                                      ? 'rgba(255,255,255,0.08)'
                                      : 'rgba(255,255,255,0.03)';

                                  return (
                                    <span
                                      key={`cd-${cell.codonIndex}-${cell.visStart}`}
                                      onClick={() =>
                                        onSelectRange({ start: cell.codonStart, end: cell.codonEnd })
                                      }
                                      title={
                                        isEn
                                          ? `${ann.name} | Frame ${dirSign}${frame} | #${cell.codonIndex} ${AA_THREE_LETTER[cell.aa] || cell.aa} (${cell.aa}) · Codon ${cell.codon} [${cell.codonStart}..${cell.codonEnd}]`
                                          : `${ann.name} | 枠 ${dirSign}${frame} | #${cell.codonIndex} ${AA_THREE_LETTER[cell.aa] || cell.aa} (${cell.aa}) · コドン ${cell.codon} [${cell.codonStart}..${cell.codonEnd}]`
                                      }
                                      style={{
                                        left: `${leftPx}px`,
                                        width: `${widthPx}px`,
                                        backgroundColor: isStart
                                          ? 'rgba(16, 185, 129, 0.25)'
                                          : isStop
                                          ? 'rgba(244, 63, 94, 0.28)'
                                          : altBg,
                                        borderColor: isStart
                                          ? 'rgba(52, 211, 153, 0.7)'
                                          : isStop
                                          ? 'rgba(251, 113, 133, 0.75)'
                                          : `${accent}45`,
                                      }}
                                      className={`absolute top-0 h-[17px] leading-[15px] text-center text-[10px] font-mono font-bold rounded-[2px] border cursor-pointer hover:brightness-125 select-none overflow-hidden ${
                                        isStart
                                          ? 'text-emerald-300'
                                          : isStop
                                          ? 'text-rose-300'
                                          : 'text-slate-100'
                                      }`}
                                    >
                                      {cell.showLabel ? cell.aa : ''}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}

              {/* Annotation bars in this row (exact pixel-aligned to 10bp base grid) */}
              {rowAnns.filter(ann => ann.type !== 'translation').length > 0 && (
                <div className="mt-1 space-y-0.5 font-sans">
                  {rowAnns
                    .filter(ann => ann.type !== 'translation')
                    .map(ann => {
                      const s = Math.max(rowStart, Math.min(ann.start, ann.end));
                      const e = Math.min(rowEnd, Math.max(ann.start, ann.end));
                      const leftPx = getCharLeftX(s - rowStart);
                      const rightPx = getCharLeftX(e - rowStart) + CHAR_WIDTH_PX;
                      const widthPx = Math.max(CHAR_WIDTH_PX, rightPx - leftPx);
                      return (
                        <div key={`ra-${ann.id}`} className="flex items-center">
                          <span className="w-14 pr-2 flex-shrink-0" aria-hidden="true" />
                          <div className="relative h-4 flex-shrink-0" style={{ width: `${rowWidthPx}px` }}>
                            <button
                              type="button"
                              onClick={() => onSelectRange({ start: ann.start, end: ann.end })}
                              className="absolute top-0 h-3.5 rounded-sm px-1 text-[9.5px] font-semibold text-white truncate flex items-center"
                              style={{
                                left: `${leftPx}px`,
                                width: `${widthPx}px`,
                                backgroundColor: ann.color || '#0EA5E9',
                              }}
                              title={`${ann.name} (${ann.start}..${ann.end})`}
                            >
                              {ann.strand === 1 ? `${ann.name} →` : `← ${ann.name}`}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}

              {/* Primer bars in this row (exact pixel-aligned to 10bp base grid) */}
              {rowPrimers.length > 0 && (
                <div className="mt-0.5 space-y-0.5 font-sans">
                  {rowPrimers.map((hit, idx) => {
                    const s = Math.max(rowStart, Math.min(hit.start, hit.end));
                    const e = Math.min(rowEnd, Math.max(hit.start, hit.end));
                    const leftPx = getCharLeftX(s - rowStart);
                    const rightPx = getCharLeftX(e - rowStart) + CHAR_WIDTH_PX;
                    const widthPx = Math.max(CHAR_WIDTH_PX, rightPx - leftPx);
                    return (
                      <div key={`rp-${hit.primer.id}-${idx}`} className="flex items-center">
                        <span className="w-14 pr-2 flex-shrink-0" aria-hidden="true" />
                        <div className="relative h-3.5 flex-shrink-0" style={{ width: `${rowWidthPx}px` }}>
                          <button
                            type="button"
                            onClick={() => onSelectRange({ start: hit.start, end: hit.end })}
                            className={`absolute top-0 h-3 rounded-sm px-1 text-[9px] font-semibold truncate flex items-center ${
                              hit.strand === 1
                                ? 'bg-cyan-500/30 border border-cyan-400/60 text-cyan-200'
                                : 'bg-pink-500/30 border border-pink-400/60 text-pink-200'
                            }`}
                            style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                            title={`Primer: ${hit.primer.name} (${hit.bindingTm}°C, ${hit.mismatches} mm)`}
                          >
                            {hit.strand === 1 ? `→ ${hit.primer.name}` : `← ${hit.primer.name}`}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {bottomSpacerHeight > 0 && <div style={{ height: `${bottomSpacerHeight}px` }} aria-hidden="true" />}
      </div>
    </div>
  );
};

export const SequenceGridView = React.memo(SequenceGridViewInner);
