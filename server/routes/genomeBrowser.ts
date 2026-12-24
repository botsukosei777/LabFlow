import { Router, Request, Response } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';
import readline from 'readline';
import { BamFile } from '@gmod/bam';
import { TabixIndexedFile } from '@gmod/tabix';
import db from '../db/database.js';
import { fetchEnsemblGeneModelForMapping, type MappingQueryGene } from './sequences.js';
import { buildQueryGeneFromBioSequence, mapGenesToLocalFasta } from '../utils/localGenomeMapper.js';

const router = Router();

const GENOME_INDEX_DIR = path.join(process.cwd(), 'data', 'genome_indexes');
if (!fs.existsSync(GENOME_INDEX_DIR)) {
  fs.mkdirSync(GENOME_INDEX_DIR, { recursive: true });
}

// In-memory registry mapping opaque token -> normalized local file path
const registeredFiles = new Map<string, string>();

function makeFileToken(filePath: string): string {
  const norm = path.resolve(filePath);
  const key = process.platform === 'win32' ? norm.toLowerCase() : norm;
  const token = crypto.createHash('sha256').update(key).digest('hex').slice(0, 20);
  registeredFiles.set(token, norm);
  return token;
}

function makeStreamUrl(filePath: string): string {
  const token = makeFileToken(filePath);
  const safeName = encodeURIComponent(path.basename(filePath));
  return `/api/genome-browser/stream/${token}/${safeName}`;
}

type GenomeFileKind = 'fasta' | 'alignment' | 'variant' | 'annotation' | 'wig' | 'other';

interface DetectedFileInfo {
  name: string;
  filePath: string;
  size: number;
  mtime: string;
  kind: GenomeFileKind;
  format: string;
  compressed: boolean;
  indexPath: string | null;
  indexKind: 'fai' | 'bai' | 'csi' | 'tbi' | 'crai' | 'idx' | null;
  gziPath: string | null;
  needsFaiIndex: boolean;
}

function classifyGenomeFile(filename: string): {
  kind: GenomeFileKind;
  format: string;
  compressed: boolean;
  isIndex: boolean;
} {
  const lower = filename.toLowerCase();

  // Index files (hidden from main track list; paired automatically)
  if (
    lower.endsWith('.fai') ||
    lower.endsWith('.gzi') ||
    lower.endsWith('.bai') ||
    lower.endsWith('.csi') ||
    lower.endsWith('.tbi') ||
    lower.endsWith('.crai') ||
    lower.endsWith('.idx')
  ) {
    return { kind: 'other', format: 'index', compressed: false, isIndex: true };
  }

  // Reference FASTA
  if (
    lower.endsWith('.fa') ||
    lower.endsWith('.fasta') ||
    lower.endsWith('.fna') ||
    lower.endsWith('.fas')
  ) {
    return { kind: 'fasta', format: 'fasta', compressed: false, isIndex: false };
  }
  if (
    lower.endsWith('.fa.gz') ||
    lower.endsWith('.fasta.gz') ||
    lower.endsWith('.fna.gz') ||
    lower.endsWith('.fa.bgz') ||
    lower.endsWith('.fasta.bgz')
  ) {
    return { kind: 'fasta', format: 'fasta', compressed: true, isIndex: false };
  }

  // Alignments
  if (lower.endsWith('.bam')) return { kind: 'alignment', format: 'bam', compressed: true, isIndex: false };
  if (lower.endsWith('.cram')) return { kind: 'alignment', format: 'cram', compressed: true, isIndex: false };

  // Variants
  if (lower.endsWith('.vcf')) return { kind: 'variant', format: 'vcf', compressed: false, isIndex: false };
  if (lower.endsWith('.vcf.gz') || lower.endsWith('.vcf.bgz')) {
    return { kind: 'variant', format: 'vcf', compressed: true, isIndex: false };
  }

  // Annotations (GFF3 / GTF / BED)
  if (lower.endsWith('.gff3') || lower.endsWith('.gff3.gz')) {
    return { kind: 'annotation', format: 'gff3', compressed: lower.endsWith('.gz'), isIndex: false };
  }
  if (lower.endsWith('.gff') || lower.endsWith('.gff.gz')) {
    return { kind: 'annotation', format: 'gff3', compressed: lower.endsWith('.gz'), isIndex: false };
  }
  if (lower.endsWith('.gtf') || lower.endsWith('.gtf.gz')) {
    return { kind: 'annotation', format: 'gtf', compressed: lower.endsWith('.gz'), isIndex: false };
  }
  if (lower.endsWith('.bed') || lower.endsWith('.bed.gz')) {
    return { kind: 'annotation', format: 'bed', compressed: lower.endsWith('.gz'), isIndex: false };
  }
  if (lower.endsWith('.narrowpeak') || lower.endsWith('.narrowpeak.gz') || lower.endsWith('.broadpeak') || lower.endsWith('.broadpeak.gz')) {
    return { kind: 'annotation', format: 'bed', compressed: lower.endsWith('.gz'), isIndex: false };
  }

  // Quantitative tracks
  if (lower.endsWith('.bw') || lower.endsWith('.bigwig')) {
    return { kind: 'wig', format: 'bigwig', compressed: true, isIndex: false };
  }
  if (lower.endsWith('.bedgraph') || lower.endsWith('.bedgraph.gz') || lower.endsWith('.bg') || lower.endsWith('.bg.gz')) {
    return { kind: 'wig', format: 'bedgraph', compressed: lower.endsWith('.gz'), isIndex: false };
  }
  if (lower.endsWith('.wig') || lower.endsWith('.wig.gz')) {
    return { kind: 'wig', format: 'wig', compressed: lower.endsWith('.gz'), isIndex: false };
  }
  if (lower.endsWith('.seg') || lower.endsWith('.seg.gz')) {
    return { kind: 'wig', format: 'seg', compressed: lower.endsWith('.gz'), isIndex: false };
  }

  return { kind: 'other', format: 'unknown', compressed: false, isIndex: false };
}

function getFallbackFaiPath(fastaPath: string): string {
  const norm = path.resolve(fastaPath);
  const hash = crypto
    .createHash('sha256')
    .update(process.platform === 'win32' ? norm.toLowerCase() : norm)
    .digest('hex')
    .slice(0, 16);
  const safeBase = path.basename(fastaPath).replace(/[^a-zA-Z0-9._-]/g, '_');
  return path.join(GENOME_INDEX_DIR, `${safeBase}.${hash}.fai`);
}

function detectSiblingIndexes(filePath: string, kind: GenomeFileKind, format: string, compressed: boolean): {
  indexPath: string | null;
  indexKind: DetectedFileInfo['indexKind'];
  gziPath: string | null;
} {
  const exists = (p: string): boolean => {
    try {
      return fs.existsSync(p) && fs.statSync(p).isFile();
    } catch {
      return false;
    }
  };

  if (kind === 'fasta') {
    const candidates = [`${filePath}.fai`, getFallbackFaiPath(filePath)];
    const indexPath = candidates.find(exists) || null;
    const gziPath = compressed && exists(`${filePath}.gzi`) ? `${filePath}.gzi` : null;
    return { indexPath, indexKind: indexPath ? 'fai' : null, gziPath };
  }

  if (format === 'bam') {
    const stem = filePath.replace(/\.bam$/i, '');
    // Prefer .csi if present (required for >512Mb chromosomes such as bread wheat!), else .bai
    const csiCandidates = [`${filePath}.csi`, `${stem}.csi`];
    const baiCandidates = [`${filePath}.bai`, `${stem}.bai`];
    const csi = csiCandidates.find(exists);
    if (csi) return { indexPath: csi, indexKind: 'csi', gziPath: null };
    const bai = baiCandidates.find(exists);
    if (bai) return { indexPath: bai, indexKind: 'bai', gziPath: null };
    return { indexPath: null, indexKind: null, gziPath: null };
  }

  if (format === 'cram') {
    const stem = filePath.replace(/\.cram$/i, '');
    const crai = [`${filePath}.crai`, `${stem}.crai`].find(exists) || null;
    return { indexPath: crai, indexKind: crai ? 'crai' : null, gziPath: null };
  }

  if (compressed && (kind === 'variant' || kind === 'annotation' || kind === 'wig')) {
    // Prefer .csi if present, else .tbi
    if (exists(`${filePath}.csi`)) return { indexPath: `${filePath}.csi`, indexKind: 'csi', gziPath: null };
    if (exists(`${filePath}.tbi`)) return { indexPath: `${filePath}.tbi`, indexKind: 'tbi', gziPath: null };
    return { indexPath: null, indexKind: null, gziPath: null };
  }

  if (!compressed && (kind === 'variant' || kind === 'annotation')) {
    if (exists(`${filePath}.idx`)) return { indexPath: `${filePath}.idx`, indexKind: 'idx', gziPath: null };
  }

  return { indexPath: null, indexKind: null, gziPath: null };
}

interface FaiRecord {
  name: string;
  length: number;
  offset: number;
  lineBases: number;
  lineWidth: number;
}

function parseFaiFile(faiPath: string, limit = 1000): FaiRecord[] {
  const raw = fs.readFileSync(faiPath, 'utf-8');
  const lines = raw.split(/\r?\n/);
  const out: FaiRecord[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const cols = line.split('\t');
    if (cols.length < 5) continue;
    const name = cols[0]!.trim();
    const length = Number(cols[1]);
    const offset = Number(cols[2]);
    const lineBases = Number(cols[3]);
    const lineWidth = Number(cols[4]);
    if (name && Number.isFinite(length) && Number.isFinite(offset)) {
      out.push({ name, length, offset, lineBases, lineWidth });
      if (out.length >= limit) break;
    }
  }
  return out;
}

