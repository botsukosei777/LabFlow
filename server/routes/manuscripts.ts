import { Router } from 'express';
import db from '../db/database.js';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import multer from 'multer';
import mammoth from 'mammoth';

const router = Router();

const NOTEBOOK_IMAGES_DIR = path.join(process.cwd(), 'data', 'notebook_images');
const DEFAULT_MANUSCRIPTS_DIR = path.join(process.cwd(), 'data', 'manuscripts');
if (!fs.existsSync(NOTEBOOK_IMAGES_DIR)) {
  fs.mkdirSync(NOTEBOOK_IMAGES_DIR, { recursive: true });
}
if (!fs.existsSync(DEFAULT_MANUSCRIPTS_DIR)) {
  fs.mkdirSync(DEFAULT_MANUSCRIPTS_DIR, { recursive: true });
}

const docxUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (
      ext === '.docx' ||
      file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      cb(null, true);
    } else {
      cb(new Error('Only .docx files are allowed'));
    }
  },
});

function safeJsonParse<T>(val: any, fallback: T): T {
  if (val !== null && typeof val === 'object') return val as T;
  if (!val || typeof val !== 'string') return fallback;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function stripHtmlToText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|blockquote|figure)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function countWords(text: string): number {
  if (!text || !text.trim()) return 0;
  // Count both English/Latin words and CJK characters for bilingual accuracy
  const cjkChars = (text.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g) || []).length;
  const nonCjk = text.replace(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g, ' ').trim();
  const latinWords = nonCjk ? nonCjk.split(/\s+/).filter(Boolean).length : 0;
  return latinWords + cjkChars;
}

// GET /api/manuscripts/storage-detect - detect available local & Google Drive Desktop folders
router.get('/storage-detect', (_req, res) => {
  try {
    const home = os.homedir();
    const localCandidates: Array<{ label: string; path: string; exists: boolean }> = [
      {
        label: 'LabFlow 標準フォルダ',
        path: DEFAULT_MANUSCRIPTS_DIR,
        exists: fs.existsSync(DEFAULT_MANUSCRIPTS_DIR),
      },
      {
        label: 'ドキュメント / LabFlow_Manuscripts',
        path: path.join(home, 'Documents', 'LabFlow_Manuscripts'),
        exists: fs.existsSync(path.join(home, 'Documents')),
      },
    ];

    const googleDriveCandidates: Array<{ label: string; path: string; root: string }> = [];
    const checkedRoots = new Set<string>();

    const checkDriveRoot = (rootPath: string, label: string) => {
      if (checkedRoots.has(rootPath)) return;
      checkedRoots.add(rootPath);
      try {
        if (fs.existsSync(rootPath) && fs.statSync(rootPath).isDirectory()) {
          googleDriveCandidates.push({
            label,
            root: rootPath,
            path: path.join(rootPath, 'LabFlow_Manuscripts'),
          });
        }
      } catch {
        // ignore inaccessible drives
      }
    };

    if (process.platform === 'win32') {
      // Check common Google Drive for Desktop mount letters (G:, H:, I:, F:, D:, E:)
      for (const letter of ['G', 'H', 'I', 'F', 'E', 'D']) {
        checkDriveRoot(`${letter}:\\マイドライブ`, `Google Drive (${letter}:\\マイドライブ)`);
        checkDriveRoot(`${letter}:\\My Drive`, `Google Drive (${letter}:\\My Drive)`);
      }
      checkDriveRoot(path.join(home, 'Google Drive'), 'Google Drive (ホームフォルダ)');
      checkDriveRoot(path.join(home, 'マイドライブ'), 'Google Drive (マイドライブ)');
      checkDriveRoot(path.join(home, 'My Drive'), 'Google Drive (My Drive)');
    } else if (process.platform === 'darwin') {
      const cloudStorage = path.join(home, 'Library', 'CloudStorage');
      if (fs.existsSync(cloudStorage)) {
        try {
          for (const entry of fs.readdirSync(cloudStorage)) {
            if (entry.startsWith('GoogleDrive')) {
              const myDrive = path.join(cloudStorage, entry, 'My Drive');
              const myDriveJa = path.join(cloudStorage, entry, 'マイドライブ');
              checkDriveRoot(myDrive, `Google Drive (${entry})`);
              checkDriveRoot(myDriveJa, `Google Drive (${entry})`);
            }
          }
        } catch {
          // ignore
        }
      }
    }

    res.json({
      defaultLocalPath: DEFAULT_MANUSCRIPTS_DIR,
      localCandidates,
      googleDriveCandidates,
      platform: process.platform,
    });
  } catch (err: any) {
    console.error('[Manuscripts] storage-detect error:', err);
    res.status(500).json({ message: '保存先の検出に失敗しました' });
  }
});

