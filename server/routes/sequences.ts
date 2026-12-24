import { Router } from 'express';
import db from '../db/database.js';

const router = Router();

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatSequenceRow(row: any) {
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    description: row.description || '',
    seq_type: row.seq_type === 'protein' ? 'protein' : 'dna',
    topology: row.topology === 'circular' ? 'circular' : 'linear',
    sequence: row.sequence || '',
    folder: row.folder || '',
    tags: safeJsonParse<string[]>(row.tags_json, []),
    annotations: safeJsonParse<any[]>(row.annotations_json, []),
    primers: safeJsonParse<any[]>(row.primers_json, []),
    metadata: safeJsonParse<Record<string, any>>(row.metadata_json, {}),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// GET /api/sequences - list all sequences for current user
router.get('/', (req, res) => {
  try {
    const rows = db
      .prepare(
        `SELECT * FROM bio_sequences
         WHERE user_id = ?
         ORDER BY updated_at DESC, id DESC`
      )
      .all(req.userId) as any[];
    res.json(rows.map(formatSequenceRow));
  } catch (err: any) {
    console.error('[Sequences] list error:', err);
    res.status(500).json({ message: err.message || '配列一覧の取得に失敗しました' });
  }
});

// ─── Project Folders CRUD ───────────────────────────────────────────────────

// GET /api/sequences/folders - list all project folders (including legacy folder names from sequences)
router.get('/folders', (req, res) => {
  try {
    // Auto-sync any folder names already used on bio_sequences into bio_sequence_folders
    const usedFolders = db
      .prepare(
        `SELECT DISTINCT TRIM(folder) as name FROM bio_sequences
         WHERE user_id = ? AND TRIM(COALESCE(folder, '')) != ''`
      )
      .all(req.userId) as Array<{ name: string }>;

    const insertIgnore = db.prepare(
      `INSERT OR IGNORE INTO bio_sequence_folders (user_id, name, color) VALUES (?, ?, ?)`
    );
    for (const f of usedFolders) {
      if (f.name) insertIgnore.run(req.userId, f.name, '#14B8A6');
    }

    const rows = db
      .prepare(
        `SELECT * FROM bio_sequence_folders
         WHERE user_id = ?
         ORDER BY name COLLATE NOCASE ASC`
      )
      .all(req.userId);
    res.json(rows);
  } catch (err: any) {
    console.error('[Sequences] list folders error:', err);
    res.status(500).json({ message: err.message || 'フォルダ一覧の取得に失敗しました' });
  }
});

// POST /api/sequences/folders - create a project folder
router.post('/folders', (req, res) => {
  try {
    const { name, color = '#14B8A6', description = '' } = req.body || {};
    const trimmed = String(name || '').trim();
    if (!trimmed) {
      return res.status(400).json({ message: 'プロジェクトフォルダ名を入力してください' });
    }
    const existing = db
      .prepare('SELECT id FROM bio_sequence_folders WHERE user_id = ? AND name = ?')
      .get(req.userId, trimmed);
    if (existing) {
      return res.status(409).json({ message: `フォルダ「${trimmed}」は既に存在します` });
    }

    const result = db
      .prepare(
        `INSERT INTO bio_sequence_folders (user_id, name, color, description) VALUES (?, ?, ?, ?)`
      )
      .run(req.userId, trimmed, String(color || '#14B8A6'), String(description || ''));

    const created = db
      .prepare('SELECT * FROM bio_sequence_folders WHERE id = ?')
      .get(result.lastInsertRowid);
    res.status(201).json(created);
  } catch (err: any) {
    console.error('[Sequences] create folder error:', err);
    res.status(500).json({ message: err.message || 'フォルダの作成に失敗しました' });
  }
});

// PUT /api/sequences/folders/:id - rename or recolor folder (updates belonging sequences atomically)
router.put('/folders/:id', (req, res) => {
  try {
    const existing = db
      .prepare('SELECT * FROM bio_sequence_folders WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.userId) as any;
    if (!existing) {
      return res.status(404).json({ message: 'フォルダが見つかりません' });
    }

    const nextName =
      req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
    const nextColor =
      req.body?.color !== undefined ? String(req.body.color) : existing.color;
    const nextDesc =
      req.body?.description !== undefined ? String(req.body.description) : existing.description;

    if (!nextName) {
      return res.status(400).json({ message: 'フォルダ名を入力してください' });
    }

    if (nextName !== existing.name) {
      const dup = db
        .prepare('SELECT id FROM bio_sequence_folders WHERE user_id = ? AND name = ? AND id != ?')
        .get(req.userId, nextName, existing.id);
      if (dup) {
        return res.status(409).json({ message: `フォルダ「${nextName}」は既に存在します` });
      }
    }

    const runRename = db.transaction(() => {
      db.prepare(
        `UPDATE bio_sequence_folders
         SET name = ?, color = ?, description = ?, updated_at = datetime('now', 'localtime')
         WHERE id = ? AND user_id = ?`
      ).run(nextName, nextColor, nextDesc, existing.id, req.userId);

      if (nextName !== existing.name) {
        db.prepare(
          `UPDATE bio_sequences SET folder = ?, updated_at = datetime('now', 'localtime')
           WHERE user_id = ? AND folder = ?`
        ).run(nextName, req.userId, existing.name);
      }
    });
    runRename();

    const updated = db
      .prepare('SELECT * FROM bio_sequence_folders WHERE id = ?')
      .get(existing.id);
    res.json(updated);
  } catch (err: any) {
    console.error('[Sequences] update folder error:', err);
    res.status(500).json({ message: err.message || 'フォルダの更新に失敗しました' });
  }
});

// DELETE /api/sequences/folders/:id - delete folder (moves contained sequences to Uncategorized)
router.delete('/folders/:id', (req, res) => {
  try {
    const existing = db
      .prepare('SELECT * FROM bio_sequence_folders WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.userId) as any;
    if (!existing) {
      return res.status(404).json({ message: 'フォルダが見つかりません' });
    }

    const runDel = db.transaction(() => {
      db.prepare(
        `UPDATE bio_sequences SET folder = '', updated_at = datetime('now', 'localtime')
         WHERE user_id = ? AND folder = ?`
      ).run(req.userId, existing.name);
      db.prepare('DELETE FROM bio_sequence_folders WHERE id = ? AND user_id = ?').run(
        existing.id,
        req.userId
      );
    });
    runDel();

    res.status(204).send();
  } catch (err: any) {
    console.error('[Sequences] delete folder error:', err);
    res.status(500).json({ message: err.message || 'フォルダの削除に失敗しました' });
  }
});

// ─── Addgene Plasmid URL Importer (Server-Side CORS-Free Fetcher) ───────────

const ALLOWED_ADDGENE_HOSTS = new Set([
  'addgene.org',
  'www.addgene.org',
  'media.addgene.org',
  'sequences.addgene.org',
]);

function isSafeAddgeneUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return (u.protocol === 'https:' || u.protocol === 'http:') && ALLOWED_ADDGENE_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function fetchTextWithTimeout(url: string, timeoutMs = 15000): Promise<{ ok: boolean; status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,text/plain,*/*;q=0.8',
      },
    });
    const text = await resp.text();
    return { ok: resp.ok, status: resp.status, text };
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .trim();
}

// POST /api/sequences/fetch-addgene
router.post('/fetch-addgene', async (req, res) => {
  try {
    const rawInput = String(req.body?.urlOrId || '').trim();
    const specificUrl = String(req.body?.specificSequenceUrl || '').trim();
    if (!rawInput && !specificUrl) {
      return res.status(400).json({ message: 'Addgene の URL またはプラスミド ID を入力してください' });
    }

    // Direct .gbk / .fasta media URL download (e.g. selecting a specific candidate or pasting a direct media.addgene.org link)
    const directCandidate = specificUrl || (/\.(gbk|gb|fasta|fa)(\?.*)?$/i.test(rawInput) ? rawInput : '');
    if (directCandidate) {
      if (!isSafeAddgeneUrl(directCandidate)) {
        return res.status(400).json({ message: '許可されているのは addgene.org ドメインの URL のみです' });
      }
      const fileResp = await fetchTextWithTimeout(directCandidate);
      if (!fileResp.ok || !fileResp.text.trim()) {
        return res.status(502).json({ message: `配列ファイルの取得に失敗しました (HTTP ${fileResp.status})` });
      }
      const idMatch = directCandidate.match(/plasmid-(\d+)/i) || rawInput.match(/addgene\.org\/(\d+)/i);
      const plasmidId = idMatch?.[1] || '';
      return res.json({
        plasmidId,
        addgeneUrl: plasmidId ? `https://www.addgene.org/${plasmidId}/` : directCandidate,
        plasmidName: plasmidId ? `Addgene #${plasmidId}` : 'Addgene Plasmid',
        description: '',
        depositor: '',
        format: /\.(gbk|gb)(\?.*)?$/i.test(directCandidate) ? 'genbank' : 'fasta',
        sourceFileUrl: directCandidate,
        rawContent: fileResp.text,
        candidates: [],
      });
    }

    // Extract Addgene plasmid ID from URL or plain number
    let plasmidId = '';
    const pureId = rawInput.match(/^#?(\d{2,8})$/);
    if (pureId) {
      plasmidId = pureId[1]!;
    } else {
      if (!isSafeAddgeneUrl(rawInput)) {
        return res.status(400).json({
          message: '有効な Addgene URL（例: https://www.addgene.org/50005/）またはプラスミドID（例: 50005）を入力してください',
        });
      }
      const urlId = rawInput.match(/addgene\.org\/(\d{2,8})/i);
      if (!urlId) {
        return res.status(400).json({ message: 'URL から Addgene プラスミド ID を認識できませんでした' });
      }
      plasmidId = urlId[1]!;
    }

    const addgeneMainUrl = `https://www.addgene.org/${plasmidId}/`;
    const addgeneSeqUrl = `https://www.addgene.org/${plasmidId}/sequences/`;

    // Fetch sequences page (and main page in parallel for rich plasmid metadata)
    const [seqPageRes, mainPageRes] = await Promise.all([
      fetchTextWithTimeout(addgeneSeqUrl),
      fetchTextWithTimeout(addgeneMainUrl).catch(() => ({ ok: false, status: 0, text: '' })),
    ]);

    if (!seqPageRes.ok && !mainPageRes.ok) {
      return res.status(502).json({
        message: `Addgene ページに接続できませんでした (HTTP ${seqPageRes.status || mainPageRes.status})。Addgene サイトから .gbk を手動ダウンロードしてファイルアップロードから取り込んでください。`,
        addgeneUrl: addgeneSeqUrl,
      });
    }

    const combinedHtml = `${seqPageRes.text}\n${mainPageRes.text}`;

    // Extract plasmid name & metadata
    const titleTagMatch = (mainPageRes.text || seqPageRes.text).match(/<title[^>]*>([^<]+)<\/title>/i);
    let plasmidName = `Addgene_${plasmidId}`;
    if (titleTagMatch?.[1]) {
      const cleanedTitle = decodeHtmlEntities(titleTagMatch[1])
        .replace(/^Addgene:\s*/i, '')
        .replace(/\s*-\s*Sequences.*$/i, '')
        .replace(/\s*\|\s*Addgene.*$/i, '')
        .trim();
      if (cleanedTitle) plasmidName = cleanedTitle;
    }

    const h1Match = mainPageRes.text.match(/<span[^>]*class="[^"]*material-name[^"]*"[^>]*>([^<]+)<\/span>/i);
    if (h1Match?.[1]) {
      plasmidName = decodeHtmlEntities(h1Match[1]);
    }

    const metaDescMatch = mainPageRes.text.match(/<meta[^>]*name="description"[^>]*content="([^"]+)"/i);
    const description = metaDescMatch?.[1] ? decodeHtmlEntities(metaDescMatch[1]) : `Imported from Addgene #${plasmidId}`;

    // Discover all .gbk / .gb / .fasta sequence download links in the page HTML
    interface SeqCandidate {
      url: string;
      format: 'genbank' | 'fasta';
      label: string;
      priority: number;
    }

    const seenUrls = new Set<string>();
    const candidates: SeqCandidate[] = [];

    const linkRegex = /href=["'](https?:\/\/(?:media|www|sequences)\.addgene\.org\/[^"']+\.(?:gbk|gb|fasta|fa)(?:\?[^"']*)?)["']/gi;
    let lm: RegExpExecArray | null;
    while ((lm = linkRegex.exec(combinedHtml)) !== null) {
      const url = decodeHtmlEntities(lm[1]!);
      if (seenUrls.has(url) || !isSafeAddgeneUrl(url)) continue;
      seenUrls.add(url);

      const isGbk = /\.(gbk|gb)(\?.*)?$/i.test(url);
      // Look at surrounding HTML context for label (Addgene Full / Depositor Full / Partial)
      const ctxStart = Math.max(0, lm.index - 600);
      const ctxEnd = Math.min(combinedHtml.length, lm.index + 300);
      const ctx = combinedHtml.slice(ctxStart, ctxEnd).toLowerCase();

      let categoryLabel = isGbk ? 'GenBank (.gbk)' : 'FASTA (.fasta)';
      let priority = isGbk ? 20 : 50;

      if (ctx.includes('addgene') && ctx.includes('full')) {
        categoryLabel = `Addgene Full (${isGbk ? 'GenBank' : 'FASTA'})`;
        priority = isGbk ? 1 : 30;
      } else if (ctx.includes('depositor') && ctx.includes('full')) {
        categoryLabel = `Depositor Full (${isGbk ? 'GenBank' : 'FASTA'})`;
        priority = isGbk ? 2 : 31;
      } else if (ctx.includes('full')) {
        categoryLabel = `Full Sequence (${isGbk ? 'GenBank' : 'FASTA'})`;
        priority = isGbk ? 3 : 32;
      } else if (ctx.includes('partial')) {
        categoryLabel = `Partial Sequence (${isGbk ? 'GenBank' : 'FASTA'})`;
        priority = isGbk ? 40 : 60;
      }

      const seqIdMatch = url.match(/sequence-(\d+)/i);
      if (seqIdMatch?.[1]) {
        categoryLabel += ` #${seqIdMatch[1]}`;
      }

      candidates.push({
        url,
        format: isGbk ? 'genbank' : 'fasta',
        label: categoryLabel,
        priority,
      });
    }

    candidates.sort((a, b) => a.priority - b.priority);

    // Try downloading the highest-priority candidate
    for (const cand of candidates) {
      const dl = await fetchTextWithTimeout(cand.url);
      if (dl.ok && dl.text.trim().length > 30) {
        return res.json({
          plasmidId,
          addgeneUrl: addgeneMainUrl,
          plasmidName,
          description,
          format: cand.format,
          sourceFileUrl: cand.url,
          rawContent: dl.text,
          candidates: candidates.map(({ url, format, label }) => ({ url, format, label })),
        });
      }
    }

    // Fallback: inspect inline <textarea class="copy-from"> sequence blocks on Addgene sequences page
    const textareaRegex = /<textarea[^>]*class="[^"]*copy-from[^"]*"[^>]*>([\s\S]*?)<\/textarea>/gi;
    let bestInlineSeq = '';
    let tm: RegExpExecArray | null;
    while ((tm = textareaRegex.exec(seqPageRes.text)) !== null) {
      const content = decodeHtmlEntities(tm[1]!).trim();
      if (content.length > bestInlineSeq.length) {
        bestInlineSeq = content;
      }
    }

    if (bestInlineSeq.length > 30) {
      const isFasta = bestInlineSeq.startsWith('>');
      return res.json({
        plasmidId,
        addgeneUrl: addgeneMainUrl,
        plasmidName,
        description,
        format: 'fasta',
        sourceFileUrl: addgeneSeqUrl,
        rawContent: isFasta ? bestInlineSeq : `>${plasmidName.replace(/\s+/g, '_')} Addgene #${plasmidId}\n${bestInlineSeq}`,
        candidates: [],
      });
    }

    return res.status(404).json({
      message: `Addgene #${plasmidId} (${plasmidName}) の公開配列リンクが見つかりませんでした（未公開またはAddgeneログインが必要なプラスミドの可能性があります）。Addgene ページから .gbk ファイルをダウンロードし、「ファイルアップロード」タブへドラッグ＆ドロップしてください。`,
      addgeneUrl: addgeneSeqUrl,
      plasmidName,
    });
  } catch (err: any) {
    console.error('[Sequences] fetch-addgene error:', err);
    res.status(500).json({
      message: `Addgene の取得中にエラーが発生しました: ${err.message || '接続タイムアウト'}`,
    });
  }
});

// ─── Ensembl Dual-Server Sequence Fetch & Auto-Annotation ───────────────────

type EnsemblServerKey = 'ensembl' | 'ensemblgenomes';

const ENSEMBL_SERVERS: Record<EnsemblServerKey, string> = {
  // Ensembl consolidated Ensembl Genomes (Plants/Fungi/Metazoa/Protists/Bacteria) into rest.ensembl.org
  ensembl: 'https://rest.ensembl.org',
  ensemblgenomes: 'https://rest.ensembl.org',
};

const ALLOWED_ENSEMBL_HOSTS = new Set(['rest.ensembl.org', 'www.ebi.ac.uk', 'eutils.ncbi.nlm.nih.gov']);

const EBI_SEARCH_BASE = 'https://www.ebi.ac.uk/ebisearch/ws/rest';
const NCBI_EUTILS_BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';

const CURATED_PLANT_FUNGI_SPECIES = [
  'arabidopsis_thaliana',
  'triticum_aestivum',
  'triticum_turgidum',
  'triticum_dicoccoides',
  'aegilops_tauschii',
  'triticum_urartu',
  'triticum_spelta',
  'secale_cereale',
  'hordeum_vulgare',
  'brachypodium_distachyon',
  'oryza_sativa',
  'zea_mays',
  'sorghum_bicolor',
  'solanum_lycopersicum',
  'glycine_max',
  'brassica_napus',
  'marchantia_polymorpha',
  'physcomitrium_patens',
  'schizosaccharomyces_pombe',
];

