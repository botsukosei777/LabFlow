export interface GenomeContig {
  name: string;
  length: number;
}

export interface LocalRegisteredFile {
  name: string;
  filePath: string;
  size: number;
  mtime: string;
  kind: 'fasta' | 'alignment' | 'variant' | 'annotation' | 'wig' | 'other';
  format: string;
  compressed: boolean;
  streamUrl: string;
  indexPath: string | null;
  indexKind: 'fai' | 'bai' | 'csi' | 'tbi' | 'crai' | 'idx' | null;
  indexStreamUrl: string | null;
  gziPath: string | null;
  gziStreamUrl: string | null;
  needsFaiIndex: boolean;
  contigs: GenomeContig[];
}

export interface GenomeBookmark {
  id: string;
  label: string;
  locus: string;
  notes?: string;
}

export interface GffFeatureItem {
  id: string;
  name: string;
  type: string;
  chr: string;
  start: number;
  end: number;
  strand: string;
  trackName: string;
  description?: string;
}

/**
 * Formats a padded locus string around a feature so the entire gene/region fits comfortably in IGV.
 */
export function buildPaddedFeatureLocus(chr: string, start: number, end: number): string {
  const s = Math.min(start, end);
  const e = Math.max(start, end);
  const span = Math.max(1, e - s + 1);
  const pad = Math.max(50, Math.round(span * 0.15));
  const paddedStart = Math.max(1, s - pad);
  const paddedEnd = e + pad;
  return `${chr}:${paddedStart}-${paddedEnd}`;
}

function parseGffAttributes(attrStr: string): { id?: string; name?: string; description?: string } {
  const out: { id?: string; name?: string; description?: string } = {};
  if (!attrStr || attrStr === '.') return out;
  // GFF3 key=value; format
  if (attrStr.includes('=')) {
    for (const part of attrStr.split(';')) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const k = part.slice(0, eq).trim().toLowerCase();
      let v = part.slice(eq + 1).trim();
      try {
        v = decodeURIComponent(v);
      } catch {
        // keep raw
      }
      if (k === 'id' && !out.id) out.id = v;
      else if ((k === 'name' || k === 'gene' || k === 'gene_name' || k === 'symbol') && !out.name) out.name = v;
      else if ((k === 'description' || k === 'note' || k === 'product') && !out.description) out.description = v;
    }
  } else {
    // GTF key "value"; format
    const mName = attrStr.match(/gene_name\s+"([^"]+)"/i) || attrStr.match(/gene_id\s+"([^"]+)"/i) || attrStr.match(/transcript_id\s+"([^"]+)"/i);
    if (mName) out.name = mName[1];
    const mId = attrStr.match(/transcript_id\s+"([^"]+)"/i) || attrStr.match(/gene_id\s+"([^"]+)"/i);
    if (mId) out.id = mId[1];
  }
  return out;
}

/**
 * Parses GFF3 / GTF / BED text into jumpable feature entries (prioritizing gene/mRNA/transcript).
 */