// POST /api/manuscripts/pick-folder - open OS native folder picker (Windows PowerShell)
router.post('/pick-folder', (_req, res) => {
  if (process.platform !== 'win32') {
    return res.status(400).json({ message: 'フォルダ選択ダイアログはWindows環境でのみ利用できます。パスを直接入力してください。' });
  }
  const psScript = `
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
    $dialog.Description = 'LabFlow 論文ドラフトの保存先フォルダを選択してください'
    $dialog.ShowNewFolderButton = $true
    $topmost = New-Object System.Windows.Forms.Form
    $topmost.TopMost = $true
    $result = $dialog.ShowDialog($topmost)
    $topmost.Dispose()
    if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
      [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
      Write-Output $dialog.SelectedPath
    }
  `;
  execFile(
    'powershell.exe',
    ['-NoProfile', '-STA', '-Command', psScript],
    { encoding: 'utf8', timeout: 60000 },
    (err, stdout) => {
      if (err) {
        console.error('[Manuscripts] pick-folder error:', err);
        return res.status(500).json({ message: 'フォルダ選択ダイアログを開けませんでした。パスを手入力してください。' });
      }
      const selected = (stdout || '').trim();
      if (!selected) {
        return res.json({ cancelled: true, path: '' });
      }
      return res.json({ cancelled: false, path: selected });
    }
  );
});