const CURATED_ANIMAL_MODEL_SPECIES = [
  'homo_sapiens',
  'mus_musculus',
  'rattus_norvegicus',
  'danio_rerio',
  'drosophila_melanogaster',
  'caenorhabditis_elegans',
  'saccharomyces_cerevisiae',
];

const TRITICEAE_SPECIES = new Set([
  'triticum_aestivum',
  'triticum_turgidum',
  'triticum_dicoccoides',
  'aegilops_tauschii',
  'triticum_urartu',
  'triticum_spelta',
  'secale_cereale',
  'hordeum_vulgare',
]);

const PAN_HOMOLOGY_DIRECT_SPECIES = new Set([
  'arabidopsis_thaliana',
  'oryza_sativa',
  'zea_mays',
  'vitis_vinifera',
  'solanum_lycopersicum',
  'physcomitrium_patens',
  'chlamydomonas_reinhardtii',
  'homo_sapiens',
  'mus_musculus',
  'danio_rerio',
  'drosophila_melanogaster',
  'caenorhabditis_elegans',
  'saccharomyces_cerevisiae',
  'schizosaccharomyces_pombe',
]);

const PRIORITY_SPECIES_RANK: Record<string, number> = {
  triticum_aestivum: 1,
  triticum_turgidum: 2,
  aegilops_tauschii: 3,
  triticum_dicoccoides: 4,
  triticum_urartu: 5,
  triticum_spelta: 6,
  secale_cereale: 7,
  hordeum_vulgare: 8,
  brachypodium_distachyon: 9,
  oryza_sativa: 10,
  zea_mays: 11,
  arabidopsis_thaliana: 12,
  sorghum_bicolor: 13,
  solanum_lycopersicum: 14,
  glycine_max: 15,
  brassica_napus: 16,
  marchantia_polymorpha: 17,
  physcomitrium_patens: 18,
  homo_sapiens: 19,
  mus_musculus: 20,
  rattus_norvegicus: 21,
  danio_rerio: 22,
  drosophila_melanogaster: 23,
  caenorhabditis_elegans: 24,
  saccharomyces_cerevisiae: 25,
  schizosaccharomyces_pombe: 26,
};

function classifyTaxonGroup(species: string): 'triticeae' | 'plant' | 'animal_yeast' | 'other' {
  const ref = normalizeReferenceSpecies(species);
  if (TRITICEAE_SPECIES.has(ref)) return 'triticeae';
  if (ENSEMBL_PLANTS_SPECIES.has(ref)) return 'plant';
  if (
    ENSEMBL_MAIN_SPECIES.has(ref) ||
    ENSEMBL_FUNGI_SPECIES.has(ref) ||
    ref === 'saccharomyces_cerevisiae' ||
    ref === 'schizosaccharomyces_pombe'
  ) {
    return 'animal_yeast';
  }
  return 'other';
}

function normalizeReferenceSpecies(species: string): string {
  const s = String(species || '').trim().toLowerCase();
  if (!s) return '';
  if (s.startsWith('triticum_aestivum_')) return 'triticum_aestivum';
  if (s.startsWith('oryza_sativa_')) return 'oryza_sativa';
  if (s.startsWith('mus_musculus_')) return 'mus_musculus';
  if (s.startsWith('rattus_norvegicus_')) return 'rattus_norvegicus';
  if (s.startsWith('zea_mays_')) return 'zea_mays';
  if (s.startsWith('hordeum_vulgare_')) return 'hordeum_vulgare';
  if (s.startsWith('brassica_napus_')) return 'brassica_napus';
  return s;
}

function inferPortalServerKey(species: string, geneId = ''): EnsemblServerKey {
  const normSp = normalizeReferenceSpecies(species);
  if (isPlantOrEnsemblGenomesId(geneId) || ENSEMBL_GENOMES_SPECIES.has(normSp)) {
    return 'ensemblgenomes';
  }
  return 'ensembl';
}

const ENSEMBL_PLANTS_SPECIES = new Set([
  'arabidopsis_thaliana',
  'triticum_aestivum',
  'triticum_turgidum',
  'triticum_dicoccoides',
  'aegilops_tauschii',
  'triticum_urartu',
  'triticum_spelta',
  'secale_cereale',
  'oryza_sativa',
  'zea_mays',
  'solanum_lycopersicum',
  'glycine_max',
  'hordeum_vulgare',
  'marchantia_polymorpha',
  'physcomitrium_patens',
  'brassica_napus',
  'brassica_rapa',
  'brassica_oleracea',
  'sorghum_bicolor',
  'brachypodium_distachyon',
  'medicago_truncatula',
  'vitis_vinifera',
  'nicotiana_attenuata',
  'lotus_japonicus',
  'chlamydomonas_reinhardtii',
  'populus_trichocarpa',
  'helianthus_annuus',
  'solanum_tuberosum',
]);

const ENSEMBL_FUNGI_SPECIES = new Set([
  'schizosaccharomyces_pombe',
  'neurospora_crassa',
  'aspergillus_nidulans',
  'aspergillus_fumigatus',
  'ustilago_maydis',
]);

const ENSEMBL_GENOMES_SPECIES = new Set([
  ...ENSEMBL_PLANTS_SPECIES,
  ...ENSEMBL_FUNGI_SPECIES,
  'dictyostelium_discoideum',
  'plasmodium_falciparum',
  'escherichia_coli_str_k_12_substr_mg1655',
]);

const ENSEMBL_MAIN_SPECIES = new Set([
  'homo_sapiens',
  'human',
  'mus_musculus',
  'mouse',
  'rattus_norvegicus',
  'rat',
  'danio_rerio',
  'zebrafish',
  'drosophila_melanogaster',
  'caenorhabditis_elegans',
  'saccharomyces_cerevisiae',
  'gallus_gallus',
  'xenopus_tropicalis',
  'sus_scrofa',
  'bos_taurus',
  'canis_lupus_familiaris',
  'macaca_mulatta',
]);

function isPlantOrEnsemblGenomesId(q: string): boolean {
  return (
    /^AT[1-5MC]G\d{5}(\.\d+)?$/i.test(q) ||
    /^(TraesCS|TRIAE_|TRITD|TRIDC|AET\d+G|TuG\d+|SECCE)/i.test(q) ||
    /^(Os\d{2}[gt]\d+|LOC_Os\d{2}g|BGIOSGA)/i.test(q) ||
    /^(Zm00\d+[a-z]+\d+|GRMZM)/i.test(q) ||
    /^Solyc\d{2}g/i.test(q) ||
    /^Glyma\./i.test(q) ||
    /^HORVU/i.test(q) ||
    /^(Mp\d+g\d+|Mapoly)/i.test(q) ||
    /^Pp3c/i.test(q) ||
    /^SP[ABC][CP]?\d+/i.test(q) ||
    /^(SORBI_|BRADI|VIT_|MTR_|CHLRE_|Bna[AC]\d|Bra\d)/i.test(q)
  );
}

function isVertebrateOrMainEnsemblId(q: string): boolean {
  return (
    /^ENS[A-Z]*[GTP]\d{11}(\.\d+)?$/i.test(q) ||
    /^FB(gn|tr|pp)\d+/i.test(q) ||
    /^WBGene\d+/i.test(q) ||
    /^Y[A-P][LR]\d{3}[CW](-[A-Z])?$/i.test(q)
  );
}

function looksLikeEnsemblStableId(query: string, species: string): boolean {
  if (!query || /\s/.test(query)) return false;
  if (!species) return true;
  if (isPlantOrEnsemblGenomesId(query) || isVertebrateOrMainEnsemblId(query)) return true;
  if (/^[A-Za-z0-9._-]{7,}$/.test(query) && /\d{4,}/.test(query)) return true;
  return false;
}

function detectEnsemblServerOrder(query: string, species: string): EnsemblServerKey[] {
  // All REST queries go through unified rest.ensembl.org; return a single entry to avoid duplicate calls.
  return [inferPortalServerKey(species, query)];
}

function buildEnsemblPortalUrl(server: EnsemblServerKey, species: string, geneId: string): string {
  const cleanSpecies = normalizeReferenceSpecies(species);
  const encGene = encodeURIComponent(geneId);
  if (server === 'ensemblgenomes' || ENSEMBL_GENOMES_SPECIES.has(cleanSpecies)) {
    if (ENSEMBL_PLANTS_SPECIES.has(cleanSpecies)) {
      return `https://plants.ensembl.org/${encodeURIComponent(cleanSpecies)}/Gene/Summary?g=${encGene}`;
    }
    if (ENSEMBL_FUNGI_SPECIES.has(cleanSpecies)) {
      return `https://fungi.ensembl.org/${encodeURIComponent(cleanSpecies)}/Gene/Summary?g=${encGene}`;
    }
    return cleanSpecies
      ? `https://plants.ensembl.org/${encodeURIComponent(cleanSpecies)}/Gene/Summary?g=${encGene}`
      : `https://www.ensemblgenomes.org/id/${encGene}`;
  }
  return cleanSpecies
    ? `https://www.ensembl.org/${encodeURIComponent(cleanSpecies)}/Gene/Summary?g=${encGene}`
    : `https://www.ensembl.org/id/${encGene}`;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchEnsemblJson<T = any>(
  server: EnsemblServerKey,
  pathAndQuery: string,
  timeoutMs = 20000
): Promise<{ ok: boolean; status: number; data: T | null; errorText: string }> {
  const baseUrl = ENSEMBL_SERVERS[server];
  const fullUrl = `${baseUrl}${pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`}`;
  const parsedUrl = new URL(fullUrl);
  if (parsedUrl.protocol !== 'https:' || !ALLOWED_ENSEMBL_HOSTS.has(parsedUrl.hostname)) {
    throw new Error('Disallowed Ensembl REST host');
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'LabFlow/3.1 (Academic Research Workspace)',
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    const resp = await fetch(fullUrl, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (resp.status === 429 && attempt === 0) {
      const retryHeader = Number(resp.headers.get('Retry-After'));
      const waitSec = Number.isFinite(retryHeader) && retryHeader > 0 ? Math.min(retryHeader, 3) : 1.5;
      await sleepMs(Math.max(400, Math.round(waitSec * 1000)));
      continue;
    }

    const rawText = await resp.text();
    let parsed: any = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    const errorText =
      (parsed && typeof parsed === 'object' && typeof parsed.error === 'string' ? parsed.error : '') ||
      (!resp.ok ? rawText.slice(0, 240) : '');

    return {
      ok: resp.ok,
      status: resp.status,
      data: resp.ok ? (parsed as T) : null,
      errorText,
    };
  }

  return { ok: false, status: 429, data: null, errorText: 'Ensembl REST API rate limit exceeded (HTTP 429)' };
}

function extractEnsemblQueryFromInput(rawInput: string): { query: string; urlSpecies?: string } {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return { query: '' };

  // Support pasting full Ensembl / Ensembl Plants URLs directly
  if (/^https?:\/\/[^/]*ensembl/i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const idParam = u.searchParams.get('g') || u.searchParams.get('t') || u.searchParams.get('p') || u.searchParams.get('r');
      const pathParts = u.pathname.split('/').filter(Boolean);
      let urlSpecies: string | undefined;
      if (pathParts[0] && /^[A-Z][a-z]+_[a-z0-9_]+$/i.test(pathParts[0])) {
        urlSpecies = normalizeReferenceSpecies(pathParts[0]);
      }
      if (idParam) {
        return { query: idParam.trim(), urlSpecies };
      }
      const idIdx = pathParts.findIndex(p => p.toLowerCase() === 'id');
      if (idIdx >= 0 && pathParts[idIdx + 1]) {
        return { query: decodeURIComponent(pathParts[idIdx + 1]!).trim(), urlSpecies };
      }
    } catch {
      // Fall through to raw query
    }
  }

  return { query: trimmed };
}

async function lookupEnsemblIdExpanded(server: EnsemblServerKey, id: string) {
  const encId = encodeURIComponent(id);
  const isProteinStableId = /^ENS[A-Z]*P\d{11}(\.\d+)?$/i.test(id);
  const isHumanOrVertebrateEns = /^ENS[A-Z]*[GT]\d{11}(\.\d+)?$/i.test(id);

  // Protein/Translation IDs do NOT support expand=1 on Ensembl REST API (HTTP 400)
  if (isProteinStableId) {
    return fetchEnsemblJson<any>(server, `/lookup/id/${encId}?expand=0`);
  }

  if (server === 'ensembl' && isHumanOrVertebrateEns) {
    const res = await fetchEnsemblJson<any>(server, `/lookup/id/${encId}?expand=1;mane=1`);
    if (res.ok) return res;
    if (res.status === 400) {
      const resNoMane = await fetchEnsemblJson<any>(server, `/lookup/id/${encId}?expand=1`);
      if (resNoMane.ok) return resNoMane;
      if (resNoMane.status === 400 && /expand/i.test(resNoMane.errorText)) {
        return fetchEnsemblJson<any>(server, `/lookup/id/${encId}?expand=0`);
      }
      return resNoMane;
    }
    return res;
  }

  const res = await fetchEnsemblJson<any>(server, `/lookup/id/${encId}?expand=1`);
  if (!res.ok && res.status === 400 && /expand/i.test(res.errorText)) {
    return fetchEnsemblJson<any>(server, `/lookup/id/${encId}?expand=0`);
  }
  return res;
}

async function lookupEnsemblSymbolExpanded(server: EnsemblServerKey, species: string, symbol: string) {
  const encSp = encodeURIComponent(species);
  const encSym = encodeURIComponent(symbol);
  if (server === 'ensembl') {
    const res = await fetchEnsemblJson<any>(server, `/lookup/symbol/${encSp}/${encSym}?expand=1;mane=1`);
    if (res.status === 400 && /mane/i.test(res.errorText)) {
      return fetchEnsemblJson<any>(server, `/lookup/symbol/${encSp}/${encSym}?expand=1`);
    }
    return res;
  }
  return fetchEnsemblJson<any>(server, `/lookup/symbol/${encSp}/${encSym}?expand=1`);
}

async function resolveObjectToExpandedGene(
  server: EnsemblServerKey,
  rawObj: any
): Promise<{ gene: any; queriedTranscriptId: string | null } | null> {
  const obj = Array.isArray(rawObj) ? rawObj[0] : rawObj;
  if (!obj || typeof obj !== 'object' || !obj.id) return null;

  const objType = String(obj.object_type || '');
  if (objType === 'Gene' || Array.isArray(obj.Transcript)) {
    return { gene: obj, queriedTranscriptId: null };
  }

  if (objType === 'Transcript') {
    const txId = String(obj.id);
    if (obj.Parent) {
      const parentRes = await lookupEnsemblIdExpanded(server, String(obj.Parent));
      if (parentRes.ok && parentRes.data) {
        return { gene: parentRes.data, queriedTranscriptId: txId };
      }
    }
    return {
      gene: {
        ...obj,
        object_type: 'Gene',
        Transcript: [obj],
      },
      queriedTranscriptId: txId,
    };
  }

  if (objType === 'Translation' && obj.Parent) {
    const txRes = await lookupEnsemblIdExpanded(server, String(obj.Parent));
    if (txRes.ok && txRes.data) {
      const txObj = txRes.data;
      const txId = String(txObj.id || obj.Parent);
      if (txObj.Parent) {
        const geneRes = await lookupEnsemblIdExpanded(server, String(txObj.Parent));
        if (geneRes.ok && geneRes.data) {
          return { gene: geneRes.data, queriedTranscriptId: txId };
        }
      }
      return {
        gene: {
          ...txObj,
          object_type: 'Gene',
          Transcript: [txObj],
        },
        queriedTranscriptId: txId,
      };
    }
  }

  return null;
}

async function resolveGeneOnServer(
  server: EnsemblServerKey,
  query: string,
  species: string
): Promise<{ gene: any; queriedTranscriptId: string | null } | null> {
  // 1. Direct stable ID lookup
  if (looksLikeEnsemblStableId(query, species)) {
    let idRes = await lookupEnsemblIdExpanded(server, query);
    // Strip trailing version / isoform suffix (.1, .14, etc.) if exact match failed with 400/404
    if (!idRes.ok && (idRes.status === 400 || idRes.status === 404) && /\.\d+$/.test(query)) {
      idRes = await lookupEnsemblIdExpanded(server, query.replace(/\.\d+$/, ''));
    }
    // Also try uppercase if mixed/lowercase plant ID failed
    if (!idRes.ok && (idRes.status === 400 || idRes.status === 404) && query !== query.toUpperCase()) {
      idRes = await lookupEnsemblIdExpanded(server, query.toUpperCase());
    }
    if (idRes.ok && idRes.data) {
      const resolved = await resolveObjectToExpandedGene(server, idRes.data);
      if (resolved) return resolved;
    }
  }

  // 2. Direct symbol lookup (requires species)
  if (species) {
    const symRes = await lookupEnsemblSymbolExpanded(server, species, query);
    if (symRes.ok && symRes.data) {
      const resolved = await resolveObjectToExpandedGene(server, symRes.data);
      if (resolved) return resolved;
    }

    // 3. Fallback xref / synonym / external ID search (RefSeq, UniProt, TAIR, NCBI Gene, aliases)
    const symVariants = Array.from(
      new Set([
        query,
        query.toUpperCase(),
        query.length > 1 ? query[0]!.toUpperCase() + query.slice(1).toLowerCase() : query,
      ])
    );

    for (const variant of symVariants) {
      const xrefRes = await fetchEnsemblJson<any[]>(
        server,
        `/xrefs/symbol/${encodeURIComponent(species)}/${encodeURIComponent(variant)}?object_type=gene`
      );
      if (xrefRes.ok && Array.isArray(xrefRes.data) && xrefRes.data.length > 0) {
        const geneCandidates = xrefRes.data
          .filter(item => item && item.id && (!item.type || item.type === 'gene'))
          .slice(0, 4);

        let fallbackResolved: { gene: any; queriedTranscriptId: string | null } | null = null;
        for (const cand of geneCandidates) {
          const gRes = await lookupEnsemblIdExpanded(server, String(cand.id));
          if (gRes.ok && gRes.data) {
            const resolved = await resolveObjectToExpandedGene(server, gRes.data);
            if (resolved) {
              if (!fallbackResolved) fallbackResolved = resolved;
              const disp = String(resolved.gene.display_name || '').toLowerCase();
              if (disp === query.toLowerCase()) {
                return resolved;
              }
            }
          }
        }
        if (fallbackResolved) return fallbackResolved;
      }
    }

    // 3b. Try /xrefs/name/:species/:name (catches UniProt, RefSeq NM_/XM_/NP_, external accessions)
    const nameXrefRes = await fetchEnsemblJson<any[]>(
      server,
      `/xrefs/name/${encodeURIComponent(species)}/${encodeURIComponent(query)}`
    );
    if (nameXrefRes.ok && Array.isArray(nameXrefRes.data) && nameXrefRes.data.length > 0) {
      for (const item of nameXrefRes.data.slice(0, 4)) {
        const gid = String(item?.id || '').trim();
        if (!gid) continue;
        const gRes = await lookupEnsemblIdExpanded(server, gid);
        if (gRes.ok && gRes.data) {
          const resolved = await resolveObjectToExpandedGene(server, gRes.data);
          if (resolved) return resolved;
        }
      }
    }
  }

  return null;
}

function cleanEnsemblDescription(raw: unknown): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw.replace(/\s*\[Source:[^\]]+\]\s*/gi, '').trim();
}

function computeTranscriptExonLength(tx: any): number {
  if (typeof tx?.length === 'number' && tx.length > 0) return tx.length;
  if (Array.isArray(tx?.Exon) && tx.Exon.length > 0) {
    return tx.Exon.reduce(
      (sum: number, ex: any) => sum + Math.max(0, Math.abs(Number(ex.end) - Number(ex.start)) + 1),
      0
    );
  }
  return Math.max(0, Math.abs(Number(tx?.end || 0) - Number(tx?.start || 0)) + 1);
}

async function fetchEnsemblPostJson<T = any>(
  pathAndQuery: string,
  bodyObj: unknown,
  timeoutMs = 15000
): Promise<{ ok: boolean; status: number; data: T | null; errorText: string }> {
  const fullUrl = `${ENSEMBL_SERVERS.ensembl}${pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`}`;
  const parsedUrl = new URL(fullUrl);
  if (parsedUrl.protocol !== 'https:' || !ALLOWED_ENSEMBL_HOSTS.has(parsedUrl.hostname)) {
    throw new Error('Disallowed Ensembl REST host');
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    const resp = await fetch(fullUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'LabFlow/3.1 (Academic Research Workspace)',
      },
      body: JSON.stringify(bodyObj),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (resp.status === 429 && attempt === 0) {
      const retryHeader = Number(resp.headers.get('Retry-After'));
      const waitSec = Number.isFinite(retryHeader) && retryHeader > 0 ? Math.min(retryHeader, 3) : 1.5;
      await sleepMs(Math.max(400, Math.round(waitSec * 1000)));
      continue;
    }

    const rawText = await resp.text();
    let parsed: any = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }
    const errorText =
      (parsed && typeof parsed === 'object' && typeof parsed.error === 'string' ? parsed.error : '') ||
      (!resp.ok ? rawText.slice(0, 240) : '');

    return { ok: resp.ok, status: resp.status, data: resp.ok ? (parsed as T) : null, errorText };
  }
  return { ok: false, status: 429, data: null, errorText: 'Ensembl REST API rate limit exceeded (HTTP 429)' };
}