export function parseGffFeaturesFromText(
  text: string,
  trackName: string,
  format: string,
  limit = 500
): { features: GffFeatureItem[]; truncated: boolean } {
  const primary: GffFeatureItem[] = [];
  const fallback: GffFeatureItem[] = [];
  const isBed = format.toLowerCase() === 'bed';
  const lines = text.split(/\r?\n/);
  let truncated = false;

  const primaryTypes = new Set(['gene', 'mrna', 'transcript', 'lnc_rna', 'pseudogene', 'ncrna', 'rrna', 'trna', 'mirna']);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line || line[0] === '#') continue;
    if (line.startsWith('track ') || line.startsWith('browser ')) continue;
    const cols = line.split('\t');
    if (isBed) {
      if (cols.length < 3) continue;
      const chr = cols[0]!.trim();
      const start = parseInt(cols[1]!, 10) + 1;
      const end = parseInt(cols[2]!, 10);
      if (!chr || !Number.isFinite(start) || !Number.isFinite(end)) continue;
      const name = (cols[3] && cols[3].trim() !== '.' ? cols[3].trim() : `${chr}:${start}-${end}`);
      const strand = cols[5]?.trim() || '.';
      primary.push({
        id: `${trackName}_${primary.length}`,
        name,
        type: 'region',
        chr,
        start: Math.min(start, end),
        end: Math.max(start, end),
        strand,
        trackName,
      });
      if (primary.length >= limit) {
        truncated = true;
        break;
      }
      continue;
    }

    if (cols.length < 8) continue;
    const chr = cols[0]!.trim();
    const ftype = cols[2]!.trim();
    const start = parseInt(cols[3]!, 10);
    const end = parseInt(cols[4]!, 10);
    const strand = cols[6]?.trim() || '.';
    if (!chr || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    const attrs = parseGffAttributes(cols[8] || '');
    const label = attrs.name || attrs.id || `${ftype} (${chr}:${start}-${end})`;
    const item: GffFeatureItem = {
      id: attrs.id || `${trackName}_${i}`,
      name: label,
      type: ftype,
      chr,
      start: Math.min(start, end),
      end: Math.max(start, end),
      strand,
      trackName,
      description: attrs.description,
    };

    if (primaryTypes.has(ftype.toLowerCase())) {
      if (primary.length < limit) {
        primary.push(item);
      } else {
        truncated = true;
        break;
      }
    } else if (fallback.length < limit) {
      fallback.push(item);
    }
  }

  return {
    features: primary.length > 0 ? primary : fallback,
    truncated,
  };
}

/**
 * Extracts GFF3/GTF/BED features from a browser File object (reads up to first 8 MB so huge files stay responsive).
 */
export async function parseGffFeaturesFromFile(
  file: File,
  trackName: string,
  format: string,
  limit = 500
): Promise<{ features: GffFeatureItem[]; truncated: boolean }> {
  const maxBytes = 8 * 1024 * 1024;
  const slice = file.size > maxBytes ? file.slice(0, maxBytes) : file;
  const text = await slice.text();
  const parsed = parseGffFeaturesFromText(text, trackName, format, limit);
  return {
    features: parsed.features,
    truncated: parsed.truncated || file.size > maxBytes,
  };
}