/**
 * Streaming samtools-compatible .fai index generator (low RAM, works on multi-GB FASTAs).
 */
async function buildFaiIndexStreaming(fastaPath: string): Promise<{ faiPath: string; contigs: FaiRecord[] }> {
  const contigs: FaiRecord[] = [];

  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(fastaPath, { highWaterMark: 256 * 1024 });

    let byteOffset = 0;
    let inHeader = false;
    let lineBuf: number[] = [];
    let lineStartOffset = 0;

    let curName: string | null = null;
    let curLength = 0;
    let curSeqOffset = -1;
    let curLineBases = 0;
    let curLineWidth = 0;

    const flushContig = () => {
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

    const processLine = (bytes: number[], startOff: number, rawLineLen: number) => {
      // Strip trailing \n and \r
      let end = bytes.length;
      if (end > 0 && bytes[end - 1] === 10) end--;
      if (end > 0 && bytes[end - 1] === 13) end--;

      if (end === 0) return;

      if (bytes[0] === 62) {
        // '>' header line
        flushContig();
        const headerStr = Buffer.from(bytes.slice(1, end)).toString('utf-8').trim();
        curName = headerStr.split(/\s+/)[0] || `contig_${contigs.length + 1}`;
        return;
      }

      if (curName === null) return;
      if (curSeqOffset < 0) {
        curSeqOffset = startOff;
        curLineBases = end;
        curLineWidth = rawLineLen;
      }
      curLength += end;
    };

    stream.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      let start = 0;
      for (let i = 0; i < buf.length; i++) {
        if (buf[i] === 10) {
          // End of line at buf[i]
          const sliceLen = i - start + 1;
          if (lineBuf.length === 0) {
            // Fast path: line completely within this chunk
            const lineStart = byteOffset + start;
            let endIdx = i; // before \n
            if (endIdx > start && buf[endIdx - 1] === 13) endIdx--;
            const trimmedLen = endIdx - start;
            if (trimmedLen > 0) {
              if (buf[start] === 62) {
                flushContig();
                const headerStr = buf.subarray(start + 1, endIdx).toString('utf-8').trim();
                curName = headerStr.split(/\s+/)[0] || `contig_${contigs.length + 1}`;
              } else if (curName !== null) {
                if (curSeqOffset < 0) {
                  curSeqOffset = lineStart;
                  curLineBases = trimmedLen;
                  curLineWidth = sliceLen;
                }
                curLength += trimmedLen;
              }
            }
          } else {
            for (let k = start; k <= i; k++) lineBuf.push(buf[k]!);
            processLine(lineBuf, lineStartOffset, lineBuf.length);
            lineBuf = [];
          }
          start = i + 1;
        }
      }
      if (start < buf.length) {
        if (lineBuf.length === 0) {
          lineStartOffset = byteOffset + start;
        }
        for (let k = start; k < buf.length; k++) lineBuf.push(buf[k]!);
      }
      byteOffset += buf.length;
    });

    stream.on('end', () => {
      if (lineBuf.length > 0) {
        processLine(lineBuf, lineStartOffset, lineBuf.length);
        lineBuf = [];
      }
      flushContig();
      resolve();
    });

    stream.on('error', reject);
  });

  if (contigs.length === 0) {
    throw new Error('FASTA ヘッダー (>) が見つかりませんでした / No FASTA sequences found.');
  }

  const faiContent =
    contigs
      .map(c => `${c.name}\t${c.length}\t${c.offset}\t${c.lineBases}\t${c.lineWidth}`)
      .join('\n') + '\n';

  let faiPath = `${fastaPath}.fai`;
  try {
    fs.writeFileSync(faiPath, faiContent, 'utf-8');
  } catch {
    // Source directory may be read-only -> write to LabFlow's local genome_indexes cache
    faiPath = getFallbackFaiPath(fastaPath);
    fs.writeFileSync(faiPath, faiContent, 'utf-8');
  }

  return { faiPath, contigs };
}

function getWindowsDrives(): Array<{ name: string; path: string }> {
  if (process.platform !== 'win32') return [{ name: '/', path: '/' }];
  const drives: Array<{ name: string; path: string }> = [];
  for (let code = 65; code <= 90; code++) {
    const letter = String.fromCharCode(code);
    const root = `${letter}:\\`;
    try {
      if (fs.existsSync(root)) {
        drives.push({ name: `${letter}:`, path: root });
      }
    } catch {
      // ignore inaccessible drives
    }
  }
  return drives;
}

function inspectAndRegisterFile(
  rawFilePath: string,
  explicitIndexPath?: string,
  explicitGziPath?: string
) {
  const normPath = path.resolve(rawFilePath);
  if (!fs.existsSync(normPath)) {
    throw new Error(`ファイルが見つかりません: ${normPath}`);
  }
  const stat = fs.statSync(normPath);
  if (!stat.isFile()) {
    throw new Error(`ファイルではありません: ${normPath}`);
  }

  const name = path.basename(normPath);
  const { kind, format, compressed } = classifyGenomeFile(name);
  const detected = detectSiblingIndexes(normPath, kind, format, compressed);

  let indexPath = explicitIndexPath && fs.existsSync(path.resolve(explicitIndexPath))
    ? path.resolve(explicitIndexPath)
    : detected.indexPath;
  let indexKind = detected.indexKind;
  if (indexPath && explicitIndexPath) {
    const lowerIdx = indexPath.toLowerCase();
    if (lowerIdx.endsWith('.fai')) indexKind = 'fai';
    else if (lowerIdx.endsWith('.csi')) indexKind = 'csi';
    else if (lowerIdx.endsWith('.bai')) indexKind = 'bai';
    else if (lowerIdx.endsWith('.tbi')) indexKind = 'tbi';
    else if (lowerIdx.endsWith('.crai')) indexKind = 'crai';
    else if (lowerIdx.endsWith('.idx')) indexKind = 'idx';
  }

  const gziPath =
    explicitGziPath && fs.existsSync(path.resolve(explicitGziPath))
      ? path.resolve(explicitGziPath)
      : detected.gziPath;

  const streamUrl = makeStreamUrl(normPath);
  const indexStreamUrl = indexPath ? makeStreamUrl(indexPath) : null;
  const gziStreamUrl = gziPath ? makeStreamUrl(gziPath) : null;

  let contigs: Array<{ name: string; length: number }> = [];
  if (kind === 'fasta' && indexPath) {
    try {
      contigs = parseFaiFile(indexPath, 1000).map(c => ({ name: c.name, length: c.length }));
    } catch {
      contigs = [];
    }
  }

  return {
    name,
    filePath: normPath,
    size: stat.size,
    mtime: stat.mtime.toISOString(),
    kind,
    format,
    compressed,
    streamUrl,
    indexPath,
    indexKind,
    indexStreamUrl,
    gziPath,
    gziStreamUrl,
    needsFaiIndex: kind === 'fasta' && !compressed && !indexPath,
    contigs,
  };
}

// ─── 1. Local Directory Browser (for zero-upload local disk mounting) ─────────
router.get('/browse', (req: Request, res: Response) => {
  try {
    const rawDir = String(req.query.dir || '').trim();
    const homeDir = os.homedir();
    const shortcuts: Array<{ label: string; path: string }> = [
      { label: 'Home', path: homeDir },
    ];
    for (const sub of ['Desktop', 'Downloads', 'Documents']) {
      const p = path.join(homeDir, sub);
      if (fs.existsSync(p)) shortcuts.push({ label: sub, path: p });
    }
    const drives = getWindowsDrives();

    const targetDir = rawDir ? path.resolve(rawDir) : homeDir;
    if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
      return res.status(400).json({
        message: `フォルダが見つかりません: ${targetDir}`,
        shortcuts,
        drives,
      });
    }

    const parentDir = path.dirname(targetDir);
    const hasParent = parentDir !== targetDir;

    const entries = fs.readdirSync(targetDir, { withFileTypes: true });
    const folders: Array<{ name: string; path: string }> = [];
    const files: DetectedFileInfo[] = [];

    for (const ent of entries) {
      if (ent.name.startsWith('.') && ent.name !== '..') continue;
      const fullPath = path.join(targetDir, ent.name);
      try {
        if (ent.isDirectory()) {
          folders.push({ name: ent.name, path: fullPath });
        } else if (ent.isFile()) {
          const info = classifyGenomeFile(ent.name);
          if (info.isIndex || info.kind === 'other') continue;
          const st = fs.statSync(fullPath);
          const idx = detectSiblingIndexes(fullPath, info.kind, info.format, info.compressed);
          files.push({
            name: ent.name,
            filePath: fullPath,
            size: st.size,
            mtime: st.mtime.toISOString(),
            kind: info.kind,
            format: info.format,
            compressed: info.compressed,
            indexPath: idx.indexPath,
            indexKind: idx.indexKind,
            gziPath: idx.gziPath,
            needsFaiIndex: info.kind === 'fasta' && !info.compressed && !idx.indexPath,
          });
        }
      } catch {
        // skip unreadable system entries
      }
    }

    folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    return res.json({
      currentDir: targetDir,
      parentDir: hasParent ? parentDir : null,
      shortcuts,
      drives,
      folders,
      files,
    });
  } catch (err: any) {
    console.error('[GenomeBrowser] browse error:', err);
    return res.status(500).json({ message: err?.message || 'フォルダの読み取りに失敗しました' });
  }
});