// POST /api/manuscripts/:id/sync-local - write draft JSON + .docx into local or Google Drive Desktop folder
router.post('/:id/sync-local', (req, res) => {
  try {
    const ms = db.prepare(`SELECT * FROM manuscripts WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId) as any;
    if (!ms) return res.status(404).json({ message: '論文が見つかりませんでした' });

    const { target_dir, storage_type = 'local_folder', docx_base64, filename_base } = req.body;
    const resolvedDir = (target_dir && String(target_dir).trim()) || DEFAULT_MANUSCRIPTS_DIR;

    if (!fs.existsSync(resolvedDir)) {
      fs.mkdirSync(resolvedDir, { recursive: true });
    }

    const safeBase = (filename_base || ms.title || `manuscript_${ms.id}`)
      .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
      .replace(/\s+/g, '_')
      .substring(0, 80);

    const savedFiles: string[] = [];

    // 1. Save full structured draft snapshot JSON (editable backup with metadata & HTML)
    const draftPayload = {
      labflow_manuscript_version: 1,
      id: ms.id,
      title: ms.title,
      authors: ms.authors,
      subtitle: ms.subtitle,
      target_journal: ms.target_journal,
      current_version_label: ms.current_version_label,
      content_html: ms.content_html,
      word_limit_config: safeJsonParse(ms.word_limit_config, {}),
      linked_literature_ids: safeJsonParse(ms.linked_literature_ids, []),
      synced_at: new Date().toISOString(),
    };
    const jsonPath = path.join(resolvedDir, `${safeBase}.labflow.json`);
    fs.writeFileSync(jsonPath, JSON.stringify(draftPayload, null, 2), 'utf8');
    savedFiles.push(jsonPath);

    // 2. Save latest native .docx if provided
    if (docx_base64 && typeof docx_base64 === 'string') {
      const cleanBase64 = docx_base64.includes(',') ? docx_base64.split(',')[1]! : docx_base64;
      const docxPath = path.join(resolvedDir, `${safeBase}.docx`);
      fs.writeFileSync(docxPath, Buffer.from(cleanBase64, 'base64'));
      savedFiles.push(docxPath);
    }

    const nowIso = new Date().toISOString();
    db.prepare(`
      UPDATE manuscripts
      SET storage_type = ?, storage_path = ?, last_synced_at = ?
      WHERE id = ? AND user_id = ?
    `).run(storage_type, resolvedDir, nowIso, req.params.id, req.userId);

    res.json({
      success: true,
      storage_type,
      storage_path: resolvedDir,
      last_synced_at: nowIso,
      saved_files: savedFiles,
    });
  } catch (err: any) {
    console.error('[Manuscripts] sync-local error:', err);
    res.status(500).json({ message: `保存先フォルダへの書き出しに失敗しました: ${err.message}` });
  }
});

// GET /api/manuscripts/lab-images - list available LabFlow notebook images for figure insertion
router.get('/lab-images', (_req, res) => {
  try {
    if (!fs.existsSync(NOTEBOOK_IMAGES_DIR)) {
      return res.json([]);
    }
    const files = fs.readdirSync(NOTEBOOK_IMAGES_DIR)
      .filter(f => /\.(png|jpe?g|webp|gif|svg)$/i.test(f))
      .map(filename => {
        const fullPath = path.join(NOTEBOOK_IMAGES_DIR, filename);
        const stat = fs.statSync(fullPath);
        return {
          filename,
          url: `/api/notebook/images/${filename}`,
          size: stat.size,
          mtime: stat.mtimeMs,
        };
      })
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 120);
    res.json(files);
  } catch (err: any) {
    console.error('[Manuscripts] lab-images error:', err);
    res.status(500).json({ message: '画像一覧の取得に失敗しました' });
  }
});

// POST /api/manuscripts/import-docx - parse uploaded .docx into clean HTML & extract embedded images
router.post('/import-docx', docxUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: '.docxファイルが選択されていません' });
    }

    let extractedImagesCount = 0;

    const result = await mammoth.convertToHtml(
      { buffer: req.file.buffer },
      {
        styleMap: [
          "p[style-name='Title'] => h1:fresh",
          "p[style-name='Subtitle'] => h2:fresh",
          "p[style-name='Heading 1'] => h1:fresh",
          "p[style-name='Heading 2'] => h2:fresh",
          "p[style-name='Heading 3'] => h3:fresh",
          "p[style-name='Heading 4'] => h4:fresh",
          "p[style-name='見出し 1'] => h1:fresh",
          "p[style-name='見出し 2'] => h2:fresh",
          "p[style-name='見出し 3'] => h3:fresh",
          "p[style-name='Quote'] => blockquote:fresh",
        ],
        convertImage: mammoth.images.imgElement(async (image: any) => {
          try {
            const buffer = await image.read();
            const contentType = image.contentType || 'image/png';
            let ext = '.png';
            if (contentType.includes('jpeg') || contentType.includes('jpg')) ext = '.jpg';
            else if (contentType.includes('gif')) ext = '.gif';
            else if (contentType.includes('webp')) ext = '.webp';
            else if (contentType.includes('svg')) ext = '.svg';

            const uniqueName = `docx_img_${Date.now()}_${Math.round(Math.random() * 1e9)}${ext}`;
            const outPath = path.join(NOTEBOOK_IMAGES_DIR, uniqueName);
            fs.writeFileSync(outPath, buffer);
            extractedImagesCount++;
            return { src: `/api/notebook/images/${uniqueName}` };
          } catch (imgErr) {
            console.error('[Manuscripts] Image extract fallback:', imgErr);
            const base64 = await image.read('base64');
            return { src: `data:${image.contentType || 'image/png'};base64,${base64}` };
          }
        }),
      }
    );

    const html = result.value || '<p></p>';
    const plainText = stripHtmlToText(html);
    const wordCount = countWords(plainText);

    // Derive suggested title from filename (proper UTF-8 decoding for multer latin1 filenames)
    let rawName = req.file.originalname || 'Imported Manuscript';
    try {
      rawName = Buffer.from(rawName, 'latin1').toString('utf8');
    } catch {
      // keep original
    }
    const suggestedTitle = path.basename(rawName, path.extname(rawName)).trim() || 'Imported Manuscript';

    res.json({
      title: suggestedTitle,
      content_html: html,
      content_text: plainText,
      word_count: wordCount,
      extracted_images_count: extractedImagesCount,
      warnings: (result.messages || []).map((m: any) => m.message).slice(0, 20),
    });
  } catch (err: any) {
    console.error('[Manuscripts] import-docx error:', err);
    res.status(500).json({ message: '.docxファイルの読み込みに失敗しました', error: err.message });
  }
});

// GET /api/manuscripts - list all manuscripts for current user
router.get('/', (req, res) => {
  try {
    const { search } = req.query;
    let query = `
      SELECT m.*,
        (SELECT COUNT(*) FROM manuscript_versions v WHERE v.manuscript_id = m.id) AS version_count,
        (SELECT COUNT(*) FROM manuscript_comments c WHERE c.manuscript_id = m.id AND c.status = 'open') AS open_comment_count
      FROM manuscripts m
      WHERE m.user_id = ?
    `;
    const params: any[] = [req.userId];

    if (search && typeof search === 'string' && search.trim()) {
      query += ` AND (m.title LIKE ? OR m.content_text LIKE ? OR m.authors LIKE ?)`;
      const like = `%${search.trim()}%`;
      params.push(like, like, like);
    }

    query += ` ORDER BY m.updated_at DESC`;

    const rows = db.prepare(query).all(...params) as any[];
    const manuscripts = rows.map(row => ({
      ...row,
      word_limit_config: safeJsonParse(row.word_limit_config, {}),
      linked_literature_ids: safeJsonParse<number[]>(row.linked_literature_ids, []),
      tags: safeJsonParse<string[]>(row.tags, []),
      word_count: countWords(row.content_text || stripHtmlToText(row.content_html || '')),
    }));

    res.json(manuscripts);
  } catch (err: any) {
    console.error('[Manuscripts] list error:', err);
    res.status(500).json({ message: '論文一覧の取得に失敗しました', error: err.message });
  }
});

// GET /api/manuscripts/:id - single manuscript
router.get('/:id', (req, res) => {
  try {
    const row = db.prepare(`SELECT * FROM manuscripts WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId) as any;
    if (!row) {
      return res.status(404).json({ message: '論文が見つかりませんでした' });
    }
    res.json({
      ...row,
      word_limit_config: safeJsonParse(row.word_limit_config, {}),
      linked_literature_ids: safeJsonParse<number[]>(row.linked_literature_ids, []),
      tags: safeJsonParse<string[]>(row.tags, []),
      word_count: countWords(row.content_text || stripHtmlToText(row.content_html || '')),
    });
  } catch (err: any) {
    console.error('[Manuscripts] get error:', err);
    res.status(500).json({ message: '論文の取得に失敗しました' });
  }
});

