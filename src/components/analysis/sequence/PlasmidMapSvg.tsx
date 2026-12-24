import React, { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Image as ImageIcon } from 'lucide-react';
import type {
  PrimerBindingHit,
  RestrictionSiteHit,
  SelectionRange,
  SeqAnnotation,
  SequenceTopology,
  SequenceType,
} from './sequenceTypes';

interface PlasmidMapSvgProps {
  name: string;
  length: number;
  seqType: SequenceType;
  topology: SequenceTopology;
  annotations: SeqAnnotation[];
  restrictionSites: RestrictionSiteHit[];
  primerHits: PrimerBindingHit[];
  selection: SelectionRange | null;
  showRestrictionSites: boolean;
  uniqueCuttersOnly: boolean;
  showPrimers: boolean;
  onSelectRange: (range: SelectionRange) => void;
  onSelectAnnotation?: (ann: SeqAnnotation) => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArcBand(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number,
  strand: 1 | -1
): string {
  const sweep = endDeg - startDeg;
  if (sweep <= 0.2) return '';

  const arrowDeg = Math.min(4.2, sweep * 0.35);
  const bodyStart = strand === -1 ? startDeg + arrowDeg : startDeg;
  const bodyEnd = strand === 1 ? endDeg - arrowDeg : endDeg;
  const largeArc = bodyEnd - bodyStart > 180 ? 1 : 0;

  const rMid = (rInner + rOuter) / 2;
  const outerStart = polarToCartesian(cx, cy, rOuter, bodyStart);
  const outerEnd = polarToCartesian(cx, cy, rOuter, bodyEnd);
  const innerEnd = polarToCartesian(cx, cy, rInner, bodyEnd);
  const innerStart = polarToCartesian(cx, cy, rInner, bodyStart);

  if (strand === 1) {
    const tip = polarToCartesian(cx, cy, rMid, endDeg);
    return [
      `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
      `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
      `L ${tip.x.toFixed(2)} ${tip.y.toFixed(2)}`,
      `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
      `A ${rInner} ${rInner} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
      'Z',
    ].join(' ');
  } else {
    const tip = polarToCartesian(cx, cy, rMid, startDeg);
    return [
      `M ${tip.x.toFixed(2)} ${tip.y.toFixed(2)}`,
      `L ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
      `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
      `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
      `A ${rInner} ${rInner} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
      'Z',
    ].join(' ');
  }
}

const PlasmidMapSvgInner: React.FC<PlasmidMapSvgProps> = ({
  name,
  length,
  seqType,
  topology,
  annotations,
  restrictionSites,
  primerHits,
  selection,
  showRestrictionSites,
  uniqueCuttersOnly,
  showPrimers,
  onSelectRange,
  onSelectAnnotation,
}) => {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const isCircular = seqType === 'dna' && topology === 'circular';

  const visibleSites = useMemo(() => {
    if (!showRestrictionSites || seqType !== 'dna') return [];
    const filtered = uniqueCuttersOnly
      ? restrictionSites.filter(h => h.cutCount === 1)
      : restrictionSites;
    // Cap rendered labels to keep map crisp
    return filtered.slice(0, 48);
  }, [restrictionSites, showRestrictionSites, uniqueCuttersOnly, seqType]);

  // Assign non-overlapping radial/vertical tracks for annotations
  // Skip redundant `translation` bars on the overview map when a matching `cds` or `Exon` already marks the exact same locus
  const stackedAnnotations = useMemo(() => {
    const coveredSpans = new Set(
      annotations
        .filter(
          a =>
            a.type === 'cds' ||
            (a.type !== 'translation' &&
              (/^ens_(?:cdna_)?exon_\d+$/i.test(a.id) || /\bexon\s*\d*/i.test(a.name)))
        )
        .map(a => `${a.start}:${a.end}:${a.strand}`)
    );
    const mapAnnotations = annotations.filter(
      a => !(a.type === 'translation' && coveredSpans.has(`${a.start}:${a.end}:${a.strand}`))
    );
    const sorted = [...mapAnnotations].sort((a, b) => a.start - b.start);
    const tracksEnd: number[] = [];
    return sorted.map(ann => {
      const s = ann.start;
      const e = ann.end >= ann.start ? ann.end : length + ann.end;
      let track = tracksEnd.findIndex(endPos => s > endPos + Math.max(5, length * 0.008));
      if (track === -1) {
        track = tracksEnd.length;
        tracksEnd.push(e);
      } else {
        tracksEnd[track] = e;
      }
      return { ann, track: Math.min(track, 4) };
    });
  }, [annotations, length]);

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(name || 'sequence_map').replace(/\s+/g, '_')}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 800);
  };

  const handleExportPng = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2.5;
      const w = svgRef.current?.viewBox.baseVal.width || 620;
      const h = svgRef.current?.viewBox.baseVal.height || 520;
      const canvas = document.createElement('canvas');
      canvas.width = w * scale;
      canvas.height = h * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${(name || 'sequence_map').replace(/\s+/g, '_')}.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  if (length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-gray-500 p-6">
        {isEn ? 'Enter or import a sequence to display the map' : '配列が入力されるとマップが表示されます'}
      </div>
    );
  }

  // ── CIRCULAR PLASMID MAP ──
  if (isCircular) {
    const W = 620;
    const H = 520;
    const cx = W / 2;
    const cy = H / 2;
    const baseR = 148;
    const toDeg = (bp: number) => ((bp - 1) / length) * 360;

    // Tick marks every nice interval
    const rawStep = length / 8;
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(10, rawStep))));
    const tickStep = Math.max(10, Math.round(rawStep / mag) * mag);
    const ticks: number[] = [];
    for (let p = 1; p <= length; p += tickStep) {
      ticks.push(p === 1 ? 1 : p - 1);
    }

    // Spread restriction labels slightly to reduce collisions
    const siteItems = visibleSites.map(hit => {
      const deg = toDeg(hit.position);
      return { hit, deg, labelDeg: deg };
    });
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 1; i < siteItems.length; i++) {
        const diff = siteItems[i]!.labelDeg - siteItems[i - 1]!.labelDeg;
        if (diff < 6.5) {
          const push = (6.5 - diff) / 2;
          siteItems[i - 1]!.labelDeg -= push;
          siteItems[i]!.labelDeg += push;
        }
      }
    }

    return (
      <div className="relative w-full h-full flex flex-col items-center justify-center bg-[#0b111d] rounded-xl border border-white/10 overflow-hidden">
        {/* Export Controls */}
        <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportSvg}
            className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/15 border border-white/10 text-[10px] text-gray-200 flex items-center gap-1"
            title={isEn ? 'Export as vector SVG' : 'ベクターSVGとして保存'}
          >
            <Download className="w-3 h-3 text-teal-400" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/15 border border-white/10 text-[10px] text-gray-200 flex items-center gap-1"
            title={isEn ? 'Export as high-resolution PNG (for lab notes & slides)' : '高解像度PNGとして保存（ノート・スライド貼付用）'}
          >
            <ImageIcon className="w-3 h-3 text-sky-400" />
            <span>PNG</span>
          </button>
        </div>

        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-full max-h-[520px] select-none"
        >
          {/* Outer subtle reference ring */}
          <circle
            cx={cx}
            cy={cy}
            r={baseR}
            fill="none"
            stroke="#475569"
            strokeWidth="2.5"
          />

          {/* Selection arc highlight */}
          {selection && (
            (() => {
              const sDeg = toDeg(selection.start);
              let eDeg = toDeg(selection.end + 1);
              if (eDeg <= sDeg) eDeg += 360;
              const span = Math.min(359.5, Math.max(1.5, eDeg - sDeg));
              const path = describeArcBand(cx, cy, baseR - 22, baseR + 18, sDeg, sDeg + span, 1);
              return (
                <path
                  d={path}
                  fill="rgba(20, 184, 166, 0.24)"
                  stroke="#14B8A6"
                  strokeWidth="1.2"
                />
              );
            })()
          )}

          {/* Scale ticks */}
          {ticks.map(pos => {
            const deg = toDeg(pos);
            const p1 = polarToCartesian(cx, cy, baseR - 5, deg);
            const p2 = polarToCartesian(cx, cy, baseR + 5, deg);
            const pt = polarToCartesian(cx, cy, baseR - 18, deg);
            return (
              <g key={`tick-${pos}`}>
                <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#64748b" strokeWidth="1" />
                <text
                  x={pt.x}
                  y={pt.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#94a3b8"
                  fontSize="9"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                >
                  {pos === 1 ? '1' : pos >= 1000 ? `${(pos / 1000).toFixed(1)}k` : pos}
                </text>
              </g>
            );
          })}

          {/* Annotations */}
          {stackedAnnotations.map(({ ann, track }) => {
            const rInner = baseR - 8 - track * 16;
            const rOuter = rInner + 12;
            const sDeg = toDeg(ann.start);
            let eDeg = toDeg(ann.end + 1);
            if (eDeg <= sDeg) eDeg += 360;
            const span = Math.min(359, Math.max(2.5, eDeg - sDeg));
            const midDeg = (sDeg + span / 2) % 360;
            const labelPos = polarToCartesian(cx, cy, rInner - 10, midDeg);
            const d = describeArcBand(cx, cy, rInner, rOuter, sDeg, sDeg + span, ann.strand);

            return (
              <g
                key={ann.id}
                className="cursor-pointer group"
                onClick={() => {
                  onSelectRange({ start: ann.start, end: ann.end });
                  onSelectAnnotation?.(ann);
                }}
              >
                <path
                  d={d}
                  fill={ann.color || '#0EA5E9'}
                  fillOpacity="0.88"
                  stroke="#0f172a"
                  strokeWidth="1"
                />
                <title>
                  {`${ann.name} (${ann.type}) ${ann.start}..${ann.end} (${ann.strand === 1 ? 'Fwd' : 'Rev'})`}
                </title>
                {span > 16 && (
                  <text
                    x={labelPos.x}
                    y={labelPos.y}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="#e2e8f0"
                    fontSize="9.5"
                    fontWeight="600"
                    className="pointer-events-none"
                  >
                    {ann.name.length > 16 ? ann.name.slice(0, 15) + '…' : ann.name}
                  </text>
                )}
              </g>
            );
          })}

          {/* Primers (outer cyan/rose arrows) */}
          {showPrimers &&
            primerHits.slice(0, 30).map((hit, idx) => {
              const sDeg = toDeg(hit.start);
              let eDeg = toDeg(hit.end + 1);
              if (eDeg <= sDeg) eDeg += 360;
              const span = Math.max(3, eDeg - sDeg);
              const rIn = hit.strand === 1 ? baseR + 10 : baseR + 18;
              const d = describeArcBand(cx, cy, rIn, rIn + 5, sDeg, sDeg + span, hit.strand);
              return (
                <g
                  key={`pm-${hit.primer.id}-${idx}`}
                  className="cursor-pointer"
                  onClick={() => onSelectRange({ start: hit.start, end: hit.end })}
                >
                  <path
                    d={d}
                    fill={hit.strand === 1 ? '#06B6D4' : '#F472B6'}
                  />
                  <title>
                    {`Primer: ${hit.primer.name} (${hit.strand === 1 ? 'Fwd' : 'Rev'}, ${hit.start}..${hit.end}, Tm ${hit.bindingTm}°C)`}
                  </title>
                </g>
              );
            })}

          {/* Restriction Enzyme Sites (Recognition leader + dashed cut-site line across backbone) */}
          {siteItems.map(({ hit, deg, labelDeg }, idx) => {
            const cutDeg = toDeg(hit.cutTop);
            const pCutIn = polarToCartesian(cx, cy, baseR - 9, cutDeg);
            const pCutOut = polarToCartesian(cx, cy, baseR + 9, cutDeg);
            const pBase = polarToCartesian(cx, cy, baseR + 2, deg);
            const pMid = polarToCartesian(cx, cy, baseR + 24, deg);
            const pLabel = polarToCartesian(cx, cy, baseR + 42, labelDeg);
            const rightSide = ((labelDeg % 360) + 360) % 360 < 180;
            const isTypeIIS = Boolean(hit.enzyme.isTypeIIS);
            const isUnique = hit.cutCount === 1;
            const strokeColor = isTypeIIS ? '#F59E0B' : isUnique ? '#38BDF8' : '#64748B';

            return (
              <g
                key={`re-${hit.enzyme.name}-${hit.position}-${idx}`}
                className="cursor-pointer"
                onClick={() =>
                  onSelectRange({
                    start: hit.position,
                    end: Math.min(length, hit.position + hit.enzyme.site.length - 1),
                  })
                }
              >
                {/* Dashed cut-site tick crossing the plasmid backbone */}
                <line
                  x1={pCutIn.x}
                  y1={pCutIn.y}
                  x2={pCutOut.x}
                  y2={pCutOut.y}
                  stroke={strokeColor}
                  strokeWidth={isTypeIIS || isUnique ? '1.3' : '0.9'}
                  strokeDasharray="2 1.6"
                  strokeOpacity="0.95"
                />
                <polyline
                  points={`${pBase.x.toFixed(1)},${pBase.y.toFixed(1)} ${pMid.x.toFixed(1)},${pMid.y.toFixed(1)} ${pLabel.x.toFixed(1)},${pLabel.y.toFixed(1)}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isTypeIIS || isUnique ? '1.1' : '0.8'}
                  strokeOpacity="0.75"
                />
                <text
                  x={pLabel.x + (rightSide ? 4 : -4)}
                  y={pLabel.y}
                  textAnchor={rightSide ? 'start' : 'end'}
                  dominantBaseline="middle"
                  fill={isTypeIIS ? '#FCD34D' : isUnique ? '#BAE6FD' : '#94A3B8'}
                  fontSize="9.5"
                  fontWeight={isTypeIIS || isUnique ? '700' : '500'}
                >
                  {hit.enzyme.name}
                  <tspan fill="#64748B" fontSize="8"> ({hit.cutTop})</tspan>
                </text>
                <title>
                  {isEn
                    ? `${hit.enzyme.name} (${hit.enzyme.site}) • Site: ${hit.position} bp • Cut: Top ${hit.cutTop} / Bottom ${hit.cutBottom} • ${hit.overhangType} • ${hit.cutCount} cut(s)`
                    : `${hit.enzyme.name} (${hit.enzyme.site}) • 認識: ${hit.position} bp • 切断: Top ${hit.cutTop} / Bottom ${hit.cutBottom} • ${hit.overhangType} • ${hit.cutCount} cut(s)`}
                </title>
              </g>
            );
          })}

          {/* Center Title & Length */}
          <text
            x={cx}
            y={cy - 10}
            textAnchor="middle"
            fill="#F8FAFC"
            fontSize="13.5"
            fontWeight="700"
          >
            {name.length > 26 ? name.slice(0, 25) + '…' : name}
          </text>
          <text
            x={cx}
            y={cy + 10}
            textAnchor="middle"
            fill="#94A3B8"
            fontSize="11.5"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
          >
            {length.toLocaleString()} bp
          </text>
          <text
            x={cx}
            y={cy + 26}
            textAnchor="middle"
            fill="#2DD4BF"
            fontSize="9.5"
            fontWeight="600"
          >
            CIRCULAR PLASMID
          </text>
        </svg>
      </div>
    );
  }

  // ── LINEAR MAP (DNA Linear or Protein Domain Map) ──
  const W = 760;
  const H = 250;
  const padX = 44;
  const trackW = W - padX * 2;
  const axisY = 110;
  const toX = (pos: number) => padX + ((pos - 1) / Math.max(1, length)) * trackW;

  const tickCount = 6;
  const linearTicks = Array.from({ length: tickCount + 1 }, (_, i) =>
    Math.max(1, Math.round((i / tickCount) * length))
  );

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center bg-[#0b111d] rounded-xl border border-white/10 overflow-hidden p-2">
      <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleExportSvg}
          className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/15 border border-white/10 text-[10px] text-gray-200 flex items-center gap-1"
          title={isEn ? 'Export as vector SVG' : 'ベクターSVGとして保存'}
        >
          <Download className="w-3 h-3 text-teal-400" />
          <span>SVG</span>
        </button>
        <button
          type="button"
          onClick={handleExportPng}
          className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/15 border border-white/10 text-[10px] text-gray-200 flex items-center gap-1"
          title={isEn ? 'Export as high-resolution PNG (for lab notes & slides)' : '高解像度PNGとして保存（ノート・スライド貼付用）'}
        >
          <ImageIcon className="w-3 h-3 text-sky-400" />
          <span>PNG</span>
        </button>
      </div>

      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-full max-h-[260px] select-none">
        {/* Header text */}
        <text x={padX} y={24} fill="#F8FAFC" fontSize="13" fontWeight="700">
          {name}
        </text>
        <text
          x={padX}
          y={40}
          fill="#94A3B8"
          fontSize="10.5"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
        >
          {length.toLocaleString()} {seqType === 'protein' ? 'aa (Protein)' : 'bp (Linear DNA)'}
        </text>

        {/* Selection highlight */}
        {selection && (
          <rect
            x={toX(Math.min(selection.start, selection.end))}
            y={axisY - 46}
            width={Math.max(
              4,
              toX(Math.max(selection.start, selection.end) + 1) -
                toX(Math.min(selection.start, selection.end))
            )}
            height={118}
            rx={4}
            fill="rgba(20, 184, 166, 0.18)"
            stroke="#14B8A6"
            strokeWidth="1"
          />
        )}

        {/* Backbone line */}
        <line x1={padX} y1={axisY} x2={padX + trackW} y2={axisY} stroke="#64748B" strokeWidth="3" />

        {/* Ticks */}
        {linearTicks.map((pos, i) => {
          const x = toX(pos);
          return (
            <g key={`ltick-${i}`}>
              <line x1={x} y1={axisY - 5} x2={x} y2={axisY + 5} stroke="#64748B" strokeWidth="1" />
              <text
                x={x}
                y={axisY + 18}
                textAnchor="middle"
                fill="#94A3B8"
                fontSize="9.5"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                {pos.toLocaleString()}
              </text>
            </g>
          );
        })}

        {/* Restriction sites above backbone (recognition stem + dashed cut line across backbone) */}
        {visibleSites.slice(0, 26).map((hit, idx) => {
          const x = toX(hit.position);
          const xCut = toX(hit.cutTop);
          const staggerY = axisY - 18 - (idx % 3) * 14;
          const isTypeIIS = Boolean(hit.enzyme.isTypeIIS);
          const strokeColor = isTypeIIS ? '#F59E0B' : '#38BDF8';
          return (
            <g
              key={`lre-${hit.enzyme.name}-${hit.position}-${idx}`}
              className="cursor-pointer"
              onClick={() =>
                onSelectRange({
                  start: hit.position,
                  end: Math.min(length, hit.position + hit.enzyme.site.length - 1),
                })
              }
            >
              {/* Dashed cut-site line across linear backbone */}
              <line
                x1={xCut}
                y1={axisY - 9}
                x2={xCut}
                y2={axisY + 9}
                stroke={strokeColor}
                strokeWidth="1.2"
                strokeDasharray="2 1.6"
              />
              <line
                x1={x}
                y1={axisY - 2}
                x2={x}
                y2={staggerY + 4}
                stroke={strokeColor}
                strokeWidth="1"
                strokeOpacity="0.75"
              />
              <text
                x={x}
                y={staggerY}
                textAnchor="middle"
                fill={isTypeIIS ? '#FCD34D' : '#BAE6FD'}
                fontSize="9"
                fontWeight={isTypeIIS ? '700' : '500'}
              >
                {hit.enzyme.name}
              </text>
              <title>
                {isEn
                  ? `${hit.enzyme.name} (${hit.enzyme.site}) • Site: ${hit.position} bp • Cut: Top ${hit.cutTop} / Bottom ${hit.cutBottom} • ${hit.overhangType}`
                  : `${hit.enzyme.name} (${hit.enzyme.site}) • 認識: ${hit.position} bp • 切断: Top ${hit.cutTop} / Bottom ${hit.cutBottom} • ${hit.overhangType}`}
              </title>
            </g>
          );
        })}

        {/* Annotations below backbone */}
        {stackedAnnotations.map(({ ann, track }) => {
          const x1 = toX(Math.min(ann.start, ann.end));
          const x2 = toX(Math.max(ann.start, ann.end) + 1);
          const w = Math.max(8, x2 - x1);
          const y = axisY + 30 + track * 22;
          const h = 15;
          const arrow = Math.min(8, w * 0.35);
          const poly =
            ann.strand === 1
              ? `${x1},${y} ${x1 + w - arrow},${y} ${x1 + w},${y + h / 2} ${x1 + w - arrow},${y + h} ${x1},${y + h}`
              : `${x1 + arrow},${y} ${x1 + w},${y} ${x1 + w},${y + h} ${x1 + arrow},${y + h} ${x1},${y + h / 2}`;

          return (
            <g
              key={ann.id}
              className="cursor-pointer"
              onClick={() => {
                onSelectRange({ start: ann.start, end: ann.end });
                onSelectAnnotation?.(ann);
              }}
            >
              <polygon points={poly} fill={ann.color || '#0EA5E9'} fillOpacity="0.9" />
              {w > 34 && (
                <text
                  x={x1 + w / 2}
                  y={y + h / 2 + 1}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#FFFFFF"
                  fontSize="9"
                  fontWeight="700"
                  className="pointer-events-none"
                >
                  {ann.name.length > Math.floor(w / 6) ? ann.name.slice(0, Math.max(3, Math.floor(w / 6) - 1)) + '…' : ann.name}
                </text>
              )}
              <title>{`${ann.name} (${ann.start}..${ann.end})`}</title>
            </g>
          );
        })}

        {/* Primers */}
        {showPrimers &&
          seqType === 'dna' &&
          primerHits.slice(0, 20).map((hit, idx) => {
            const x1 = toX(Math.min(hit.start, hit.end));
            const x2 = toX(Math.max(hit.start, hit.end) + 1);
            const y = hit.strand === 1 ? axisY - 9 : axisY + 7;
            return (
              <line
                key={`lp-${hit.primer.id}-${idx}`}
                x1={x1}
                y1={y}
                x2={Math.max(x1 + 6, x2)}
                y2={y}
                stroke={hit.strand === 1 ? '#06B6D4' : '#F472B6'}
                strokeWidth="3"
                strokeLinecap="round"
                className="cursor-pointer"
                onClick={() => onSelectRange({ start: hit.start, end: hit.end })}
              >
                <title>{`Primer: ${hit.primer.name} (${hit.start}..${hit.end})`}</title>
              </line>
            );
          })}
      </svg>
    </div>
  );
};

export const PlasmidMapSvg = React.memo(PlasmidMapSvgInner);