// ─── 2. Register Local File Path & Detect Indexes ─────────────────────────────
router.post('/register', (req: Request, res: Response) => {
  try {
    const filePath = String(req.body?.filePath || '').trim();
    const indexPath = req.body?.indexPath ? String(req.body.indexPath).trim() : undefined;
    const gziPath = req.body?.gziPath ? String(req.body.gziPath).trim() : undefined;
    if (!filePath) {
      return res.status(400).json({ message: 'filePath を指定してください' });
    }
    const info = inspectAndRegisterFile(filePath, indexPath, gziPath);
    return res.json(info);
  } catch (err: any) {
    return res.status(400).json({ message: err?.message || 'ファイルの登録に失敗しました' });
  }
});

// ─── 3. Streaming .fai Index Builder for Unindexed Local FASTAs ───────────────
router.post('/build-fai', async (req: Request, res: Response) => {
  try {
    const filePath = String(req.body?.filePath || '').trim();
    if (!filePath) {
      return res.status(400).json({ message: 'FASTA の filePath を指定してください' });
    }
    const normPath = path.resolve(filePath);
    if (!fs.existsSync(normPath) || !fs.statSync(normPath).isFile()) {
      return res.status(404).json({ message: `FASTA ファイルが見つかりません: ${normPath}` });
    }
    const { kind, compressed } = classifyGenomeFile(path.basename(normPath));
    if (kind !== 'fasta' || compressed) {
      return res.status(400).json({
        message: '非圧縮の FASTA (.fa / .fasta / .fna) のみ自動 .fai 作成に対応しています。圧縮 FASTA (.fa.gz) は samtools faidx で .fai と .gzi を作成してください。',
      });
    }

    const { faiPath } = await buildFaiIndexStreaming(normPath);
    const info = inspectAndRegisterFile(normPath, faiPath);
    return res.json(info);
  } catch (err: any) {
    console.error('[GenomeBrowser] build-fai error:', err);
    return res.status(500).json({ message: err?.message || '.fai インデックス生成に失敗しました' });
  }
});

// ─── 4. HTTP Byte-Range File Streaming (HEAD + GET 206 Partial Content) ───────
function handleStream(req: Request, res: Response) {
  const token = String(req.params.token || '');
  const filePath = registeredFiles.get(token);
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).json({ message: 'Registered genome file not found. Please re-open the session or file.' });
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return res.status(404).json({ message: 'Unable to stat genome file.' });
  }

  const totalSize = stat.size;
  const lower = filePath.toLowerCase();
  const isText =
    lower.endsWith('.fai') ||
    lower.endsWith('.vcf') ||
    lower.endsWith('.bed') ||
    lower.endsWith('.gff') ||
    lower.endsWith('.gff3') ||
    lower.endsWith('.gtf') ||
    lower.endsWith('.wig') ||
    lower.endsWith('.bedgraph') ||
    lower.endsWith('.fa') ||
    lower.endsWith('.fasta') ||
    lower.endsWith('.fna');

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', isText ? 'text/plain; charset=utf-8' : 'application/octet-stream');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
  res.setHeader('Cache-Control', 'no-cache');

  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', String(totalSize));
    return res.status(200).end();
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }

    let start = match[1] ? parseInt(match[1], 10) : 0;
    let end = match[2] ? parseInt(match[2], 10) : totalSize - 1;
    if (!match[1] && match[2]) {
      // Suffix byte range: bytes=-N
      const suffix = parseInt(match[2], 10);
      start = Math.max(0, totalSize - suffix);
      end = totalSize - 1;
    }
    if (start >= totalSize || start > end || start < 0) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }
    end = Math.min(end, totalSize - 1);
    const chunkSize = end - start + 1;

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(chunkSize));

    const stream = fs.createReadStream(filePath, { start, end });
    res.on('close', () => {
      if (!stream.destroyed) stream.destroy();
    });
    stream.on('error', err => {
      console.error('[GenomeBrowser] stream error:', err);
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    stream.pipe(res);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(totalSize));
  if (totalSize === 0) {
    return res.end();
  }
  const stream = fs.createReadStream(filePath);
  res.on('close', () => {
    if (!stream.destroyed) stream.destroy();
  });
  stream.on('error', err => {
    console.error('[GenomeBrowser] full stream error:', err);
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  stream.pipe(res);
}

router.head('/stream/:token/:filename', handleStream);
router.get('/stream/:token/:filename', handleStream);

// Helper: extract exact DNA subsequence [start..end] (1-based inclusive) from local indexed FASTA
function readFastaSliceLocal(
  fastaPath: string,
  chr: string,
  startReq: number,
  endReq: number,
  maxSpan = 250000
): { chr: string; start: number; end: number; sequence: string } {
  const normFasta = path.resolve(fastaPath);
  const info = inspectAndRegisterFile(normFasta);
  if (info.kind !== 'fasta' || info.compressed || !info.indexPath) {
    throw new Error('非圧縮のインデックス済み FASTA (.fa + .fai) が必要です');
  }

  const faiRecords = parseFaiFile(info.indexPath, 100000);
  const rec =
    faiRecords.find(r => r.name === chr) ||
    faiRecords.find(r => r.name.toLowerCase() === chr.toLowerCase()) ||
    faiRecords.find(r => r.name.replace(/^chr/i, '') === chr.replace(/^chr/i, ''));

  if (!rec) {
    throw new Error(`染色体 / コンティグ "${chr}" が .fai に見つかりません`);
  }

  const start = Math.max(1, Math.min(rec.length, startReq));
  const end = Math.max(start, Math.min(rec.length, endReq));
  const span = end - start + 1;
  if (span > maxSpan) {
    throw new Error(`抽出範囲が広すぎます (${span.toLocaleString()} bp)。${(maxSpan / 1000).toFixed(0)} kb 以内を指定してください。`);
  }

  const start0 = start - 1;
  const end0 = end - 1;
  const startLine = Math.floor(start0 / rec.lineBases);
  const startCol = start0 % rec.lineBases;
  const endLine = Math.floor(end0 / rec.lineBases);
  const endCol = end0 % rec.lineBases;

  const byteStart = rec.offset + startLine * rec.lineWidth + startCol;
  const byteEnd = rec.offset + endLine * rec.lineWidth + endCol;
  const byteLen = byteEnd - byteStart + 1;

  const fd = fs.openSync(normFasta, 'r');
  try {
    const buf = Buffer.alloc(byteLen);
    fs.readSync(fd, buf, 0, byteLen, byteStart);
    const sequence = buf.toString('ascii').toUpperCase().replace(/[^ATGCNURYSWKMBDHV]/g, '');
    return { chr: rec.name, start, end, sequence };
  } finally {
    fs.closeSync(fd);
  }
}

// ─── 5. Extract Exact DNA Subsequence from Local Indexed FASTA ────────────────
router.post('/extract-locus', (req: Request, res: Response) => {
  try {
    const fastaPath = String(req.body?.fastaPath || '').trim();
    const chr = String(req.body?.chr || '').trim();
    const startReq = Math.max(1, Math.floor(Number(req.body?.start) || 1));
    const endReq = Math.max(startReq, Math.floor(Number(req.body?.end) || startReq));

    if (!fastaPath || !chr) {
      return res.status(400).json({ message: 'fastaPath と chr を指定してください' });
    }
    const result = readFastaSliceLocal(fastaPath, chr, startReq, endReq, 250000);
    return res.json({
      ...result,
      length: result.sequence.length,
    });
  } catch (err: any) {
    console.error('[GenomeBrowser] extract-locus error:', err);
    return res.status(400).json({ message: err?.message || '配列抽出に失敗しました' });
  }
});

// ─── 5b. Stream GFF3 / GTF / BED Features for 1-Click Jump Navigation ─────────
function parseGffAttrString(attrStr: string): { id?: string; name?: string; description?: string } {
  const out: { id?: string; name?: string; description?: string } = {};
  if (!attrStr || attrStr === '.') return out;
  if (attrStr.includes('=')) {
    for (const part of attrStr.split(';')) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const k = part.slice(0, eq).trim().toLowerCase();
      let v = part.slice(eq + 1).trim();
      try {
        v = decodeURIComponent(v);
      } catch {
        // ignore malformed URI sequence
      }
      if (k === 'id' && !out.id) out.id = v;
      else if ((k === 'name' || k === 'gene' || k === 'gene_name' || k === 'symbol') && !out.name) out.name = v;
      else if ((k === 'description' || k === 'note' || k === 'product') && !out.description) out.description = v;
    }
  } else {
    const mName =
      attrStr.match(/gene_name\s+"([^"]+)"/i) ||
      attrStr.match(/gene_id\s+"([^"]+)"/i) ||
      attrStr.match(/transcript_id\s+"([^"]+)"/i);
    if (mName) out.name = mName[1];
    const mId = attrStr.match(/transcript_id\s+"([^"]+)"/i) || attrStr.match(/gene_id\s+"([^"]+)"/i);
    if (mId) out.id = mId[1];
  }
  return out;
}