interface EnsemblSearchCandidate {
  id: string;
  display_name: string;
  species: string;
  description: string;
  server: EnsemblServerKey;
  matchReason: 'exact_id' | 'exact_symbol' | 'synonym' | 'search';
}

function escapeEbiLuceneTerm(raw: string): string {
  // Keep alphanumeric, underscore, hyphen, dot; strip Lucene control chars
  return raw.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ').replace(/\s+/g, ' ').trim();
}

function isUsableEnsemblGeneId(id: string): boolean {
  if (!id) return false;
  if (id.startsWith('ENSB:')) return false; // Bacterial hash IDs from EBI Search
  if (id.startsWith('gene-')) return false; // NCBI RefSeq mirror IDs not resolvable via /lookup/id
  return true;
}

async function fetchEbiSearchEntries(
  domain: 'ensembl_gene' | 'ensemblGenomes_gene',
  luceneQuery: string,
  size = 20
): Promise<Array<{ id: string; name: string; species: string; description: string }>> {
  try {
    const params = new URLSearchParams({
      query: luceneQuery,
      format: 'json',
      size: String(size),
      fields: 'name,description,system_name',
    });
    const fullUrl = `${EBI_SEARCH_BASE}/${domain}?${params.toString()}`;
    const resp = await fetch(fullUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'LabFlow/3.1 (Academic Research Workspace)',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as any;
    const entries: any[] = Array.isArray(data?.entries) ? data.entries : [];
    const out: Array<{ id: string; name: string; species: string; description: string }> = [];
    for (const e of entries) {
      const id = String(e?.id || '').trim();
      if (!isUsableEnsemblGeneId(id)) continue;
      const name = String(e?.fields?.name?.[0] || id).trim();
      const species = normalizeReferenceSpecies(String(e?.fields?.system_name?.[0] || ''));
      const description = cleanEnsemblDescription(e?.fields?.description?.[0] || '');
      out.push({ id, name, species, description });
    }
    return out;
  } catch {
    return [];
  }
}

async function searchEnsemblGenes(
  rawQuery: string,
  normalizedSpecies: string
): Promise<EnsemblSearchCandidate[]> {
  const q = rawQuery.trim();
  if (!q) return [];
  const qLower = q.toLowerCase();
  const safeTerm = escapeEbiLuceneTerm(q);
  const candidateMap = new Map<string, EnsemblSearchCandidate>();

  const addCandidate = (cand: EnsemblSearchCandidate) => {
    const key = cand.id.toUpperCase();
    const existing = candidateMap.get(key);
    const reasonScore = (r: EnsemblSearchCandidate['matchReason']) =>
      r === 'exact_id' ? 4 : r === 'exact_symbol' ? 3 : r === 'synonym' ? 2 : 1;
    if (!existing || reasonScore(cand.matchReason) > reasonScore(existing.matchReason)) {
      candidateMap.set(key, {
        ...cand,
        display_name: cand.display_name || existing?.display_name || cand.id,
        description: cand.description || existing?.description || '',
        species: cand.species || existing?.species || '',
      });
    } else if (existing) {
      if (!existing.description && cand.description) existing.description = cand.description;
      if (existing.display_name === existing.id && cand.display_name && cand.display_name !== cand.id) {
        existing.display_name = cand.display_name;
      }
    }
  };

  // 1. If query looks like a stable Ensembl ID, try direct lookup first
  if (isPlantOrEnsemblGenomesId(q) || isVertebrateOrMainEnsemblId(q)) {
    const idRes = await fetchEnsemblJson<any>('ensembl', `/lookup/id/${encodeURIComponent(q)}?expand=0`);
    if (idRes.ok && idRes.data && idRes.data.id) {
      const sp = normalizeReferenceSpecies(String(idRes.data.species || normalizedSpecies || ''));
      addCandidate({
        id: String(idRes.data.id),
        display_name: String(idRes.data.display_name || idRes.data.id),
        species: sp,
        description: cleanEnsemblDescription(idRes.data.description),
        server: inferPortalServerKey(sp, String(idRes.data.id)),
        matchReason: 'exact_id',
      });
      return Array.from(candidateMap.values());
    }
  }

  // 2. Build parallel search promises (Ensembl xrefs/symbol + EBI Search)
  const xrefIdsToEnrich: Array<{ id: string; species: string; reason: 'exact_symbol' | 'synonym' }> = [];

  const queryXrefsForSpecies = async (sp: string) => {
    const variants = Array.from(
      new Set([
        q,
        q.toUpperCase(),
        q.length > 1 ? q[0]!.toUpperCase() + q.slice(1).toLowerCase() : q,
      ])
    ).slice(0, 2);

    for (const v of variants) {
      const xr = await fetchEnsemblJson<any[]>(
        'ensembl',
        `/xrefs/symbol/${encodeURIComponent(sp)}/${encodeURIComponent(v)}?object_type=gene`
      );
      if (xr.ok && Array.isArray(xr.data) && xr.data.length > 0) {
        for (const item of xr.data.slice(0, 5)) {
          const gid = String(item?.id || '').trim();
          if (gid && isUsableEnsemblGeneId(gid) && (!item.type || item.type === 'gene')) {
            xrefIdsToEnrich.push({ id: gid, species: sp, reason: 'synonym' });
          }
        }
        break;
      }
    }
  };

  const tasks: Promise<void>[] = [];

  if (normalizedSpecies) {
    const refSp = normalizeReferenceSpecies(normalizedSpecies);
    const domain: 'ensembl_gene' | 'ensemblGenomes_gene' = ENSEMBL_GENOMES_SPECIES.has(refSp)
      ? 'ensemblGenomes_gene'
      : 'ensembl_gene';

    // Exact symbol lookup
    tasks.push(
      (async () => {
        const symRes = await fetchEnsemblJson<any>(
          'ensembl',
          `/lookup/symbol/${encodeURIComponent(refSp)}/${encodeURIComponent(q)}?expand=0`
        );
        if (symRes.ok && symRes.data && symRes.data.id) {
          addCandidate({
            id: String(symRes.data.id),
            display_name: String(symRes.data.display_name || symRes.data.id),
            species: normalizeReferenceSpecies(String(symRes.data.species || refSp)),
            description: cleanEnsemblDescription(symRes.data.description),
            server: inferPortalServerKey(refSp, String(symRes.data.id)),
            matchReason: 'exact_symbol',
          });
        }
      })()
    );

    // Xrefs/synonym lookup (catches e.g. Arabidopsis REC8 -> AT5G05490 SYN1)
    tasks.push(queryXrefsForSpecies(refSp));

    // EBI Search scoped to this species
    if (safeTerm) {
      const ebiQuery = `(name:${safeTerm} OR name:${safeTerm}* OR ${safeTerm}) AND system_name:${refSp}`;
      tasks.push(
        (async () => {
          const hits = await fetchEbiSearchEntries(domain, ebiQuery, 20);
          for (const h of hits) {
            const sp = h.species || refSp;
            addCandidate({
              id: h.id,
              display_name: h.name,
              species: sp,
              description: h.description,
              server: inferPortalServerKey(sp, h.id),
              matchReason: h.name.toLowerCase() === qLower ? 'exact_symbol' : 'search',
            });
          }
        })()
      );
    }
  } else {
    // Auto-detect across curated plant/fungi + animal/model species in parallel
    const topXrefSpecies = ['arabidopsis_thaliana', 'triticum_aestivum', 'homo_sapiens', 'mus_musculus'];
    for (const sp of topXrefSpecies) {
      tasks.push(queryXrefsForSpecies(sp));
    }

    if (safeTerm) {
      const plantFilter = CURATED_PLANT_FUNGI_SPECIES.map(s => `system_name:${s}`).join(' OR ');
      const animalFilter = CURATED_ANIMAL_MODEL_SPECIES.map(s => `system_name:${s}`).join(' OR ');
      const termExpr = `(name:${safeTerm} OR name:${safeTerm}* OR ${safeTerm})`;

      tasks.push(
        (async () => {
          const hits = await fetchEbiSearchEntries('ensemblGenomes_gene', `${termExpr} AND (${plantFilter})`, 20);
          for (const h of hits) {
            addCandidate({
              id: h.id,
              display_name: h.name,
              species: h.species,
              description: h.description,
              server: inferPortalServerKey(h.species, h.id),
              matchReason: h.name.toLowerCase() === qLower ? 'exact_symbol' : 'search',
            });
          }
        })()
      );

      tasks.push(
        (async () => {
          const hits = await fetchEbiSearchEntries('ensembl_gene', `${termExpr} AND (${animalFilter})`, 20);
          for (const h of hits) {
            addCandidate({
              id: h.id,
              display_name: h.name,
              species: h.species,
              description: h.description,
              server: inferPortalServerKey(h.species, h.id),
              matchReason: h.name.toLowerCase() === qLower ? 'exact_symbol' : 'search',
            });
          }
        })()
      );
    }
  }

  await Promise.all(tasks);

  // Batch enrich any xref IDs via a single POST /lookup/id
  const uniqueXrefIds = Array.from(new Set(xrefIdsToEnrich.map(x => x.id))).filter(
    id => !candidateMap.has(id.toUpperCase())
  );
  if (uniqueXrefIds.length > 0) {
    const batchRes = await fetchEnsemblPostJson<Record<string, any>>('/lookup/id', {
      ids: uniqueXrefIds.slice(0, 30),
    });
    if (batchRes.ok && batchRes.data && typeof batchRes.data === 'object') {
      for (const item of xrefIdsToEnrich) {
        const info = batchRes.data[item.id];
        if (!info || !info.id) continue;
        const sp = normalizeReferenceSpecies(String(info.species || item.species || ''));
        const disp = String(info.display_name || info.id);
        addCandidate({
          id: String(info.id),
          display_name: disp,
          species: sp,
          description: cleanEnsemblDescription(info.description),
          server: inferPortalServerKey(sp, String(info.id)),
          matchReason: disp.toLowerCase() === qLower ? 'exact_symbol' : 'synonym',
        });
      }
    }
  }

  // Fallback unrestricted EBI Search if curated species yielded nothing
  if (candidateMap.size === 0 && safeTerm) {
    const fallbackTerm = `(name:${safeTerm} OR ${safeTerm})`;
    const [mainHits, genomeHits] = await Promise.all([
      fetchEbiSearchEntries('ensembl_gene', fallbackTerm, 15),
      fetchEbiSearchEntries('ensemblGenomes_gene', fallbackTerm, 15),
    ]);
    for (const h of [...genomeHits, ...mainHits]) {
      addCandidate({
        id: h.id,
        display_name: h.name,
        species: h.species,
        description: h.description,
        server: inferPortalServerKey(h.species, h.id),
        matchReason: h.name.toLowerCase() === qLower ? 'exact_symbol' : 'search',
      });
    }
  }

  // Rank results: exact ID > exact symbol > prefix/synonym > description; boost curated priority species
  const scoreCandidate = (c: EnsemblSearchCandidate): number => {
    let score = 0;
    const sym = c.display_name.toLowerCase();
    const idL = c.id.toLowerCase();
    if (c.matchReason === 'exact_id' || idL === qLower) score += 1000;
    else if (sym === qLower) score += 500;
    else if (sym.startsWith(qLower)) score += 350;
    else if (c.matchReason === 'synonym') score += 320;
    else if (sym.includes(qLower)) score += 220;
    else if (c.description.toLowerCase().includes(qLower)) score += 120;

    const spRank = PRIORITY_SPECIES_RANK[normalizeReferenceSpecies(c.species)];
    if (spRank) {
      score += 100 - spRank * 2;
    }
    return score;
  };

  return Array.from(candidateMap.values())
    .sort((a, b) => scoreCandidate(b) - scoreCandidate(a))
    .slice(0, 30);
}

// POST /api/sequences/ensembl/search - Search genes by name/symbol/synonym/ID across species
router.post('/ensembl/search', async (req, res) => {
  try {
    const extracted = extractEnsemblQueryFromInput(String(req.body?.query || ''));
    const rawQuery = extracted.query;
    const rawSpecies = String(req.body?.species || '').trim().toLowerCase();
    const normalizedSpecies = rawSpecies === 'auto' || !rawSpecies ? (extracted.urlSpecies || '') : rawSpecies;

    if (!rawQuery) {
      return res.status(400).json({
        message: '遺伝子名・シンボル、または Gene ID を入力してください / Please enter a gene name, symbol, or Gene ID.',
      });
    }

    const candidates = await searchEnsemblGenes(rawQuery, normalizedSpecies);
    return res.json({
      query: rawQuery,
      species: normalizedSpecies || 'auto',
      candidates,
    });
  } catch (err: any) {
    console.error('[Sequences] ensembl/search error:', err);
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      message: isTimeout
        ? 'Ensembl 遺伝子検索がタイムアウトしました。再試行してください。 / Ensembl gene search timed out.'
        : `Ensembl 遺伝子検索中にエラーが発生しました: ${err?.message || 'Connection error'}`,
    });
  }
});

