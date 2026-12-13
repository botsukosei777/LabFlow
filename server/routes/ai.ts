import { Router } from 'express';
import { GoogleGenAI } from '@google/genai';
import db from '../db/database.js';

const router = Router();

export const GEMINI_MODELS = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (推奨・標準)',
    description: '高速かつバランスの良い標準モデル（論文執筆・ノート整理・文献要約に最適）',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon (高精度・推敲向け)',
    description: 'フロンティア知能＋高速応答（学術英語の精密校正・査読者視点レビュー向け）',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon (最上位推論)',
    description: '最先端の深い科学推論（複雑な考察・クローニング戦略設計向け）',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite (超高速・低コスト)',
    description: '軽量・低コストで日常的な要約や整形に最適',
  },
] as const;

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const ALLOWED_MODEL_IDS = new Set<string>(GEMINI_MODELS.map(m => m.id));

function getUserSetting(userId: number, key: string): string {
  const row = db
    .prepare('SELECT value FROM settings WHERE user_id = ? AND key = ?')
    .get(userId, key) as { value?: string } | undefined;
  return row?.value || '';
}

function setUserSetting(userId: number, key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, user_id, value) VALUES (?, ?, ?) ON CONFLICT(key, user_id) DO UPDATE SET value = excluded.value'
  ).run(key, userId, value);
}

function resolveAiConfig(userId: number, overrideKey?: string, overrideModel?: string): {
  apiKey: string;
  source: 'override' | 'settings' | 'env' | 'none';
  model: string;
} {
  const savedKey = getUserSetting(userId, 'gemini_api_key').trim();
  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  const savedModel = getUserSetting(userId, 'gemini_model').trim();

  let apiKey = '';
  let source: 'override' | 'settings' | 'env' | 'none' = 'none';
  if (overrideKey && overrideKey.trim()) {
    apiKey = overrideKey.trim();
    source = 'override';
  } else if (savedKey) {
    apiKey = savedKey;
    source = 'settings';
  } else if (envKey) {
    apiKey = envKey;
    source = 'env';
  }

  const candidateModel = (overrideModel || savedModel || DEFAULT_MODEL).trim();
  const model = ALLOWED_MODEL_IDS.has(candidateModel) ? candidateModel : DEFAULT_MODEL;

  return { apiKey, source, model };
}