router.post('/gff-features', async (req: Request, res: Response) => {
  try {
    const rawPath = String(req.body?.filePath || '').trim();
    const query = String(req.body?.query || '').trim().toLowerCase();
    const limit = Math.min(1000, Math.max(10, Number(req.body?.limit) || 300));
    if (!rawPath) {
      return res.status(400).json({ message: 'filePath を指定してください' });
    }
    const normPath = path.resolve(rawPath);
    if (!fs.existsSync(normPath) || !fs.statSync(normPath).isFile()) {
      return res.status(404).json({ message: `ファイルが見つかりません: ${normPath}` });
    }

    const filename = path.basename(normPath);
    const { format, compressed } = classifyGenomeFile(filename);
    const isBed = format === 'bed';
    const primaryTypes = new Set(['gene', 'mrna', 'transcript', 'lnc_rna', 'pseudogene', 'ncrna', 'rrna', 'trna', 'mirna']);

    const primary: Array<{
      id: string;
      name: string;
      type: string;
      chr: string;
      start: number;
      end: number;
      strand: string;
      trackName: string;
      description?: string;
    }> = [];
    const fallback: typeof primary = [];

    let truncated = false;
    let lineIdx = 0;

    const rawStream = fs.createReadStream(normPath);
    const inputStream: NodeJS.ReadableStream = compressed ? rawStream.pipe(zlib.createGunzip()) : rawStream;
    const rl = readline.createInterface({ input: inputStream, crlfDelay: Infinity });

    try {
      for await (const line of rl) {
        lineIdx++;
        if (!line || line[0] === '#' || line.startsWith('track ') || line.startsWith('browser ')) continue;
        const cols = line.split('\t');

        if (isBed) {
          if (cols.length < 3) continue;
          const chr = cols[0]!.trim();
          const start = parseInt(cols[1]!, 10) + 1;
          const end = parseInt(cols[2]!, 10);
          if (!chr || !Number.isFinite(start) || !Number.isFinite(end)) continue;
          const name = cols[3] && cols[3].trim() !== '.' ? cols[3].trim() : `${chr}:${start}-${end}`;
          const strand = cols[5]?.trim() || '.';
          if (query && !name.toLowerCase().includes(query) && !chr.toLowerCase().includes(query)) continue;
          primary.push({
            id: `${filename}_${lineIdx}`,
            name,
            type: 'region',
            chr,
            start: Math.min(start, end),
            end: Math.max(start, end),
            strand,
            trackName: filename,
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

        const attrStr = cols[8] || '';
        const isPrimary = primaryTypes.has(ftype.toLowerCase());
        if (!isPrimary && primary.length > 0 && fallback.length >= limit) continue;

        if (
          query &&
          !chr.toLowerCase().includes(query) &&
          !ftype.toLowerCase().includes(query) &&
          !attrStr.toLowerCase().includes(query)
        ) {
          continue;
        }

        const attrs = parseGffAttrString(attrStr);
        const label = attrs.name || attrs.id || `${ftype} (${chr}:${start}-${end})`;
        const item = {
          id: attrs.id || `${filename}_${lineIdx}`,
          name: label,
          type: ftype,
          chr,
          start: Math.min(start, end),
          end: Math.max(start, end),
          strand,
          trackName: filename,
          description: attrs.description,
        };

        if (isPrimary) {
          primary.push(item);
          if (primary.length >= limit) {
            truncated = true;
            break;
          }
        } else if (fallback.length < limit) {
          fallback.push(item);
        }
      }
    } finally {
      rl.close();
      rawStream.destroy();
    }

    return res.json({
      features: primary.length > 0 ? primary : fallback,
      truncated,
    });
  } catch (err: any) {
    console.error('[GenomeBrowser] gff-features error:', err);
    return res.status(500).json({ message: err?.message || 'GFF3 フィーチャーの読み取りに失敗しました' });
  }
});

// ─── 5c. Fetch All GFF3/GTF Sub-Features (Exon / CDS / UTR) in a Genomic Region ──
function parseGffFullAttrs(attrStr: string): {
  id?: string;
  parent?: string;
  name?: string;
  description?: string;
} {
  const out: { id?: string; parent?: string; name?: string; description?: string } = {};
  if (!attrStr || attrStr === '.') return out;
  if (attrStr.includes('=')) {
    for (const part of attrStr.split(';')) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const k = part.slice(0, eq).trim().toLowerCase();
      let v = part.slice(eq + 1).trim();
      try {
        v = decodeURIComponent(v);
      } catch {
        // ignore
      }
      if (k === 'id' && !out.id) out.id = v;
      else if (k === 'parent' && !out.parent) out.parent = v.split(',')[0]?.trim();
      else if ((k === 'name' || k === 'gene' || k === 'gene_name' || k === 'symbol') && !out.name) out.name = v;
      else if ((k === 'description' || k === 'note' || k === 'product') && !out.description) out.description = v;
    }
  } else {
    const mTx = attrStr.match(/transcript_id\s+"([^"]+)"/i);
    const mGene = attrStr.match(/gene_id\s+"([^"]+)"/i);
    const mName = attrStr.match(/gene_name\s+"([^"]+)"/i) || mTx || mGene;
    if (mName) out.name = mName[1];
    if (mTx) out.parent = mTx[1];
    else if (mGene) out.parent = mGene[1];
    if (mTx) out.id = mTx[1];
    else if (mGene) out.id = mGene[1];
  }
  return out;
}

router.post('/gff-region-children', async (req: Request, res: Response) => {
  try {
    const rawPath = String(req.body?.filePath || '').trim();
    const chr = String(req.body?.chr || '').trim();
    const start = Math.max(1, Math.floor(Number(req.body?.start) || 1));
    const end = Math.max(start, Math.floor(Number(req.body?.end) || start));
    const featureId = String(req.body?.featureId || '').trim();

    if (!rawPath || !chr) {
      return res.status(400).json({ message: 'filePath と chr を指定してください' });
    }
    const normPath = path.resolve(rawPath);
    if (!fs.existsSync(normPath) || !fs.statSync(normPath).isFile()) {
      return res.status(404).json({ message: `ファイルが見つかりません: ${normPath}` });
    }

    const filename = path.basename(normPath);
    const { kind, format, compressed } = classifyGenomeFile(filename);
    const idx = detectSiblingIndexes(normPath, kind, format, compressed);
    const isBed = format === 'bed';

    const chrMatches = (a: string, b: string) =>
      a === b ||
      a.toLowerCase() === b.toLowerCase() ||
      a.replace(/^chr/i, '').toLowerCase() === b.replace(/^chr/i, '').toLowerCase();

    const collected: Array<{
      id: string;
      name: string;
      type: string;
      chr: string;
      start: number;
      end: number;
      strand: 1 | -1;
      phase: number;
      parentId?: string;
    }> = [];

    let lineCounter = 0;
    const consumeLine = (line: string) => {
      lineCounter++;
      if (!line || line[0] === '#' || line.startsWith('track ') || line.startsWith('browser ')) return;
      const cols = line.split('\t');
      if (isBed) {
        if (cols.length < 3) return;
        const c = cols[0]!.trim();
        if (!chrMatches(c, chr)) return;
        const s = parseInt(cols[1]!, 10) + 1;
        const e = parseInt(cols[2]!, 10);
        if (!Number.isFinite(s) || !Number.isFinite(e) || e < start || s > end) return;
        collected.push({
          id: `bed_${lineCounter}`,
          name: cols[3] && cols[3].trim() !== '.' ? cols[3].trim() : `${c}:${s}-${e}`,
          type: 'region',
          chr: c,
          start: Math.min(s, e),
          end: Math.max(s, e),
          strand: cols[5]?.trim() === '-' ? -1 : 1,
          phase: 0,
        });
        return;
      }
      if (cols.length < 8) return;
      const c = cols[0]!.trim();
      if (!chrMatches(c, chr)) return;
      const ftype = cols[2]!.trim();
      const s = parseInt(cols[3]!, 10);
      const e = parseInt(cols[4]!, 10);
      if (!Number.isFinite(s) || !Number.isFinite(e) || e < start || s > end) return;
      const strand: 1 | -1 = cols[6]?.trim() === '-' ? -1 : 1;
      const phaseRaw = parseInt(cols[7] || '0', 10);
      const phase = Number.isFinite(phaseRaw) && phaseRaw >= 0 && phaseRaw <= 2 ? phaseRaw : 0;
      const attrs = parseGffFullAttrs(cols[8] || '');
      collected.push({
        id: attrs.id || `gff_${lineCounter}`,
        name: attrs.name || attrs.id || `${ftype} (${s}..${e})`,
        type: ftype,
        chr: c,
        start: Math.min(s, e),
        end: Math.max(s, e),
        strand,
        phase,
        parentId: attrs.parent,
      });
    };

    // Fast Tabix (.tbi / .csi) random access for bgzipped GFF3/GTF/BED
    if (compressed && idx.indexPath && (idx.indexKind === 'tbi' || idx.indexKind === 'csi')) {
      const tabix = new TabixIndexedFile({
        path: normPath,
        ...(idx.indexKind === 'csi' ? { csiPath: idx.indexPath } : { tbiPath: idx.indexPath }),
      });
      const refNames = await tabix.getReferenceSequenceNames();
      const matchedChr = refNames.find(r => chrMatches(r, chr)) || chr;
      await tabix.getLines(matchedChr, Math.max(0, start - 1), end, {
        lineCallback: (line: string) => consumeLine(line),
      });
    } else {
      const rawStream = fs.createReadStream(normPath);
      const inputStream: NodeJS.ReadableStream = compressed ? rawStream.pipe(zlib.createGunzip()) : rawStream;
      const rl = readline.createInterface({ input: inputStream, crlfDelay: Infinity });
      try {
        for await (const line of rl) {
          consumeLine(line);
          if (collected.length >= 2000) break;
        }
      } finally {
        rl.close();
        rawStream.destroy();
      }
    }

    // If a parent gene/mRNA featureId was specified, prioritize its direct/grandchild transcripts & exons/CDS
    let filtered = collected;
    if (featureId) {
      const targetIds = new Set<string>([featureId]);
      // Collect child mRNA/transcript IDs whose parentId === featureId
      for (const f of collected) {
        if (f.parentId && targetIds.has(f.parentId) && f.id) {
          targetIds.add(f.id);
        }
      }
      const related = collected.filter(
        f => targetIds.has(f.id) || (f.parentId && targetIds.has(f.parentId))
      );
      if (related.length > 0) {
        filtered = related;
      }
    }

    // Group transcripts cleanly so multi-isoform genes can pick a single transcript cleanly
    const transcripts = filtered.filter(f =>
      ['mrna', 'transcript', 'lnc_rna'].includes(f.type.toLowerCase())
    );
    const defaultTxId = transcripts[0]?.id || '';

    const cdsAll = filtered.filter(f => f.type.toLowerCase() === 'cds');
    const exonAll = filtered.filter(f => f.type.toLowerCase() === 'exon');
    const utrAll = filtered.filter(f => f.type.toLowerCase().includes('utr'));

    // If multiple isoforms exist, prefer defaultTxId children when non-empty
    const pickIsoform = <T extends { parentId?: string }>(arr: T[]) => {
      if (!defaultTxId || transcripts.length <= 1) return arr;
      const sub = arr.filter(x => x.parentId === defaultTxId);
      return sub.length > 0 ? sub : arr;
    };

    const cds = pickIsoform(cdsAll).sort((a, b) => a.start - b.start);
    const exons = pickIsoform(exonAll).sort((a, b) => a.start - b.start);
    const utrs = pickIsoform(utrAll).sort((a, b) => a.start - b.start);

    return res.json({
      chr,
      start,
      end,
      transcripts: transcripts.map(t => ({ id: t.id, name: t.name, start: t.start, end: t.end, strand: t.strand })),
      defaultTranscriptId: defaultTxId,
      allFeatures: filtered.slice(0, 500),
      cds,
      exons,
      utrs,
    });
  } catch (err: any) {
    console.error('[GenomeBrowser] gff-region-children error:', err);
    return res.status(500).json({ message: err?.message || 'GFF3 サブ領域の取得に失敗しました' });
  }
});