// POST /api/sequences/ensembl/homologs - Fetch Orthologs, Paralogs & Polyploid Homoeologs via Ensembl Compara + Pan-Taxonomic Compara
router.post('/ensembl/homologs', async (req, res) => {
  try {
    const rawGeneId = String(req.body?.geneId || '').trim();
    const rawSpecies = String(req.body?.species || '').trim().toLowerCase();
    const rawType = String(req.body?.type || 'all').trim().toLowerCase();
    const targetSpecies = String(req.body?.targetSpecies || '').trim().toLowerCase();

    if (!rawGeneId) {
      return res.status(400).json({
        message: 'geneId を指定してください / geneId is required.',
      });
    }

    const queryType =
      rawType === 'orthologues' || rawType === 'paralogues' ? rawType : 'all';

    // Determine reference species (normalize cultivars e.g. triticum_aestivum_alchemy -> triticum_aestivum)
    let sourceSpecies = rawSpecies;
    if (!sourceSpecies) {
      const lookRes = await fetchEnsemblJson<any>('ensembl', `/lookup/id/${encodeURIComponent(rawGeneId)}?expand=0`);
      if (lookRes.ok && lookRes.data?.species) {
        sourceSpecies = String(lookRes.data.species).toLowerCase();
      }
    }

    const refSpecies = normalizeReferenceSpecies(sourceSpecies);
    const speciesAttempts = Array.from(new Set([refSpecies, sourceSpecies].filter(Boolean)));

    let rawHomologies: any[] = [];
    let usedSpecies = refSpecies || sourceSpecies;

    for (const sp of speciesAttempts) {
      const params = new URLSearchParams({
        sequence: 'none',
        aligned: '0',
        cigar_line: '0',
        type: queryType,
      });
      if (targetSpecies && targetSpecies !== 'all') {
        params.set('target_species', normalizeReferenceSpecies(targetSpecies));
      }
      const homRes = await fetchEnsemblJson<any>(
        'ensembl',
        `/homology/id/${encodeURIComponent(sp)}/${encodeURIComponent(rawGeneId)}?${params.toString()}`,
        30000
      );
      const list = homRes.ok ? homRes.data?.data?.[0]?.homologies : null;
      if (Array.isArray(list) && list.length > 0) {
        rawHomologies = list;
        usedSpecies = sp;
        break;
      }
    }

    // Fallback: call /homology/id/:id without species if species-qualified returned empty
    if (rawHomologies.length === 0) {
      const params = new URLSearchParams({
        sequence: 'none',
        aligned: '0',
        cigar_line: '0',
        type: queryType,
      });
      const homRes = await fetchEnsemblJson<any>(
        'ensembl',
        `/homology/id/${encodeURIComponent(rawGeneId)}?${params.toString()}`,
        30000
      );
      const list = homRes.ok ? homRes.data?.data?.[0]?.homologies : null;
      if (Array.isArray(list)) {
        rawHomologies = list;
      }
    }

    type HomologRelation = 'ortholog' | 'homoeolog' | 'paralog';
    type TaxonGroup = 'triticeae' | 'plant' | 'animal_yeast' | 'other';

    interface EnsemblHomologItem {
      targetId: string;
      targetProteinId: string;
      targetSpecies: string;
      rawTargetSpecies: string;
      isCultivarVariant: boolean;
      targetSymbol: string;
      targetDescription: string;
      relation: HomologRelation;
      homologyType: string;
      percId: number;
      percPos: number;
      sourcePercId: number;
      taxonomyLevel: string;
      taxonGroup: TaxonGroup;
      isPrioritySpecies: boolean;
      crossKingdom: boolean;
      bridgeSpecies?: string;
      server: EnsemblServerKey;
    }

    const byTargetId = new Map<string, EnsemblHomologItem>();

    const ingestHomologies = (
      list: any[],
      opts: { crossKingdom: boolean; bridgeSpecies?: string }
    ) => {
      for (const h of list) {
        const tgt = h?.target;
        const src = h?.source;
        if (!tgt || !tgt.id) continue;
        const targetId = String(tgt.id).trim();
        if (!targetId || targetId.toUpperCase() === rawGeneId.toUpperCase()) continue;

        const hType = String(h.type || '').toLowerCase();
        let relation: HomologRelation = 'ortholog';
        if (hType.includes('homoeolog')) {
          relation = 'homoeolog';
        } else if (
          hType.includes('paralog') ||
          hType.includes('gene_split') ||
          String(h.method_link_type || '').includes('PARALOG')
        ) {
          relation = 'paralog';
        } else {
          relation = 'ortholog';
        }

        const rawTgtSp = String(tgt.species || '').trim().toLowerCase();
        const refTgtSp = normalizeReferenceSpecies(rawTgtSp);
        const isCultivarVariant = Boolean(rawTgtSp && refTgtSp && rawTgtSp !== refTgtSp);

        // When ingesting cross-kingdom pan_homology, keep ONLY true reference priority species
        // from the OTHER kingdom/division (animals/yeast when source is plant, or plants when source is animal/yeast)
        if (opts.crossKingdom) {
          if (isCultivarVariant || !PRIORITY_SPECIES_RANK[rawTgtSp]) continue;
          if (relation !== 'ortholog') continue;
        }

        const percId = Number.isFinite(Number(tgt.perc_id)) ? Math.round(Number(tgt.perc_id) * 10) / 10 : 0;
        const percPos = Number.isFinite(Number(tgt.perc_pos)) ? Math.round(Number(tgt.perc_pos) * 10) / 10 : 0;
        const sourcePercId = Number.isFinite(Number(src?.perc_id)) ? Math.round(Number(src.perc_id) * 10) / 10 : percId;

        const existing = byTargetId.get(targetId);
        // Never overwrite a direct Compara entry with a bridged pan_homology entry
        if (existing) {
          if (!existing.crossKingdom && opts.crossKingdom) continue;
          if (existing.percId >= percId) continue;
        }

        const isPrioritySpecies =
          (!isCultivarVariant && Boolean(PRIORITY_SPECIES_RANK[rawTgtSp])) ||
          (relation === 'homoeolog' && refTgtSp === usedSpecies) ||
          (relation === 'paralog' && !isCultivarVariant && refTgtSp === usedSpecies);

        byTargetId.set(targetId, {
          targetId,
          targetProteinId: String(tgt.protein_id || ''),
          targetSpecies: isCultivarVariant ? rawTgtSp : refTgtSp,
          rawTargetSpecies: rawTgtSp,
          isCultivarVariant,
          targetSymbol: targetId,
          targetDescription: '',
          relation,
          homologyType: String(h.type || ''),
          percId,
          percPos,
          sourcePercId,
          taxonomyLevel: String(h.taxonomy_level || ''),
          taxonGroup: classifyTaxonGroup(refTgtSp),
          isPrioritySpecies,
          crossKingdom: opts.crossKingdom,
          bridgeSpecies: opts.bridgeSpecies,
          server: inferPortalServerKey(refTgtSp, targetId),
        });
      }
    };

    ingestHomologies(rawHomologies, { crossKingdom: false });

    // Cross-kingdom Pan-Taxonomic Compara (bridges Plants <-> Human / Mouse / Fly / Worm / Yeast!)
    let panBridgeInfo: { species: string; geneId: string } | null = null;
    if (queryType !== 'paralogues' && (!targetSpecies || targetSpecies === 'all')) {
      try {
        const panParams = new URLSearchParams({
          compara: 'pan_homology',
          sequence: 'none',
          aligned: '0',
          cigar_line: '0',
          type: 'orthologues',
        });

        let panSpecies = '';
        let panGeneId = '';
        let bridged = false;

        if (PAN_HOMOLOGY_DIRECT_SPECIES.has(usedSpecies)) {
          panSpecies = usedSpecies;
          panGeneId = rawGeneId;
        } else {
          // For Triticeae (Wheat, Durum Svevo, Ae. tauschii, Barley, etc.), bridge via highest-identity Arabidopsis / Rice / Maize ortholog
          const bridgePriority = ENSEMBL_PLANTS_SPECIES.has(usedSpecies)
            ? ['arabidopsis_thaliana', 'oryza_sativa', 'zea_mays']
            : ['homo_sapiens', 'mus_musculus', 'saccharomyces_cerevisiae'];

          const allDirect = Array.from(byTargetId.values());
          for (const bSp of bridgePriority) {
            const match = allDirect
              .filter(x => !x.isCultivarVariant && x.targetSpecies === bSp && x.relation === 'ortholog')
              .sort((a, b) => b.percId - a.percId)[0];
            if (match) {
              panSpecies = bSp;
              panGeneId = match.targetId;
              bridged = true;
              break;
            }
          }
        }

        if (panSpecies && panGeneId) {
          const panRes = await fetchEnsemblJson<any>(
            'ensembl',
            `/homology/id/${encodeURIComponent(panSpecies)}/${encodeURIComponent(panGeneId)}?${panParams.toString()}`,
            15000
          );
          const panList = panRes.ok ? panRes.data?.data?.[0]?.homologies : null;
          if (Array.isArray(panList) && panList.length > 0) {
            ingestHomologies(panList, {
              crossKingdom: true,
              bridgeSpecies: bridged ? panSpecies : undefined,
            });
            if (bridged) {
              panBridgeInfo = { species: panSpecies, geneId: panGeneId };
            }
          }
        }
      } catch (panErr) {
        console.warn('[Sequences] Pan-Taxonomic Compara skipped:', (panErr as any)?.message);
      }
    }

    const allItems = Array.from(byTargetId.values());

    // Partition so cultivar bloat (70+ bread wheat & barley cultivars) NEVER pushes out Rice, Maize, Arabidopsis, Svevo, Ae. tauschii, Human, or Yeast!
    const homoeologs = allItems.filter(x => x.relation === 'homoeolog').sort((a, b) => b.percId - a.percId);
    const priorityDirect = allItems
      .filter(x => x.relation !== 'homoeolog' && x.isPrioritySpecies && !x.crossKingdom)
      .sort((a, b) => {
        const rA = PRIORITY_SPECIES_RANK[a.rawTargetSpecies] ?? 999;
        const rB = PRIORITY_SPECIES_RANK[b.rawTargetSpecies] ?? 999;
        if (rA !== rB) return rA - rB;
        return b.percId - a.percId;
      });
    const priorityCrossKingdom = allItems
      .filter(x => x.relation !== 'homoeolog' && x.crossKingdom)
      .sort((a, b) => {
        const rA = PRIORITY_SPECIES_RANK[a.rawTargetSpecies] ?? 999;
        const rB = PRIORITY_SPECIES_RANK[b.rawTargetSpecies] ?? 999;
        if (rA !== rB) return rA - rB;
        return b.percId - a.percId;
      });
    const otherReferenceSpecies = allItems
      .filter(x => x.relation !== 'homoeolog' && !x.isPrioritySpecies && !x.isCultivarVariant)
      .sort((a, b) => b.percId - a.percId);
    const cultivarVariants = allItems
      .filter(x => x.relation !== 'homoeolog' && x.isCultivarVariant)
      .sort((a, b) => b.percId - a.percId);

    // Guarantee ALL homoeologs, ALL reference priority species, ALL cross-kingdom model hits,
    // plus up to 60 non-cultivar species and up to 15 cultivar variants!
    const orderedHomologs = [
      ...homoeologs,
      ...priorityDirect,
      ...priorityCrossKingdom,
      ...otherReferenceSpecies.slice(0, 60),
      ...cultivarVariants.slice(0, 15),
    ];

    const counts = {
      all: orderedHomologs.length,
      ortholog: orderedHomologs.filter(x => x.relation === 'ortholog').length,
      homoeolog: orderedHomologs.filter(x => x.relation === 'homoeolog').length,
      paralog: orderedHomologs.filter(x => x.relation === 'paralog').length,
      triticeae: orderedHomologs.filter(x => x.taxonGroup === 'triticeae').length,
      plant: orderedHomologs.filter(x => x.taxonGroup === 'plant').length,
      animal_yeast: orderedHomologs.filter(x => x.taxonGroup === 'animal_yeast').length,
    };

    // Enrich top 35 priority/homoeolog/cross-kingdom IDs with official gene symbols & descriptions (best-effort)
    const topToEnrich = orderedHomologs.slice(0, 35);
    if (topToEnrich.length > 0) {
      try {
        const batchRes = await fetchEnsemblPostJson<Record<string, any>>(
          '/lookup/id',
          { ids: topToEnrich.map(x => x.targetId) },
          10000
        );
        if (batchRes.ok && batchRes.data && typeof batchRes.data === 'object') {
          for (const item of topToEnrich) {
            const meta = batchRes.data[item.targetId];
            if (meta && typeof meta === 'object') {
              if (meta.display_name) item.targetSymbol = String(meta.display_name);
              if (meta.description) item.targetDescription = cleanEnsemblDescription(meta.description);
            }
          }
        }
      } catch (enrichErr) {
        console.warn('[Sequences] ensembl/homologs metadata enrichment skipped:', (enrichErr as any)?.message);
      }
    }

    return res.json({
      sourceGeneId: rawGeneId,
      sourceSpecies: usedSpecies,
      totalCount: orderedHomologs.length,
      rawTotalCount: allItems.length,
      panBridge: panBridgeInfo,
      counts,
      homologs: orderedHomologs,
    });
  } catch (err: any) {
    console.error('[Sequences] ensembl/homologs error:', err);
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      message: isTimeout
        ? 'Ensembl ホモログ検索がタイムアウトしました。再試行してください。 / Ensembl homology request timed out.'
        : `Ensembl ホモログ取得中にエラーが発生しました: ${err?.message || 'Connection error'}`,
    });
  }
});

// ─── NCBI GenBank / Nucleotide Fallback (for non-Ensembl species like Callitriche) ───

// POST /api/sequences/ncbi/search
router.post('/ncbi/search', async (req, res) => {
  try {
    const rawOrganism = String(req.body?.organism || '').trim();
    const rawQuery = String(req.body?.query || '').trim();
    if (!rawOrganism && !rawQuery) {
      return res.status(400).json({
        message: '生物種または検索キーワードを入力してください / Please enter an organism or search query.',
      });
    }

    const terms: string[] = [];
    if (rawOrganism) terms.push(`${rawOrganism}[Organism]`);
    if (rawQuery) terms.push(rawQuery);
    const fullTerm = terms.join(' AND ');

    const searchParams = new URLSearchParams({
      db: 'nuccore',
      term: fullTerm,
      retmode: 'json',
      retmax: '25',
      sort: 'relevance',
      tool: 'LabFlow',
    });
    const searchResp = await fetch(`${NCBI_EUTILS_BASE}/esearch.fcgi?${searchParams.toString()}`, {
      signal: AbortSignal.timeout(15000),
      headers: { Accept: 'application/json', 'User-Agent': 'LabFlow/3.1' },
    });
    if (!searchResp.ok) {
      return res.status(502).json({ message: `NCBI 検索に失敗しました (HTTP ${searchResp.status})` });
    }
    const searchJson = (await searchResp.json()) as any;
    const idList: string[] = Array.isArray(searchJson?.esearchresult?.idlist)
      ? searchJson.esearchresult.idlist
      : [];
    const totalCount = Number(searchJson?.esearchresult?.count || 0);

    if (idList.length === 0) {
      return res.json({ query: fullTerm, totalCount: 0, entries: [] });
    }

    const sumParams = new URLSearchParams({
      db: 'nuccore',
      id: idList.join(','),
      retmode: 'json',
      tool: 'LabFlow',
    });
    const sumResp = await fetch(`${NCBI_EUTILS_BASE}/esummary.fcgi?${sumParams.toString()}`, {
      signal: AbortSignal.timeout(15000),
      headers: { Accept: 'application/json', 'User-Agent': 'LabFlow/3.1' },
    });
    if (!sumResp.ok) {
      return res.status(502).json({ message: `NCBI サマリー取得に失敗しました (HTTP ${sumResp.status})` });
    }
    const sumJson = (await sumResp.json()) as any;
    const entries = idList
      .map(uid => {
        const rec = sumJson?.result?.[uid];
        if (!rec) return null;
        return {
          uid,
          accession: String(rec.accessionversion || rec.caption || uid),
          title: String(rec.title || uid),
          organism: String(rec.organism || rawOrganism || ''),
          length: Number(rec.slen || 0),
          biomol: String(rec.biomol || ''),
          updateDate: String(rec.updatedate || ''),
          ncbiUrl: `https://www.ncbi.nlm.nih.gov/nuccore/${encodeURIComponent(String(rec.accessionversion || uid))}`,
        };
      })
      .filter(Boolean);

    return res.json({ query: fullTerm, totalCount, entries });
  } catch (err: any) {
    console.error('[Sequences] ncbi/search error:', err);
    return res.status(502).json({
      message: `NCBI 検索中にエラーが発生しました: ${err?.message || 'Connection error'}`,
    });
  }
});

// POST /api/sequences/ncbi/fetch - Download GenBank (.gb) record with features from NCBI Nuccore
router.post('/ncbi/fetch', async (req, res) => {
  try {
    const accession = String(req.body?.accession || '').trim();
    if (!accession || !/^[A-Za-z0-9_.-]{3,32}$/.test(accession)) {
      return res.status(400).json({ message: '有効な NCBI Accession ID を指定してください' });
    }

    const gbParams = new URLSearchParams({
      db: 'nuccore',
      id: accession,
      rettype: 'gbwithparts',
      retmode: 'text',
      tool: 'LabFlow',
    });
    const gbResp = await fetch(`${NCBI_EUTILS_BASE}/efetch.fcgi?${gbParams.toString()}`, {
      signal: AbortSignal.timeout(25000),
      headers: { 'User-Agent': 'LabFlow/3.1' },
    });
    if (!gbResp.ok) {
      return res.status(502).json({ message: `NCBI 配列取得に失敗しました (HTTP ${gbResp.status})` });
    }
    const rawContent = await gbResp.text();
    if (!rawContent.trim() || (!rawContent.includes('LOCUS') && !rawContent.startsWith('>'))) {
      return res.status(404).json({ message: `NCBI で ${accession} の配列が見つかりませんでした` });
    }

    return res.json({
      accession,
      format: rawContent.includes('LOCUS') ? 'genbank' : 'fasta',
      ncbiUrl: `https://www.ncbi.nlm.nih.gov/nuccore/${encodeURIComponent(accession)}`,
      rawContent,
    });
  } catch (err: any) {
    console.error('[Sequences] ncbi/fetch error:', err);
    return res.status(502).json({
      message: `NCBI 配列取得中にエラーが発生しました: ${err?.message || 'Connection error'}`,
    });
  }
});