// POST /api/manuscripts - create new manuscript + initial v0.1 snapshot
router.post('/', (req, res) => {
  try {
    const {
      title,
      subtitle = '',
      authors = '',
      target_journal = 'nature',
      template_type = 'imrad',
      content_html = '<p></p>',
      word_limit_config = {},
      linked_literature_ids = [],
      tags = [],
      initial_version_label = 'v0.1',
      initial_commit_message = 'Initial draft created',
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ message: '論文タイトルを入力してください' });
    }

    const contentText = stripHtmlToText(content_html);
    const wordCount = countWords(contentText);

    const insertRes = db.prepare(`
      INSERT INTO manuscripts (
        user_id, title, subtitle, authors, target_journal, template_type,
        content_html, content_text, word_limit_config, linked_literature_ids,
        tags, current_version_label
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.userId,
      title.trim(),
      subtitle,
      authors,
      target_journal,
      template_type,
      content_html,
      contentText,
      JSON.stringify(word_limit_config || {}),
      JSON.stringify(Array.isArray(linked_literature_ids) ? linked_literature_ids : []),
      JSON.stringify(Array.isArray(tags) ? tags : []),
      initial_version_label
    );

    const newId = Number(insertRes.lastInsertRowid);

    // Create initial version v1
    db.prepare(`
      INSERT INTO manuscript_versions (
        manuscript_id, user_id, version_number, version_label, commit_message,
        is_auto, title, content_html, content_text, target_journal, word_count
      )
      VALUES (?, ?, 1, ?, ?, 0, ?, ?, ?, ?, ?)
    `).run(
      newId,
      req.userId,
      initial_version_label,
      initial_commit_message,
      title.trim(),
      content_html,
      contentText,
      target_journal,
      wordCount
    );

    const created = db.prepare(`SELECT * FROM manuscripts WHERE id = ?`).get(newId) as any;
    res.status(201).json({
      ...created,
      word_limit_config: safeJsonParse(created.word_limit_config, {}),
      linked_literature_ids: safeJsonParse<number[]>(created.linked_literature_ids, []),
      tags: safeJsonParse<string[]>(created.tags, []),
      version_count: 1,
      open_comment_count: 0,
      word_count: wordCount,
    });
  } catch (err: any) {
    console.error('[Manuscripts] create error:', err);
    res.status(500).json({ message: '論文の作成に失敗しました', error: err.message });
  }
});

// PUT /api/manuscripts/:id - update manuscript (optionally creates an auto backup snapshot)
router.put('/:id', (req, res) => {
  try {
    const existing = db.prepare(`SELECT * FROM manuscripts WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId) as any;
    if (!existing) {
      return res.status(404).json({ message: '論文が見つかりませんでした' });
    }

    const {
      title = existing.title,
      subtitle = existing.subtitle,
      authors = existing.authors,
      target_journal = existing.target_journal,
      template_type = existing.template_type,
      content_html = existing.content_html,
      word_limit_config,
      linked_literature_ids,
      tags,
      current_version_label = existing.current_version_label,
      storage_type = existing.storage_type || 'local',
      storage_path = existing.storage_path || '',
      google_drive_file_id = existing.google_drive_file_id || '',
      last_synced_at = existing.last_synced_at || '',
      create_auto_snapshot = false,
    } = req.body;

    const contentText = stripHtmlToText(content_html);
    const wordCount = countWords(contentText);

    const nextLimits = word_limit_config !== undefined ? JSON.stringify(word_limit_config) : existing.word_limit_config;
    const nextLits = linked_literature_ids !== undefined ? JSON.stringify(linked_literature_ids) : existing.linked_literature_ids;
    const nextTags = tags !== undefined ? JSON.stringify(tags) : existing.tags;

    db.prepare(`
      UPDATE manuscripts
      SET title = ?, subtitle = ?, authors = ?, target_journal = ?, template_type = ?,
          content_html = ?, content_text = ?, word_limit_config = ?, linked_literature_ids = ?,
          tags = ?, current_version_label = ?, storage_type = ?, storage_path = ?,
          google_drive_file_id = ?, last_synced_at = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ? AND user_id = ?
    `).run(
      title.trim() || existing.title,
      subtitle,
      authors,
      target_journal,
      template_type,
      content_html,
      contentText,
      nextLimits,
      nextLits,
      nextTags,
      current_version_label,
      storage_type,
      storage_path,
      google_drive_file_id,
      last_synced_at,
      req.params.id,
      req.userId
    );

    if (create_auto_snapshot) {
      const lastVer = db.prepare(`
        SELECT version_number, content_html FROM manuscript_versions
        WHERE manuscript_id = ? ORDER BY version_number DESC LIMIT 1
      `).get(req.params.id) as any;

      // Only create auto-snapshot if content actually changed
      if (!lastVer || lastVer.content_html !== content_html) {
        const nextNum = (lastVer?.version_number || 0) + 1;
        const nowStr = new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
        db.prepare(`
          INSERT INTO manuscript_versions (
            manuscript_id, user_id, version_number, version_label, commit_message,
            is_auto, title, content_html, content_text, target_journal, word_count
          )
          VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
        `).run(
          req.params.id,
          req.userId,
          nextNum,
          `Auto #${nextNum} (${nowStr})`,
          '自動バックアップ',
          title.trim() || existing.title,
          content_html,
          contentText,
          target_journal,
          wordCount
        );

        // Keep at most 20 auto-snapshots per manuscript to keep DB lightweight
        db.prepare(`
          DELETE FROM manuscript_versions
          WHERE id IN (
            SELECT id FROM manuscript_versions
            WHERE manuscript_id = ? AND is_auto = 1
            ORDER BY version_number DESC
            LIMIT -1 OFFSET 20
          )
        `).run(req.params.id);
      }
    }

    const updated = db.prepare(`SELECT * FROM manuscripts WHERE id = ?`).get(req.params.id) as any;
    res.json({
      ...updated,
      word_limit_config: safeJsonParse(updated.word_limit_config, {}),
      linked_literature_ids: safeJsonParse<number[]>(updated.linked_literature_ids, []),
      tags: safeJsonParse<string[]>(updated.tags, []),
      word_count: wordCount,
    });
  } catch (err: any) {
    console.error('[Manuscripts] update error:', err);
    res.status(500).json({ message: '論文の保存に失敗しました', error: err.message });
  }
});

