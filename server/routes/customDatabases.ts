import { Router } from 'express';
import db from '../db/database.js';

const router = Router();

// Safely ensure box_config_json, folder, and is_pinned columns exist on custom_databases
try {
  const tableCols = db.prepare('PRAGMA table_info(custom_databases)').all() as Array<{ name?: string }>;
  if (tableCols.length > 0 && !tableCols.some(c => c.name === 'box_config_json')) {
    db.exec("ALTER TABLE custom_databases ADD COLUMN box_config_json TEXT DEFAULT '{}'");
  }
  if (tableCols.length > 0 && !tableCols.some(c => c.name === 'folder')) {
    db.exec("ALTER TABLE custom_databases ADD COLUMN folder TEXT DEFAULT ''");
  }
  if (tableCols.length > 0 && !tableCols.some(c => c.name === 'is_pinned')) {
    db.exec('ALTER TABLE custom_databases ADD COLUMN is_pinned INTEGER DEFAULT 0');
  }
} catch (err) {
  console.error('Failed to ensure extra columns on custom_databases:', err);
}

function parseBoxConfigJson(raw: unknown): Record<string, any> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function formatCustomDbRow(d: any) {
  return {
    ...d,
    folder: typeof d.folder === 'string' ? d.folder : '',
    is_pinned: Boolean(d.is_pinned),
    columns: JSON.parse(d.columns_json || '[]'),
    filter_presets: JSON.parse(d.filter_presets_json || '[]'),
    box_config: parseBoxConfigJson(d.box_config_json),
  };
}