// POST /api/sequences/ensembl/lookup
router.post('/ensembl/lookup', async (req, res) => {
  try {
    const extracted = extractEnsemblQueryFromInput(String(req.body?.query || ''));
    const rawQuery = extracted.query;
    const rawSpecies = String(req.body?.species || '').trim().toLowerCase();
    const normalizedSpecies = rawSpecies === 'auto' || !rawSpecies ? (extracted.urlSpecies || '') : rawSpecies;

    if (!rawQuery) {
      return res.status(400).json({
        message: 'Gene ID、Transcript ID、または遺伝子シンボルを入力してください / Please enter a Gene ID, Transcript ID, or symbol.',
      });
    }

    const serverOrder = detectEnsemblServerOrder(rawQuery, normalizedSpecies);

    let matchedServer: EnsemblServerKey | null = null;
    let resolvedGene: any = null;
    let queriedTranscriptId: string | null = null;

    for (const srv of serverOrder) {
      const found = await resolveGeneOnServer(srv, rawQuery, normalizedSpecies);
      if (found && found.gene) {
        matchedServer = srv;
        resolvedGene = found.gene;
        queriedTranscriptId = found.queriedTranscriptId;
        break;
      }
    }

    // Fallback: if direct ID/symbol lookup failed, try EBI Search (resolves external IDs/aliases)
    if (!resolvedGene) {
      const searchHits = await searchEnsemblGenes(rawQuery, normalizedSpecies);
      if (searchHits.length > 0) {
        const topHit = searchHits[0]!;
        const found = await resolveGeneOnServer('ensembl', topHit.id, topHit.species || normalizedSpecies);
        if (found && found.gene) {
          matchedServer = inferPortalServerKey(topHit.species, topHit.id);
          resolvedGene = found.gene;
          queriedTranscriptId = found.queriedTranscriptId;
        }
      }
    }

    if (!matchedServer || !resolvedGene) {
      if (/^TraesCS[1-7][ABDU]03G\d+/i.test(rawQuery)) {
        return res.status(404).json({
          message: `「${rawQuery}」はコムギ IWGSC RefSeq v2.1 (03G) 形式のIDですが、Ensembl Plants では v1.1 (02G: 例 TraesCS1D02G427800) が収録されています。遺伝子名（例: Rec8, VRN1）または v1.1 (02G) ID で検索してください。 / "${rawQuery}" looks like a Wheat IWGSC v2.1 (03G) ID. Ensembl Plants indexes v1.1 (02G) IDs — please search by gene name or v1.1 (02G) ID.`,
        });
      }
      if (/^LOC_Os\d{2}g/i.test(rawQuery)) {
        return res.status(404).json({
          message: `「${rawQuery}」は MSU 形式のイネ遺伝子IDです。Ensembl Plants では RAP-DB 形式（例: Os05g0580500）が採用されています。遺伝子名または RAP-DB ID で検索してください。 / "${rawQuery}" is an MSU Rice ID. Ensembl Plants uses RAP-DB IDs (e.g. Os05g0580500) — please search by gene name or RAP-DB ID.`,
        });
      }
      return res.status(404).json({
        message: `Ensembl / Ensembl Plants で「${rawQuery}」${normalizedSpecies ? ` (${normalizedSpecies})` : ''} が見つかりませんでした。ID の綴り・バージョン番号（.1 等）を確認するか、遺伝子名（例: REC8, KNL1）で検索してみてください。 / Gene "${rawQuery}" was not found on Ensembl or Ensembl Plants.`,
      });
    }

    const canonicalTxPrefix =
      typeof resolvedGene.canonical_transcript === 'string'
        ? resolvedGene.canonical_transcript.split('.')[0]
        : '';

    const rawTranscripts: any[] = Array.isArray(resolvedGene.Transcript) ? resolvedGene.Transcript : [];
    const transcripts = rawTranscripts.map((t: any) => {
      const tid = String(t.id || '');
      const isManeSelect =
        Array.isArray(t.MANE) && t.MANE.some((m: any) => m && m.type === 'MANE_Select');
      const isCanonical = Boolean(
        t.is_canonical === 1 ||
          t.is_canonical === true ||
          (canonicalTxPrefix && (tid === resolvedGene.canonical_transcript || tid === canonicalTxPrefix))
      );
      const exons = Array.isArray(t.Exon) ? t.Exon : [];
      const translation = t.Translation && typeof t.Translation === 'object' ? t.Translation : null;
      const hasProtein = Boolean(translation && (translation.id || (translation.start && translation.end)));

      let proteinLength: number | undefined =
        typeof translation?.length === 'number' && translation.length > 0
          ? translation.length
          : undefined;

      if (!proteinLength && hasProtein && exons.length > 0 && translation.start && translation.end) {
        const tlS = Number(translation.start);
        const tlE = Number(translation.end);
        let cdsBp = 0;
        for (const ex of exons) {
          const ovS = Math.max(Number(ex.start), tlS);
          const ovE = Math.min(Number(ex.end), tlE);
          if (ovS <= ovE) cdsBp += ovE - ovS + 1;
        }
        if (cdsBp >= 3) {
          proteinLength = Math.max(1, Math.floor(cdsBp / 3) - 1);
        }
      }

      return {
        id: tid,
        display_name: String(t.display_name || tid),
        biotype: String(t.biotype || ''),
        is_canonical: isCanonical,
        is_mane_select: isManeSelect,
        length: computeTranscriptExonLength(t),
        start: Number(t.start || resolvedGene.start || 1),
        end: Number(t.end || resolvedGene.end || 1),
        exon_count: exons.length,
        has_protein: hasProtein,
        protein_id: translation?.id ? String(translation.id) : undefined,
        protein_length: proteinLength,
      };
    });

    transcripts.sort((a, b) => {
      if (a.is_mane_select !== b.is_mane_select) return a.is_mane_select ? -1 : 1;
      if (a.is_canonical !== b.is_canonical) return a.is_canonical ? -1 : 1;
      if (a.has_protein !== b.has_protein) return a.has_protein ? -1 : 1;
      return (b.protein_length || 0) - (a.protein_length || 0) || b.length - a.length;
    });

    let selectedTranscriptId = '';
    if (queriedTranscriptId && transcripts.some(t => t.id.toLowerCase() === queriedTranscriptId!.toLowerCase())) {
      selectedTranscriptId =
        transcripts.find(t => t.id.toLowerCase() === queriedTranscriptId!.toLowerCase())!.id;
    } else {
      selectedTranscriptId =
        transcripts.find(t => t.is_mane_select)?.id ||
        transcripts.find(t => t.is_canonical)?.id ||
        transcripts.find(t => t.has_protein)?.id ||
        transcripts[0]?.id ||
        '';
    }

    const geneStrand: 1 | -1 = Number(resolvedGene.strand) === -1 ? -1 : 1;
    const rawGeneSpecies = String(resolvedGene.species || normalizedSpecies || '');
    const refGeneSpecies = normalizeReferenceSpecies(rawGeneSpecies);
    const portalServer = inferPortalServerKey(refGeneSpecies, String(resolvedGene.id));

    return res.json({
      server: portalServer,
      serverUrl: ENSEMBL_SERVERS[portalServer],
      ensemblUrl: buildEnsemblPortalUrl(portalServer, refGeneSpecies, String(resolvedGene.id)),
      gene: {
        id: String(resolvedGene.id),
        display_name: String(resolvedGene.display_name || resolvedGene.id),
        description: cleanEnsemblDescription(resolvedGene.description),
        species: refGeneSpecies || rawGeneSpecies,
        assembly_name: String(resolvedGene.assembly_name || ''),
        biotype: String(resolvedGene.biotype || ''),
        seq_region_name: String(resolvedGene.seq_region_name || ''),
        start: Number(resolvedGene.start || 1),
        end: Number(resolvedGene.end || 1),
        strand: geneStrand,
      },
      transcripts,
      selectedTranscriptId,
    });
  } catch (err: any) {
    console.error('[Sequences] ensembl/lookup error:', err);
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      message: isTimeout
        ? 'Ensembl REST API がタイムアウトしました。時間をおいて再試行してください。 / Ensembl REST API request timed out.'
        : `Ensembl 検索中にエラーが発生しました: ${err?.message || 'Connection error'}`,
    });
  }
});