function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 4)}••••••••${key.slice(-4)}`;
}

async function runGeminiInteraction(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  input: string;
  jsonSchema?: Record<string, any>;
}): Promise<string> {
  const client = new GoogleGenAI({ apiKey: params.apiKey });
  const reqBody: any = {
    model: params.model,
    input: params.input,
    system_instruction: params.systemInstruction,
    store: false, // Do not retain unpublished research data on server
  };
  if (params.jsonSchema) {
    reqBody.response_format = {
      type: 'text',
      mime_type: 'application/json',
      schema: params.jsonSchema,
    };
  }
  const interaction = await client.interactions.create(reqBody);
  const text = interaction.output_text || '';
  if (!text.trim()) {
    throw new Error('Gemini API から空の応答が返されました');
  }
  return text.trim();
}

function formatGeminiError(err: any): string {
  const raw = String(err?.message || err || 'Gemini API エラーが発生しました');
  if (/API_KEY_INVALID|API key not valid|401|403/i.test(raw)) {
    return 'Gemini API キーが無効か権限がありません。設定画面で API キーを確認してください。';
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return 'Gemini API の利用上限（レート制限またはクォータ）に達しました。少し待つか、軽量モデル（Gemini 3.5 Flash-Lite）へ切り替えてください。';
  }
  if (/404|not found/i.test(raw)) {
    return `指定されたモデルが見つかりません。設定画面で別モデル（Gemini 4 Hydrogen 等）を選択してお試しください。(${raw.slice(0, 140)})`;
  }
  return raw;
}

// ─── 1. Status & Settings & Connection Test ─────────────────────────────────

router.get('/status', (req, res) => {
  const { apiKey, source, model } = resolveAiConfig(req.userId as number);
  res.json({
    configured: Boolean(apiKey),
    source,
    maskedKey: maskKey(apiKey),
    model,
    models: GEMINI_MODELS,
  });
});

router.post('/settings', (req, res) => {
  try {
    const userId = req.userId as number;
    const { apiKey, clearApiKey, model } = req.body || {};

    if (clearApiKey) {
      setUserSetting(userId, 'gemini_api_key', '');
    } else if (typeof apiKey === 'string' && apiKey.trim()) {
      setUserSetting(userId, 'gemini_api_key', apiKey.trim());
    }

    if (typeof model === 'string' && ALLOWED_MODEL_IDS.has(model.trim())) {
      setUserSetting(userId, 'gemini_model', model.trim());
    }

    const updated = resolveAiConfig(userId);
    res.json({
      configured: Boolean(updated.apiKey),
      source: updated.source,
      maskedKey: maskKey(updated.apiKey),
      model: updated.model,
      models: GEMINI_MODELS,
    });
  } catch (err: any) {
    res.status(500).json({ message: err.message || 'AI設定の保存に失敗しました' });
  }
});

router.post('/test', async (req, res) => {
  try {
    const userId = req.userId as number;
    const { apiKey: draftKey, model: draftModel } = req.body || {};
    const { apiKey, model } = resolveAiConfig(userId, draftKey, draftModel);

    if (!apiKey) {
      return res.status(400).json({
        message: 'Gemini API キーが未設定です。Google AI Studio でキーを取得して入力してください。',
      });
    }

    const reply = await runGeminiInteraction({
      apiKey,
      model,
      systemInstruction: 'Reply briefly in Japanese confirming the connection works.',
      input: 'LabFlow からの接続テストです。「接続成功」と短く返答してください。',
    });

    res.json({ ok: true, model, reply });
  } catch (err: any) {
    res.status(500).json({ ok: false, message: formatGeminiError(err) });
  }
});

// ─── 2. Manuscript Studio AI Assistant ──────────────────────────────────────

router.post('/manuscript', async (req, res) => {
  try {
    const userId = req.userId as number;
    const {
      action = 'polish',
      text = '',
      instruction = '',
      journal = 'Nature',
      wordLimit,
      sectionName = '',
      contextNotes = [],
      contextLiteratures = [],
      model: modelOverride,
    } = req.body || {};

    const { apiKey, model } = resolveAiConfig(userId, undefined, modelOverride);
    if (!apiKey) {
      return res.status(400).json({
        message: 'Gemini API キーが未設定です。「設定 → Gemini AI 設定」から API キーを登録してください。',
      });
    }

    if (action === 'review') {
      const reviewSchema = {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          comments: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                section: { type: 'string' },
                quote: { type: 'string' },
                severity: { type: 'string', enum: ['major', 'minor', 'suggestion'] },
                comment: { type: 'string' },
              },
              required: ['section', 'quote', 'severity', 'comment'],
            },
          },
        },
        required: ['summary', 'comments'],
      };

      const rawJson = await runGeminiInteraction({
        apiKey,
        model,
        systemInstruction:
          'You are a constructive, rigorous peer reviewer for top life-science journals. Respond in Japanese (keep exact English quotes from the manuscript in `quote`). Identify logical gaps, missing controls/statistics, unclear phrasing, and structural improvements.',
        input: `対象ジャーナルスタイル: ${journal}\n対象セクション: ${sectionName || '原稿全体/選択箇所'}\n${
          instruction ? `追加の注目ポイント: ${instruction}\n` : ''
        }\n--- 原稿テキスト ---\n${String(text).slice(0, 18000)}`,
        jsonSchema: reviewSchema,
      });

      const parsed = JSON.parse(rawJson);
      return res.json({ action, model, review: parsed });
    }

    let systemInstruction =
      'You are an expert scientific editor and academic writer specializing in biology and life sciences. Produce publication-ready prose without hallucinating experimental numbers or citations. Output clean text ready to insert directly into the manuscript (no unnecessary preamble).';
    let userPrompt = '';

    if (action === 'polish') {
      userPrompt = `以下の論文テキストを、${journal} 誌レベルの洗練された学術英語（日本語原文の場合は自然で精密な学術日本語、あるいは指定に従う）に校正・リライトしてください。数値・事実・引用ラベルは改変しないでください。\n${
        instruction ? `追加指示: ${instruction}\n` : ''
      }\n--- 対象テキスト ---\n${text}`;
    } else if (action === 'jp_to_en') {
      userPrompt = `以下の日本語メモ／ドラフトを、${journal} 誌のスタイルに適した自然で説得力のある学術英語の論文段落へ変換してください。セクション: ${
        sectionName || '本文'
      }\n${instruction ? `追加指示: ${instruction}\n` : ''}\n--- 日本語メモ ---\n${text}`;
    } else if (action === 'compress') {
      userPrompt = `以下のテキストの科学的な主張・数値・重要情報を損なわずに、簡潔に圧縮してください。${
        wordLimit ? `目標上限: 約 ${wordLimit} words 以内。` : '約 25〜35% 程度スリム化してください。'
      }\n${instruction ? `追加指示: ${instruction}\n` : ''}\n--- 対象テキスト ---\n${text}`;
    } else if (action === 'draft_with_context') {
      const notesBlock = Array.isArray(contextNotes) && contextNotes.length > 0
        ? contextNotes
            .map((n: any, idx: number) => `[実験ノート ${idx + 1}: ${n.title}]\n${String(n.content || '').slice(0, 2200)}`)
            .join('\n\n')
        : '';
      const litsBlock = Array.isArray(contextLiteratures) && contextLiteratures.length > 0
        ? contextLiteratures
            .map(
              (l: any, idx: number) =>
                `[文献 ${idx + 1}: ${l.authors || ''} (${l.year || ''}) ${l.title || ''}]\nAbstract: ${String(
                  l.abstract || l.notes || ''
                ).slice(0, 1200)}`
            )
            .join('\n\n')
        : '';
      userPrompt = `以下の LabFlow 内の実験ノート・文献情報を根拠として、${journal} 誌向けの論文セクション（${
        sectionName || '本文'
      }）の下書きを作成してください。記載されていない数値や文献は捏造せず、必要に応じて [要確認] や (Author, Year) 形式で明示してください。\n\n指示: ${
        instruction || '実験結果と背景文献を統合した明確な学術英語ドラフトを作成してください。'
      }\n${text ? `\n--- 現在のドラフト/メモ ---\n${text}\n` : ''}${
        notesBlock ? `\n--- 参照実験ノート ---\n${notesBlock}\n` : ''
      }${litsBlock ? `\n--- 参照文献 ---\n${litsBlock}\n` : ''}`;
    } else {
      userPrompt = `${instruction || '以下の文章を改善してください。'}\n\n--- 対象テキスト ---\n${text}`;
    }

    const resultText = await runGeminiInteraction({
      apiKey,
      model,
      systemInstruction,
      input: userPrompt,
    });

    res.json({ action, model, text: resultText });
  } catch (err: any) {
    res.status(500).json({ message: formatGeminiError(err) });
  }
});

// ─── 3. Experiment Notebook & Documents AI Assistant ────────────────────────

router.post('/notebook', async (req, res) => {
  try {
    const userId = req.userId as number;
    const { action = 'organize', title = '', content = '', instruction = '', model: modelOverride } = req.body || {};
    const { apiKey, model } = resolveAiConfig(userId, undefined, modelOverride);

    if (!apiKey) {
      return res.status(400).json({
        message: 'Gemini API キーが未設定です。「設定 → Gemini AI 設定」から API キーを登録してください。',
      });
    }

    const systemInstruction =
      'You are an experienced wet-lab research assistant helping organize laboratory notebooks in clean GitHub-Flavored Markdown (Japanese by default unless the input is predominantly English). Never fabricate experimental values or observations.';

    let prompt = '';
    if (action === 'organize') {
      prompt = `以下の実験ノートを、見やすく再現性の高い Markdown 形式（## 目的 / ## 条件・試薬 / ## 結果 / ## 考察 / ## 次回アクション）に整理・整形してください。元の数値・試薬名・画像リンク（![...](...)）は削除せず必ず保持してください。\n\nタイトル: ${title}\n${
        instruction ? `追加指示: ${instruction}\n` : ''
      }\n--- 元のノート ---\n${String(content).slice(0, 20000)}`;
    } else if (action === 'summarize') {
      prompt = `以下の実験ノート／研究ノートの要点を簡潔に要約し、「主な結果」「課題・注意点」「次のアクション（チェックリスト）」を Markdown でまとめてください。\n\nタイトル: ${title}\n${
        instruction ? `追加指示: ${instruction}\n` : ''
      }\n--- ノート内容 ---\n${String(content).slice(0, 20000)}`;
    } else if (action === 'protocol_checklist') {
      prompt = `以下の実験手順・メモから、ラボベンチでそのまま使える実行用チェックリスト（- [ ] 形式）と、各ステップの概算所要時間・注意点・事前準備リストを Markdown で作成してください。\n\nタイトル: ${title}\n${
        instruction ? `追加指示: ${instruction}\n` : ''
      }\n--- 手順・メモ ---\n${String(content).slice(0, 20000)}`;
    } else {
      prompt = `${instruction || '以下の実験ノートを改善してください。'}\n\nタイトル: ${title}\n--- 内容 ---\n${String(
        content
      ).slice(0, 20000)}`;
    }

    const text = await runGeminiInteraction({
      apiKey,
      model,
      systemInstruction,
      input: prompt,
    });

    res.json({ action, model, text });
  } catch (err: any) {
    res.status(500).json({ message: formatGeminiError(err) });
  }
});

// ─── 4. Literature Structured Summary Assistant ─────────────────────────────

router.post('/literature', async (req, res) => {
  try {
    const userId = req.userId as number;
    const {
      title = '',
      authors = '',
      journal = '',
      year = '',
      doi = '',
      abstract = '',
      notes = '',
      researchFocus = '',
      model: modelOverride,
    } = req.body || {};

    const { apiKey, model } = resolveAiConfig(userId, undefined, modelOverride);
    if (!apiKey) {
      return res.status(400).json({
        message: 'Gemini API キーが未設定です。「設定 → Gemini AI 設定」から API キーを登録してください。',
      });
    }

    const prompt = `以下の学術論文情報をもとに、研究者が素早く本質を把握できる構造化要約を日本語 Markdown で作成してください。