// ─── Default Templates ───
export const PRESET_TEMPLATES = [
  {
    id: 'primers',
    name: 'プライマー/核酸オリゴ管理',
    description: 'PCR・qPCR・シーケンス・FISHプローブ等のプライマーおよび核酸オリゴの配列・Tm値・発注状況・機能確認を管理します',
    category: 'oligo',
    columns: [
      { key: 'primer_code', name: 'プライマーコードID', type: 'text', required: true, hint: 'アルファベット・数字（例: P-001, Fwd_Actin1）' },
      { key: 'oligo_type', name: '種別', type: 'select', required: true, options: ['PCRプライマー', 'qPCRプライマー', 'シーケンス用', 'FISH用オリゴ', 'クローニング用', 'その他'] },
      { key: 'sequence', name: '配列 (5\'→3\')', type: 'sequence', required: true, hint: '塩基長・Tm値が自動計算されます' },
      { key: 'length', name: '配列長 (bp)', type: 'number', computed: true },
      { key: 'tm', name: 'Tm値 (℃)', type: 'number', computed: true },
      { key: 'order_status', name: '発注日/発注の有無', type: 'select', options: ['未発注', '発注済 (納期確認中)', '納品済 (使用可能)', '在庫切れ/再発注必要'] },
      { key: 'order_date', name: '発注日', type: 'date' },
      { key: 'projects', name: 'プロジェクト名', type: 'tags', hint: '使いまわし可能なタグ' },
      { key: 'pair_primer', name: 'ペアとなるプライマー番号', type: 'text', hint: 'Revプライマー等' },
      { key: 'worked', name: 'workしたかどうか', type: 'select', options: ['良好 (Worked)', '微弱 (Weak)', '未確認 (Untested)', '機能せず (Failed)'] },
      { key: 'storage_location', name: '保管場所', type: 'text', hint: '-20℃冷凍庫 Box A-1 等' },
      { key: 'notes', name: '備考/用途', type: 'textarea' },
    ]
  },
  {
    id: 'transformants',
    name: '形質転換体等の管理',
    description: '植物・動物・微生物などの形質転換体、系統、導入遺伝子、世代数、子孫数、ジェノタイピング状況を管理します',
    category: 'sample',
    columns: [
      { key: 'individual_id', name: '個体識別ID', type: 'text', required: true, hint: '例: TF-2026-001' },
      { key: 'background_strain', name: 'バックグラウンド系統/品種', type: 'text', required: true, hint: '例: Col-0, C57BL/6, DH5α, BY-2' },
      { key: 'transgenes', name: '形質転換した遺伝子等の名', type: 'tags', required: true, hint: 'プロモーター・導入遺伝子タグ' },
      { key: 'genotyped', name: 'ジェノタイピング実施', type: 'checkbox' },
      { key: 'generation', name: '現世代数', type: 'text', hint: '例: T0, T4, M2, G3, F1 など' },
      { key: 'progeny_count', name: '子孫の数', type: 'number' },
      { key: 'selection_marker', name: '選抜マーカー/耐性', type: 'text', hint: 'Kanamycin, Hygromycin, GFP等' },
      { key: 'storage_location', name: '保管場所/インキュベーター', type: 'text' },
      { key: 'notes', name: '表現型/備考', type: 'textarea' },
    ]
  },
  {
    id: 'antibodies',
    name: '抗体の管理',
    description: '一次抗体・二次抗体の宿主動物、抗原、希釈倍率、使用実績、標識物質、対応アプリケーションを管理します',
    category: 'antibody',
    columns: [
      { key: 'antibody_id', name: '抗体のID', type: 'text', required: true, hint: '例: Ab-042, anti-GFP' },
      { key: 'ab_type', name: '一次/二次抗体の種別', type: 'select', required: true, options: ['一次抗体 (Primary)', '二次抗体 (Secondary)'] },
      { key: 'host_animal', name: '免疫動物', type: 'select', options: ['Rabbit (ウサギ)', 'Mouse (マウス)', 'Goat (ヤギ)', 'Rat (ラット)', 'Guinea Pig (モルモット)', 'Chicken (ニワトリ)', 'Donkey (ロバ)', 'その他'] },
      { key: 'antigen', name: '抗原名またはペプチド配列', type: 'text', required: true },
      { key: 'worked', name: 'workしたかどうか', type: 'select', options: ['良好 (Worked)', '微弱 (Weak)', '未確認 (Untested)', '機能せず (Failed)'] },
      { key: 'conjugate', name: '付加した物質 (標識)', type: 'text', hint: 'HRP, Alexa Fluor 488, FITC, Biotin, なし 等' },
      { key: 'applications', name: '使用用途', type: 'tags', hint: 'WB, IHC, IF, IP, ELISA, ChIP, Flow Cytometry' },
      { key: 'clonality', name: 'モノクローナル/ポリクローナル', type: 'select', options: ['Monoclonal', 'Polyclonal', 'Recombinant'] },
      { key: 'storage_location', name: '保管場所', type: 'text', hint: '-20℃ Box B-3 等' },
      { key: 'notes', name: '希釈倍率/備考', type: 'textarea' },
    ]
  }
];

// GET /api/custom-databases/templates
router.get('/templates', (_req, res) => {
  res.json(PRESET_TEMPLATES);
});

