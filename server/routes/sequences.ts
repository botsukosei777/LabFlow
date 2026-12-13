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