// ─── 5d. BAM Consensus Sequence Caller over Selected GFF3 Region(s) ───────────
const IUPAC_FROM_MASK: Record<number, string> = {
  // bitmask: A=1, C=2, G=4, T=8
  1: 'A',
  2: 'C',
  4: 'G',
  8: 'T',
  3: 'M', // A+C
  5: 'R', // A+G
  9: 'W', // A+T
  6: 'S', // C+G
  10: 'Y', // C+T
  12: 'K', // G+T
  7: 'V', // A+C+G
  11: 'H', // A+C+T
  13: 'D', // A+G+T
  14: 'B', // C+G+T
  15: 'N',
};

const COMP_IUPAC: Record<string, string> = {
  A: 'T', T: 'A', G: 'C', C: 'G',
  R: 'Y', Y: 'R', S: 'S', W: 'W',
  K: 'M', M: 'K', B: 'V', V: 'B',
  D: 'H', H: 'D', N: 'N',
  a: 't', t: 'a', g: 'c', c: 'g',
  r: 'y', y: 'r', s: 's', w: 'w',
  k: 'm', m: 'k', b: 'v', v: 'b',
  d: 'h', h: 'd', n: 'n',
};

function revCompSeq(seq: string): string {
  let out = '';
  for (let i = seq.length - 1; i >= 0; i--) {
    const ch = seq[i]!;
    out += COMP_IUPAC[ch] || ch;
  }
  return out;
}