// GET /api/custom-databases/search?q=... - Cross-database search across DB metadata, columns, and cell contents
router.get('/search', (req, res) => {
  const userId = req.userId;
  const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 300) : '';
  if (!rawQ) {
    return res.json({ query: '', matches: [] });
  }
  const qLower = rawQ.toLowerCase();

  try {
    const dbs = db.prepare(`
      SELECT id, name, description, category, folder, is_pinned, columns_json
      FROM custom_databases
      WHERE user_id = ?
      ORDER BY is_pinned DESC, updated_at DESC, id ASC
    `).all(userId) as any[];

    const dbColsMap = new Map<number, Array<{ key: string; name: string; type?: string }>>();
    const matchMap = new Map<
      number,
      {
        databaseId: number;
        metaMatched: boolean;
        matchedColumns: string[];
        itemMatchCount: number;
        itemPreviews: Array<{
          itemId: number;
          label: string;
          snippet: string;
          matchedColName?: string;
        }>;
      }
    >();

    for (const d of dbs) {
      let cols: Array<{ key: string; name: string; type?: string }> = [];
      try {
        cols = JSON.parse(d.columns_json || '[]');
      } catch {
        cols = [];
      }
      dbColsMap.set(d.id, cols);

      const metaMatched =
        String(d.name || '').toLowerCase().includes(qLower) ||
        String(d.folder || '').toLowerCase().includes(qLower) ||
        String(d.description || '').toLowerCase().includes(qLower) ||
        String(d.category || '').toLowerCase().includes(qLower);

      const matchedColumns = cols
        .filter(c => String(c.name || '').toLowerCase().includes(qLower))
        .map(c => c.name);

      if (metaMatched || matchedColumns.length > 0) {
        matchMap.set(d.id, {
          databaseId: d.id,
          metaMatched,
          matchedColumns,
          itemMatchCount: 0,
          itemPreviews: [],
        });
      }
    }

    const items = db.prepare(`
      SELECT id, database_id, data_json
      FROM custom_database_items
      WHERE user_id = ?
      ORDER BY row_order ASC, id ASC
    `).all(userId) as Array<{ id: number; database_id: number; data_json: string }>;

    for (const row of items) {
      const rawJson = String(row.data_json || '');
      if (!rawJson.toLowerCase().includes(qLower)) continue;

      let dataObj: Record<string, any> = {};
      try {
        dataObj = JSON.parse(rawJson);
      } catch {
        continue;
      }

      const cols = dbColsMap.get(row.database_id) || [];
      let matchedColName = '';
      let matchedVal = '';
      let foundRealValueMatch = false;

      for (const [k, v] of Object.entries(dataObj)) {
        if (v === null || v === undefined) continue;
        const strVal = Array.isArray(v) ? v.join(', ') : String(v);
        if (strVal.toLowerCase().includes(qLower)) {
          const colDef = cols.find(c => c.key === k);
          matchedColName = colDef?.name || k;
          matchedVal = strVal.trim();
          foundRealValueMatch = true;
          break;
        }
      }

      // Skip false positives that only matched a JSON column key name rather than cell values
      if (!foundRealValueMatch) continue;

      let entry = matchMap.get(row.database_id);
      if (!entry) {
        entry = {
          databaseId: row.database_id,
          metaMatched: false,
          matchedColumns: [],
          itemMatchCount: 0,
          itemPreviews: [],
        };
        matchMap.set(row.database_id, entry);
      }

      entry.itemMatchCount += 1;
      if (entry.itemPreviews.length < 4) {
        // Pick a primary label for the row
        let label = '';
        for (const c of cols) {
          const v = dataObj[c.key];
          if (v !== null && v !== undefined && String(v).trim() && c.type !== 'sequence') {
            label = Array.isArray(v) ? v.join(', ') : String(v).trim();
            break;
          }
        }
        if (!label) {
          label = matchedVal.slice(0, 40) || `Row #${row.id}`;
        }
        const snippet =
          matchedVal.length > 72 ? `${matchedVal.slice(0, 72)}…` : matchedVal;
        entry.itemPreviews.push({
          itemId: row.id,
          label: label.length > 40 ? `${label.slice(0, 40)}…` : label,
          snippet,
          matchedColName: matchedColName || undefined,
        });
      }
    }

    res.json({
      query: rawQ,
      matches: Array.from(matchMap.values()),
    });
  } catch (error: any) {
    console.error('Failed to search custom databases:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/custom-databases - List all databases for current user
router.get('/', (req, res) => {
  const userId = req.userId;
  try {
    const databases = db.prepare(`
      SELECT cd.*, 
        (SELECT COUNT(*) FROM custom_database_items cdi WHERE cdi.database_id = cd.id) as item_count
      FROM custom_databases cd
      WHERE cd.user_id = ?
      ORDER BY cd.is_pinned DESC, cd.created_at ASC
    `).all(userId) as any[];

    const formatted = databases.map(formatCustomDbRow);

    res.json(formatted);
  } catch (error: any) {
    console.error('Failed to fetch custom databases:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/custom-databases/:id - Get a single database definition
router.get('/:id', (req, res) => {
  const userId = req.userId;
  const { id } = req.params;
  try {
    const d = db.prepare(`
      SELECT cd.*, 
        (SELECT COUNT(*) FROM custom_database_items cdi WHERE cdi.database_id = cd.id) as item_count
      FROM custom_databases cd
      WHERE cd.id = ? AND cd.user_id = ?
    `).get(id, userId) as any;

    if (!d) {
      return res.status(404).json({ error: '指定されたデータベースが見つかりません' });
    }

    res.json(formatCustomDbRow(d));
  } catch (error: any) {
    console.error('Failed to fetch custom database:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/custom-databases - Create a new database
router.post('/', (req, res) => {
  const userId = req.userId;
  const { name, description = '', category = 'general', folder = '', is_pinned = false, columns = [], box_config } = req.body;

  if (!name || typeof name !== 'string') {
    return res.status(400).json({ error: 'データベース名を入力してください' });
  }

  try {
    const columnsJson = JSON.stringify(columns);
    const boxConfigJson = JSON.stringify(
      box_config && typeof box_config === 'object' && !Array.isArray(box_config) ? box_config : {}
    );
    const result = db.prepare(`
      INSERT INTO custom_databases (user_id, name, description, category, folder, is_pinned, columns_json, box_config_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      name.trim(),
      String(description || '').trim(),
      category,
      String(folder || '').trim(),
      is_pinned ? 1 : 0,
      columnsJson,
      boxConfigJson
    );

    const created = db.prepare(`
      SELECT * FROM custom_databases WHERE id = ?
    `).get(result.lastInsertRowid) as any;

    res.status(201).json({
      ...formatCustomDbRow(created),
      item_count: 0
    });
  } catch (error: any) {
    console.error('Failed to create custom database:', error);
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/custom-databases/:id - Update database definition
router.put('/:id', (req, res) => {
  const userId = req.userId;
  const { id } = req.params;
  const { name, description, category, folder, is_pinned, columns, filter_presets, box_config } = req.body;

  try {
    const existing = db.prepare(`
      SELECT id FROM custom_databases WHERE id = ? AND user_id = ?
    `).get(id, userId);

    if (!existing) {
      return res.status(404).json({ error: '指定されたデータベースが見つかりません' });
    }

    const updates: string[] = ['updated_at = datetime(\'now\', \'localtime\')'];
    const params: any[] = [];

    if (name !== undefined) {
      updates.push('name = ?');
      params.push(String(name).trim());
    }
    if (description !== undefined) {
      updates.push('description = ?');
      params.push(String(description).trim());
    }
    if (category !== undefined) {
      updates.push('category = ?');
      params.push(category);
    }
    if (folder !== undefined) {
      updates.push('folder = ?');
      params.push(String(folder || '').trim());
    }
    if (is_pinned !== undefined) {
      updates.push('is_pinned = ?');
      params.push(is_pinned ? 1 : 0);
    }
    if (columns !== undefined) {
      updates.push('columns_json = ?');
      params.push(JSON.stringify(columns));
    }
    if (filter_presets !== undefined) {
      updates.push('filter_presets_json = ?');
      params.push(JSON.stringify(filter_presets));
    }
    if (box_config !== undefined) {
      updates.push('box_config_json = ?');
      params.push(
        JSON.stringify(
          box_config && typeof box_config === 'object' && !Array.isArray(box_config) ? box_config : {}
        )
      );
    }

    params.push(id, userId);
    db.prepare(`
      UPDATE custom_databases SET ${updates.join(', ')} WHERE id = ? AND user_id = ?
    `).run(...params);

    const updated = db.prepare(`
      SELECT cd.*, 
        (SELECT COUNT(*) FROM custom_database_items cdi WHERE cdi.database_id = cd.id) as item_count
      FROM custom_databases cd
      WHERE cd.id = ?
    `).get(id) as any;

    res.json(formatCustomDbRow(updated));
  } catch (error: any) {
    console.error('Failed to update custom database:', error);
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/custom-databases/:id - Delete database
router.delete('/:id', (req, res) => {
  const userId = req.userId;
  const { id } = req.params;

  try {
    const result = db.prepare(`
      DELETE FROM custom_databases WHERE id = ? AND user_id = ?
    `).run(id, userId);

    if (result.changes === 0) {
      return res.status(404).json({ error: '指定されたデータベースが見つかりません' });
    }

    res.json({ success: true, message: 'データベースを削除しました' });
  } catch (error: any) {
    console.error('Failed to delete custom database:', error);
    res.status(500).json({ error: error.message });
  }
});

// ─── Items within a Database ───

// GET /api/custom-databases/:id/items - List all items
router.get('/:id/items', (req, res) => {
  const userId = req.userId;
  const { id } = req.params;

  try {
    // Verify database ownership
    const dbCheck = db.prepare(`
      SELECT id FROM custom_databases WHERE id = ? AND user_id = ?
    `).get(id, userId);

    if (!dbCheck) {
      return res.status(404).json({ error: 'データベースが見つかりません' });
    }

    const rows = db.prepare(`
      SELECT * FROM custom_database_items
      WHERE database_id = ? AND user_id = ?
      ORDER BY row_order ASC, id ASC
    `).all(id, userId) as any[];

    const items = rows.map(r => ({
      id: r.id,
      database_id: r.database_id,
      data: JSON.parse(r.data_json || '{}'),
      created_at: r.created_at,
      updated_at: r.updated_at
    }));

    res.json(items);
  } catch (error: any) {
    console.error('Failed to fetch database items:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/custom-databases/:id/items - Add a new item
router.post('/:id/items', (req, res) => {
  const userId = req.userId;
  const { id } = req.params;
  const { data } = req.body;

  if (!data || typeof data !== 'object') {
    return res.status(400).json({ error: 'アイテムデータを指定してください' });
  }

  try {
    const dbCheck = db.prepare(`
      SELECT id FROM custom_databases WHERE id = ? AND user_id = ?
    `).get(id, userId);

    if (!dbCheck) {
      return res.status(404).json({ error: 'データベースが見つかりません' });
    }

    const dataJson = JSON.stringify(data);
    const result = db.prepare(`
      INSERT INTO custom_database_items (database_id, user_id, data_json)
      VALUES (?, ?, ?)
    `).run(id, userId, dataJson);

    const created = db.prepare(`
      SELECT * FROM custom_database_items WHERE id = ?
    `).get(result.lastInsertRowid) as any;

    res.status(201).json({
      id: created.id,
      database_id: created.database_id,
      data: JSON.parse(created.data_json || '{}'),
      created_at: created.created_at,
      updated_at: created.updated_at
    });
  } catch (error: any) {
    console.error('Failed to add database item:', error);
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/custom-databases/:id/items/:itemId - Update an item
router.put('/:id/items/:itemId', (req, res) => {
  const userId = req.userId;
  const { id, itemId } = req.params;
  const { data } = req.body;

  if (!data || typeof data !== 'object') {
    return res.status(400).json({ error: 'アイテムデータを指定してください' });
  }

  try {
    const result = db.prepare(`
      UPDATE custom_database_items 
      SET data_json = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ? AND database_id = ? AND user_id = ?
    `).run(JSON.stringify(data), itemId, id, userId);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'アイテムが見つかりません' });
    }

    const updated = db.prepare(`
      SELECT * FROM custom_database_items WHERE id = ?
    `).get(itemId) as any;

    res.json({
      id: updated.id,
      database_id: updated.database_id,
      data: JSON.parse(updated.data_json || '{}'),
      created_at: updated.created_at,
      updated_at: updated.updated_at
    });
  } catch (error: any) {
    console.error('Failed to update database item:', error);
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/custom-databases/:id/bulk-sync - Save full spreadsheet columns & rows atomically
router.put('/:id/bulk-sync', (req, res) => {
  const userId = req.userId;
  const { id } = req.params;
  const { name, description, columns, items, filter_presets, box_config } = req.body;

  try {
    const dbRow = db.prepare(`
      SELECT * FROM custom_databases WHERE id = ? AND user_id = ?
    `).get(id, userId) as any;

    if (!dbRow) {
      return res.status(404).json({ error: 'データベースが見つかりません' });
    }

    const syncTx = db.transaction(() => {
      const updates: string[] = ["updated_at = datetime('now', 'localtime')"];
      const params: any[] = [];
      if (name !== undefined) {
        updates.push('name = ?');
        params.push(String(name).trim() || dbRow.name);
      }
      if (description !== undefined) {
        updates.push('description = ?');
        params.push(String(description));
      }
      if (Array.isArray(columns)) {
        updates.push('columns_json = ?');
        params.push(JSON.stringify(columns));
      }
      if (Array.isArray(filter_presets)) {
        updates.push('filter_presets_json = ?');
        params.push(JSON.stringify(filter_presets));
      }
      if (box_config !== undefined) {
        updates.push('box_config_json = ?');
        params.push(
          JSON.stringify(
            box_config && typeof box_config === 'object' && !Array.isArray(box_config) ? box_config : {}
          )
        );
      }
      params.push(id, userId);
      db.prepare(`UPDATE custom_databases SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`).run(...params);

      if (Array.isArray(items)) {
        const existingRows = db.prepare(`
          SELECT id FROM custom_database_items WHERE database_id = ? AND user_id = ?
        `).all(id, userId) as Array<{ id: number }>;
        const existingIdSet = new Set(existingRows.map(r => r.id));
        const keptIdSet = new Set<number>();

        const updateStmt = db.prepare(`
          UPDATE custom_database_items
          SET data_json = ?, row_order = ?, updated_at = datetime('now', 'localtime')
          WHERE id = ? AND database_id = ? AND user_id = ?
        `);
        const insertStmt = db.prepare(`
          INSERT INTO custom_database_items (database_id, user_id, data_json, row_order)
          VALUES (?, ?, ?, ?)
        `);

        items.forEach((item: any, idx: number) => {
          const dataObj = item && typeof item.data === 'object' && item.data !== null ? item.data : {};
          const dataJson = JSON.stringify(dataObj);
          const itemId = typeof item?.id === 'number' && existingIdSet.has(item.id) ? item.id : null;
          if (itemId !== null) {
            updateStmt.run(dataJson, idx, itemId, id, userId);
            keptIdSet.add(itemId);
          } else {
            const ins = insertStmt.run(id, userId, dataJson, idx);
            keptIdSet.add(Number(ins.lastInsertRowid));
          }
        });

        // Remove rows that were deleted in the spreadsheet
        const deleteStmt = db.prepare(`
          DELETE FROM custom_database_items WHERE id = ? AND database_id = ? AND user_id = ?
        `);
        for (const oldId of existingIdSet) {
          if (!keptIdSet.has(oldId)) {
            deleteStmt.run(oldId, id, userId);
          }
        }
      }
    });

    syncTx();

    const updatedDb = db.prepare(`
      SELECT cd.*,
        (SELECT COUNT(*) FROM custom_database_items cdi WHERE cdi.database_id = cd.id) as item_count
      FROM custom_databases cd
      WHERE cd.id = ?
    `).get(id) as any;

    const savedRows = db.prepare(`
      SELECT * FROM custom_database_items
      WHERE database_id = ? AND user_id = ?
      ORDER BY row_order ASC, id ASC
    `).all(id, userId) as any[];

    res.json({
      database: formatCustomDbRow(updatedDb),
      items: savedRows.map(r => ({
        id: r.id,
        database_id: r.database_id,
        data: JSON.parse(r.data_json || '{}'),
        created_at: r.created_at,
        updated_at: r.updated_at,
      })),
    });
  } catch (error: any) {
    console.error('Failed to bulk sync custom database:', error);
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/custom-databases/:id/items/:itemId - Delete an item
router.delete('/:id/items/:itemId', (req, res) => {
  const userId = req.userId;
  const { id, itemId } = req.params;

  try {
    const result = db.prepare(`
      DELETE FROM custom_database_items
      WHERE id = ? AND database_id = ? AND user_id = ?
    `).run(itemId, id, userId);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'アイテムが見つかりません' });
    }

    res.json({ success: true, message: 'アイテムを削除しました' });
  } catch (error: any) {
    console.error('Failed to delete database item:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