// DELETE /api/manuscripts/:id
router.delete('/:id', (req, res) => {
  try {
    const result = db.prepare(`DELETE FROM manuscripts WHERE id = ? AND user_id = ?`).run(req.params.id, req.userId);
    if (result.changes === 0) {
      return res.status(404).json({ message: '論文が見つかりませんでした' });
    }
    res.json({ success: true });
  } catch (err: any) {
    console.error('[Manuscripts] delete error:', err);
    res.status(500).json({ message: '論文の削除に失敗しました' });
  }
});

// ─── VERSIONS ───────────────────────────────────────────────────────────────

// GET /api/manuscripts/:id/versions
router.get('/:id/versions', (req, res) => {
  try {
    const ms = db.prepare(`SELECT id FROM manuscripts WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId);
    if (!ms) return res.status(404).json({ message: '論文が見つかりませんでした' });

    const versions = db.prepare(`
      SELECT * FROM manuscript_versions
      WHERE manuscript_id = ?
      ORDER BY version_number DESC
    `).all(req.params.id);
    res.json(versions);
  } catch (err: any) {
    console.error('[Manuscripts] list versions error:', err);
    res.status(500).json({ message: 'バージョン履歴の取得に失敗しました' });
  }
});

// POST /api/manuscripts/:id/versions - create named snapshot
router.post('/:id/versions', (req, res) => {
  try {
    const ms = db.prepare(`SELECT * FROM manuscripts WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId) as any;
    if (!ms) return res.status(404).json({ message: '論文が見つかりませんでした' });

    const {
      version_label,
      commit_message = '',
      title = ms.title,
      content_html = ms.content_html,
      target_journal = ms.target_journal,
    } = req.body;

    const lastVer = db.prepare(`
      SELECT MAX(version_number) as max_num FROM manuscript_versions WHERE manuscript_id = ?
    `).get(req.params.id) as any;
    const nextNum = (lastVer?.max_num || 0) + 1;
    const label = (version_label || '').trim() || `v${nextNum}.0`;
    const contentText = stripHtmlToText(content_html);
    const wordCount = countWords(contentText);

    // Also update current manuscript content & label
    db.prepare(`
      UPDATE manuscripts
      SET title = ?, content_html = ?, content_text = ?, target_journal = ?,
          current_version_label = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ? AND user_id = ?
    `).run(title, content_html, contentText, target_journal, label, req.params.id, req.userId);

    const insertRes = db.prepare(`
      INSERT INTO manuscript_versions (
        manuscript_id, user_id, version_number, version_label, commit_message,
        is_auto, title, content_html, content_text, target_journal, word_count
      )
      VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
    `).run(
      req.params.id,
      req.userId,
      nextNum,
      label,
      commit_message,
      title,
      content_html,
      contentText,
      target_journal,
      wordCount
    );

    const created = db.prepare(`SELECT * FROM manuscript_versions WHERE id = ?`).get(insertRes.lastInsertRowid);
    res.status(201).json(created);
  } catch (err: any) {
    console.error('[Manuscripts] create version error:', err);
    res.status(500).json({ message: 'スナップショットの作成に失敗しました' });
  }
});