// POST /api/sequences/ensembl/sequence
router.post('/ensembl/sequence', async (req, res) => {
  try {
    const requestedServer = req.body?.server as EnsemblServerKey | undefined;
    const rawGeneId = String(req.body?.geneId || '').trim();
    const rawTranscriptId = String(req.body?.transcriptId || '').trim();
    const seqModeRaw = String(req.body?.seqMode || 'genomic').trim();

    if (!rawGeneId && !rawTranscriptId) {
      return res.status(400).json({
        message: 'geneId および transcriptId を指定してください / geneId and transcriptId are required.',
      });
    }

    if (!['genomic', 'cdna', 'cds', 'protein'].includes(seqModeRaw)) {
      return res.status(400).json({
        message: '無効な seqMode です (genomic | cdna | cds | protein) / Invalid seqMode.',
      });
    }
    const seqMode = seqModeRaw as 'genomic' | 'cdna' | 'cds' | 'protein';
    const autoTranslateExons = req.body?.autoTranslateExons !== false;

    const clampFlank = (val: unknown): number => {
      const n = Math.round(Number(val));
      if (!Number.isFinite(n) || n < 0) return 0;
      return Math.min(10000, n);
    };
    const up = seqMode === 'genomic' ? clampFlank(req.body?.upstreamBp) : 0;
    const down = seqMode === 'genomic' ? clampFlank(req.body?.downstreamBp) : 0;

    const serverOrder: EnsemblServerKey[] = [
      requestedServer === 'ensembl' || requestedServer === 'ensemblgenomes'
        ? requestedServer
        : inferPortalServerKey('', rawGeneId || rawTranscriptId),
    ];

    let activeServer: EnsemblServerKey | null = null;
    let geneObj: any = null;
    let queriedTxId: string | null = null;

    for (const srv of serverOrder) {
      const lookupRes = await lookupEnsemblIdExpanded(srv, rawGeneId || rawTranscriptId);
      if (lookupRes.ok && lookupRes.data) {
        const resolved = await resolveObjectToExpandedGene(srv, lookupRes.data);
        if (resolved && resolved.gene) {
          activeServer = srv;
          geneObj = resolved.gene;
          queriedTxId = resolved.queriedTranscriptId;
          break;
        }
      }
    }

    if (!activeServer || !geneObj) {
      return res.status(404).json({
        message: `Ensembl 上で遺伝子 (${rawGeneId || rawTranscriptId}) を取得できませんでした / Could not fetch gene structure from Ensembl.`,
      });
    }

    const txList: any[] = Array.isArray(geneObj.Transcript) ? geneObj.Transcript : [];
    const targetTxId = rawTranscriptId || queriedTxId || '';
    const tx =
      txList.find(t => String(t.id).toLowerCase() === targetTxId.toLowerCase()) ||
      txList.find(t => t.is_canonical === 1 || t.is_canonical === true) ||
      txList[0];

    if (!tx) {
      return res.status(404).json({
        message: `遺伝子 ${geneObj.id} の転写産物情報が見つかりませんでした / No transcript found for ${geneObj.id}.`,
      });
    }

    const geneId = String(geneObj.id);
    const transcriptId = String(tx.id);
    const geneSymbol = String(geneObj.display_name || geneId);
    const species = String(geneObj.species || '');
    const assembly = String(geneObj.assembly_name || '');
    const seqRegion = String(geneObj.seq_region_name || '');
    const geneStart = Number(geneObj.start || tx.start || 1);
    const geneEnd = Number(geneObj.end || tx.end || 1);
    const geneStrand: 1 | -1 = Number(geneObj.strand) === -1 ? -1 : 1;
    const txStrand: 1 | -1 = Number(tx.strand ?? geneObj.strand) === -1 ? -1 : 1;

    // Sort exons in 5' -> 3' transcriptional order
    const sortedExons = [...(Array.isArray(tx.Exon) ? tx.Exon : [])]
      .filter(ex => ex && Number.isFinite(Number(ex.start)) && Number.isFinite(Number(ex.end)))
      .map(ex => ({
        id: String(ex.id || ''),
        start: Math.min(Number(ex.start), Number(ex.end)),
        end: Math.max(Number(ex.start), Number(ex.end)),
      }))
      .sort((a, b) => (txStrand === 1 ? a.start - b.start : b.end - a.end));

    const translation =
      tx.Translation &&
      typeof tx.Translation === 'object' &&
      Number.isFinite(Number(tx.Translation.start)) &&
      Number.isFinite(Number(tx.Translation.end))
        ? {
            id: tx.Translation.id ? String(tx.Translation.id) : '',
            start: Math.min(Number(tx.Translation.start), Number(tx.Translation.end)),
            end: Math.max(Number(tx.Translation.start), Number(tx.Translation.end)),
          }
        : null;

    if ((seqMode === 'cds' || seqMode === 'protein') && !translation && !tx.Translation?.id) {
      return res.status(400).json({
        message: `選択された転写産物 (${transcriptId}, ${tx.biotype || 'non-coding'}) にはタンパク質翻訳領域 (CDS) がありません。cDNA または Genomic DNA モードを選択するか、タンパク質コード型のアイソフォームを選択してください。 / Transcript ${transcriptId} (${tx.biotype || 'non-coding'}) has no coding sequence (CDS).`,
      });
    }

    let cleanSeq = '';
    let seqType: 'dna' | 'protein' = 'dna';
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

    let genomicLocation = `${seqRegion}:${geneStart.toLocaleString()}-${geneEnd.toLocaleString()} (${geneStrand === 1 ? '+' : '-'})`;
    let actualUp = 0;
    let actualDown = 0;
    let finalRegionStart = geneStart;
    let finalRegionEnd = geneEnd;

    if (seqMode === 'genomic') {
      // IMPORTANT: Use geneId for genomic DNA + expand_5prime / expand_3prime
      const seqRes = await fetchEnsemblJson<{ id: string; seq: string; desc?: string }>(
        activeServer,
        `/sequence/id/${encodeURIComponent(geneId)}?type=genomic;expand_5prime=${up};expand_3prime=${down}`
      );
      if (!seqRes.ok || !seqRes.data?.seq) {
        return res.status(502).json({
          message: `Ensembl からゲノム配列を取得できませんでした (${seqRes.errorText || `HTTP ${seqRes.status}`})`,
        });
      }

      cleanSeq = String(seqRes.data.seq).toUpperCase().replace(/[^ATGCNURYSWKMBDHV]/g, '');
      const seqLen = cleanSeq.length;

      // Determine exact genomic span returned by Ensembl (5'->3' on geneStrand)
      let regionStart = geneStrand === 1 ? Math.max(1, geneStart - up) : Math.max(1, geneStart - down);
      let regionEnd = geneStrand === 1 ? geneEnd + down : geneEnd + up;

      if (typeof seqRes.data.desc === 'string') {
        const parts = seqRes.data.desc.trim().split(':');
        if (parts.length >= 4) {
          const pStart = Number(parts[parts.length - 3]);
          const pEnd = Number(parts[parts.length - 2]);
          if (
            Number.isInteger(pStart) &&
            Number.isInteger(pEnd) &&
            pStart >= 1 &&
            pEnd >= pStart &&
            pEnd - pStart + 1 === seqLen
          ) {
            regionStart = pStart;
            regionEnd = pEnd;
          }
        }
      }

      if (regionEnd - regionStart + 1 !== seqLen) {
        if (geneStrand === 1) {
          regionEnd = regionStart + seqLen - 1;
        } else {
          regionEnd = Math.max(geneEnd, regionStart + seqLen - 1);
          regionStart = regionEnd - seqLen + 1;
        }
      }

      actualUp = geneStrand === 1 ? Math.max(0, geneStart - regionStart) : Math.max(0, regionEnd - geneEnd);
      actualDown = geneStrand === 1 ? Math.max(0, regionEnd - geneEnd) : Math.max(0, geneStart - regionStart);
      finalRegionStart = regionStart;
      finalRegionEnd = regionEnd;
      genomicLocation = `${seqRegion}:${regionStart.toLocaleString()}-${regionEnd.toLocaleString()} (${geneStrand === 1 ? '+' : '-'})`;

      // Convert genomic [gLo..gHi] (gLo <= gHi) to 1-based local coordinates on 5'->3' sense sequence
      const toLocal = (gA: number, gB: number): [number, number] | null => {
        const lo = Math.min(gA, gB);
        const hi = Math.max(gA, gB);
        const rawStart = geneStrand === 1 ? lo - regionStart + 1 : regionEnd - hi + 1;
        const rawEnd = geneStrand === 1 ? hi - regionStart + 1 : regionEnd - lo + 1;
        if (rawEnd < 1 || rawStart > seqLen) return null;
        const cs = Math.max(1, Math.min(seqLen, rawStart));
        const ce = Math.max(1, Math.min(seqLen, rawEnd));
        return cs <= ce ? [cs, ce] : null;
      };

      if (actualUp > 0 && seqLen > 0) {
        annotations.push({
          id: 'ens_promoter_5p',
          name: `Upstream Promoter (${actualUp} bp)`,
          type: 'promoter',
          start: 1,
          end: Math.min(seqLen, actualUp),
          strand: 1,
          color: '#F59E0B',
          notes: `5' upstream region (${actualUp} bp) of ${geneSymbol}`,
        });
      }

      const utr5Segs: Array<{ exonNum: number; range: [number, number] }> = [];
      const cdsSegs: Array<{ exonNum: number; range: [number, number] }> = [];
      const utr3Segs: Array<{ exonNum: number; range: [number, number] }> = [];

      sortedExons.forEach((ex, idx) => {
        const exonNum = idx + 1;
        const exLocal = toLocal(ex.start, ex.end);
        if (exLocal) {
          annotations.push({
            id: `ens_exon_${exonNum}`,
            name: `Exon ${exonNum}`,
            type: 'misc',
            start: exLocal[0],
            end: exLocal[1],
            strand: 1,
            color: '#14B8A6',
            notes: `${ex.id || `Exon ${exonNum}`} (${ex.end - ex.start + 1} bp) • ${transcriptId}`,
          });
        }

        if (translation) {
          // 5' UTR portion of this exon
          const u5Lo = txStrand === 1 ? ex.start : Math.max(ex.start, translation.end + 1);
          const u5Hi = txStrand === 1 ? Math.min(ex.end, translation.start - 1) : ex.end;
          if (u5Lo <= u5Hi) {
            const r = toLocal(u5Lo, u5Hi);
            if (r) utr5Segs.push({ exonNum, range: r });
          }

          // Coding CDS portion of this exon
          const cLo = Math.max(ex.start, translation.start);
          const cHi = Math.min(ex.end, translation.end);
          if (cLo <= cHi) {
            const r = toLocal(cLo, cHi);
            if (r) cdsSegs.push({ exonNum, range: r });
          }

          // 3' UTR portion of this exon
          const u3Lo = txStrand === 1 ? Math.max(ex.start, translation.end + 1) : ex.start;
          const u3Hi = txStrand === 1 ? ex.end : Math.min(ex.end, translation.start - 1);
          if (u3Lo <= u3Hi) {
            const r = toLocal(u3Lo, u3Hi);
            if (r) utr3Segs.push({ exonNum, range: r });
          }
        }
      });

      utr5Segs.forEach((seg, idx) => {
        annotations.push({
          id: `ens_utr5_${idx + 1}`,
          name: utr5Segs.length === 1 ? "5' UTR" : `5' UTR (Exon ${seg.exonNum})`,
          type: 'utr',
          start: seg.range[0],
          end: seg.range[1],
          strand: 1,
          color: '#6366F1',
          notes: `5' untranslated region (${seg.range[1] - seg.range[0] + 1} bp)`,
        });
      });

      cdsSegs.forEach((seg, idx) => {
        annotations.push({
          id: `ens_cds_${idx + 1}`,
          name: cdsSegs.length === 1 ? `CDS (${geneSymbol})` : `CDS Exon ${idx + 1}`,
          type: 'cds',
          start: seg.range[0],
          end: seg.range[1],
          strand: 1,
          color: '#0EA5E9',
          notes: `${geneSymbol} coding sequence segment ${idx + 1}/${cdsSegs.length} (Exon ${seg.exonNum}, ${seg.range[1] - seg.range[0] + 1} bp)`,
        });
      });

      if (autoTranslateExons && cdsSegs.length > 0) {
        let cumCdsBp = 0;
        cdsSegs.forEach((seg, idx) => {
          const segLen = seg.range[1] - seg.range[0] + 1;
          const phaseOffset = (3 - (cumCdsBp % 3)) % 3;
          const frame = (phaseOffset + 1) as 1 | 2 | 3;
          const aaOffset = Math.ceil(cumCdsBp / 3);
          if (segLen - phaseOffset >= 3) {
            const fullCodons = Math.floor((segLen - phaseOffset) / 3);
            annotations.push({
              id: `ens_trans_exon_${idx + 1}`,
              name:
                cdsSegs.length === 1
                  ? `Translation (${geneSymbol})`
                  : `Translation (Exon ${seg.exonNum})`,
              type: 'translation',
              start: seg.range[0],
              end: seg.range[1],
              strand: 1,
              color: '#10B981',
              translationFrames: [frame],
              translationAaOffset: aaOffset,
              notes: `In-frame translation of Exon ${seg.exonNum} (Frame +${frame}, phase ${phaseOffset}, AA #${aaOffset + 1}–${aaOffset + fullCodons})`,
            });
          }
          cumCdsBp += segLen;
        });
      } else if (autoTranslateExons && sortedExons.length > 0) {
        // Transcript lacks official Ensembl Translation/CDS -> attach 3-frame translation tracks on each Exon
        sortedExons.forEach((ex, idx) => {
          const exonNum = idx + 1;
          const exLocal = toLocal(ex.start, ex.end);
          if (exLocal && exLocal[1] - exLocal[0] + 1 >= 3) {
            annotations.push({
              id: `ens_trans_exon_${exonNum}`,
              name: `Translation (Exon ${exonNum})`,
              type: 'translation',
              start: exLocal[0],
              end: exLocal[1],
              strand: 1,
              color: '#10B981',
              translationFrames: [1, 2, 3],
              notes: `3-frame translation of Exon ${exonNum} (no official CDS coordinates in Ensembl)`,
            });
          }
        });
      }

      utr3Segs.forEach((seg, idx) => {
        annotations.push({
          id: `ens_utr3_${idx + 1}`,
          name: utr3Segs.length === 1 ? "3' UTR" : `3' UTR (Exon ${seg.exonNum})`,
          type: 'utr',
          start: seg.range[0],
          end: seg.range[1],
          strand: 1,
          color: '#6366F1',
          notes: `3' untranslated region (${seg.range[1] - seg.range[0] + 1} bp)`,
        });
      });

      if (actualDown > 0 && seqLen > 0) {
        const downStart = Math.max(1, seqLen - actualDown + 1);
        annotations.push({
          id: 'ens_flank_3p',
          name: `Downstream Flank (${actualDown} bp)`,
          type: 'misc',
          start: downStart,
          end: seqLen,
          strand: 1,
          color: '#64748B',
          notes: `3' downstream region (${actualDown} bp) of ${geneSymbol}`,
        });
      }
    } else if (seqMode === 'cdna') {
      // IMPORTANT: Must use transcriptId for spliced cDNA / mRNA
      const seqRes = await fetchEnsemblJson<{ id: string; seq: string }>(
        activeServer,
        `/sequence/id/${encodeURIComponent(transcriptId)}?type=cdna`
      );
      if (!seqRes.ok || !seqRes.data?.seq) {
        return res.status(502).json({
          message: `Ensembl から cDNA 配列を取得できませんでした (${seqRes.errorText || `HTTP ${seqRes.status}`})`,
        });
      }

      cleanSeq = String(seqRes.data.seq).toUpperCase().replace(/[^ATGCNURYSWKMBDHV]/g, '');
      const seqLen = cleanSeq.length;

      let cursor = 1;
      let cdsMin = Infinity;
      let cdsMax = -1;

      sortedExons.forEach((ex, idx) => {
        const exonNum = idx + 1;
        const exonLen = ex.end - ex.start + 1;
        const cStart = cursor;
        const cEnd = Math.min(seqLen, cursor + exonLen - 1);

        if (cStart <= seqLen && cStart <= cEnd) {
          annotations.push({
            id: `ens_cdna_exon_${exonNum}`,
            name: `Exon ${exonNum}`,
            type: 'misc',
            start: cStart,
            end: cEnd,
            strand: 1,
            color: '#14B8A6',
            notes: `Spliced Exon ${exonNum} (${ex.id || ''}, ${exonLen} bp)`,
          });
        }

        if (translation) {
          const ovLo = Math.max(ex.start, translation.start);
          const ovHi = Math.min(ex.end, translation.end);
          if (ovLo <= ovHi) {
            const segStart = txStrand === 1 ? cStart + (ovLo - ex.start) : cStart + (ex.end - ovHi);
            const segEnd = txStrand === 1 ? cStart + (ovHi - ex.start) : cStart + (ex.end - ovLo);
            cdsMin = Math.min(cdsMin, segStart);
            cdsMax = Math.max(cdsMax, segEnd);
          }
        }

        cursor += exonLen;
      });

      if (translation && Number.isFinite(cdsMin) && cdsMax >= cdsMin && seqLen > 0) {
        const cdsStart = Math.max(1, Math.min(seqLen, cdsMin));
        const cdsEnd = Math.max(1, Math.min(seqLen, cdsMax));

        if (cdsStart > 1) {
          annotations.push({
            id: 'ens_cdna_utr5',
            name: "5' UTR",
            type: 'utr',
            start: 1,
            end: cdsStart - 1,
            strand: 1,
            color: '#6366F1',
            notes: `Spliced 5' UTR (${cdsStart - 1} bp)`,
          });
        }

        annotations.push({
          id: 'ens_cdna_cds',
          name: `CDS (${geneSymbol})`,
          type: 'cds',
          start: cdsStart,
          end: cdsEnd,
          strand: 1,
          color: '#0EA5E9',
          notes: `Coding sequence of ${transcriptId} (${cdsEnd - cdsStart + 1} bp)`,
        });

        if (autoTranslateExons && cdsEnd - cdsStart + 1 >= 3) {
          const totalAa = Math.floor((cdsEnd - cdsStart + 1) / 3);
          annotations.push({
            id: 'ens_cdna_trans',
            name: `Translation (${geneSymbol})`,
            type: 'translation',
            start: cdsStart,
            end: cdsEnd,
            strand: 1,
            color: '#10B981',
            translationFrames: [1],
            translationAaOffset: 0,
            notes: `Spliced coding translation of ${transcriptId} (Frame +1, ${totalAa} codons)`,
          });
        }

        if (cdsEnd < seqLen) {
          annotations.push({
            id: 'ens_cdna_utr3',
            name: "3' UTR",
            type: 'utr',
            start: cdsEnd + 1,
            end: seqLen,
            strand: 1,
            color: '#6366F1',
            notes: `Spliced 3' UTR (${seqLen - cdsEnd} bp)`,
          });
        }
      } else if (autoTranslateExons && seqLen >= 3) {
        // Transcript lacks official Ensembl CDS -> attach 3-frame translation track across the spliced cDNA
        annotations.push({
          id: 'ens_cdna_trans',
          name: `Translation (${geneSymbol})`,
          type: 'translation',
          start: 1,
          end: seqLen,
          strand: 1,
          color: '#10B981',
          translationFrames: [1, 2, 3],
          notes: `3-frame translation of ${transcriptId} (no official CDS coordinates in Ensembl)`,
        });
      }
    } else if (seqMode === 'cds') {
      // IMPORTANT: Must use transcriptId for spliced CDS
      const seqRes = await fetchEnsemblJson<{ id: string; seq: string }>(
        activeServer,
        `/sequence/id/${encodeURIComponent(transcriptId)}?type=cds`
      );
      if (!seqRes.ok || !seqRes.data?.seq) {
        return res.status(502).json({
          message: `Ensembl から CDS 配列を取得できませんでした (${seqRes.errorText || `HTTP ${seqRes.status}`})`,
        });
      }

      cleanSeq = String(seqRes.data.seq).toUpperCase().replace(/[^ATGCNURYSWKMBDHV]/g, '');
      const seqLen = cleanSeq.length;

      if (seqLen > 0) {
        annotations.push({
          id: 'ens_cds_full',
          name: `CDS (${geneSymbol})`,
          type: 'cds',
          start: 1,
          end: seqLen,
          strand: 1,
          color: '#0EA5E9',
          notes: `Full spliced coding sequence (${transcriptId}, ${seqLen} bp)`,
        });

        if (autoTranslateExons && seqLen >= 3) {
          annotations.push({
            id: 'ens_cds_trans',
            name: `Translation (${geneSymbol})`,
            type: 'translation',
            start: 1,
            end: seqLen,
            strand: 1,
            color: '#10B981',
            translationFrames: [1],
            translationAaOffset: 0,
            notes: `Full coding translation of ${transcriptId} (Frame +1, ${Math.floor(seqLen / 3)} codons)`,
          });
        }
      }

      if (translation && seqLen > 0) {
        let cdsCursor = 1;
        let codingExonIdx = 0;
        sortedExons.forEach((ex, idx) => {
          const ovLo = Math.max(ex.start, translation.start);
          const ovHi = Math.min(ex.end, translation.end);
          if (ovLo <= ovHi) {
            codingExonIdx++;
            const segLen = ovHi - ovLo + 1;
            const sStart = cdsCursor;
            const sEnd = Math.min(seqLen, cdsCursor + segLen - 1);
            if (sStart <= seqLen && sStart <= sEnd) {
              annotations.push({
                id: `ens_cds_exon_${codingExonIdx}`,
                name: `CDS Exon ${codingExonIdx} (Exon ${idx + 1})`,
                type: 'misc',
                start: sStart,
                end: sEnd,
                strand: 1,
                color: '#14B8A6',
                notes: `Coding segment from Exon ${idx + 1} (${segLen} bp)`,
              });
            }
            cdsCursor += segLen;
          }
        });
      }
    } else {
      // seqMode === 'protein'
      seqType = 'protein';
      let seqRes = await fetchEnsemblJson<{ id: string; seq: string }>(
        activeServer,
        `/sequence/id/${encodeURIComponent(transcriptId)}?type=protein`
      );
      if ((!seqRes.ok || !seqRes.data?.seq) && tx.Translation?.id) {
        seqRes = await fetchEnsemblJson<{ id: string; seq: string }>(
          activeServer,
          `/sequence/id/${encodeURIComponent(String(tx.Translation.id))}?type=protein`
        );
      }
      if (!seqRes.ok || !seqRes.data?.seq) {
        return res.status(502).json({
          message: `Ensembl からアミノ酸配列を取得できませんでした (${seqRes.errorText || `HTTP ${seqRes.status}`})`,
        });
      }

      cleanSeq = String(seqRes.data.seq).toUpperCase().replace(/[^ACDEFGHIKLMNPQRSTVWY*X]/g, '');
      if (cleanSeq.length > 0) {
        const protId = tx.Translation?.id ? String(tx.Translation.id) : transcriptId;
        annotations.push({
          id: 'ens_protein_full',
          name: `${geneSymbol} (${protId})`,
          type: 'domain',
          start: 1,
          end: cleanSeq.length,
          strand: 1,
          color: '#14B8A6',
          notes: `Translated polypeptide from ${transcriptId} (${cleanSeq.length} aa)`,
        });
      }
    }

    annotations.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));

    const labelBase =
      geneSymbol && geneSymbol.toUpperCase() !== geneId.toUpperCase()
        ? `${geneSymbol} (${seqMode === 'genomic' ? geneId : transcriptId})`
        : seqMode === 'genomic'
        ? geneId
        : transcriptId;

    const seqName =
      seqMode === 'genomic'
        ? `${labelBase} — Genomic${actualUp > 0 || actualDown > 0 ? ` (-${actualUp}/+${actualDown} bp)` : ''}`
        : seqMode === 'cdna'
        ? `${labelBase} — cDNA`
        : seqMode === 'cds'
        ? `${labelBase} — CDS`
        : `${geneSymbol && geneSymbol.toUpperCase() !== geneId.toUpperCase() ? `${geneSymbol} ` : ''}(${tx.Translation?.id || transcriptId}) — Protein`;

    const cleanDesc = cleanEnsemblDescription(geneObj.description);
    const refSpecies = normalizeReferenceSpecies(species) || species;
    const portalServer = inferPortalServerKey(refSpecies, geneId);
    const ensemblUrl = buildEnsemblPortalUrl(portalServer, refSpecies, geneId);
    const serverBadge = portalServer === 'ensemblgenomes' ? 'Ensembl Plants/Genomes' : 'Ensembl';
    const description = [
      cleanDesc,
      `${refSpecies}${assembly ? ` (${assembly})` : ''}`,
      genomicLocation,
      `${transcriptId} [${seqMode.toUpperCase()}]`,
    ]
      .filter(Boolean)
      .join(' | ');

    const metadata = {
      source: 'ensembl',
      server: portalServer,
      seq_mode: seqMode,
      ensembl_gene_id: geneId,
      ensembl_transcript_id: transcriptId,
      ensembl_protein_id: tx.Translation?.id ? String(tx.Translation.id) : undefined,
      gene_symbol: geneSymbol,
      biotype: String(geneObj.biotype || tx.biotype || ''),
      species: refSpecies,
      assembly,
      seq_region_name: seqRegion,
      gene_start: geneStart,
      gene_end: geneEnd,
      region_start: finalRegionStart,
      region_end: finalRegionEnd,
      genomic_location: genomicLocation,
      strand: geneStrand,
      upstream_bp: actualUp,
      downstream_bp: actualDown,
      ensembl_url: ensemblUrl,
    };

    return res.json({
      server: portalServer,
      serverUrl: ENSEMBL_SERVERS[portalServer],
      seqMode,
      payload: {
        name: seqName,
        description,
        seq_type: seqType,
        topology: 'linear' as const,
        sequence: cleanSeq,
        tags: [serverBadge, refSpecies ? refSpecies.replace(/_/g, ' ') : '', seqMode.toUpperCase()].filter(Boolean),
        annotations,
        primers: [],
        metadata,
      },
      metadata,
    });
  } catch (err: any) {
    console.error('[Sequences] ensembl/sequence error:', err);
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      message: isTimeout
        ? 'Ensembl 配列取得がタイムアウトしました。再試行してください。 / Ensembl sequence request timed out.'
        : `Ensembl 配列取得中にエラーが発生しました: ${err?.message || 'Connection error'}`,
    });
  }
});

// Helper: RFC-3986 / GFF3-spec attribute value escaping (Col 9)
function escapeGff3Attr(raw: string): string {
  return String(raw || '')
    .replace(/%/g, '%25')
    .replace(/;/g, '%3B')
    .replace(/=/g, '%3D')
    .replace(/&/g, '%26')
    .replace(/,/g, '%2C')
    .replace(/\t/g, '%09')
    .replace(/\r/g, '')
    .replace(/\n/g, '%0A');
}

function sanitizeGff3SeqId(raw: string): string {
  return String(raw || 'chr1')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9.:^*$@!+_?-|]/g, '_') || 'chr1';
}

