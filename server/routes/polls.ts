import { Router, Request, Response } from 'express';
import db from '../db/database.js';
import { getSupabase, getSupabaseAdmin, isSupabaseEnabled } from '../db/supabase.js';

const router = Router();

// GET /api/polls
router.get('/', (req: Request, res: Response) => {
  try {
    const allPolls = db.prepare(`
      SELECT DISTINCT p.* 
      FROM polls p
      LEFT JOIN poll_votes pv ON p.id = pv.poll_id
      WHERE p.user_id = ? OR pv.user_id = ?
      ORDER BY p.created_at DESC
    `).all(req.userId, req.userId) as any[];

    res.json(allPolls.map(p => ({
      ...p,
      settings: typeof p.settings === 'string' ? JSON.parse(p.settings || '{}') : (p.settings || {})
    })));
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/polls/:id
router.get('/:id', (req: Request, res: Response) => {
  try {
    const poll = db.prepare('SELECT * FROM polls WHERE id = ?').get(req.params.id) as any;
    if (!poll) return res.status(404).json({ message: 'Poll not found' });
    
    const options = db.prepare('SELECT * FROM poll_options WHERE poll_id = ? ORDER BY order_index ASC, id ASC').all(req.params.id) as any[];
    const votes = db.prepare('SELECT * FROM poll_votes WHERE poll_id = ?').all(req.params.id) as any[];
    
    res.json({
      ...poll,
      settings: JSON.parse(poll.settings || '{}'),
      options,
      votes: votes.map(v => ({ ...v, answers: JSON.parse(v.answers || '{}') }))
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/polls
router.post('/', (req: Request, res: Response) => {
  const { title, description, type, deadline, settings, options } = req.body;
  try {
    const insertPoll = db.prepare(`
      INSERT INTO polls (user_id, title, description, type, deadline, settings, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'))
    `);
    
    const info = insertPoll.run(req.userId, title, description || '', type, deadline || null, JSON.stringify(settings || {}));
    const pollId = Number(info.lastInsertRowid);
    
    if (options && Array.isArray(options)) {
      const insertOption = db.prepare(`
        INSERT INTO poll_options (poll_id, text, order_index, created_at)
        VALUES (?, ?, ?, datetime('now', 'localtime'))
      `);
      
      const insertMany = db.transaction((opts: any[]) => {
        opts.forEach((opt, idx) => {
          const text = typeof opt === 'string' ? opt : opt?.text;
          if (text) {
            insertOption.run(pollId, text, idx);
          }
        });
      });
      
      insertMany(options);
    }
    
    res.status(201).json({ id: pollId });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/polls/:id/options
router.post('/:id/options', (req: Request, res: Response) => {
  const { options } = req.body;
  const pollId = req.params.id;
  try {
    const poll = db.prepare('SELECT id FROM polls WHERE id = ? AND user_id = ?').get(pollId, req.userId);
    if (!poll) return res.status(403).json({ message: 'Unauthorized' });
    
    if (options && Array.isArray(options)) {
      const existingOptions = db.prepare('SELECT max(order_index) as maxIdx FROM poll_options WHERE poll_id = ?').get(pollId) as any;
      let startIdx = (existingOptions?.maxIdx ?? -1) + 1;
      
      const insertOption = db.prepare(`
        INSERT INTO poll_options (poll_id, text, order_index, created_at)
        VALUES (?, ?, ?, datetime('now', 'localtime'))
      `);
      
      const insertMany = db.transaction((opts: any[]) => {
        opts.forEach((opt) => {
          const text = typeof opt === 'string' ? opt : opt?.text;
          if (text) {
            insertOption.run(pollId, text, startIdx++);
          }
        });
      });
      insertMany(options);
    }
    res.json({ message: 'Options added' });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/polls/:id/vote
router.post('/:id/vote', (req: Request, res: Response) => {
  const { voter_name, answers } = req.body;
  const pollId = req.params.id;
  
  try {
    const existing = db.prepare('SELECT id FROM poll_votes WHERE poll_id = ? AND user_id = ?').get(pollId, req.userId) as any;
    
    if (existing) {
      db.prepare(`
        UPDATE poll_votes 
        SET voter_name = ?, answers = ?, updated_at = datetime('now', 'localtime') 
        WHERE id = ?
      `).run(voter_name, JSON.stringify(answers || {}), existing.id);
    } else {
      db.prepare(`
        INSERT INTO poll_votes (poll_id, user_id, voter_name, answers, created_at, updated_at)
        VALUES (?, ?, ?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'))
      `).run(pollId, req.userId, voter_name, JSON.stringify(answers || {}));
    }
    
    res.json({ message: 'Vote recorded' });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// PUT /api/polls/:id/settings
router.put('/:id/settings', (req: Request, res: Response) => {
  const { settings } = req.body;
  const pollId = req.params.id;
  try {
    const poll = db.prepare('SELECT id FROM polls WHERE id = ? AND user_id = ?').get(pollId, req.userId);
    if (!poll) return res.status(403).json({ message: 'Unauthorized' });
    
    db.prepare(`UPDATE polls SET settings = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`).run(JSON.stringify(settings || {}), pollId);
    res.json({ message: 'Settings updated' });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// PUT /api/polls/:id/status
router.put('/:id/status', (req: Request, res: Response) => {
  const { status } = req.body;
  const pollId = req.params.id;
  try {
    const poll = db.prepare('SELECT id FROM polls WHERE id = ? AND user_id = ?').get(pollId, req.userId);
    if (!poll) return res.status(403).json({ message: 'Unauthorized' });
    if (status !== 'open' && status !== 'closed') {
      return res.status(400).json({ message: 'Invalid status' });
    }
    db.prepare(`UPDATE polls SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`).run(status, pollId);
    res.json({ message: 'Status updated', status });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/polls/:id/publish-public
// Publishes a local poll to Supabase public_polls with a password for external access (GitHub Pages / Web)
router.post('/:id/publish-public', async (req: Request, res: Response) => {
  try {
    if (!isSupabaseEnabled()) {
      return res.status(503).json({ message: 'Supabaseが設定されていません（.envのSUPABASE_URL / SUPABASE_PUBLISHABLE_KEYを確認してください）' });
    }
    const supabase = getSupabaseAdmin() || getSupabase();
    if (!supabase) {
      return res.status(503).json({ message: 'Supabase client is unavailable' });
    }

    const localId = req.params.id;
    const { password, sitePasscode, publicBaseUrl } = req.body;
    const cleanPassword = String(password || '').trim();
    if (!cleanPassword) {
      return res.status(400).json({ message: 'パスワードを入力してください' });
    }

    const localPoll = db.prepare('SELECT * FROM polls WHERE id = ? AND user_id = ?').get(localId, req.userId) as any;
    if (!localPoll) return res.status(404).json({ message: 'Poll not found' });

    const localOptions = db.prepare('SELECT * FROM poll_options WHERE poll_id = ? ORDER BY order_index ASC, id ASC').all(localId) as any[];
    const localVotes = db.prepare('SELECT * FROM poll_votes WHERE poll_id = ?').all(localId) as any[];
    const currentSettings = JSON.parse(localPoll.settings || '{}');

    // Strip local-only secret fields before sending settings to public cloud
    const cloudSettings = { ...currentSettings };
    delete cloudSettings.public_password;
    delete cloudSettings.public_base_url;

    const optionTexts = localOptions.map(o => o.text);
    let publicPollId = localPoll.public_id;

    if (!publicPollId) {
      const { data: createdId, error: createErr } = await supabase.rpc('create_public_poll', {
        p_title: localPoll.title,
        p_description: localPoll.description || '',
        p_type: localPoll.type || 'schedule',
        p_deadline: localPoll.deadline || null,
        p_settings: cloudSettings,
        p_options: optionTexts,
        p_password: cleanPassword,
        p_site_passcode: sitePasscode || null
      });

      if (createErr) {
        if (createErr.message?.includes('create_public_poll')) {
          return res.status(500).json({
            message: 'Supabaseに公開投票用関数が未登録です。supabase/migrations/012_public_polls.sql をSupabaseのSQL Editorで実行してください。'
          });
        }
        throw createErr;
      }
      publicPollId = createdId;
    } else {
      const { error: updateErr } = await supabase.rpc('update_public_poll', {
        p_poll_id: publicPollId,
        p_password: cleanPassword,
        p_title: localPoll.title,
        p_description: localPoll.description || '',
        p_status: localPoll.status || 'open',
        p_deadline: localPoll.deadline || null,
        p_settings: cloudSettings,
        p_options: optionTexts
      });
      if (updateErr) throw updateErr;
    }

    // Push existing local votes
    for (const v of localVotes) {
      if (v.voter_name) {
        await supabase.rpc('submit_public_vote', {
          p_poll_id: publicPollId,
          p_password: cleanPassword,
          p_voter_name: v.voter_name,
          p_answers: JSON.parse(v.answers || '{}')
        });
      }
    }

    const updatedSettings = {
      ...currentSettings,
      public_password: cleanPassword,
      ...(publicBaseUrl ? { public_base_url: publicBaseUrl } : {})
    };

    db.prepare(`
      UPDATE polls
      SET public_id = ?, settings = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(publicPollId, JSON.stringify(updatedSettings), localId);

    res.status(201).json({
      public_id: publicPollId,
      password: cleanPassword
    });
  } catch (error: any) {
    console.error('Error publishing public poll:', error);
    res.status(500).json({ message: error.message || 'Failed to publish poll' });
  }
});

// POST /api/polls/:id/sync-public
// Syncs options/settings and external votes between local poll and Supabase public_polls
router.post('/:id/sync-public', async (req: Request, res: Response) => {
  try {
    if (!isSupabaseEnabled()) {
      return res.status(503).json({ message: 'Supabase is not configured' });
    }
    const supabase = getSupabaseAdmin() || getSupabase();
    if (!supabase) {
      return res.status(503).json({ message: 'Supabase client is unavailable' });
    }

    const localId = req.params.id;
    const localPoll = db.prepare('SELECT * FROM polls WHERE id = ?').get(localId) as any;
    if (!localPoll || !localPoll.public_id) {
      return res.status(400).json({ message: 'This poll is not published externally' });
    }

    const settings = JSON.parse(localPoll.settings || '{}');
    const password = String(req.body?.password || settings.public_password || '').trim();
    if (!password) {
      return res.status(400).json({ message: '公開パスワードが見つかりません' });
    }

    // 1. Push creator's latest options & settings to cloud first if creator
    const isCreator = localPoll.user_id === req.userId;
    if (isCreator) {
      const localOptions = db.prepare('SELECT * FROM poll_options WHERE poll_id = ? ORDER BY order_index ASC, id ASC').all(localId) as any[];
      const cloudSettings = { ...settings };
      delete cloudSettings.public_password;
      delete cloudSettings.public_base_url;

      await supabase.rpc('update_public_poll', {
        p_poll_id: localPoll.public_id,
        p_password: password,
        p_title: localPoll.title,
        p_description: localPoll.description || '',
        p_status: localPoll.status || 'open',
        p_deadline: localPoll.deadline || null,
        p_settings: cloudSettings,
        p_options: localOptions.map(o => o.text)
      }).catch(err => console.warn('Could not push poll metadata update:', err));
    }

    // 2. Push current user's own local vote if present
    const myLocalVote = db.prepare('SELECT * FROM poll_votes WHERE poll_id = ? AND user_id = ?').get(localId, req.userId) as any;
    if (myLocalVote && myLocalVote.voter_name) {
      await supabase.rpc('submit_public_vote', {
        p_poll_id: localPoll.public_id,
        p_password: password,
        p_voter_name: myLocalVote.voter_name,
        p_answers: JSON.parse(myLocalVote.answers || '{}')
      }).catch(err => console.warn('Could not push local vote:', err));
    }

    // 3. Pull cloud poll + external votes
    const { data: cloudData, error: fetchErr } = await supabase.rpc('get_public_poll', {
      p_poll_id: localPoll.public_id,
      p_password: password
    });

    if (fetchErr) throw fetchErr;

    const cloudVotes = Array.isArray(cloudData?.votes) ? cloudData.votes : [];
    const localVotes = db.prepare('SELECT * FROM poll_votes WHERE poll_id = ?').all(localId) as any[];
    let updatedCount = 0;

    const syncTransaction = db.transaction(() => {
      for (const cv of cloudVotes) {
        const existing = localVotes.find(lv => lv.voter_name === cv.voter_name);
        if (!existing) {
          db.prepare(`
            INSERT INTO poll_votes (poll_id, user_id, voter_name, answers, created_at, updated_at)
            VALUES (?, NULL, ?, ?, ?, ?)
          `).run(
            localId,
            cv.voter_name,
            JSON.stringify(cv.answers || {}),
            cv.created_at || new Date().toISOString(),
            cv.updated_at || new Date().toISOString()
          );
          updatedCount++;
        } else {
          const localTime = new Date(existing.updated_at).getTime() || 0;
          const cloudTime = new Date(cv.updated_at).getTime() || 0;
          const existingAnswersStr = existing.answers || '{}';
          const cloudAnswersStr = JSON.stringify(cv.answers || {});
          if (cloudTime >= localTime && existingAnswersStr !== cloudAnswersStr) {
            db.prepare(`
              UPDATE poll_votes SET answers = ?, updated_at = ? WHERE id = ?
            `).run(cloudAnswersStr, cv.updated_at || new Date().toISOString(), existing.id);
            updatedCount++;
          }
        }
      }
    });

    syncTransaction();

    res.json({
      message: 'Public poll synced successfully',
      updatedCount,
      totalVotes: cloudVotes.length
    });
  } catch (error: any) {
    console.error('Error syncing public poll:', error);
    res.status(500).json({ message: error.message || 'Failed to sync public poll' });
  }
});

// DELETE /api/polls/:id/publish-public
router.delete('/:id/publish-public', async (req: Request, res: Response) => {
  try {
    const localId = req.params.id;
    const localPoll = db.prepare('SELECT * FROM polls WHERE id = ? AND user_id = ?').get(localId, req.userId) as any;
    if (!localPoll) return res.status(404).json({ message: 'Poll not found' });

    if (localPoll.public_id && isSupabaseEnabled()) {
      const adminSupabase = getSupabaseAdmin();
      if (adminSupabase) {
        await adminSupabase.from('public_polls').delete().eq('id', localPoll.public_id).catch(() => null);
      }
    }

    const currentSettings = JSON.parse(localPoll.settings || '{}');
    delete currentSettings.public_password;

    db.prepare(`
      UPDATE polls SET public_id = NULL, settings = ?, updated_at = datetime('now', 'localtime') WHERE id = ?
    `).run(JSON.stringify(currentSettings), localId);

    res.json({ message: 'Unpublished successfully' });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// DELETE /api/polls/:id/options/:optionId
router.delete('/:id/options/:optionId', (req: Request, res: Response) => {
  const pollId = req.params.id;
  const optionId = req.params.optionId;
  try {
    const poll = db.prepare('SELECT id FROM polls WHERE id = ? AND user_id = ?').get(pollId, req.userId);
    if (!poll) return res.status(403).json({ message: 'Unauthorized' });
    
    db.prepare('DELETE FROM poll_options WHERE id = ? AND poll_id = ?').run(optionId, pollId);
    res.status(204).send();
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

// DELETE /api/polls/:id
router.delete('/:id', (req: Request, res: Response) => {
  try {
    db.prepare('DELETE FROM polls WHERE id = ?').run(req.params.id);
    res.status(204).send();
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

export default router;