// POST /api/manuscripts/:id/versions/:versionId/restore - safely restore a past version
router.post('/:id/versions/:versionId/restore', (req, res) => {
  try {
    const ms = db.prepare(`SELECT * FROM manuscripts WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId) as any;
    if (!ms) return res.status(404).json({ message: '論文が見つかりませんでした' });

    const targetVer = db.prepare(`
      SELECT * FROM manuscript_versions WHERE id = ? AND manuscript_id = ?
    `).get(req.params.versionId, req.params.id) as any;
    if (!targetVer) return res.status(404).json({ message: 'バージョンが見つかりませんでした' });

    // Save safety backup of current state before restoring
    const lastVer = db.prepare(`
      SELECT MAX(version_number) as max_num FROM manuscript_versions WHERE manuscript_id = ?
    `).get(req.params.id) as any;
    const backupNum = (lastVer?.max_num || 0) + 1;
    const currentText = stripHtmlToText(ms.content_html || '');
    db.prepare(`
      INSERT INTO manuscript_versions (
        manuscript_id, user_id, version_number, version_label, commit_message,
        is_auto, title, content_html, content_text, target_journal, word_count
      )
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
    `).run(
      req.params.id,
      req.userId,
      backupNum,
      `Pre-restore #${backupNum}`,
      `${targetVer.version_label} への復元前の自動退避`,
      ms.title,
      ms.content_html || '',
      currentText,
      ms.target_journal || 'nature',
      countWords(currentText)
    );

    // Apply restored version to manuscript
    const restoredLabel = `${targetVer.version_label} (restored)`;
    db.prepare(`
      UPDATE manuscripts
      SET title = ?, content_html = ?, content_text = ?, target_journal = ?,
          current_version_label = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ? AND user_id = ?
    `).run(
      targetVer.title,
      targetVer.content_html,
      targetVer.content_text || stripHtmlToText(targetVer.content_html),
      targetVer.target_journal || ms.target_journal,
      restoredLabel,
      req.params.id,
      req.userId
    );

    const updated = db.prepare(`SELECT * FROM manuscripts WHERE id = ?`).get(req.params.id) as any;
    res.json({
      ...updated,
      word_limit_config: safeJsonParse(updated.word_limit_config, {}),
      linked_literature_ids: safeJsonParse<number[]>(updated.linked_literature_ids, []),
      tags: safeJsonParse<string[]>(updated.tags, []),
    });
  } catch (err: any) {
    console.error('[Manuscripts] restore version error:', err);
    res.status(500).json({ message: 'バージョンの復元に失敗しました' });
  }
});