// POST /api/sequences/ensembl/gff3
// Generates a standard GFF3 v3 annotation file directly from Ensembl gene/transcript structure
router.post('/ensembl/gff3', async (req, res) => {
  try {
    const requestedServer = req.body?.server as EnsemblServerKey | undefined;
    const rawGeneId = String(req.body?.geneId || '').trim();
    const rawTranscriptId = String(req.body?.transcriptId || '').trim();
    const includeAllTranscripts = Boolean(req.body?.includeAllTranscripts);
    const customSeqId = String(req.body?.customSeqId || '').trim();
    const includeUtr = req.body?.includeUtr !== false;

    if (!rawGeneId && !rawTranscriptId) {
      return res.status(400).json({
        message: 'geneId または transcriptId を指定してください / geneId or transcriptId is required.',
      });
    }

    const serverOrder: EnsemblServerKey[] = [
      requestedServer === 'ensembl' || requestedServer === 'ensemblgenomes'
        ? requestedServer
        : inferPortalServerKey('', rawGeneId || rawTranscriptId),
    ];

    let activeServer: EnsemblServerKey | null = null;
    let geneObj: any = null;
    let queriedTxId: string | null = null;

    for (const srv of serverOrder) {
      const lookupRes = await lookupEnsemblIdExpanded(srv, rawGeneId || rawTranscriptId);
      if (lookupRes.ok && lookupRes.data) {
        const resolved = await resolveObjectToExpandedGene(srv, lookupRes.data);
        if (resolved && resolved.gene) {
          activeServer = srv;
          geneObj = resolved.gene;
          queriedTxId = resolved.queriedTranscriptId;
          break;
        }
      }
    }

    if (!activeServer || !geneObj) {
      return res.status(404).json({
        message: `Ensembl 上で遺伝子 (${rawGeneId || rawTranscriptId}) を取得できませんでした / Could not fetch gene structure from Ensembl.`,
      });
    }

    const allTxList: any[] = Array.isArray(geneObj.Transcript) ? geneObj.Transcript : [];
    const targetTxId = rawTranscriptId || queriedTxId || '';
    const selectedTranscripts = includeAllTranscripts
      ? allTxList
      : (() => {
          const picked =
            allTxList.find(t => String(t.id).toLowerCase() === targetTxId.toLowerCase()) ||
            allTxList.find(t => t.is_canonical === 1 || t.is_canonical === true) ||
            allTxList[0];
          return picked ? [picked] : [];
        })();

    const geneId = String(geneObj.id);
    const geneSymbol = String(geneObj.display_name || geneId);
    const geneBiotype = String(geneObj.biotype || 'gene');
    const cleanDesc = cleanEnsemblDescription(geneObj.description);
    const species = normalizeReferenceSpecies(String(geneObj.species || '')) || String(geneObj.species || '');
    const assembly = String(geneObj.assembly_name || '');
    const rawSeqRegion = String(geneObj.seq_region_name || 'chr1');
    const seqId = sanitizeGff3SeqId(customSeqId || rawSeqRegion);
    const portalServer = inferPortalServerKey(species, geneId);
    const sourceCol = portalServer === 'ensemblgenomes' ? 'Ensembl_Plants' : 'Ensembl';

    const geneStrandNum: 1 | -1 = Number(geneObj.strand) === -1 ? -1 : 1;
    const geneStrandChar = geneStrandNum === -1 ? '-' : '+';

    let minStart = Number(geneObj.start || 1);
    let maxEnd = Number(geneObj.end || minStart);
    for (const tx of selectedTranscripts) {
      if (Number.isFinite(Number(tx.start))) minStart = Math.min(minStart, Number(tx.start));
      if (Number.isFinite(Number(tx.end))) maxEnd = Math.max(maxEnd, Number(tx.end));
    }
    if (minStart > maxEnd) [minStart, maxEnd] = [maxEnd, minStart];

    const lines: string[] = [
      '##gff-version 3',
      `##sequence-region ${seqId} ${minStart} ${maxEnd}`,
      `# Generated by LabFlow from ${sourceCol} (${species}${assembly ? `, ${assembly}` : ''})`,
      `# Original Ensembl locus: ${rawSeqRegion}:${minStart}-${maxEnd} (${geneStrandChar})`,
    ];

    const geneAttrs = [
      `ID=gene:${escapeGff3Attr(geneId)}`,
      `Name=${escapeGff3Attr(geneSymbol)}`,
      `gene_id=${escapeGff3Attr(geneId)}`,
      geneBiotype ? `biotype=${escapeGff3Attr(geneBiotype)}` : '',
      cleanDesc ? `description=${escapeGff3Attr(cleanDesc)}` : '',
    ]
      .filter(Boolean)
      .join(';');

    lines.push(
      [seqId, sourceCol, 'gene', String(minStart), String(maxEnd), '.', geneStrandChar, '.', geneAttrs].join('\t')
    );

    let exonCount = 0;
    let cdsCount = 0;
    let utrCount = 0;

    for (const tx of selectedTranscripts) {
      const txId = String(tx.id || '');
      const txName = String(tx.display_name || txId);
      const txBiotype = String(tx.biotype || geneBiotype || 'transcript');
      const txStrandNum: 1 | -1 = Number(tx.strand ?? geneObj.strand) === -1 ? -1 : 1;
      const txStrandChar = txStrandNum === -1 ? '-' : '+';
      const txStart = Math.min(Number(tx.start || minStart), Number(tx.end || maxEnd));
      const txEnd = Math.max(Number(tx.start || minStart), Number(tx.end || maxEnd));

      const translation =
        tx.Translation &&
        typeof tx.Translation === 'object' &&
        Number.isFinite(Number(tx.Translation.start)) &&
        Number.isFinite(Number(tx.Translation.end))
          ? {
              id: tx.Translation.id ? String(tx.Translation.id) : `${txId}.p1`,
              start: Math.min(Number(tx.Translation.start), Number(tx.Translation.end)),
              end: Math.max(Number(tx.Translation.start), Number(tx.Translation.end)),
            }
          : null;

      const txFeatureType = translation || txBiotype === 'protein_coding' ? 'mRNA' : 'transcript';
      const txAttrs = [
        `ID=transcript:${escapeGff3Attr(txId)}`,
        `Parent=gene:${escapeGff3Attr(geneId)}`,
        `Name=${escapeGff3Attr(txName)}`,
        `transcript_id=${escapeGff3Attr(txId)}`,
        txBiotype ? `biotype=${escapeGff3Attr(txBiotype)}` : '',
      ]
        .filter(Boolean)
        .join(';');

      lines.push(
        [seqId, sourceCol, txFeatureType, String(txStart), String(txEnd), '.', txStrandChar, '.', txAttrs].join('\t')
      );

      // Sort exons in 5' -> 3' transcriptional order first so ranks and CDS phases are 100% exact
      const txExons = [...(Array.isArray(tx.Exon) ? tx.Exon : [])]
        .filter(ex => ex && Number.isFinite(Number(ex.start)) && Number.isFinite(Number(ex.end)))
        .map(ex => ({
          id: String(ex.id || ''),
          start: Math.min(Number(ex.start), Number(ex.end)),
          end: Math.max(Number(ex.start), Number(ex.end)),
        }))
        .sort((a, b) => (txStrandNum === 1 ? a.start - b.start : b.end - a.end));

      interface ChildRow {
        start: number;
        end: number;
        order: number; // tie-breaker: exon < UTR < CDS
        line: string;
      }
      const childRows: ChildRow[] = [];

      let cumCdsBp = 0;
      let utr5Idx = 0;
      let utr3Idx = 0;

      txExons.forEach((ex, idx) => {
        const rank = idx + 1;
        exonCount++;
        const exonId = ex.id || `${txId}.exon${rank}`;
        const exonAttrs = [
          `ID=exon:${escapeGff3Attr(exonId)}`,
          `Parent=transcript:${escapeGff3Attr(txId)}`,
          `Name=${escapeGff3Attr(exonId)}`,
          `rank=${rank}`,
        ].join(';');
        childRows.push({
          start: ex.start,
          end: ex.end,
          order: 1,
          line: [seqId, sourceCol, 'exon', String(ex.start), String(ex.end), '.', txStrandChar, '.', exonAttrs].join('\t'),
        });

        if (translation) {
          if (includeUtr) {
            const u5Lo = txStrandNum === 1 ? ex.start : Math.max(ex.start, translation.end + 1);
            const u5Hi = txStrandNum === 1 ? Math.min(ex.end, translation.start - 1) : ex.end;
            if (u5Lo <= u5Hi) {
              utr5Idx++;
              utrCount++;
              const u5Attrs = [
                `ID=utr5:${escapeGff3Attr(txId)}:${utr5Idx}`,
                `Parent=transcript:${escapeGff3Attr(txId)}`,
              ].join(';');
              childRows.push({
                start: u5Lo,
                end: u5Hi,
                order: 2,
                line: [seqId, sourceCol, 'five_prime_UTR', String(u5Lo), String(u5Hi), '.', txStrandChar, '.', u5Attrs].join('\t'),
              });
            }
          }

          const cLo = Math.max(ex.start, translation.start);
          const cHi = Math.min(ex.end, translation.end);
          if (cLo <= cHi) {
            const phase = (3 - (cumCdsBp % 3)) % 3;
            cdsCount++;
            const cdsAttrs = [
              `ID=CDS:${escapeGff3Attr(translation.id)}`,
              `Parent=transcript:${escapeGff3Attr(txId)}`,
              `protein_id=${escapeGff3Attr(translation.id)}`,
            ].join(';');
            childRows.push({
              start: cLo,
              end: cHi,
              order: 3,
              line: [seqId, sourceCol, 'CDS', String(cLo), String(cHi), '.', txStrandChar, String(phase), cdsAttrs].join('\t'),
            });
            cumCdsBp += cHi - cLo + 1;
          }

          if (includeUtr) {
            const u3Lo = txStrandNum === 1 ? Math.max(ex.start, translation.end + 1) : ex.start;
            const u3Hi = txStrandNum === 1 ? ex.end : Math.min(ex.end, translation.start - 1);
            if (u3Lo <= u3Hi) {
              utr3Idx++;
              utrCount++;
              const u3Attrs = [
                `ID=utr3:${escapeGff3Attr(txId)}:${utr3Idx}`,
                `Parent=transcript:${escapeGff3Attr(txId)}`,
              ].join(';');
              childRows.push({
                start: u3Lo,
                end: u3Hi,
                order: 4,
                line: [seqId, sourceCol, 'three_prime_UTR', String(u3Lo), String(u3Hi), '.', txStrandChar, '.', u3Attrs].join('\t'),
              });
            }
          }
        }
      });

      // Emit child features sorted by genomic start ascending (standard GFF3 / IGV / Tabix order)
      childRows.sort((a, b) => a.start - b.start || a.order - b.order || a.end - b.end);
      for (const row of childRows) {
        lines.push(row.line);
      }
    }

    const safeFileBase = (geneSymbol && geneSymbol !== geneId ? `${geneSymbol}_${geneId}` : geneId)
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 80);

    return res.json({
      filename: `${safeFileBase}.gff3`,
      gff3: lines.join('\n') + '\n',
      seqId,
      originalSeqRegion: rawSeqRegion,
      start: minStart,
      end: maxEnd,
      strand: geneStrandChar,
      summary: {
        genes: 1,
        transcripts: selectedTranscripts.length,
        exons: exonCount,
        cds: cdsCount,
        utrs: utrCount,
      },
    });
  } catch (err: any) {
    console.error('[Sequences] ensembl/gff3 error:', err);
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      message: isTimeout
        ? 'Ensembl GFF3 生成がタイムアウトしました。再試行してください。 / Ensembl GFF3 request timed out.'
        : `Ensembl GFF3 生成中にエラーが発生しました: ${err?.message || 'Connection error'}`,
    });
  }
});

export interface MappingQueryExon {
  rank: number;
  exonId: string;
  sequence: string; // 5'->3' transcriptional sense DNA
  cdsLocalStart?: number; // 1-based inclusive within this exon
  cdsLocalEnd?: number;   // 1-based inclusive within this exon
}

export interface MappingQueryGene {
  geneId: string;
  geneSymbol: string;
  transcriptId: string;
  proteinId?: string;
  biotype: string;
  description: string;
  source: string;
  exons: MappingQueryExon[];
}

/**
 * Fetches an Ensembl gene's canonical (or specified) transcript with exact 5'->3' exon sequences
 * and per-exon CDS offsets so it can be mapped onto any local genome FASTA to generate GFF3.
 */
export async function fetchEnsemblGeneModelForMapping(
  rawInput: string,
  speciesHint?: string
): Promise<MappingQueryGene> {
  const extracted = extractEnsemblQueryFromInput(String(rawInput || '').trim());
  const rawQuery = extracted.query;
  const rawSpecies = String(speciesHint || '').trim().toLowerCase();
  const normalizedSpecies = rawSpecies === 'auto' || !rawSpecies ? extracted.urlSpecies || '' : rawSpecies;

  if (!rawQuery) {
    throw new Error('Ensembl 遺伝子 ID または遺伝子名を入力してください');
  }

  const serverOrder = detectEnsemblServerOrder(rawQuery, normalizedSpecies);
  let matchedServer: EnsemblServerKey | null = null;
  let resolvedGene: any = null;
  let queriedTxId: string | null = null;

  for (const srv of serverOrder) {
    const found = await resolveGeneOnServer(srv, rawQuery, normalizedSpecies);
    if (found && found.gene) {
      matchedServer = srv;
      resolvedGene = found.gene;
      queriedTxId = found.queriedTranscriptId;
      break;
    }
  }

  if (!resolvedGene) {
    const searchHits = await searchEnsemblGenes(rawQuery, normalizedSpecies);
    if (searchHits.length > 0) {
      const topHit = searchHits[0]!;
      const found = await resolveGeneOnServer('ensembl', topHit.id, topHit.species || normalizedSpecies);
      if (found && found.gene) {
        matchedServer = inferPortalServerKey(topHit.species, topHit.id);
        resolvedGene = found.gene;
        queriedTxId = found.queriedTranscriptId;
      }
    }
  }

  if (!matchedServer || !resolvedGene) {
    throw new Error(`Ensembl 上で「${rawQuery}」が見つかりませんでした`);
  }

  const txList: any[] = Array.isArray(resolvedGene.Transcript) ? resolvedGene.Transcript : [];
  const tx =
    (queriedTxId ? txList.find(t => String(t.id).toLowerCase() === queriedTxId!.toLowerCase()) : null) ||
    txList.find(t => Array.isArray(t.MANE) && t.MANE.some((m: any) => m?.type === 'MANE_Select')) ||
    txList.find(t => t.is_canonical === 1 || t.is_canonical === true) ||
    txList[0];

  if (!tx) {
    throw new Error(`遺伝子 ${resolvedGene.id} の転写産物情報が見つかりませんでした`);
  }

  const geneId = String(resolvedGene.id);
  const geneSymbol = String(resolvedGene.display_name || geneId);
  const txId = String(tx.id);
  const txStrand: 1 | -1 = Number(tx.strand ?? resolvedGene.strand) === -1 ? -1 : 1;
  const sortedExons = [...(Array.isArray(tx.Exon) ? tx.Exon : [])]
    .filter(ex => ex && Number.isFinite(Number(ex.start)) && Number.isFinite(Number(ex.end)))
    .map(ex => ({
      id: String(ex.id || ''),
      start: Math.min(Number(ex.start), Number(ex.end)),
      end: Math.max(Number(ex.start), Number(ex.end)),
    }))
    .sort((a, b) => (txStrand === 1 ? a.start - b.start : b.end - a.end));

  if (sortedExons.length === 0) {
    throw new Error(`転写産物 ${txId} に Exon 座標がありません`);
  }

  const translation =
    tx.Translation &&
    typeof tx.Translation === 'object' &&
    Number.isFinite(Number(tx.Translation.start)) &&
    Number.isFinite(Number(tx.Translation.end))
      ? {
          id: tx.Translation.id ? String(tx.Translation.id) : `${txId}.p1`,
          start: Math.min(Number(tx.Translation.start), Number(tx.Translation.end)),
          end: Math.max(Number(tx.Translation.start), Number(tx.Translation.end)),
        }
      : null;

  const seqRes = await fetchEnsemblJson<{ id: string; seq: string }>(
    matchedServer,
    `/sequence/id/${encodeURIComponent(txId)}?type=cdna`
  );
  if (!seqRes.ok || !seqRes.data?.seq) {
    throw new Error(`Ensembl から ${txId} の cDNA 配列を取得できませんでした`);
  }

  const cdna = String(seqRes.data.seq).toUpperCase().replace(/[^ATGCN]/g, '');
  const exons: MappingQueryExon[] = [];
  let cursor = 0;

  sortedExons.forEach((ex, idx) => {
    const exLen = ex.end - ex.start + 1;
    const seqSlice = cdna.slice(cursor, cursor + exLen);
    cursor += exLen;
    if (!seqSlice) return;

    let cdsLocalStart: number | undefined;
    let cdsLocalEnd: number | undefined;
    if (translation) {
      const ovLo = Math.max(ex.start, translation.start);
      const ovHi = Math.min(ex.end, translation.end);
      if (ovLo <= ovHi) {
        const s = txStrand === 1 ? ovLo - ex.start + 1 : ex.end - ovHi + 1;
        const e = txStrand === 1 ? ovHi - ex.start + 1 : ex.end - ovLo + 1;
        if (s >= 1 && e <= seqSlice.length && s <= e) {
          cdsLocalStart = s;
          cdsLocalEnd = e;
        }
      }
    }

    exons.push({
      rank: idx + 1,
      exonId: ex.id || `${txId}.exon${idx + 1}`,
      sequence: seqSlice,
      cdsLocalStart,
      cdsLocalEnd,
    });
  });

  const species = normalizeReferenceSpecies(String(resolvedGene.species || '')) || String(resolvedGene.species || '');
  const portalServer = inferPortalServerKey(species, geneId);

  return {
    geneId,
    geneSymbol,
    transcriptId: txId,
    proteinId: translation?.id,
    biotype: String(resolvedGene.biotype || tx.biotype || (translation ? 'protein_coding' : 'transcript')),
    description: cleanEnsemblDescription(resolvedGene.description),
    source: portalServer === 'ensemblgenomes' ? 'Ensembl_Plants' : 'Ensembl',
    exons,
  };
}

// ─── NCBI BLAST Proxy (blastn / blastp / blastx) ──────────────────────────────
const blastJobMeta = new Map<
  string,
  {
    program: 'blastn' | 'blastp' | 'blastx';
    database: string;
    queryLength: number;
    hitlistSize: number;
    createdAt: number;
  }
>();

const ALLOWED_BLAST_DBS: Record<'blastn' | 'blastp' | 'blastx', Set<string>> = {
  blastn: new Set(['core_nt', 'nt', 'refseq_rna', 'refseq_select_rna']),
  blastp: new Set(['nr_cluster_seq', 'swissprot', 'refseq_protein', 'nr', 'pdb']),
  blastx: new Set(['nr_cluster_seq', 'swissprot', 'refseq_protein', 'nr', 'pdb']),
};

