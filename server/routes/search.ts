import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import db from '../db/database.js';

const router = Router();

export type SearchResultCategory =
  | 'sequence'
  | 'notebook'
  | 'document'
  | 'manuscript'
  | 'literature'
  | 'inventory'
  | 'custom_db'
  | 'experiment'
  | 'milestone';

export interface UnifiedSearchResult {
  id: string;
  category: SearchResultCategory;
  title: string;
  subtitle: string;
  snippet?: string;
  badge?: string;
  route: string;
  meta?: Record<string, any>;
}

interface ScoredResult {
  score: number;
  item: UnifiedSearchResult;
}

const NOTEBOOK_DIR = path.join(process.cwd(), 'data', 'notebooks');
const DOCUMENTS_DIR = path.join(process.cwd(), 'data', 'documents');

const IUPAC_COMPLEMENT: Record<string, string> = {
  A: 'T',
  T: 'A',
  C: 'G',
  G: 'C',
  R: 'Y',
  Y: 'R',
  S: 'S',
  W: 'W',
  K: 'M',
  M: 'K',
  B: 'V',
  V: 'B',
  D: 'H',
  H: 'D',
  N: 'N',
};

const IUPAC_REGEX_MAP: Record<string, string> = {
  A: 'A',
  C: 'C',
  G: 'G',
  T: 'T',
  R: '[AG]',
  Y: '[CT]',
  S: '[GC]',
  W: '[AT]',
  K: '[GT]',
  M: '[AC]',
  B: '[CGT]',
  D: '[AGT]',
  H: '[ACT]',
  V: '[ACG]',
  N: '[ACGTN]',
};

function reverseComplementDna(seq: string): string {
  const chars = new Array<string>(seq.length);
  for (let i = 0; i < seq.length; i++) {
    const ch = seq[seq.length - 1 - i]!;
    chars[i] = IUPAC_COMPLEMENT[ch] || 'N';
  }
  return chars.join('');
}

interface SubseqHit {
  start: number; // 1-based
  end: number; // 1-based
  urlEnd: number; // 1-based clamped for URL selection
  strand: '+' | '-';
  matchedSeq: string;
  wrapsOrigin?: boolean;
}

function findSubsequenceMatches(
  targetRaw: string,
  patternUpper: string,
  options: { isDna: boolean; isCircular?: boolean; maxHits?: number }
): SubseqHit[] {
  const cleanTarget = targetRaw.toUpperCase().replace(/[^A-Z*]/g, '');
  const L = cleanTarget.length;
  const k = patternUpper.length;
  if (L === 0 || k === 0 || L < k) return [];

  const maxHits = options.maxHits ?? 5;
  const searchSpace =
    options.isCircular && L > k
      ? cleanTarget + cleanTarget.slice(0, k - 1)
      : cleanTarget;

  const hits: SubseqHit[] = [];

  const scanOneStrand = (pat: string, strand: '+' | '-') => {
    if (hits.length >= maxHits) return;
    const hasDegenerate = options.isDna && /[^ACGT]/.test(pat);

    if (!hasDegenerate) {
      let fromIdx = 0;
      while (hits.length < maxHits) {
        const idx = searchSpace.indexOf(pat, fromIdx);
        if (idx === -1 || idx >= L) break;
        const wraps = idx + k > L;
        const start1 = idx + 1;
        const end1 = wraps ? ((idx + k - 1) % L) + 1 : idx + k;
        hits.push({
          start: start1,
          end: end1,
          urlEnd: wraps ? L : end1,
          strand,
          matchedSeq: searchSpace.slice(idx, idx + k),
          wrapsOrigin: wraps,
        });
        fromIdx = idx + 1;
      }
    } else {
      let regexBody = '';
      for (let i = 0; i < pat.length; i++) {
        regexBody += IUPAC_REGEX_MAP[pat[i]!] || pat[i]!;
      }
      const rx = new RegExp(regexBody, 'g');
      let m: RegExpExecArray | null;
      while (hits.length < maxHits && (m = rx.exec(searchSpace)) !== null) {
        const idx = m.index;
        if (idx >= L) break;
        const wraps = idx + k > L;
        const start1 = idx + 1;
        const end1 = wraps ? ((idx + k - 1) % L) + 1 : idx + k;
        hits.push({
          start: start1,
          end: end1,
          urlEnd: wraps ? L : end1,
          strand,
          matchedSeq: m[0],
          wrapsOrigin: wraps,
        });
        rx.lastIndex = idx + 1;
      }
    }
  };

  // Forward (5'->3')
  scanOneStrand(patternUpper, '+');

  // Reverse-Complement (3'->5') for DNA
  if (options.isDna) {
    const rc = reverseComplementDna(patternUpper);
    if (rc !== patternUpper) {
      scanOneStrand(rc, '-');
    }
  }

  return hits;
}