// DELETE /api/manuscripts/:id/versions/:versionId
router.delete('/:id/versions/:versionId', (req, res) => {
  try {
    const result = db.prepare(`
      DELETE FROM manuscript_versions WHERE id = ? AND manuscript_id = ? AND user_id = ?
    `).run(req.params.versionId, req.params.id, req.userId);
    if (result.changes === 0) {
      return res.status(404).json({ message: 'バージョンが見つかりませんでした' });
    }
    res.json({ success: true });
  } catch (err: any) {
    console.error('[Manuscripts] delete version error:', err);
    res.status(500).json({ message: 'バージョンの削除に失敗しました' });
  }
});

// ─── COMMENTS ───────────────────────────────────────────────────────────────

// GET /api/manuscripts/:id/comments
router.get('/:id/comments', (req, res) => {
  try {
    const ms = db.prepare(`SELECT id FROM manuscripts WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId);
    if (!ms) return res.status(404).json({ message: '論文が見つかりませんでした' });

    const comments = db.prepare(`
      SELECT * FROM manuscript_comments
      WHERE manuscript_id = ?
      ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_at DESC
    `).all(req.params.id);
    res.json(comments);
  } catch (err: any) {
    console.error('[Manuscripts] list comments error:', err);
    res.status(500).json({ message: 'コメントの取得に失敗しました' });
  }
});

// POST /api/manuscripts/:id/comments
router.post('/:id/comments', (req, res) => {
  try {
    const ms = db.prepare(`SELECT id FROM manuscripts WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId);
    if (!ms) return res.status(404).json({ message: '論文が見つかりませんでした' });

    const { quote_text = '', section_heading = '', comment_text, author_name = '' } = req.body;
    if (!comment_text || !comment_text.trim()) {
      return res.status(400).json({ message: 'コメント内容を入力してください' });
    }

    const userRow = db.prepare(`SELECT username FROM users WHERE id = ?`).get(req.userId) as any;
    const author = author_name.trim() || userRow?.username || 'Author';

    const insertRes = db.prepare(`
      INSERT INTO manuscript_comments (manuscript_id, user_id, author_name, quote_text, section_heading, comment_text, status)
      VALUES (?, ?, ?, ?, ?, ?, 'open')
    `).run(req.params.id, req.userId, author, quote_text, section_heading, comment_text.trim());

    const created = db.prepare(`SELECT * FROM manuscript_comments WHERE id = ?`).get(insertRes.lastInsertRowid);
    res.status(201).json(created);
  } catch (err: any) {
    console.error('[Manuscripts] create comment error:', err);
    res.status(500).json({ message: 'コメントの追加に失敗しました' });
  }
});