// POST /api/sequences/blast/submit - submit a sequence (or translated AA) to NCBI QBlast API
router.post('/blast/submit', async (req, res) => {
  try {
    const rawProgram = String(req.body?.program || 'blastn').trim().toLowerCase();
    if (!['blastn', 'blastp', 'blastx'].includes(rawProgram)) {
      return res.status(400).json({ message: '無効な BLAST プログラムです (blastn | blastp | blastx)' });
    }
    const program = rawProgram as 'blastn' | 'blastp' | 'blastx';

    const rawSeq = String(req.body?.sequence || '');
    const cleanSeq =
      program === 'blastp'
        ? rawSeq.toUpperCase().replace(/[^ACDEFGHIKLMNPQRSTVWYX]/g, '')
        : rawSeq.toUpperCase().replace(/[^ATGCNURYSWKMBDHV]/g, '').replace(/U/g, 'T');

    const minLen = program === 'blastp' ? 6 : program === 'blastx' ? 18 : 11;
    if (cleanSeq.length < minLen) {
      return res.status(400).json({
        message:
          program === 'blastp'
            ? `BLASTp には最低 ${minLen} アミノ酸以上が必要です（現在 ${cleanSeq.length} aa）`
            : `${program.toUpperCase()} には最低 ${minLen} bp 以上が必要です（現在 ${cleanSeq.length} bp）`,
      });
    }
    if (cleanSeq.length > 50000) {
      return res.status(400).json({
        message: `クエリ配列が長すぎます (${cleanSeq.length.toLocaleString()} 文字)。50,000 文字以内を選択して実行してください。`,
      });
    }

    const defaultDb = program === 'blastn' ? 'core_nt' : 'nr_cluster_seq';
    const reqDb = String(req.body?.database || defaultDb).trim();
    const database = ALLOWED_BLAST_DBS[program].has(reqDb) ? reqDb : defaultDb;
    const hitlistSize = Math.max(5, Math.min(50, Math.round(Number(req.body?.hitlistSize) || 20)));
    const expectNum = Number(req.body?.expect);
    const expect = Number.isFinite(expectNum) && expectNum > 0 && expectNum <= 1000 ? expectNum : 10;
    const organism = String(req.body?.organism || '').trim();

    const params = new URLSearchParams();
    params.set('CMD', 'Put');
    params.set('PROGRAM', program);
    params.set('DATABASE', database);
    params.set('QUERY', cleanSeq);
    params.set('HITLIST_SIZE', String(hitlistSize));
    params.set('EXPECT', String(expect));

    // Use fast MEGABLAST for normal-length blastn queries; short-oligo optimization for <= 35 bp primers
    if (program === 'blastn') {
      if (cleanSeq.length <= 35) {
        params.set('WORD_SIZE', '7');
        params.set('FILTER', 'L');
        params.set('EXPECT', String(Math.max(expect, 1000)));
      } else {
        params.set('MEGABLAST', 'on');
      }
    }
    if (organism) {
      const entrezQ = /\[[a-zA-Z]+\]/.test(organism) ? organism : `${organism}[Organism]`;
      params.set('ENTREZ_QUERY', entrezQ);
    }

    const putRes = await fetch('https://blast.ncbi.nlm.nih.gov/Blast.cgi', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'LabFlow/3.0 (Local Research Suite)',
      },
      body: params.toString(),
      signal: AbortSignal.timeout(30000),
    });

    const text = await putRes.text();
    if (!putRes.ok) {
      return res.status(502).json({
        message: `NCBI BLAST サーバーへの送信に失敗しました (HTTP ${putRes.status})`,
      });
    }

    const ridMatch = text.match(/^\s*RID\s*=\s*([A-Z0-9-]+)/m);
    const rtoeMatch = text.match(/^\s*RTOE\s*=\s*(\d+)/m);
    if (!ridMatch?.[1]) {
      const errMsgMatch = text.match(/<p class="error">([^<]+)<\/p>/i) || text.match(/Message ID#\d+[^\n<]*/i);
      return res.status(502).json({
        message: `NCBI BLAST RID を取得できませんでした${errMsgMatch ? `: ${errMsgMatch[1] || errMsgMatch[0]}` : ''}`,
      });
    }

    const rid = ridMatch[1].trim();
    const rtoe = Math.max(5, Math.min(180, Number(rtoeMatch?.[1] || 15)));

    // Keep map bounded
    if (blastJobMeta.size > 100) {
      const oldestKey = blastJobMeta.keys().next().value;
      if (oldestKey) blastJobMeta.delete(oldestKey);
    }
    blastJobMeta.set(rid, {
      program,
      database,
      queryLength: cleanSeq.length,
      hitlistSize,
      createdAt: Date.now(),
    });

    return res.json({
      rid,
      rtoe,
      program,
      database,
      queryLength: cleanSeq.length,
      ncbiUrl: `https://blast.ncbi.nlm.nih.gov/Blast.cgi?CMD=Get&RID=${encodeURIComponent(rid)}`,
    });
  } catch (err: any) {
    console.error('[Sequences] blast/submit error:', err);
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      message: isTimeout
        ? 'NCBI BLAST への送信がタイムアウトしました。時間をおいて再試行してください。'
        : `NCBI BLAST 送信中にエラーが発生しました: ${err?.message || 'Connection error'}`,
    });
  }
});

// GET /api/sequences/blast/status/:rid - poll NCBI QBlast status and return parsed hits when READY
router.get('/blast/status/:rid', async (req, res) => {
  try {
    const rid = String(req.params.rid || '').trim();
    if (!/^[A-Z0-9-]{6,36}$/i.test(rid)) {
      return res.status(400).json({ message: '無効な BLAST RID です' });
    }

    const meta = blastJobMeta.get(rid);
    const infoUrl = `https://blast.ncbi.nlm.nih.gov/Blast.cgi?CMD=Get&FORMAT_OBJECT=SearchInfo&RID=${encodeURIComponent(rid)}`;
    const infoRes = await fetch(infoUrl, {
      headers: { 'User-Agent': 'LabFlow/3.0 (Local Research Suite)' },
      signal: AbortSignal.timeout(20000),
    });
    const infoText = await infoRes.text();
    const statusMatch = infoText.match(/Status=(WAITING|READY|FAILED|UNKNOWN)/i);
    const status = (statusMatch?.[1] || 'WAITING').toUpperCase();

    if (status === 'WAITING') {
      return res.json({
        status: 'WAITING',
        rid,
        program: meta?.program || 'blastn',
        database: meta?.database || '',
      });
    }

    if (status === 'FAILED' || status === 'UNKNOWN') {
      return res.json({
        status,
        rid,
        message:
          status === 'FAILED'
            ? 'NCBI BLAST の検索処理が失敗しました / NCBI BLAST search failed.'
            : 'RID の有効期限が切れているか不明です / BLAST RID expired or unknown.',
      });
    }

    // Status === READY
    const hitsFlagMatch = infoText.match(/ThereAreHits=(yes|no)/i);
    if (hitsFlagMatch?.[1]?.toLowerCase() === 'no') {
      return res.json({
        status: 'READY',
        rid,
        program: meta?.program || 'blastn',
        database: meta?.database || '',
        queryLength: meta?.queryLength || 0,
        hits: [],
        ncbiUrl: `https://blast.ncbi.nlm.nih.gov/Blast.cgi?CMD=Get&RID=${encodeURIComponent(rid)}`,
      });
    }

    // Fetch compact single-file JSON2_S results capped to requested hit count (fast!)
    const maxHits = meta?.hitlistSize || 25;
    const resultUrl = `https://blast.ncbi.nlm.nih.gov/Blast.cgi?CMD=Get&FORMAT_TYPE=JSON2_S&DESCRIPTIONS=${maxHits}&ALIGNMENTS=${maxHits}&RID=${encodeURIComponent(rid)}`;
    const resultRes = await fetch(resultUrl, {
      headers: { 'User-Agent': 'LabFlow/3.0 (Local Research Suite)' },
      signal: AbortSignal.timeout(45000),
    });
    const rawResult = await resultRes.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(rawResult);
    } catch {
      return res.status(502).json({
        status: 'FAILED',
        rid,
        message: 'NCBI BLAST 結果の JSON 解析に失敗しました（NCBI Web リンクから直接ご確認ください）',
        ncbiUrl: `https://blast.ncbi.nlm.nih.gov/Blast.cgi?CMD=Get&RID=${encodeURIComponent(rid)}`,
      });
    }

    const report = Array.isArray(parsed?.BlastOutput2)
      ? parsed.BlastOutput2[0]?.report
      : parsed?.BlastOutput2?.report;
    const program = String(report?.program || meta?.program || 'blastn').toLowerCase() as
      | 'blastn'
      | 'blastp'
      | 'blastx';
    const database = String(report?.search_target?.db || meta?.database || '');
    const search = report?.results?.search || {};
    const queryLength = Number(search.query_len || meta?.queryLength || 0);
    const rawHits: any[] = Array.isArray(search.hits) ? search.hits : [];

    const isProtTarget = program === 'blastp' || program === 'blastx';
    const hits = rawHits.map((h, idx) => {
      const desc = Array.isArray(h.description) ? h.description[0] || {} : {};
      const hsps: any[] = Array.isArray(h.hsps) ? h.hsps : [];
      const top = hsps[0] || {};
      const accession = String(desc.accession || desc.id || `hit_${idx + 1}`);
      const title = String(desc.title || accession);
      const organism = String(desc.sciname || '');
      const taxid = Number(desc.taxid || 0) || undefined;
      const alignLen = Number(top.align_len || 0);
      const identities = Number(top.identity || 0);
      const identityPercent = alignLen > 0 ? Number(((identities / alignLen) * 100).toFixed(1)) : 0;

      // Compute union query coverage across all HSPs of this hit
      const intervals = hsps
        .map(sp => {
          const a = Number(sp.query_from || 0);
          const b = Number(sp.query_to || 0);
          return a > 0 && b > 0 ? [Math.min(a, b), Math.max(a, b)] : null;
        })
        .filter((x): x is [number, number] => x !== null)
        .sort((a, b) => a[0] - b[0]);

      let covered = 0;
      let curS = -1;
      let curE = -1;
      for (const [s, e] of intervals) {
        if (curS === -1) {
          curS = s;
          curE = e;
        } else if (s <= curE + 1) {
          curE = Math.max(curE, e);
        } else {
          covered += curE - curS + 1;
          curS = s;
          curE = e;
        }
      }
      if (curS !== -1) covered += curE - curS + 1;
      const queryCoveragePercent =
        queryLength > 0 ? Math.min(100, Number(((covered / queryLength) * 100).toFixed(1))) : 0;

      return {
        num: Number(h.num || idx + 1),
        accession,
        title,
        organism,
        taxid,
        length: Number(h.len || 0),
        bitScore: Number(Number(top.bit_score || 0).toFixed(1)),
        evalue: Number(top.evalue ?? 0),
        identities,
        alignLen,
        identityPercent,
        queryCoveragePercent,
        gaps: Number(top.gaps || 0),
        queryFrom: Number(top.query_from || 0),
        queryTo: Number(top.query_to || 0),
        hitFrom: Number(top.hit_from || 0),
        hitTo: Number(top.hit_to || 0),
        qseq: String(top.qseq || ''),
        midline: String(top.midline || ''),
        hseq: String(top.hseq || ''),
        ncbiUrl: isProtTarget
          ? `https://www.ncbi.nlm.nih.gov/protein/${encodeURIComponent(accession)}`
          : `https://www.ncbi.nlm.nih.gov/nuccore/${encodeURIComponent(accession)}`,
      };
    });

    return res.json({
      status: 'READY',
      rid,
      program,
      database,
      queryLength,
      hits,
      ncbiUrl: `https://blast.ncbi.nlm.nih.gov/Blast.cgi?CMD=Get&RID=${encodeURIComponent(rid)}`,
    });
  } catch (err: any) {
    console.error('[Sequences] blast/status error:', err);
    return res.status(502).json({
      status: 'WAITING',
      rid: req.params.rid,
      message: err?.message || 'Temporary polling error',
    });
  }
});

// GET /api/sequences/:id - get single sequence
router.get('/:id', (req, res) => {
  try {
    const row = db
      .prepare('SELECT * FROM bio_sequences WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.userId) as any;
    if (!row) return res.status(404).json({ message: '配列が見つかりません' });
    res.json(formatSequenceRow(row));
  } catch (err: any) {
    console.error('[Sequences] get error:', err);
    res.status(500).json({ message: err.message || '配列の取得に失敗しました' });
  }
});

// POST /api/sequences - create new sequence
router.post('/', (req, res) => {
  try {
    const {
      name,
      description = '',
      seq_type = 'dna',
      topology = 'linear',
      sequence = '',
      folder = '',
      tags = [],
      annotations = [],
      primers = [],
      metadata = {},
    } = req.body || {};

    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ message: '配列名を入力してください' });
    }

    const validType = seq_type === 'protein' ? 'protein' : 'dna';
    const validTopology = validType === 'dna' && topology === 'circular' ? 'circular' : 'linear';
    const cleanSeq =
      validType === 'protein'
        ? String(sequence || '')
            .toUpperCase()
            .replace(/[^ACDEFGHIKLMNPQRSTVWY*X]/g, '')
        : String(sequence || '')
            .toUpperCase()
            .replace(/[^ATGCNURYSWKMBDHV]/g, '');

    const result = db
      .prepare(
        `INSERT INTO bio_sequences
          (user_id, name, description, seq_type, topology, sequence, folder, tags_json, annotations_json, primers_json, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.userId,
        name.trim(),
        String(description || ''),
        validType,
        validTopology,
        cleanSeq,
        String(folder || '').trim(),
        JSON.stringify(Array.isArray(tags) ? tags : []),
        JSON.stringify(Array.isArray(annotations) ? annotations : []),
        JSON.stringify(Array.isArray(primers) ? primers : []),
        JSON.stringify(metadata && typeof metadata === 'object' ? metadata : {})
      );

    const created = db
      .prepare('SELECT * FROM bio_sequences WHERE id = ?')
      .get(result.lastInsertRowid) as any;
    res.status(201).json(formatSequenceRow(created));
  } catch (err: any) {
    console.error('[Sequences] create error:', err);
    res.status(500).json({ message: err.message || '配列の作成に失敗しました' });
  }
});

// PUT /api/sequences/:id - update sequence
router.put('/:id', (req, res) => {
  try {
    const existing = db
      .prepare('SELECT * FROM bio_sequences WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.userId) as any;
    if (!existing) return res.status(404).json({ message: '配列が見つかりません' });

    const body = req.body || {};
    const nextType = body.seq_type !== undefined ? (body.seq_type === 'protein' ? 'protein' : 'dna') : existing.seq_type;
    const nextTopology =
      nextType === 'protein'
        ? 'linear'
        : body.topology !== undefined
        ? body.topology === 'circular'
          ? 'circular'
          : 'linear'
        : existing.topology;

    const rawSeq = body.sequence !== undefined ? String(body.sequence) : existing.sequence;
    const cleanSeq =
      nextType === 'protein'
        ? rawSeq.toUpperCase().replace(/[^ACDEFGHIKLMNPQRSTVWY*X]/g, '')
        : rawSeq.toUpperCase().replace(/[^ATGCNURYSWKMBDHV]/g, '');

    const nextName =
      body.name !== undefined && String(body.name).trim()
        ? String(body.name).trim()
        : existing.name;
    const nextDescription =
      body.description !== undefined ? String(body.description) : existing.description;
    const nextFolder =
      body.folder !== undefined ? String(body.folder).trim() : existing.folder;
    const nextTagsJson =
      body.tags !== undefined
        ? JSON.stringify(Array.isArray(body.tags) ? body.tags : [])
        : existing.tags_json;
    const nextAnnJson =
      body.annotations !== undefined
        ? JSON.stringify(Array.isArray(body.annotations) ? body.annotations : [])
        : existing.annotations_json;
    const nextPrimersJson =
      body.primers !== undefined
        ? JSON.stringify(Array.isArray(body.primers) ? body.primers : [])
        : existing.primers_json;
    const nextMetaJson =
      body.metadata !== undefined
        ? JSON.stringify(body.metadata && typeof body.metadata === 'object' ? body.metadata : {})
        : existing.metadata_json;

    db.prepare(
      `UPDATE bio_sequences
       SET name = ?, description = ?, seq_type = ?, topology = ?, sequence = ?,
           folder = ?, tags_json = ?, annotations_json = ?, primers_json = ?, metadata_json = ?,
           updated_at = datetime('now', 'localtime')
       WHERE id = ? AND user_id = ?`
    ).run(
      nextName,
      nextDescription,
      nextType,
      nextTopology,
      cleanSeq,
      nextFolder,
      nextTagsJson,
      nextAnnJson,
      nextPrimersJson,
      nextMetaJson,
      req.params.id,
      req.userId
    );

    const updated = db
      .prepare('SELECT * FROM bio_sequences WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.userId) as any;
    res.json(formatSequenceRow(updated));
  } catch (err: any) {
    console.error('[Sequences] update error:', err);
    res.status(500).json({ message: err.message || '配列の更新に失敗しました' });
  }
});

// POST /api/sequences/:id/duplicate - duplicate sequence
router.post('/:id/duplicate', (req, res) => {
  try {
    const existing = db
      .prepare('SELECT * FROM bio_sequences WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.userId) as any;
    if (!existing) return res.status(404).json({ message: '配列が見つかりません' });

    const copyName = `${existing.name} (Copy)`;
    const result = db
      .prepare(
        `INSERT INTO bio_sequences
          (user_id, name, description, seq_type, topology, sequence, folder, tags_json, annotations_json, primers_json, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.userId,
        copyName,
        existing.description,
        existing.seq_type,
        existing.topology,
        existing.sequence,
        existing.folder,
        existing.tags_json,
        existing.annotations_json,
        existing.primers_json,
        existing.metadata_json
      );

    const created = db
      .prepare('SELECT * FROM bio_sequences WHERE id = ?')
      .get(result.lastInsertRowid) as any;
    res.status(201).json(formatSequenceRow(created));
  } catch (err: any) {
    console.error('[Sequences] duplicate error:', err);
    res.status(500).json({ message: err.message || '配列の複製に失敗しました' });
  }
});

// DELETE /api/sequences/:id - delete sequence
router.delete('/:id', (req, res) => {
  try {
    const resDel = db
      .prepare('DELETE FROM bio_sequences WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.userId);
    if (resDel.changes === 0) {
      return res.status(404).json({ message: '配列が見つかりません' });
    }
    res.status(204).send();
  } catch (err: any) {
    console.error('[Sequences] delete error:', err);
    res.status(500).json({ message: err.message || '配列の削除に失敗しました' });
  }
});

export default router;