function buildSequenceSnippet(targetRaw: string, hit: SubseqHit): string {
  const cleanTarget = targetRaw.toUpperCase().replace(/[^A-Z*]/g, '');
  const idx0 = hit.start - 1;
  const k = hit.matchedSeq.length;
  const flank = 12;
  const leftStart = Math.max(0, idx0 - flank);
  const rightEnd = Math.min(cleanTarget.length, idx0 + k + flank);
  const leftPrefix = leftStart > 0 ? '…' : '';
  const rightSuffix = rightEnd < cleanTarget.length ? '…' : '';
  const leftFlank = cleanTarget.slice(leftStart, idx0).toLowerCase();
  const rightFlank = cleanTarget
    .slice(Math.min(cleanTarget.length, idx0 + k), rightEnd)
    .toLowerCase();
  const dirLabel = hit.strand === '+' ? "5'→3' (+)" : "RevComp 3'→5' (-)";
  return `${dirLabel}: ${leftPrefix}${leftFlank}[${hit.matchedSeq}]${rightFlank}${rightSuffix}`;
}

function stripHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|section|article)>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function stripMarkdownNoise(md: string): string {
  if (!md) return '';
  return md
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*`~_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSnippet(text: string, query: string, maxLen = 92): string {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  const qLower = query.toLowerCase();
  const idx = clean.toLowerCase().indexOf(qLower);
  if (idx === -1) {
    return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
  }

  const half = Math.max(18, Math.floor((maxLen - query.length) / 2));
  const start = Math.max(0, idx - half);
  const end = Math.min(clean.length, idx + query.length + half);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function computeTextScore(title: string, subtitle: string, queryLower: string): number {
  const tLower = (title || '').toLowerCase();
  const sLower = (subtitle || '').toLowerCase();
  if (tLower === queryLower) return 100;
  if (tLower.startsWith(queryLower)) return 88;
  if (tLower.includes(queryLower)) return 76;
  if (sLower.includes(queryLower)) return 62;
  return 48;
}

function categoryEnabled(filter: string, target: SearchResultCategory): boolean {
  if (!filter || filter === 'all') return true;
  if (filter === target) return true;
  if ((filter === 'sequences' || filter === 'sequence') && (target === 'sequence' || target === 'custom_db')) {
    return true;
  }
  if ((filter === 'notes' || filter === 'notes_papers') && (target === 'notebook' || target === 'document' || target === 'manuscript')) {
    return true;
  }
  if ((filter === 'inventory' || filter === 'inventory_db') && (target === 'inventory' || target === 'custom_db')) {
    return true;
  }
  if ((filter === 'experiments' || filter === 'experiments_goals') && (target === 'experiment' || target === 'milestone')) {
    return true;
  }
  return false;
}

// GET /api/search?q=...&category=...
router.get('/', (req, res) => {
  const userId = req.userId;
  if (!userId) {
    return res.status(401).json({ results: [] });
  }

  const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 5000) : '';
  if (!rawQ) {
    return res.json({ results: [] });
  }

  const categoryFilter =
    typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : 'all';
  const qLower = rawQ.toLowerCase();
  const likeParam = `%${rawQ}%`;

  // Special Bioinformatics Query Detection
  const cleanedSeqQuery = rawQ.toUpperCase().replace(/\s+/g, '');
  const isDnaQuery =
    cleanedSeqQuery.length >= 6 && /^[ACGTRYSWKMBDHVN]+$/.test(cleanedSeqQuery);
  const isProteinQuery =
    cleanedSeqQuery.length >= 4 && /^[ACDEFGHIKLMNPQRSTVWY]+$/.test(cleanedSeqQuery);

  const scored: ScoredResult[] = [];

  // ─── 1. bio_sequences (Metadata + Nucleotide/Reverse-Complement & Peptide Subsequence Match) ───
  if (categoryEnabled(categoryFilter, 'sequence')) {
    try {
      const seqRows = db
        .prepare(
          `SELECT id, name, description, seq_type, topology, sequence, folder, tags_json, annotations_json, primers_json
           FROM bio_sequences
           WHERE user_id = ?
           ORDER BY updated_at DESC, id DESC`
        )
        .all(userId) as any[];

      for (const row of seqRows) {
        const isProtein = row.seq_type === 'protein';
        const isCircular = row.topology === 'circular';
        const seqStr = String(row.sequence || '');
        const seqLen = seqStr.replace(/[^A-Za-z*]/g, '').length;
        const unit = isProtein ? 'aa' : 'bp';

        // Check subsequence match first
        let subseqHits: SubseqHit[] = [];
        if (!isProtein && isDnaQuery) {
          subseqHits = findSubsequenceMatches(seqStr, cleanedSeqQuery, {
            isDna: true,
            isCircular,
            maxHits: 5,
          });
        } else if (isProtein && isProteinQuery) {
          subseqHits = findSubsequenceMatches(seqStr, cleanedSeqQuery, {
            isDna: false,
            isCircular: false,
            maxHits: 5,
          });
        }

        // Check metadata / annotations / primers match
        const nameMatch = String(row.name || '').toLowerCase().includes(qLower);
        const descMatch = String(row.description || '').toLowerCase().includes(qLower);
        const folderMatch = String(row.folder || '').toLowerCase().includes(qLower);
        const tags = safeJsonParse<string[]>(row.tags_json, []);
        const matchedTag = tags.find((t) => String(t).toLowerCase().includes(qLower));

        const annotations = safeJsonParse<any[]>(row.annotations_json, []);
        const matchedAnn = annotations.find(
          (a) =>
            String(a?.name || '').toLowerCase().includes(qLower) ||
            String(a?.type || '').toLowerCase().includes(qLower) ||
            String(a?.notes || '').toLowerCase().includes(qLower)
        );

        const primers = safeJsonParse<any[]>(row.primers_json, []);
        const matchedPrimer = primers.find(
          (p) =>
            String(p?.name || '').toLowerCase().includes(qLower) ||
            String(p?.sequence || '').toLowerCase().includes(qLower) ||
            String(p?.notes || '').toLowerCase().includes(qLower)
        );

        const hasMetaMatch = Boolean(
          nameMatch || descMatch || folderMatch || matchedTag || matchedAnn || matchedPrimer
        );

        if (subseqHits.length === 0 && !hasMetaMatch) continue;

        const folderPrefix = row.folder ? `${row.folder} · ` : '';
        const typeLabel = isProtein
          ? `Protein (${seqLen} aa)`
          : `${isCircular ? 'Circular' : 'Linear'} DNA (${seqLen} bp)`;
        const subtitle = `${folderPrefix}${typeLabel}`;

        if (subseqHits.length > 0) {
          const primary = subseqHits[0]!;
          const extraSuffix = subseqHits.length > 1 ? ` (+${subseqHits.length - 1})` : '';
          const badge = isProtein
            ? `Match ${primary.start}..${primary.end} (aa)${extraSuffix}`
            : primary.strand === '+'
            ? `Match ${primary.start}..${primary.end} (+)${extraSuffix}`
            : `RevComp ${primary.start}..${primary.end} (-)${extraSuffix}`;

          scored.push({
            score: 115 + (nameMatch ? 10 : 0),
            item: {
              id: `seq-${row.id}`,
              category: 'sequence',
              title: row.name || `Sequence #${row.id}`,
              subtitle,
              snippet: buildSequenceSnippet(seqStr, primary),
              badge,
              route: `/analysis/sequence?seqId=${row.id}&start=${primary.start}&end=${primary.urlEnd}`,
              meta: {
                seqId: row.id,
                seqType: isProtein ? 'protein' : 'dna',
                isSubsequenceMatch: true,
                strand: primary.strand,
                start: primary.start,
                end: primary.end,
                matchedSubseq: primary.matchedSeq,
                matchCount: subseqHits.length,
              },
            },
          });
        } else {
          let snippet = '';
          let badge: string | undefined = isProtein ? 'Protein' : isCircular ? 'Plasmid' : 'DNA';
          let route = `/analysis/sequence?seqId=${row.id}`;

          if (matchedAnn) {
            const aStart = Number(matchedAnn.start) || 1;
            const aEnd = Number(matchedAnn.end) || aStart;
            badge = `Feature ${aStart}..${aEnd}`;
            snippet = `Annotation: ${matchedAnn.name}${matchedAnn.type ? ` (${matchedAnn.type})` : ''} [${aStart}..${aEnd} ${unit}]`;
            route = `/analysis/sequence?seqId=${row.id}&start=${aStart}&end=${aEnd}`;
          } else if (matchedPrimer) {
            badge = `Primer`;
            snippet = `Primer: ${matchedPrimer.name}${matchedPrimer.sequence ? ` (5'-${matchedPrimer.sequence}-3')` : ''}`;
          } else if (matchedTag) {
            snippet = `Tag: #${matchedTag}${row.description ? ` · ${extractSnippet(row.description, rawQ, 65)}` : ''}`;
          } else if (row.description) {
            snippet = extractSnippet(row.description, rawQ, 90);
          }

          scored.push({
            score: computeTextScore(row.name || '', subtitle, qLower),
            item: {
              id: `seq-${row.id}`,
              category: 'sequence',
              title: row.name || `Sequence #${row.id}`,
              subtitle,
              snippet: snippet || undefined,
              badge,
              route,
              meta: {
                seqId: row.id,
                seqType: isProtein ? 'protein' : 'dna',
                isSubsequenceMatch: false,
              },
            },
          });
        }
      }
    } catch (err) {
      console.warn('[Search] bio_sequences query skipped:', err);
    }
  }

  // ─── 2A. notebooks (Daily Lab Notebook Entries) ───
  if (categoryEnabled(categoryFilter, 'notebook')) {
    try {
      const nbRows = db
        .prepare(
          `SELECT id, title, content, file_path, date, tags, updated_at
           FROM notebooks
           WHERE user_id = ?
           ORDER BY date DESC, updated_at DESC`
        )
        .all(userId) as any[];

      let nbCount = 0;
      for (const row of nbRows) {
        if (nbCount >= 15) break;
        let content = String(row.content || '');
        if (!content && row.file_path) {
          try {
            const fullPath = path.join(NOTEBOOK_DIR, row.file_path);
            if (fs.existsSync(fullPath)) {
              content = fs.readFileSync(fullPath, 'utf8');
            }
          } catch {
            // Ignore file read fallback errors
          }
        }

        const title = String(row.title || '');
        const dateStr = String(row.date || '');
        const tagsArr = safeJsonParse<string[]>(row.tags, []);
        const tagsJoined = tagsArr.join(', ');

        const matched =
          title.toLowerCase().includes(qLower) ||
          dateStr.toLowerCase().includes(qLower) ||
          tagsJoined.toLowerCase().includes(qLower) ||
          content.toLowerCase().includes(qLower);

        if (!matched) continue;
        nbCount++;

        const cleanBody = stripMarkdownNoise(content);
        const subtitleParts = [dateStr, tagsArr.length > 0 ? tagsArr.map((t) => `#${t}`).join(' ') : ''].filter(Boolean);
        const dateParam = dateStr ? `&date=${encodeURIComponent(dateStr)}` : '';

        scored.push({
          score: computeTextScore(title, subtitleParts.join(' · '), qLower),
          item: {
            id: `notebook-${row.id}`,
            category: 'notebook',
            title: title || `Note (${dateStr})`,
            subtitle: subtitleParts.join(' · ') || 'Lab Notebook',
            snippet: extractSnippet(cleanBody || tagsJoined, rawQ, 92) || undefined,
            badge: dateStr || undefined,
            route: `/notebook/documents?id=${row.id}${dateParam}`,
          },
        });
      }
    } catch (err) {
      console.warn('[Search] notebooks query skipped:', err);
    }
  }

  // ─── 2B. documents (Research Documents) ───
  if (categoryEnabled(categoryFilter, 'document')) {
    try {
      const docRows = db
        .prepare(
          `SELECT id, title, content, tags, file_path, updated_at
           FROM documents
           WHERE user_id = ?
           ORDER BY updated_at DESC`
        )
        .all(userId) as any[];

      let docCount = 0;
      for (const row of docRows) {
        if (docCount >= 15) break;
        let content = String(row.content || '');
        if (!content && row.file_path) {
          try {
            const fullPath = path.join(DOCUMENTS_DIR, row.file_path);
            if (fs.existsSync(fullPath)) {
              content = fs.readFileSync(fullPath, 'utf8');
            }
          } catch {
            // Ignore file read fallback errors
          }
        }

        const title = String(row.title || '');
        const tagsArr = safeJsonParse<string[]>(row.tags, []);
        const tagsJoined = tagsArr.join(', ');

        const matched =
          title.toLowerCase().includes(qLower) ||
          tagsJoined.toLowerCase().includes(qLower) ||
          content.toLowerCase().includes(qLower);

        if (!matched) continue;
        docCount++;

        const cleanBody = stripMarkdownNoise(content);
        const updatedDate = row.updated_at ? String(row.updated_at).slice(0, 10) : '';
        const subtitleParts = [
          'Document',
          updatedDate,
          tagsArr.length > 0 ? tagsArr.map((t) => `#${t}`).join(' ') : '',
        ].filter(Boolean);

        scored.push({
          score: computeTextScore(title, subtitleParts.join(' · '), qLower),
          item: {
            id: `document-${row.id}`,
            category: 'document',
            title: title || `Document #${row.id}`,
            subtitle: subtitleParts.join(' · '),
            snippet: extractSnippet(cleanBody || tagsJoined, rawQ, 92) || undefined,
            badge: updatedDate || undefined,
            route: `/notebook/documents?docId=${row.id}`,
          },
        });
      }
    } catch (err) {
      console.warn('[Search] documents query skipped:', err);
    }
  }

  // ─── 2C. manuscripts (Paper Editor / Manuscript Studio) ───
  if (categoryEnabled(categoryFilter, 'manuscript')) {
    try {
      const msRows = db
        .prepare(
          `SELECT id, title, subtitle, authors, target_journal, content_html, content_text, tags, current_version_label, updated_at
           FROM manuscripts
           WHERE user_id = ?
           ORDER BY updated_at DESC`
        )
        .all(userId) as any[];

      let msCount = 0;
      for (const row of msRows) {
        if (msCount >= 12) break;
        const title = String(row.title || '');
        const sub = String(row.subtitle || '');
        const authors = String(row.authors || '');
        const journal = String(row.target_journal || '');
        const tagsArr = safeJsonParse<string[]>(row.tags, []);
        const tagsJoined = tagsArr.join(', ');
        const plainContent =
          row.content_text && String(row.content_text).trim()
            ? String(row.content_text).replace(/\s+/g, ' ').trim()
            : stripHtml(String(row.content_html || ''));

        const matched =
          title.toLowerCase().includes(qLower) ||
          sub.toLowerCase().includes(qLower) ||
          authors.toLowerCase().includes(qLower) ||
          journal.toLowerCase().includes(qLower) ||
          tagsJoined.toLowerCase().includes(qLower) ||
          plainContent.toLowerCase().includes(qLower);

        if (!matched) continue;
        msCount++;

        const subtitleParts = [
          journal ? journal.toUpperCase() : '',
          authors,
          sub,
        ].filter(Boolean);

        scored.push({
          score: computeTextScore(title, subtitleParts.join(' · '), qLower),
          item: {
            id: `manuscript-${row.id}`,
            category: 'manuscript',
            title: title || `Manuscript #${row.id}`,
            subtitle: subtitleParts.join(' · ') || 'Manuscript',
            snippet: extractSnippet(plainContent || sub || tagsJoined, rawQ, 92) || undefined,
            badge: row.current_version_label ? String(row.current_version_label) : undefined,
            route: `/notebook/papereditor?manuscriptId=${row.id}`,
          },
        });
      }
    } catch (err) {
      console.warn('[Search] manuscripts query skipped:', err);
    }
  }

  // ─── 3. literature ───
  if (categoryEnabled(categoryFilter, 'literature')) {
    try {
      const litRows = db
        .prepare(
          `SELECT id, title, authors, journal, year, doi, pmid, project_name, notes, abstract, keywords
           FROM literature
           WHERE user_id = ?
             AND (
               title LIKE ?
               OR authors LIKE ?
               OR journal LIKE ?
               OR CAST(COALESCE(year, '') AS TEXT) LIKE ?
               OR doi LIKE ?
               OR pmid LIKE ?
               OR notes LIKE ?
               OR abstract LIKE ?
               OR keywords LIKE ?
               OR project_name LIKE ?
             )
           ORDER BY updated_at DESC, id DESC
           LIMIT 15`
        )
        .all(
          userId,
          likeParam,
          likeParam,
          likeParam,
          likeParam,
          likeParam,
          likeParam,
          likeParam,
          likeParam,
          likeParam,
          likeParam
        ) as any[];

      for (const row of litRows) {
        const subtitleParts = [
          row.authors ? String(row.authors) : '',
          row.journal ? String(row.journal) : '',
          row.year ? String(row.year) : '',
          row.doi ? `DOI: ${row.doi}` : '',
        ].filter(Boolean);

        const snippetSource = [row.notes, row.abstract, row.doi ? `DOI: ${row.doi}` : '']
          .filter(Boolean)
          .join(' · ');

        scored.push({
          score: computeTextScore(row.title || '', subtitleParts.join(' · '), qLower),
          item: {
            id: `lit-${row.id}`,
            category: 'literature',
            title: row.title || `Literature #${row.id}`,
            subtitle: subtitleParts.join(' · ') || 'Literature',
            snippet: extractSnippet(snippetSource, rawQ, 92) || undefined,
            badge: row.year ? String(row.year) : row.project_name || undefined,
            route: `/literature?litId=${row.id}`,
            meta: { litId: row.id },
          },
        });
      }
    } catch (err) {
      console.warn('[Search] literature query skipped:', err);
    }
  }

  // ─── 4A. reagents (Inventory) ───
  if (categoryEnabled(categoryFilter, 'inventory')) {
    try {
      const reagentRows = db
        .prepare(
          `SELECT id, name, description, category, quantity_trackable, current_quantity, unit, is_depleted, supplier, catalog_number, location
           FROM reagents
           WHERE user_id = ?
             AND (
               name LIKE ?
               OR category LIKE ?
               OR supplier LIKE ?
               OR catalog_number LIKE ?
               OR location LIKE ?
               OR description LIKE ?
             )
           ORDER BY updated_at DESC, id DESC
           LIMIT 15`
        )
        .all(
          userId,
          likeParam,
          likeParam,
          likeParam,
          likeParam,
          likeParam,
          likeParam
        ) as any[];

      for (const row of reagentRows) {
        const subtitleParts = [
          row.category ? String(row.category) : '',
          row.supplier ? String(row.supplier) : '',
          row.catalog_number ? `#${row.catalog_number}` : '',
          row.location ? `📍 ${row.location}` : '',
        ].filter(Boolean);

        let badge: string | undefined;
        if (row.is_depleted) {
          badge = 'Depleted';
        } else if (row.quantity_trackable) {
          badge = `${row.current_quantity ?? 0}${row.unit ? ` ${row.unit}` : ''}`;
        } else if (row.location) {
          badge = String(row.location);
        }

        scored.push({
          score: computeTextScore(row.name || '', subtitleParts.join(' · '), qLower),
          item: {
            id: `reagent-${row.id}`,
            category: 'inventory',
            title: row.name || `Reagent #${row.id}`,
            subtitle: subtitleParts.join(' · ') || 'Inventory Reagent',
            snippet: row.description ? extractSnippet(String(row.description), rawQ, 90) : undefined,
            badge,
            route: '/inventory',
          },
        });
      }
    } catch (err) {
      console.warn('[Search] reagents query skipped:', err);
    }
  }

  // ─── 4B. custom_databases & custom_database_items (Text + Nucleotide/Primer Subsequence Scan) ───
  if (categoryEnabled(categoryFilter, 'custom_db')) {
    try {
      // Match database definitions themselves (unless filtering specifically by sequences)
      if (categoryFilter !== 'sequence' && categoryFilter !== 'sequences') {
        const dbRows = db
          .prepare(
            `SELECT id, name, description, category, folder
             FROM custom_databases
             WHERE user_id = ? AND (name LIKE ? OR description LIKE ? OR category LIKE ? OR COALESCE(folder, '') LIKE ?)
             ORDER BY updated_at DESC
             LIMIT 8`
          )
          .all(userId, likeParam, likeParam, likeParam, likeParam) as any[];

        for (const d of dbRows) {
          scored.push({
            score: computeTextScore(d.name || '', d.description || d.folder || '', qLower),
            item: {
              id: `custom-db-${d.id}`,
              category: 'custom_db',
              title: d.name || `Database #${d.id}`,
              subtitle: `Custom DB${d.folder ? ` · 📁 ${d.folder}` : ''}${d.category ? ` · ${d.category}` : ''}`,
              snippet: d.description ? extractSnippet(String(d.description), rawQ, 90) : undefined,
              badge: d.folder || d.category || 'DB',
              route: `/inventory?tab=custom_db&dbId=${d.id}`,
              meta: { databaseId: d.id },
            },
          });
        }
      }

      // Scan items for text matches AND DNA/Protein subsequence matches
      const itemRows = db
        .prepare(
          `SELECT cdi.id, cdi.database_id, cdi.data_json, cd.name as db_name, cd.category as db_category, cd.columns_json
           FROM custom_database_items cdi
           JOIN custom_databases cd ON cdi.database_id = cd.id
           WHERE cdi.user_id = ?
           ORDER BY cdi.updated_at DESC, cdi.id DESC`
        )
        .all(userId) as any[];

      let dbItemCount = 0;
      for (const row of itemRows) {
        if (dbItemCount >= 20) break;
        const dataObj = safeJsonParse<Record<string, any>>(row.data_json, {});
        const cols = safeJsonParse<Array<{ key: string; name: string; type?: string }>>(
          row.columns_json,
          []
        );

        // Check subsequence match on sequence-bearing columns
        let itemSubseqHit: SubseqHit | null = null;
        let itemSubseqField = '';
        let itemSubseqRaw = '';

        if (isDnaQuery || isProteinQuery) {
          for (const [k, rawVal] of Object.entries(dataObj)) {
            if (typeof rawVal !== 'string' || rawVal.length < 4) continue;
            const colDef = cols.find((c) => c.key === k);
            const cleanedCandidate = rawVal
              .replace(/^(5'|3')[\s\-→>]*/i, '')
              .replace(/[\s\-→>]*(3'|5')$/i, '')
              .replace(/[\s\-0-9]/g, '')
              .toUpperCase();

            if (
              isDnaQuery &&
              cleanedCandidate.length >= cleanedSeqQuery.length &&
              /^[ACGTRYSWKMBDHVN]+$/.test(cleanedCandidate)
            ) {
              const hits = findSubsequenceMatches(cleanedCandidate, cleanedSeqQuery, {
                isDna: true,
                isCircular: false,
                maxHits: 2,
              });
              if (hits.length > 0) {
                itemSubseqHit = hits[0]!;
                itemSubseqField = colDef?.name || k;
                itemSubseqRaw = cleanedCandidate;
                break;
              }
            } else if (
              isProteinQuery &&
              colDef?.type === 'sequence' &&
              cleanedCandidate.length >= cleanedSeqQuery.length &&
              /^[ACDEFGHIKLMNPQRSTVWY]+$/.test(cleanedCandidate)
            ) {
              const hits = findSubsequenceMatches(cleanedCandidate, cleanedSeqQuery, {
                isDna: false,
                isCircular: false,
                maxHits: 2,
              });
              if (hits.length > 0) {
                itemSubseqHit = hits[0]!;
                itemSubseqField = colDef?.name || k;
                itemSubseqRaw = cleanedCandidate;
                break;
              }
            }
          }
        }

        // If specifically filtering for sequences tab, only include custom_db items that matched by subsequence
        if (
          (categoryFilter === 'sequence' || categoryFilter === 'sequences') &&
          !itemSubseqHit
        ) {
          continue;
        }

        const rawJsonStr = String(row.data_json || '');
        const hasTextMatch =
          rawJsonStr.toLowerCase().includes(qLower) ||
          String(row.db_name || '').toLowerCase().includes(qLower);

        if (!itemSubseqHit && !hasTextMatch) continue;
        dbItemCount++;

        // Extract human-readable row label
        let rowLabel = '';
        const labelCandidateKeys = [
          'primer_code',
          'name',
          'title',
          'sample_name',
          'individual_id',
          'antibody_id',
          'plasmid_name',
          'code',
          'label',
          'gene',
          'id',
        ];
        for (const lk of labelCandidateKeys) {
          const val = dataObj[lk];
          if (val !== undefined && val !== null && String(val).trim()) {
            rowLabel = String(val).trim();
            break;
          }
        }
        if (!rowLabel && cols.length > 0) {
          for (const c of cols) {
            const val = dataObj[c.key];
            if (typeof val === 'string' && val.trim() && c.type !== 'sequence') {
              rowLabel = val.trim();
              break;
            }
          }
        }
        if (!rowLabel) {
          const firstVal = Object.values(dataObj).find(
            (v) => typeof v === 'string' && v.trim().length > 0
          );
          rowLabel = firstVal ? String(firstVal).trim().slice(0, 48) : `Row #${row.id}`;
        }

        // Extract Box / Well / Storage Location if present
        const locationParts: string[] = [];
        for (const [k, v] of Object.entries(dataObj)) {
          if (v === undefined || v === null || !String(v).trim()) continue;
          const colName = cols.find((c) => c.key === k)?.name || k;
          if (/location|storage|box|well|position|freezer|rack|shelf|保管|場所|位置|ボックス|ウェル/i.test(`${k} ${colName}`)) {
            locationParts.push(String(v).trim());
          }
        }
        const locationLabel = Array.from(new Set(locationParts)).join(' / ');

        const subtitleParts = [
          row.db_name ? String(row.db_name) : 'Custom DB',
          locationLabel ? `📍 ${locationLabel}` : '',
        ].filter(Boolean);

        if (itemSubseqHit) {
          const badge =
            itemSubseqHit.strand === '+'
              ? `Match ${itemSubseqHit.start}..${itemSubseqHit.end} (+)`
              : `RevComp ${itemSubseqHit.start}..${itemSubseqHit.end} (-)`;

          scored.push({
            score: 112,
            item: {
              id: `custom-db-item-${row.id}`,
              category: 'custom_db',
              title: rowLabel,
              subtitle: subtitleParts.join(' · '),
              snippet: `${itemSubseqField}: ${buildSequenceSnippet(itemSubseqRaw, itemSubseqHit)}`,
              badge,
              route: `/inventory?tab=custom_db&dbId=${row.database_id}&itemId=${row.id}`,
              meta: {
                databaseId: row.database_id,
                itemId: row.id,
                isSubsequenceMatch: true,
                strand: itemSubseqHit.strand,
                start: itemSubseqHit.start,
                end: itemSubseqHit.end,
                matchedSubseq: itemSubseqHit.matchedSeq,
              },
            },
          });
        } else {
          // Build clean key: value summary snippet around matched fields
          const kvPairs: string[] = [];
          for (const [k, v] of Object.entries(dataObj)) {
            if (v === undefined || v === null) continue;
            const strVal = Array.isArray(v) ? v.join(', ') : String(v).trim();
            if (!strVal || strVal === rowLabel) continue;
            const colName = cols.find((c) => c.key === k)?.name || k;
            kvPairs.push(`${colName}: ${strVal}`);
          }
          const summaryText = kvPairs.join(' · ');

          scored.push({
            score: computeTextScore(rowLabel, subtitleParts.join(' · '), qLower),
            item: {
              id: `custom-db-item-${row.id}`,
              category: 'custom_db',
              title: rowLabel,
              subtitle: subtitleParts.join(' · '),
              snippet: extractSnippet(summaryText, rawQ, 92) || undefined,
              badge: locationLabel || row.db_name || undefined,
              route: `/inventory?tab=custom_db&dbId=${row.database_id}&itemId=${row.id}`,
              meta: {
                databaseId: row.database_id,
                itemId: row.id,
              },
            },
          });
        }
      }
    } catch (err) {
      console.warn('[Search] custom_databases query skipped:', err);
    }
  }

  // ─── 5A. experiment_types / protocols / sub_protocols ───
  if (categoryEnabled(categoryFilter, 'experiment')) {
    try {
      const expTypes = db
        .prepare(
          `SELECT id, name, description
           FROM experiment_types
           WHERE user_id = ? AND (name LIKE ? OR description LIKE ?)
           ORDER BY updated_at DESC
           LIMIT 10`
        )
        .all(userId, likeParam, likeParam) as any[];

      for (const row of expTypes) {
        scored.push({
          score: computeTextScore(row.name || '', row.description || '', qLower),
          item: {
            id: `exp-type-${row.id}`,
            category: 'experiment',
            title: row.name || `Experiment #${row.id}`,
            subtitle: 'Experiment Type / 実験種',
            snippet: row.description ? extractSnippet(String(row.description), rawQ, 90) : undefined,
            route: `/experiments/${row.id}`,
          },
        });
      }
    } catch (err) {
      console.warn('[Search] experiment_types query skipped:', err);
    }

    try {
      const protocols = db
        .prepare(
          `SELECT p.id, p.experiment_type_id, p.name, p.description, et.name as exp_type_name
           FROM protocols p
           JOIN experiment_types et ON p.experiment_type_id = et.id
           WHERE p.user_id = ? AND (p.name LIKE ? OR p.description LIKE ?)
           ORDER BY p.updated_at DESC
           LIMIT 10`
        )
        .all(userId, likeParam, likeParam) as any[];

      for (const row of protocols) {
        const sub = `Protocol · ${row.exp_type_name || ''}`;
        scored.push({
          score: computeTextScore(row.name || '', sub, qLower),
          item: {
            id: `protocol-${row.id}`,
            category: 'experiment',
            title: row.name || `Protocol #${row.id}`,
            subtitle: sub,
            snippet: row.description ? extractSnippet(String(row.description), rawQ, 90) : undefined,
            badge: 'Protocol',
            route: `/experiments/${row.experiment_type_id}`,
          },
        });
      }
    } catch (err) {
      console.warn('[Search] protocols query skipped:', err);
    }

    try {
      const subProtocols = db
        .prepare(
          `SELECT id, name, content
           FROM sub_protocols
           WHERE user_id = ? AND (name LIKE ? OR content LIKE ?)
           ORDER BY updated_at DESC
           LIMIT 10`
        )
        .all(userId, likeParam, likeParam) as any[];

      for (const row of subProtocols) {
        const cleanBody = stripMarkdownNoise(String(row.content || ''));
        scored.push({
          score: computeTextScore(row.name || '', 'Sub-Protocol', qLower),
          item: {
            id: `sub-protocol-${row.id}`,
            category: 'experiment',
            title: row.name || `Sub-Protocol #${row.id}`,
            subtitle: 'Sub-Protocol / サブプロトコル',
            snippet: extractSnippet(cleanBody, rawQ, 90) || undefined,
            badge: 'Sub-Protocol',
            route: '/experiments',
          },
        });
      }
    } catch (err) {
      console.warn('[Search] sub_protocols query skipped:', err);
    }
  }

  // ─── 5B. milestones & milestone_items ───
  if (categoryEnabled(categoryFilter, 'milestone')) {
    try {
      const msRows = db
        .prepare(
          `SELECT id, name, description, deadline, status
           FROM milestones
           WHERE user_id = ? AND (name LIKE ? OR description LIKE ?)
           ORDER BY updated_at DESC
           LIMIT 10`
        )
        .all(userId, likeParam, likeParam) as any[];

      for (const row of msRows) {
        const subtitleParts = [
          'Milestone',
          row.deadline ? `Due ${row.deadline}` : '',
          row.status ? String(row.status) : '',
        ].filter(Boolean);

        scored.push({
          score: computeTextScore(row.name || '', subtitleParts.join(' · '), qLower),
          item: {
            id: `milestone-${row.id}`,
            category: 'milestone',
            title: row.name || `Milestone #${row.id}`,
            subtitle: subtitleParts.join(' · '),
            snippet: row.description ? extractSnippet(String(row.description), rawQ, 90) : undefined,
            badge: row.deadline ? String(row.deadline) : undefined,
            route: '/milestones',
          },
        });
      }
    } catch (err) {
      console.warn('[Search] milestones query skipped:', err);
    }

    try {
      const miRows = db
        .prepare(
          `SELECT mi.id, mi.name, mi.priority, mi.is_completed, m.name as milestone_name
           FROM milestone_items mi
           JOIN milestones m ON mi.milestone_id = m.id
           WHERE m.user_id = ? AND mi.name LIKE ?
           ORDER BY mi.order_index ASC, mi.id DESC
           LIMIT 10`
        )
        .all(userId, likeParam) as any[];

      for (const row of miRows) {
        const sub = `Milestone Task · ${row.milestone_name || ''}`;
        scored.push({
          score: computeTextScore(row.name || '', sub, qLower),
          item: {
            id: `milestone-item-${row.id}`,
            category: 'milestone',
            title: row.name || `Task #${row.id}`,
            subtitle: sub,
            badge: row.is_completed ? 'Done' : row.priority || undefined,
            route: '/milestones',
          },
        });
      }
    } catch (err) {
      console.warn('[Search] milestone_items query skipped:', err);
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const results = scored.slice(0, 65).map((s) => s.item);

  return res.json({ results });
});

export default router;