router.post('/bam-consensus', async (req: Request, res: Response) => {
  try {
    const bamPathRaw = String(req.body?.bamPath || '').trim();
    const fastaPathRaw = String(req.body?.fastaPath || '').trim();
    const chr = String(req.body?.chr || '').trim();
    const rawRegions: Array<{
      start: number;
      end: number;
      name?: string;
      type?: string;
      phase?: number;
    }> = Array.isArray(req.body?.regions) ? req.body.regions : [];

    if (!bamPathRaw || !chr || rawRegions.length === 0) {
      return res.status(400).json({
        message: 'bamPath、chr、および 1 つ以上の対象領域 (regions) を指定してください',
      });
    }

    const normBam = path.resolve(bamPathRaw);
    if (!fs.existsSync(normBam) || !fs.statSync(normBam).isFile()) {
      return res.status(404).json({ message: `BAM ファイルが見つかりません: ${normBam}` });
    }

    const bamIdx = detectSiblingIndexes(normBam, 'alignment', 'bam', true);
    if (!bamIdx.indexPath || (bamIdx.indexKind !== 'bai' && bamIdx.indexKind !== 'csi')) {
      return res.status(400).json({
        message: `BAM ファイル (${path.basename(normBam)}) の横に .bai または .csi インデックスが見つかりません。samtools index で作成してください。`,
      });
    }

    const regions = rawRegions
      .map((r, i) => ({
        start: Math.max(1, Math.floor(Number(r.start) || 1)),
        end: Math.max(1, Math.floor(Number(r.end) || 1)),
        name: String(r.name || `Region ${i + 1}`),
        type: String(r.type || 'exon'),
        phase: Number.isFinite(Number(r.phase)) ? Number(r.phase) : 0,
      }))
      .map(r => ({ ...r, start: Math.min(r.start, r.end), end: Math.max(r.start, r.end) }));

    const minStart = Math.min(...regions.map(r => r.start));
    const maxEnd = Math.max(...regions.map(r => r.end));

    const mode: 'genomic' | 'spliced' = req.body?.mode === 'spliced' ? 'spliced' : 'genomic';
    const strand: 1 | -1 = Number(req.body?.strand) === -1 ? -1 : 1;
    const reverseComplementOnMinus = req.body?.reverseComplementOnMinus !== false;
    const upstreamBp = Math.max(0, Math.min(10000, Math.floor(Number(req.body?.upstreamBp) || 0)));
    const downstreamBp = Math.max(0, Math.min(10000, Math.floor(Number(req.body?.downstreamBp) || 0)));
    const minDepth = Math.max(1, Math.min(1000, Math.floor(Number(req.body?.minDepth) || 3)));
    const minBaseQual = Math.max(0, Math.min(60, Math.floor(Number(req.body?.minBaseQual ?? 13))));
    const minMapQual = Math.max(0, Math.min(60, Math.floor(Number(req.body?.minMapQual ?? 0))));
    const lowCovMode: 'N' | 'ref_lower' | 'ref_upper' =
      req.body?.lowCovMode === 'ref_lower' || req.body?.lowCovMode === 'ref_upper'
        ? req.body.lowCovMode
        : 'N';
    const useIupac = req.body?.useIupac !== false;
    const hetThreshold = Math.max(0.1, Math.min(0.49, Number(req.body?.hetThreshold) || 0.25));
    const includeIndels = req.body?.includeIndels !== false;

    // 1. Open BAM first to get exact chromosome length (for safe flank clamping)
    const bam = new BamFile({
      bamPath: normBam,
      ...(bamIdx.indexKind === 'csi' ? { csiPath: bamIdx.indexPath } : { baiPath: bamIdx.indexPath }),
    });

    await bam.getHeader();
    const bamContigs = bam.indexToChr || [];
    const matchedContig =
      bamContigs.find(c => c.refName === chr) ||
      bamContigs.find(c => c.refName.toLowerCase() === chr.toLowerCase()) ||
      bamContigs.find(
        c => c.refName.replace(/^chr/i, '').toLowerCase() === chr.replace(/^chr/i, '').toLowerCase()
      );
    const matchedBamChr = matchedContig?.refName || chr;
    const contigLen = matchedContig?.length && matchedContig.length > 0 ? matchedContig.length : undefined;

    // Expand query bounding box with transcriptional 5' upstream & 3' downstream flanks
    const leftExpand = strand === 1 ? upstreamBp : downstreamBp;
    const rightExpand = strand === 1 ? downstreamBp : upstreamBp;
    const queryStart = Math.max(1, minStart - leftExpand);
    const queryEnd = contigLen ? Math.min(contigLen, maxEnd + rightExpand) : maxEnd + rightExpand;
    const span = queryEnd - queryStart + 1;
    if (span > 250000) {
      return res.status(400).json({
        message: `上流・下流を含む選択領域が広すぎます (${span.toLocaleString()} bp)。250 kb 以内に収めてください。`,
      });
    }

    const upstreamRange: [number, number] | null =
      strand === 1
        ? queryStart < minStart
          ? [queryStart, minStart - 1]
          : null
        : queryEnd > maxEnd
        ? [maxEnd + 1, queryEnd]
        : null;
    const downstreamRange: [number, number] | null =
      strand === 1
        ? queryEnd > maxEnd
          ? [maxEnd + 1, queryEnd]
          : null
        : queryStart < minStart
        ? [queryStart, minStart - 1]
        : null;

    // 2. Optional reference sequence from local FASTA (.fa + .fai) over [queryStart .. queryEnd]
    let refSeqSpan = '';
    if (fastaPathRaw) {
      try {
        const sliced = readFastaSliceLocal(fastaPathRaw, chr, queryStart, queryEnd, 250000);
        refSeqSpan = sliced.sequence;
      } catch {
        refSeqSpan = '';
      }
    }

    const records = await bam.getRecordsForRange(matchedBamChr, queryStart - 1, queryEnd);

    // 3. Allocate pileup typed arrays over [queryStart .. queryEnd] (0-based local index i = pos1 - queryStart)
    const cA = new Uint32Array(span);
    const cC = new Uint32Array(span);
    const cG = new Uint32Array(span);
    const cT = new Uint32Array(span);
    const cN = new Uint32Array(span);
    const cDel = new Uint32Array(span);
    const insMap = new Map<number, Map<string, number>>();

    let usedReadCount = 0;

    for (const rec of records) {
      // Skip unmapped (4), secondary (256), QC-fail (512), duplicate (1024), supplementary (2048)
      if ((rec.flags & 0xf04) !== 0) continue;
      if (minMapQual > 0 && (rec.mq ?? 255) < minMapQual) continue;

      const seq = rec.seq;
      if (!seq) continue;
      const qual = rec.qual;
      const cigar = rec.NUMERIC_CIGAR;
      if (!cigar || cigar.length === 0) continue;

      usedReadCount++;
      let refPos1 = rec.start + 1; // BamRecord.start is 0-based -> convert to 1-based
      let qPos = 0;

      for (let ci = 0; ci < cigar.length; ci++) {
        const entry = cigar[ci]!;
        const op = entry & 0xf;
        const opLen = entry >>> 4;

        if (op === 0 || op === 7 || op === 8) {
          // M, =, X (alignment match/mismatch)
          for (let k = 0; k < opLen; k++) {
            const idx = refPos1 - queryStart;
            if (idx >= 0 && idx < span) {
              const bq = qual && qPos < qual.length ? qual[qPos]! : 30;
              if (bq >= minBaseQual) {
                const ch = seq.charCodeAt(qPos);
                if (ch === 65 || ch === 97) cA[idx]++;
                else if (ch === 67 || ch === 99) cC[idx]++;
                else if (ch === 71 || ch === 103) cG[idx]++;
                else if (ch === 84 || ch === 116) cT[idx]++;
                else cN[idx]++;
              }
            }
            refPos1++;
            qPos++;
          }
        } else if (op === 1) {
          // I (insertion to reference — occurs right AFTER refPos1 - 1)
          const anchorIdx = refPos1 - 1 - queryStart;
          if (includeIndels && anchorIdx >= 0 && anchorIdx < span && opLen <= 100) {
            const insSeq = seq.slice(qPos, qPos + opLen).toUpperCase();
            if (insSeq) {
              let inner = insMap.get(anchorIdx);
              if (!inner) {
                inner = new Map<string, number>();
                insMap.set(anchorIdx, inner);
              }
              inner.set(insSeq, (inner.get(insSeq) || 0) + 1);
            }
          }
          qPos += opLen;
        } else if (op === 2) {
          // D (deletion from reference)
          for (let k = 0; k < opLen; k++) {
            const idx = refPos1 - queryStart;
            if (idx >= 0 && idx < span) {
              cDel[idx]++;
            }
            refPos1++;
          }
        } else if (op === 3) {
          // N (RNA-seq spliced intron skip — DO NOT count as deletion!)
          refPos1 += opLen;
        } else if (op === 4) {
          // S (soft clip — consumes query only)
          qPos += opLen;
        }
        // op 5 (H) and 6 (P) consume neither ref nor query
      }
    }

    // 4. Call consensus per genomic coordinate inside a target interval [segStart .. segEnd]
    interface VariantDiff {
      genomicPos: number;
      type: 'SNP' | 'HET' | 'INS' | 'DEL';
      ref: string;
      alt: string;
      depth: number;
      counts: string;
    }

    const variants: VariantDiff[] = [];
    let totalBasesEvaluated = 0;
    let coveredBases = 0;
    let depthSum = 0;
    let maxDepth = 0;
    let snpCount = 0;
    let hetCount = 0;
    let indelCount = 0;
    let lowCovBases = 0;

    // Build consensus string for a 1-based genomic interval [segStart .. segEnd] (always in '+' genomic order)
    // Also returns a mapping array posToConsOffset (length segEnd - segStart + 1) for genomic coordinate projection
    const callIntervalConsensus = (
      segStart: number,
      segEnd: number,
      recordStats: boolean
    ): { consSeq: string; refSeq: string; posToOutLen: number[] } => {
      const parts: string[] = [];
      const refParts: string[] = [];
      const posToOutLen: number[] = [];
      let curOutLen = 0;

      for (let pos1 = segStart; pos1 <= segEnd; pos1++) {
        const idx = pos1 - queryStart;
        const a = cA[idx]!;
        const c = cC[idx]!;
        const g = cG[idx]!;
        const t = cT[idx]!;
        const n = cN[idx]!;
        const del = cDel[idx]!;
        const nonDel = a + c + g + t + n;
        const depth = nonDel + del;
        const refBase = refSeqSpan && idx < refSeqSpan.length ? refSeqSpan[idx]! : 'N';
        refParts.push(refBase);

        if (recordStats) {
          totalBasesEvaluated++;
          depthSum += depth;
          if (depth > maxDepth) maxDepth = depth;
        }

        let called = '';
        if (depth < minDepth) {
          if (recordStats) lowCovBases++;
          if (lowCovMode === 'ref_lower' && refBase !== 'N') called = refBase.toLowerCase();
          else if (lowCovMode === 'ref_upper' && refBase !== 'N') called = refBase.toUpperCase();
          else called = 'N';
        } else {
          if (recordStats) coveredBases++;

          if (includeIndels && del / depth >= 0.5) {
            called = ''; // Deleted in consensus!
            if (recordStats) {
              indelCount++;
              if (variants.length < 500) {
                variants.push({
                  genomicPos: pos1,
                  type: 'DEL',
                  ref: refBase,
                  alt: '-',
                  depth,
                  counts: `Del:${del}/${depth}`,
                });
              }
            }
          } else {
            const acgtTotal = a + c + g + t;
            if (acgtTotal === 0) {
              called = 'N';
            } else {
              const entries: Array<{ base: string; bit: number; count: number }> = [
                { base: 'A', bit: 1, count: a },
                { base: 'C', bit: 2, count: c },
                { base: 'G', bit: 4, count: g },
                { base: 'T', bit: 8, count: t },
              ].sort((x, y) => y.count - x.count);

              if (useIupac) {
                let mask = 0;
                for (const ent of entries) {
                  if (ent.count / acgtTotal >= hetThreshold) mask |= ent.bit;
                }
                called = (mask > 0 ? IUPAC_FROM_MASK[mask] : entries[0]!.base) || entries[0]!.base;
              } else {
                called = entries[0]!.base;
              }

              const isHet = !['A', 'C', 'G', 'T', 'N'].includes(called);
              if (recordStats && refBase !== 'N' && called !== refBase) {
                if (isHet) hetCount++;
                else snpCount++;
                if (variants.length < 500) {
                  variants.push({
                    genomicPos: pos1,
                    type: isHet ? 'HET' : 'SNP',
                    ref: refBase,
                    alt: called,
                    depth,
                    counts: `A:${a} C:${c} G:${g} T:${t}`,
                  });
                }
              }
            }
          }

          // Check insertion right AFTER this position
          if (includeIndels) {
            const insCandidates = insMap.get(idx);
            if (insCandidates && insCandidates.size > 0) {
              let bestIns = '';
              let bestCount = 0;
              for (const [insStr, cnt] of insCandidates.entries()) {
                if (cnt > bestCount) {
                  bestCount = cnt;
                  bestIns = insStr;
                }
              }
              if (bestIns && bestCount >= minDepth && bestCount / depth >= 0.5) {
                called += bestIns;
                if (recordStats) {
                  indelCount++;
                  if (variants.length < 500) {
                    variants.push({
                      genomicPos: pos1,
                      type: 'INS',
                      ref: refBase,
                      alt: `${refBase}+${bestIns}`,
                      depth,
                      counts: `Ins(${bestIns}):${bestCount}/${depth}`,
                    });
                  }
                }
              }
            }
          }
        }

        parts.push(called);
        curOutLen += called.length;
        posToOutLen.push(curOutLen);
      }

      return { consSeq: parts.join(''), refSeq: refParts.join(''), posToOutLen };
    };

    // 5. Assemble final consensus sequence + mapped annotations
    const annotations: Array<{
      id: string;
      name: string;
      type: string;
      start: number;
      end: number;
      strand: 1 | -1;
      color: string;
      notes?: string;
      translationFrames?: Array<1 | 2 | 3>;
      translationAaOffset?: number;
    }> = [];

    const doRevComp = strand === -1 && reverseComplementOnMinus;
    let finalConsensus = '';
    let finalReference = '';
    const actualUpstreamBp = upstreamRange ? upstreamRange[1] - upstreamRange[0] + 1 : 0;
    const actualDownstreamBp = downstreamRange ? downstreamRange[1] - downstreamRange[0] + 1 : 0;

    if (mode === 'spliced') {
      // Sort regions in 5' -> 3' transcriptional order
      const ordered = [...regions].sort((a, b) => (strand === 1 ? a.start - b.start : b.end - a.end));
      const consPieces: string[] = [];
      const refPieces: string[] = [];
      let cursor = 1;

      // Optional 5' upstream flank before spliced exons/CDS
      if (upstreamRange) {
        const upRes = callIntervalConsensus(upstreamRange[0], upstreamRange[1], true);
        const upCons = doRevComp ? revCompSeq(upRes.consSeq) : upRes.consSeq;
        const upRef = doRevComp ? revCompSeq(upRes.refSeq) : upRes.refSeq;
        if (upCons.length > 0) {
          consPieces.push(upCons);
          refPieces.push(upRef);
          annotations.push({
            id: 'bam_cons_upstream_5p',
            name: `Upstream 5' Flank (${upCons.length} bp)`,
            type: 'promoter',
            start: cursor,
            end: cursor + upCons.length - 1,
            strand: 1,
            color: '#F59E0B',
            notes: `5' upstream region (${matchedBamChr}:${upstreamRange[0]}..${upstreamRange[1]})`,
          });
          cursor += upCons.length;
        }
      }

      const splicedStart = cursor;
      ordered.forEach((seg, idx) => {
        const resSeg = callIntervalConsensus(seg.start, seg.end, true);
        const pieceCons = doRevComp ? revCompSeq(resSeg.consSeq) : resSeg.consSeq;
        const pieceRef = doRevComp ? revCompSeq(resSeg.refSeq) : resSeg.refSeq;
        consPieces.push(pieceCons);
        refPieces.push(pieceRef);

        if (pieceCons.length > 0) {
          const isCds = seg.type.toLowerCase() === 'cds';
          annotations.push({
            id: `bam_cons_seg_${idx + 1}`,
            name: seg.name || `${isCds ? 'CDS' : 'Exon'} ${idx + 1}`,
            type: isCds ? 'cds' : 'misc',
            start: cursor,
            end: cursor + pieceCons.length - 1,
            strand: 1,
            color: isCds ? '#0EA5E9' : '#14B8A6',
            notes: `Genomic ${matchedBamChr}:${seg.start}..${seg.end} (${strand === 1 ? '+' : '-'})`,
          });
          cursor += pieceCons.length;
        }
      });
      const splicedEnd = cursor - 1;

      // Optional 3' downstream flank after spliced exons/CDS
      if (downstreamRange) {
        const downRes = callIntervalConsensus(downstreamRange[0], downstreamRange[1], true);
        const downCons = doRevComp ? revCompSeq(downRes.consSeq) : downRes.consSeq;
        const downRef = doRevComp ? revCompSeq(downRes.refSeq) : downRes.refSeq;
        if (downCons.length > 0) {
          consPieces.push(downCons);
          refPieces.push(downRef);
          annotations.push({
            id: 'bam_cons_downstream_3p',
            name: `Downstream 3' Flank (${downCons.length} bp)`,
            type: 'misc',
            start: cursor,
            end: cursor + downCons.length - 1,
            strand: 1,
            color: '#64748B',
            notes: `3' downstream region (${matchedBamChr}:${downstreamRange[0]}..${downstreamRange[1]})`,
          });
          cursor += downCons.length;
        }
      }

      finalConsensus = consPieces.join('');
      finalReference = refPieces.join('');

      const allCds = ordered.every(r => r.type.toLowerCase() === 'cds');
      if (splicedEnd - splicedStart + 1 >= 3) {
        const initPhase = ordered[0]?.phase || 0;
        const frame = ((initPhase % 3) + 1) as 1 | 2 | 3;
        annotations.push({
          id: 'bam_cons_translation',
          name: allCds ? 'Consensus CDS Translation' : 'Consensus Exon Translation',
          type: 'translation',
          start: splicedStart,
          end: splicedEnd,
          strand: 1,
          color: '#10B981',
          translationFrames: allCds ? [frame] : [1, 2, 3],
          translationAaOffset: 0,
          notes: allCds
            ? `Spliced BAM consensus translation (Frame +${frame})`
            : 'Spliced BAM consensus 3-frame translation',
        });
      }
    } else {
      // Genomic mode: full consensus across [queryStart .. queryEnd]
      const full = callIntervalConsensus(queryStart, queryEnd, true);
      finalConsensus = doRevComp ? revCompSeq(full.consSeq) : full.consSeq;
      finalReference = doRevComp ? revCompSeq(full.refSeq) : full.refSeq;
      const totalOutLen = finalConsensus.length;

      // Project any genomic coordinate range onto the consensus coordinates (indel-aware!)
      const mapPosRange = (gStart: number, gEnd: number): [number, number] | null => {
        if (totalOutLen === 0) return null;
        const sIdx = Math.max(0, Math.min(full.posToOutLen.length - 1, gStart - queryStart));
        const eIdx = Math.max(0, Math.min(full.posToOutLen.length - 1, gEnd - queryStart));
        const fwdStart1 = (sIdx === 0 ? 0 : full.posToOutLen[sIdx - 1]!) + 1;
        const fwdEnd1 = full.posToOutLen[eIdx]!;
        if (fwdEnd1 < fwdStart1) return null;
        if (!doRevComp) {
          return [Math.max(1, fwdStart1), Math.min(totalOutLen, fwdEnd1)];
        }
        const rcStart1 = totalOutLen - fwdEnd1 + 1;
        const rcEnd1 = totalOutLen - fwdStart1 + 1;
        return [Math.max(1, rcStart1), Math.min(totalOutLen, rcEnd1)];
      };

      if (upstreamRange) {
        const mappedUp = mapPosRange(upstreamRange[0], upstreamRange[1]);
        if (mappedUp) {
          annotations.push({
            id: 'bam_cons_upstream_5p',
            name: `Upstream 5' Flank (${mappedUp[1] - mappedUp[0] + 1} bp)`,
            type: 'promoter',
            start: mappedUp[0],
            end: mappedUp[1],
            strand: 1,
            color: '#F59E0B',
            notes: `5' upstream region (${matchedBamChr}:${upstreamRange[0]}..${upstreamRange[1]})`,
          });
        }
      }

      const ordered = [...regions].sort((a, b) => (strand === 1 ? a.start - b.start : b.end - a.end));
      let cumCdsBp = 0;

      ordered.forEach((seg, idx) => {
        const mapped = mapPosRange(seg.start, seg.end);
        if (!mapped) return;
        const lowerT = seg.type.toLowerCase();
        const isCds = lowerT === 'cds';
        const isUtr = lowerT.includes('utr');
        annotations.push({
          id: `bam_cons_g_${idx + 1}`,
          name: seg.name || `${seg.type} ${idx + 1}`,
          type: isCds ? 'cds' : isUtr ? 'utr' : 'misc',
          start: mapped[0],
          end: mapped[1],
          strand: 1,
          color: isCds ? '#0EA5E9' : isUtr ? '#6366F1' : '#14B8A6',
          notes: `Genomic ${matchedBamChr}:${seg.start}..${seg.end}`,
        });

        if (isCds) {
          const segLen = mapped[1] - mapped[0] + 1;
          const phaseOffset = (3 - (cumCdsBp % 3)) % 3;
          const frame = (phaseOffset + 1) as 1 | 2 | 3;
          const aaOffset = Math.ceil(cumCdsBp / 3);
          if (segLen - phaseOffset >= 3) {
            annotations.push({
              id: `bam_cons_tr_${idx + 1}`,
              name: `Translation (${seg.name || `CDS ${idx + 1}`})`,
              type: 'translation',
              start: mapped[0],
              end: mapped[1],
              strand: 1,
              color: '#10B981',
              translationFrames: [frame],
              translationAaOffset: aaOffset,
              notes: `In-frame consensus translation (Frame +${frame}, phase ${phaseOffset})`,
            });
          }
          cumCdsBp += segLen;
        }
      });

      if (downstreamRange) {
        const mappedDown = mapPosRange(downstreamRange[0], downstreamRange[1]);
        if (mappedDown) {
          annotations.push({
            id: 'bam_cons_downstream_3p',
            name: `Downstream 3' Flank (${mappedDown[1] - mappedDown[0] + 1} bp)`,
            type: 'misc',
            start: mappedDown[0],
            end: mappedDown[1],
            strand: 1,
            color: '#64748B',
            notes: `3' downstream region (${matchedBamChr}:${downstreamRange[0]}..${downstreamRange[1]})`,
          });
        }
      }
    }

    const meanDepth =
      totalBasesEvaluated > 0 ? Number((depthSum / totalBasesEvaluated).toFixed(1)) : 0;
    const coveredPercent =
      totalBasesEvaluated > 0
        ? Number(((coveredBases / totalBasesEvaluated) * 100).toFixed(1))
        : 0;

    return res.json({
      chr: matchedBamChr,
      start: queryStart,
      end: queryEnd,
      coreStart: minStart,
      coreEnd: maxEnd,
      upstreamBp: actualUpstreamBp,
      downstreamBp: actualDownstreamBp,
      strand: doRevComp ? strand : 1,
      orientedStrand: doRevComp ? strand : 1,
      mode,
      bamName: path.basename(normBam),
      indexKind: bamIdx.indexKind,
      readCount: usedReadCount,
      length: finalConsensus.length,
      consensusSequence: finalConsensus,
      referenceSequence: finalReference,
      stats: {
        totalBasesEvaluated,
        meanDepth,
        maxDepth,
        minDepthThreshold: minDepth,
        coveredBases,
        coveredPercent,
        lowCovBases,
        snpCount,
        hetCount,
        indelCount,
      },
      variants,
      annotations,
    });
  } catch (err: any) {
    console.error('[GenomeBrowser] bam-consensus error:', err);
    return res.status(500).json({
      message: err?.message || 'BAM コンセンサス配列の生成に失敗しました',
    });
  }
});