含める項目:
1. **一言まとめ（Core Takeaway）**
2. **背景・リサーチクエスチョン**
3. **主な手法・モデル系**
4. **主要な発見（箇条書き）**
5. **限界点・今後の課題 / 自分の研究への応用ヒント**${researchFocus ? `（特に「${researchFocus}」の観点から）` : ''}

※記載されていない実験結果や数値は推測せず、与えられた情報から正確にまとめてください。

タイトル: ${title}
著者: ${authors}
ジャーナル/年: ${journal} (${year})
DOI: ${doi}
Abstract:
${abstract || '(アブストラクト未登録)'}
既存メモ:
${notes || '(なし)'}`;

    const text = await runGeminiInteraction({
      apiKey,
      model,
      systemInstruction:
        'You are a scientific literature analyst who summarizes papers clearly and accurately in Japanese Markdown without fabricating claims.',
      input: prompt,
    });

    res.json({ model, text });
  } catch (err: any) {
    res.status(500).json({ message: formatGeminiError(err) });
  }
});

// ─── 5. DNA / Protein Viewer Scientific Advisor ─────────────────────────────

router.post('/sequence', async (req, res) => {
  try {
    const userId = req.userId as number;
    const {
      mode = 'cloning_strategy',
      question = '',
      sequenceContext = {},
      model: modelOverride,
    } = req.body || {};

    const { apiKey, model } = resolveAiConfig(userId, undefined, modelOverride);
    if (!apiKey) {
      return res.status(400).json({
        message: 'Gemini API キーが未設定です。「設定 → Gemini AI 設定」から API キーを登録してください。',
      });
    }

    const ctxSummary = JSON.stringify(sequenceContext, null, 2).slice(0, 12000);
    let taskGuide = '';
    if (mode === 'primer_troubleshoot') {
      taskGuide =
        '現在設計中または登録済みのプライマー（Tm・GC・ヘアピン・ダイマー・オーバーハング）を診断し、PCR成功確率を上げる具体的な改善案（長さ調整、アニーリング温度、タッチダウンPCR、オーバーハング設計など）を提案してください。';
    } else if (mode === 'cloning_strategy') {
      taskGuide =
        'この配列（プラスミド/DNA）に対する最適なクローニング戦略（Golden Gate BsaI/BbsI、Gibson Assembly、制限酵素ライゲーションなど）を、切断サイト状況やアノテーションを踏まえて実践的なステップで提案してください。';
    } else if (mode === 'construct_review') {
      taskGuide =
        'このコンストラクト／タンパク質配列の構成（プロモーター・CDS・タグ・ターミネーター・フレーム整合性・内部のBsaI/BbsIサイト有無・発現上の注意点など）を分子生物学の専門家視点でレビューしてください。';
    } else {
      taskGuide = 'ユーザーの質問に対して、以下の配列コンテキストを踏まえて的確に回答してください。';
    }

    const text = await runGeminiInteraction({
      apiKey,
      model,
      systemInstruction:
        'You are a senior molecular biologist and cloning specialist (familiar with Golden Gate MoClo BsaI/BbsI, Gibson Assembly, Arabidopsis/wheat plant transformation, and protein expression). Respond clearly in Japanese Markdown.',
      input: `${taskGuide}\n${question ? `\nユーザーの質問・要望:\n${question}\n` : ''}\n--- 現在の配列コンテキスト ---\n${ctxSummary}`,
    });

    res.json({ mode, model, text });
  } catch (err: any) {
    res.status(500).json({ message: formatGeminiError(err) });
  }
});

export default router;