export interface SavedGenomeSession {
  id: number;
  name: string;
  description: string;
  reference: {
    mode: 'local_path' | 'preset';
    presetId?: string;
    filePath?: string;
    indexPath?: string | null;
    gziPath?: string | null;
    name?: string;
  };
  tracks: Array<{
    name: string;
    filePath: string;
    indexPath?: string | null;
    kind: string;
    format: string;
  }>;
  locus: string;
  bookmarks: GenomeBookmark[];
  created_at?: string;
  updated_at?: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function parseLocusString(locus: string): { chr: string; start: number; end: number } | null {
  const clean = (locus || '').trim();
  const m = clean.match(/^([^\s:]+):([\d,]+)-([\d,]+)$/);
  if (!m) return null;
  const chr = m[1]!;
  const start = parseInt(m[2]!.replace(/,/g, ''), 10);
  const end = parseInt(m[3]!.replace(/,/g, ''), 10);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return { chr, start: Math.min(start, end), end: Math.max(start, end) };
}

export function classifyFileName(filename: string): {
  kind: 'fasta' | 'alignment' | 'variant' | 'annotation' | 'wig' | 'index' | 'other';
  format: string;
  compressed: boolean;
} {
  const lower = filename.toLowerCase();
  if (
    lower.endsWith('.fai') ||
    lower.endsWith('.gzi') ||
    lower.endsWith('.bai') ||
    lower.endsWith('.csi') ||
    lower.endsWith('.tbi') ||
    lower.endsWith('.crai') ||
    lower.endsWith('.idx')
  ) {
    return { kind: 'index', format: lower.split('.').pop() || 'idx', compressed: false };
  }
  if (lower.endsWith('.fa') || lower.endsWith('.fasta') || lower.endsWith('.fna') || lower.endsWith('.fas')) {
    return { kind: 'fasta', format: 'fasta', compressed: false };
  }
  if (lower.endsWith('.fa.gz') || lower.endsWith('.fasta.gz') || lower.endsWith('.fna.gz') || lower.endsWith('.fa.bgz')) {
    return { kind: 'fasta', format: 'fasta', compressed: true };
  }
  if (lower.endsWith('.bam')) return { kind: 'alignment', format: 'bam', compressed: true };
  if (lower.endsWith('.cram')) return { kind: 'alignment', format: 'cram', compressed: true };
  if (lower.endsWith('.vcf') || lower.endsWith('.vcf.gz') || lower.endsWith('.vcf.bgz')) {
    return { kind: 'variant', format: 'vcf', compressed: lower.endsWith('.gz') || lower.endsWith('.bgz') };
  }
  if (lower.endsWith('.gff3') || lower.endsWith('.gff3.gz') || lower.endsWith('.gff') || lower.endsWith('.gff.gz')) {
    return { kind: 'annotation', format: 'gff3', compressed: lower.endsWith('.gz') };
  }
  if (lower.endsWith('.gtf') || lower.endsWith('.gtf.gz')) {
    return { kind: 'annotation', format: 'gtf', compressed: lower.endsWith('.gz') };
  }
  if (lower.endsWith('.bed') || lower.endsWith('.bed.gz') || lower.endsWith('.narrowpeak') || lower.endsWith('.narrowpeak.gz')) {
    return { kind: 'annotation', format: 'bed', compressed: lower.endsWith('.gz') };
  }
  if (lower.endsWith('.bw') || lower.endsWith('.bigwig')) {
    return { kind: 'wig', format: 'bigwig', compressed: true };
  }
  if (lower.endsWith('.bedgraph') || lower.endsWith('.bedgraph.gz') || lower.endsWith('.bg') || lower.endsWith('.bg.gz')) {
    return { kind: 'wig', format: 'bedgraph', compressed: lower.endsWith('.gz') };
  }
  if (lower.endsWith('.wig') || lower.endsWith('.wig.gz')) {
    return { kind: 'wig', format: 'wig', compressed: lower.endsWith('.gz') };
  }
  if (lower.endsWith('.seg') || lower.endsWith('.seg.gz')) {
    return { kind: 'wig', format: 'seg', compressed: lower.endsWith('.gz') };
  }
  return { kind: 'other', format: 'unknown', compressed: false };
}

export interface PairedDroppedFasta {
  file: File;
  indexFile?: File;
  gziFile?: File;
  compressed: boolean;
}

export interface PairedDroppedTrack {
  file: File;
  indexFile?: File;
  kind: 'alignment' | 'variant' | 'annotation' | 'wig';
  format: string;
  compressed: boolean;
}

/**
 * Automatically pairs dropped data files (.fa, .bam, .vcf.gz, .gff3.gz, .bed, .bw) with their sibling index files
 * (.fai, .gzi, .bai, .csi, .tbi, .crai, .idx).
 */
export function pairDroppedGenomeFiles(files: File[]): {
  fastas: PairedDroppedFasta[];
  tracks: PairedDroppedTrack[];
  unpairedIndexes: File[];
} {
  const indexMap = new Map<string, File>();
  const dataFiles: File[] = [];
  const usedIndexes = new Set<string>();

  for (const f of files) {
    const cls = classifyFileName(f.name);
    if (cls.kind === 'index') {
      indexMap.set(f.name.toLowerCase(), f);
    } else if (cls.kind !== 'other') {
      dataFiles.push(f);
    }
  }

  const pickIndex = (candidates: string[]): File | undefined => {
    for (const c of candidates) {
      const hit = indexMap.get(c.toLowerCase());
      if (hit) {
        usedIndexes.add(hit.name.toLowerCase());
        return hit;
      }
    }
    return undefined;
  };

  const fastas: PairedDroppedFasta[] = [];
  const tracks: PairedDroppedTrack[] = [];

  for (const f of dataFiles) {
    const cls = classifyFileName(f.name);
    if (cls.kind === 'fasta') {
      const indexFile = pickIndex([`${f.name}.fai`]);
      const gziFile = cls.compressed ? pickIndex([`${f.name}.gzi`]) : undefined;
      fastas.push({ file: f, indexFile, gziFile, compressed: cls.compressed });
    } else if (cls.kind === 'alignment') {
      const stem = f.name.replace(/\.(bam|cram)$/i, '');
      const indexFile =
        cls.format === 'bam'
          ? pickIndex([`${f.name}.csi`, `${stem}.csi`, `${f.name}.bai`, `${stem}.bai`])
          : pickIndex([`${f.name}.crai`, `${stem}.crai`]);
      tracks.push({ file: f, indexFile, kind: 'alignment', format: cls.format, compressed: cls.compressed });
    } else if (cls.kind === 'variant' || cls.kind === 'annotation' || cls.kind === 'wig') {
      const indexFile = cls.compressed
        ? pickIndex([`${f.name}.csi`, `${f.name}.tbi`])
        : pickIndex([`${f.name}.idx`]);
      tracks.push({ file: f, indexFile, kind: cls.kind, format: cls.format, compressed: cls.compressed });
    }
  }

  const unpairedIndexes = Array.from(indexMap.values()).filter(f => !usedIndexes.has(f.name.toLowerCase()));
  return { fastas, tracks, unpairedIndexes };
}

/**
 * Builds a samtools-compatible .fai index in-memory for small/medium uncompressed FASTA Files (< 50 MB).
 */
export async function buildInMemoryFaiFile(
  fastaFile: File
): Promise<{ faiFile: File; contigs: GenomeContig[] }> {
  if (fastaFile.size > 50 * 1024 * 1024) {
    throw new Error(
      `ファイルサイズが大きいため (${formatBytes(fastaFile.size)})、ブラウザ内 .fai 生成ではなく「ローカルフォルダから開く」で .fai を生成・参照してください。`
    );
  }
  const buf = new Uint8Array(await fastaFile.arrayBuffer());
  const contigs: Array<{ name: string; length: number; offset: number; lineBases: number; lineWidth: number }> = [];

  let curName: string | null = null;
  let curLength = 0;
  let curSeqOffset = -1;
  let curLineBases = 0;
  let curLineWidth = 0;

  const decoder = new TextDecoder('utf-8');
  const flush = () => {
    if (curName !== null) {
      contigs.push({
        name: curName,
        length: curLength,
        offset: curSeqOffset >= 0 ? curSeqOffset : 0,
        lineBases: curLineBases > 0 ? curLineBases : curLength,
        lineWidth: curLineWidth > 0 ? curLineWidth : curLength + 1,
      });
    }
    curName = null;
    curLength = 0;
    curSeqOffset = -1;
    curLineBases = 0;
    curLineWidth = 0;
  };

  let lineStart = 0;
  for (let i = 0; i <= buf.length; i++) {
    if (i === buf.length || buf[i] === 10) {
      const rawLineLen = i < buf.length ? i - lineStart + 1 : i - lineStart;
      let endIdx = i;
      if (endIdx > lineStart && buf[endIdx - 1] === 13) endIdx--;
      const trimmedLen = endIdx - lineStart;

      if (trimmedLen > 0) {
        if (buf[lineStart] === 62) {
          flush();
          const hdr = decoder.decode(buf.subarray(lineStart + 1, endIdx)).trim();
          curName = hdr.split(/\s+/)[0] || `contig_${contigs.length + 1}`;
        } else if (curName !== null) {
          if (curSeqOffset < 0) {
            curSeqOffset = lineStart;
            curLineBases = trimmedLen;
            curLineWidth = rawLineLen;
          }
          curLength += trimmedLen;
        }
      }
      lineStart = i + 1;
    }
  }
  flush();

  if (contigs.length === 0) {
    throw new Error('FASTA ヘッダー (>) が見つかりませんでした / No FASTA sequences found.');
  }

  const faiText =
    contigs
      .map(c => `${c.name}\t${c.length}\t${c.offset}\t${c.lineBases}\t${c.lineWidth}`)
      .join('\n') + '\n';
  const faiFile = new File([faiText], `${fastaFile.name}.fai`, { type: 'text/plain' });
  return {
    faiFile,
    contigs: contigs.map(c => ({ name: c.name, length: c.length })),
  };
}

export async function parseFaiFileObject(faiFile: File): Promise<GenomeContig[]> {
  const text = await faiFile.text();
  const out: GenomeContig[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cols = line.split('\t');
    if (cols.length >= 2) {
      const len = Number(cols[1]);
      if (cols[0] && Number.isFinite(len)) {
        out.push({ name: cols[0].trim(), length: len });
        if (out.length >= 1000) break;
      }
    }
  }
  return out;
}

/**
 * Generates a self-contained in-memory Demo Genome (FASTA + FAI + GFF3 Gene Model + VCF Variants + BedGraph RNA-seq Coverage)
 * so users can immediately test the IGV Genome Browser without local files.
 */
export async function createSampleGenomeBundle(): Promise<{
  fastaFile: File;
  faiFile: File;
  gffFile: File;
  vcfFile: File;
  bedGraphFile: File;
  contigs: GenomeContig[];
  defaultLocus: string;
  rawSequence: string;
}> {
  // Deterministic 4,800 bp synthetic plant chromosome segment with realistic GC & coding exons
  const bases = ['A', 'T', 'G', 'C'];
  let seed = 42197;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const chars: string[] = [];
  for (let i = 0; i < 4800; i++) {
    chars.push(bases[Math.floor(nextRand() * 4)]!);
  }
  // Place a clean coding Exon 1 (ATG start) at 901..1260, Exon 2 at 1801..2340, Exon 3 (TAA stop) at 3101..3550
  const setSub = (pos1: number, seq: string) => {
    for (let i = 0; i < seq.length; i++) {
      chars[pos1 - 1 + i] = seq[i]!;
    }
  };
  setSub(901, 'ATGGCTTCCGGCAAGATCCTGCTGATCGAGGACAACGAGAAGGTGAAGGAGCTGCAGCGC');
  setSub(1259, 'GT'); // splice donor
  setSub(1799, 'AG'); // splice acceptor
  setSub(2339, 'GT');
  setSub(3099, 'AG');
  setSub(3548, 'TAA');

  const rawSeq = chars.join('');
  const wrappedLines: string[] = ['>chr1A_demo'];
  for (let i = 0; i < rawSeq.length; i += 60) {
    wrappedLines.push(rawSeq.slice(i, i + 60));
  }
  const fastaText = wrappedLines.join('\n') + '\n';
  const fastaFile = new File([fastaText], 'LabFlow_WheatDemo_chr1A.fa', { type: 'text/plain' });
  const { faiFile, contigs } = await buildInMemoryFaiFile(fastaFile);

  const gffText = [
    '##gff-version 3',
    'chr1A_demo\tLabFlow\tgene\t820\t3680\t.\t+\t.\tID=TaREC8_demo;Name=TaREC8_demo;description=Meiotic cohesin subunit REC8 (demo locus)',
    'chr1A_demo\tLabFlow\tmRNA\t820\t3680\t.\t+\t.\tID=TaREC8_demo.1;Parent=TaREC8_demo;Name=TaREC8_demo.1',
    'chr1A_demo\tLabFlow\tfive_prime_UTR\t820\t900\t.\t+\t.\tID=utr5_1;Parent=TaREC8_demo.1',
    'chr1A_demo\tLabFlow\texon\t820\t1260\t.\t+\t.\tID=exon1;Parent=TaREC8_demo.1',
    'chr1A_demo\tLabFlow\tCDS\t901\t1260\t.\t+\t0\tID=cds1;Parent=TaREC8_demo.1',
    'chr1A_demo\tLabFlow\texon\t1801\t2340\t.\t+\t.\tID=exon2;Parent=TaREC8_demo.1',
    'chr1A_demo\tLabFlow\tCDS\t1801\t2340\t.\t+\t0\tID=cds2;Parent=TaREC8_demo.1',
    'chr1A_demo\tLabFlow\texon\t3101\t3680\t.\t+\t.\tID=exon3;Parent=TaREC8_demo.1',
    'chr1A_demo\tLabFlow\tCDS\t3101\t3550\t.\t+\t0\tID=cds3;Parent=TaREC8_demo.1',
    'chr1A_demo\tLabFlow\tthree_prime_UTR\t3551\t3680\t.\t+\t.\tID=utr3_1;Parent=TaREC8_demo.1',
  ].join('\n') + '\n';
  const gffFile = new File([gffText], 'TaREC8_demo_genes.gff3', { type: 'text/plain' });

  const refAt = (pos1: number) => rawSeq[pos1 - 1] || 'A';
  const altFor = (b: string) => (b === 'G' ? 'A' : b === 'C' ? 'T' : b === 'A' ? 'G' : 'C');
  const vcfText = [
    '##fileformat=VCFv4.2',
    '##contig=<ID=chr1A_demo,length=4800>',
    '##INFO=<ID=DP,Number=1,Type=Integer,Description="Total Depth">',
    '##INFO=<ID=EFF,Number=1,Type=String,Description="Predicted Effect">',
    '##FORMAT=<ID=GT,Number=1,Type=String,Description="Genotype">',
    '##FORMAT=<ID=DP,Number=1,Type=Integer,Description="Read Depth">',
    '#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tChineseSpring\tSvevo_4x\tEMS_Mutant',
    `chr1A_demo\t640\trsDemo1\t${refAt(640)}\t${altFor(refAt(640))}\t98.4\tPASS\tDP=74;EFF=upstream_promoter_variant\tGT:DP\t0/0:26\t0/1:24\t0/0:24`,
    `chr1A_demo\t985\trsDemo2\t${refAt(985)}\t${altFor(refAt(985))}\t245.0\tPASS\tDP=112;EFF=missense_variant_Exon1\tGT:DP\t0/0:38\t0/0:35\t1/1:39`,
    `chr1A_demo\t1942\trsDemo3\t${refAt(1942)}\t${altFor(refAt(1942))}\t188.5\tPASS\tDP=95;EFF=synonymous_variant_Exon2\tGT:DP\t0/0:30\t1/1:34\t0/1:31`,
    `chr1A_demo\t2120\trsDemo4\t${rawSeq.slice(2119, 2123)}\t${refAt(2120)}\t210.2\tPASS\tDP=88;EFF=inframe_deletion_3bp_Exon2\tGT:DP\t0/0:29\t0/0:30\t1/1:29`,
    `chr1A_demo\t3288\trsDemo5\t${refAt(3288)}\t${altFor(refAt(3288))}\t312.7\tPASS\tDP=130;EFF=stop_gained_Exon3\tGT:DP\t0/0:44\t0/0:42\t1/1:44`,
  ].join('\n') + '\n';
  const vcfFile = new File([vcfText], 'EMS_Mutant_Variants.vcf', { type: 'text/plain' });

  // Synthetic RNA-seq coverage peaks aligned with the 3 exons
  const bgLines: string[] = ['track type=bedGraph name="Meiotic RNA-seq Coverage (Demo)"'];
  const covAt = (p: number) => {
    if (p >= 820 && p <= 1260) return Math.round(45 + 35 * Math.sin(((p - 820) / 440) * Math.PI));
    if (p >= 1801 && p <= 2340) return Math.round(62 + 48 * Math.sin(((p - 1801) / 540) * Math.PI));
    if (p >= 3101 && p <= 3680) return Math.round(52 + 38 * Math.sin(((p - 3101) / 580) * Math.PI));
    return Math.round(1 + (p % 3));
  };
  for (let start = 0; start < 4800; start += 25) {
    bgLines.push(`chr1A_demo\t${start}\t${start + 25}\t${covAt(start + 12)}`);
  }
  const bedGraphFile = new File([bgLines.join('\n') + '\n'], 'Meiotic_RNAseq_Coverage.bedGraph', {
    type: 'text/plain',
  });

  return {
    fastaFile,
    faiFile,
    gffFile,
    vcfFile,
    bedGraphFile,
    contigs,
    defaultLocus: 'chr1A_demo:600-3900',
    rawSequence: rawSeq,
  };
}