// PUT /api/manuscripts/:id/comments/:commentId
router.put('/:id/comments/:commentId', (req, res) => {
  try {
    const existing = db.prepare(`
      SELECT * FROM manuscript_comments WHERE id = ? AND manuscript_id = ? AND user_id = ?
    `).get(req.params.commentId, req.params.id, req.userId) as any;
    if (!existing) return res.status(404).json({ message: 'コメントが見つかりませんでした' });

    const { comment_text = existing.comment_text, status = existing.status } = req.body;
    db.prepare(`
      UPDATE manuscript_comments
      SET comment_text = ?, status = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(comment_text, status === 'resolved' ? 'resolved' : 'open', req.params.commentId);

    const updated = db.prepare(`SELECT * FROM manuscript_comments WHERE id = ?`).get(req.params.commentId);
    res.json(updated);
  } catch (err: any) {
    console.error('[Manuscripts] update comment error:', err);
    res.status(500).json({ message: 'コメントの更新に失敗しました' });
  }
});

// DELETE /api/manuscripts/:id/comments/:commentId
router.delete('/:id/comments/:commentId', (req, res) => {
  try {
    const result = db.prepare(`
      DELETE FROM manuscript_comments WHERE id = ? AND manuscript_id = ? AND user_id = ?
    `).run(req.params.commentId, req.params.id, req.userId);
    if (result.changes === 0) return res.status(404).json({ message: 'コメントが見つかりませんでした' });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[Manuscripts] delete comment error:', err);
    res.status(500).json({ message: 'コメントの削除に失敗しました' });
  }
});

export default router;