// ─── 6. Saved Genome Browser Sessions CRUD ────────────────────────────────────
function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

router.get('/sessions', (req: Request, res: Response) => {
  try {
    const rows = db
      .prepare('SELECT * FROM genome_sessions WHERE user_id = ? ORDER BY updated_at DESC')
      .all(req.userId) as any[];

    const sessions = rows.map(row => ({
      id: row.id,
      name: row.name,
      description: row.description || '',
      reference: safeJsonParse<any>(row.reference_json, {}),
      tracks: safeJsonParse<any[]>(row.tracks_json, []),
      locus: row.locus || '',
      bookmarks: safeJsonParse<any[]>(row.bookmarks_json, []),
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));
    return res.json(sessions);
  } catch (err: any) {
    return res.status(500).json({ message: err?.message || 'Failed to load genome sessions' });
  }
});

router.post('/sessions', (req: Request, res: Response) => {
  try {
    const id = req.body?.id ? Number(req.body.id) : null;
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ message: 'セッション名を入力してください' });

    const description = String(req.body?.description || '').trim();
    const referenceJson = JSON.stringify(req.body?.reference || {});
    const tracksJson = JSON.stringify(Array.isArray(req.body?.tracks) ? req.body.tracks : []);
    const locus = String(req.body?.locus || '').trim();
    const bookmarksJson = JSON.stringify(Array.isArray(req.body?.bookmarks) ? req.body.bookmarks : []);

    if (id) {
      db.prepare(
        `UPDATE genome_sessions
         SET name = ?, description = ?, reference_json = ?, tracks_json = ?, locus = ?, bookmarks_json = ?, updated_at = datetime('now', 'localtime')
         WHERE id = ? AND user_id = ?`
      ).run(name, description, referenceJson, tracksJson, locus, bookmarksJson, id, req.userId);
      const updated = db.prepare('SELECT * FROM genome_sessions WHERE id = ? AND user_id = ?').get(id, req.userId) as any;
      if (!updated) return res.status(404).json({ message: 'Session not found' });
      return res.json({
        id: updated.id,
        name: updated.name,
        description: updated.description || '',
        reference: safeJsonParse<any>(updated.reference_json, {}),
        tracks: safeJsonParse<any[]>(updated.tracks_json, []),
        locus: updated.locus || '',
        bookmarks: safeJsonParse<any[]>(updated.bookmarks_json, []),
        created_at: updated.created_at,
        updated_at: updated.updated_at,
      });
    }

    const result = db
      .prepare(
        `INSERT INTO genome_sessions (user_id, name, description, reference_json, tracks_json, locus, bookmarks_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.userId, name, description, referenceJson, tracksJson, locus, bookmarksJson);
    const created = db.prepare('SELECT * FROM genome_sessions WHERE id = ?').get(result.lastInsertRowid) as any;
    return res.status(201).json({
      id: created.id,
      name: created.name,
      description: created.description || '',
      reference: safeJsonParse<any>(created.reference_json, {}),
      tracks: safeJsonParse<any[]>(created.tracks_json, []),
      locus: created.locus || '',
      bookmarks: safeJsonParse<any[]>(created.bookmarks_json, []),
      created_at: created.created_at,
      updated_at: created.updated_at,
    });
  } catch (err: any) {
    return res.status(500).json({ message: err?.message || 'Failed to save genome session' });
  }
});

router.delete('/sessions/:id', (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM genome_sessions WHERE id = ? AND user_id = ?').run(id, req.userId);
    return res.json({ ok: true });
  } catch (err: any) {
    return res.status(500).json({ message: err?.message || 'Failed to delete genome session' });
  }
});

// ─── 7. Local Genome GFF3 Mapper (Exon-to-FASTA Liftoff-style Mapper) ────────
router.post('/map-genes-gff3', async (req: Request, res: Response) => {
  try {
    const fastaPathRaw = String(req.body?.fastaPath || '').trim();
    if (!fastaPathRaw) {
      return res.status(400).json({ message: 'ローカル FASTA のファイルパスを指定してください' });
    }
    const normFasta = path.resolve(fastaPathRaw);
    let fastaInfo = inspectAndRegisterFile(normFasta);
    if (fastaInfo.kind !== 'fasta' || fastaInfo.compressed) {
      return res.status(400).json({
        message: '非圧縮のローカル FASTA (.fa / .fasta / .fna) が必要です / Uncompressed local FASTA is required.',
      });
    }
    if (!fastaInfo.indexPath) {
      const built = await buildFaiIndexStreaming(normFasta);
      fastaInfo = inspectAndRegisterFile(normFasta, built.faiPath);
    }
    const faiEntries = parseFaiFile(fastaInfo.indexPath!, 50000);
    if (faiEntries.length === 0) {
      return res.status(400).json({ message: 'FASTA の .fai インデックスからコンティグを読み取れませんでした' });
    }

    const sequenceIds: number[] = Array.isArray(req.body?.sequenceIds)
      ? req.body.sequenceIds.map((x: unknown) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];
    const ensemblQueries: string[] = Array.isArray(req.body?.ensemblQueries)
      ? req.body.ensemblQueries.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];
    const ensemblSpecies = String(req.body?.ensemblSpecies || 'auto').trim();

    if (sequenceIds.length === 0 && ensemblQueries.length === 0) {
      return res.status(400).json({
        message: 'マッピングする遺伝子（LabFlow ライブラリ配列または Ensembl ID）を1件以上選択してください',
      });
    }
    if (sequenceIds.length + ensemblQueries.length > 40) {
      return res.status(400).json({
        message: '1回のマッピングで指定できる遺伝子は最大40件までです / Maximum 40 genes per run.',
      });
    }

    const queryGenes: MappingQueryGene[] = [];
    const fetchErrors: Array<{ query: string; message: string }> = [];

    // 1. Build query gene models from selected LabFlow bio_sequences rows
    if (sequenceIds.length > 0) {
      const placeholders = sequenceIds.map(() => '?').join(',');
      const rows = db
        .prepare(
          `SELECT id, name, description, seq_type, sequence, annotations_json, metadata_json
           FROM bio_sequences
           WHERE user_id = ? AND id IN (${placeholders})`
        )
        .all(req.userId, ...sequenceIds) as any[];

      for (const row of rows) {
        if (row.seq_type !== 'dna') {
          fetchErrors.push({
            query: row.name || `#${row.id}`,
            message: 'DNA配列のみマッピング対象です（タンパク質配列はスキップ）',
          });
          continue;
        }
        const model = buildQueryGeneFromBioSequence({
          id: row.id,
          name: row.name,
          description: row.description,
          sequence: row.sequence,
          annotations: safeJsonParse<any[]>(row.annotations_json, []),
          metadata: safeJsonParse<Record<string, any>>(row.metadata_json, {}),
        });
        if (model) {
          queryGenes.push(model);
        } else {
          fetchErrors.push({
            query: row.name || `#${row.id}`,
            message: '配列長が短すぎるか有効な Exon/DNA 配列がありません',
          });
        }
      }
    }

    // 2. Fetch query gene models directly from Ensembl REST API
    for (const q of ensemblQueries) {
      try {
        const model = await fetchEnsemblGeneModelForMapping(q, ensemblSpecies);
        queryGenes.push(model);
      } catch (err: any) {
        fetchErrors.push({
          query: q,
          message: err?.message || 'Ensembl からの取得に失敗しました',
        });
      }
    }

    if (queryGenes.length === 0) {
      return res.status(400).json({
        message:
          fetchErrors.length > 0
            ? `有効なクエリ遺伝子を取得できませんでした: ${fetchErrors[0]!.query} (${fetchErrors[0]!.message})`
            : '有効なクエリ遺伝子がありません',
        fetchErrors,
      });
    }

    const targetContig = String(req.body?.targetContig || '').trim() || undefined;
    const minIdentityPct = Math.max(50, Math.min(99, Number(req.body?.minIdentityPct ?? 75) || 75));
    const maxIntronBp = Math.max(5000, Math.min(250000, Number(req.body?.maxIntronBp ?? 60000) || 60000));
    const maxHitsPerGene = Math.max(1, Math.min(3, Number(req.body?.maxHitsPerGene ?? 1) || 1));
    const includeUtr = req.body?.includeUtr !== false;

    const mapped = await mapGenesToLocalFasta({
      fastaPath: normFasta,
      faiEntries,
      genes: queryGenes,
      targetContig,
      minIdentityPct,
      maxIntronBp,
      maxHitsPerGene,
      includeUtr,
    });

    const baseFastaName = path.basename(normFasta).replace(/\.(fa|fasta|fna|fas)$/i, '');
    const mappedHits = mapped.results.filter(r => r.status !== 'unmapped');
    const cleanToken = (s: string) =>
      String(s || '')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 36);
    let stem = `${baseFastaName}_mapped_genes`;
    if (mappedHits.length === 1) {
      const gTok = cleanToken(mappedHits[0]!.geneSymbol || mappedHits[0]!.geneId);
      if (gTok) stem = `${baseFastaName}_${gTok}`;
    } else if (mappedHits.length > 1) {
      const gTok = cleanToken(mappedHits[0]!.geneSymbol || mappedHits[0]!.geneId);
      stem = gTok ? `${baseFastaName}_${gTok}_plus${mappedHits.length - 1}` : `${baseFastaName}_${mappedHits.length}genes`;
    }

    const parentDir = path.dirname(normFasta);
    let suggestedFilename = `${stem}.gff3`;
    let suggestedPath = path.join(parentDir, suggestedFilename);
    let suffixNum = 2;
    while (fs.existsSync(suggestedPath) && suffixNum < 100) {
      suggestedFilename = `${stem}_${suffixNum}.gff3`;
      suggestedPath = path.join(parentDir, suggestedFilename);
      suffixNum++;
    }

    return res.json({
      ...mapped,
      fetchErrors,
      suggestedDir: parentDir,
      suggestedFilePath: suggestedPath,
      suggestedFilename,
    });
  } catch (err: any) {
    console.error('[GenomeBrowser] map-genes-gff3 error:', err);
    return res.status(500).json({
      message: err?.message || 'ローカルゲノムへの GFF3 マッピングに失敗しました',
    });
  }
});

// ─── 8. Save Generated GFF3 Directly to Local Disk & Register for IGV ────────
router.post('/save-gff3', (req: Request, res: Response) => {
  try {
    const rawPath = String(req.body?.filePath || '').trim();
    const content = String(req.body?.content || '');
    if (!rawPath) {
      return res.status(400).json({ message: '保存先のファイルパスを指定してください' });
    }
    if (!content.trim().startsWith('##gff-version')) {
      return res.status(400).json({ message: '有効な GFF3 コンテンツではありません' });
    }

    const resolved = path.resolve(rawPath);
    const finalPath = /\.(gff3|gff)$/i.test(resolved) ? resolved : `${resolved}.gff3`;
    const parentDir = path.dirname(finalPath);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }
    fs.writeFileSync(finalPath, content, 'utf-8');

    const registered = inspectAndRegisterFile(finalPath);
    return res.json({
      saved: true,
      filePath: finalPath,
      registered,
    });
  } catch (err: any) {
    console.error('[GenomeBrowser] save-gff3 error:', err);
    return res.status(500).json({
      message: err?.message || 'GFF3 ファイルの保存に失敗しました',
    });
  }
});

export default router;
