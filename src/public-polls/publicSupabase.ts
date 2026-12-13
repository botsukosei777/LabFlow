import { createClient, SupabaseClient } from '@supabase/supabase-js';

export interface PublicPollOption {
  id: string;
  poll_id: string;
  text: string;
  order_index: number;
}

export interface PublicPollVote {
  id: string;
  poll_id: string;
  voter_name: string;
  answers: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export interface PublicPollData {
  id: string;
  title: string;
  description: string;
  type: 'schedule' | 'survey';
  status: 'open' | 'closed';
  deadline: string | null;
  settings: {
    timeStart?: string;
    timeEnd?: string;
    intervalMin?: number;
    creatorName?: string;
    [key: string]: any;
  };
  created_at: string;
  updated_at: string;
  options: PublicPollOption[];
  votes: PublicPollVote[];
}

const STORAGE_URL_KEY = 'labflow-public-supabase-url';
const STORAGE_ANON_KEY = 'labflow-public-supabase-key';

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = '';

export function getPublicSupabaseConfig(): { url: string; anonKey: string; sitePasscodeEnv: string } {
  const params = new URLSearchParams(window.location.search);
  const paramUrl = params.get('sb_url');
  const paramKey = params.get('sb_key');

  if (paramUrl && paramKey) {
    localStorage.setItem(STORAGE_URL_KEY, paramUrl);
    localStorage.setItem(STORAGE_ANON_KEY, paramKey);
  }

  const envUrl = (import.meta as any).env?.VITE_SUPABASE_URL || '';
  const envKey = (import.meta as any).env?.VITE_SUPABASE_PUBLISHABLE_KEY || '';
  const sitePasscodeEnv = (import.meta as any).env?.VITE_PUBLIC_SITE_PASSCODE || '';

  const url = localStorage.getItem(STORAGE_URL_KEY) || envUrl || '';
  const anonKey = localStorage.getItem(STORAGE_ANON_KEY) || envKey || '';

  return { url: url.trim(), anonKey: anonKey.trim(), sitePasscodeEnv: sitePasscodeEnv.trim() };
}

export function savePublicSupabaseConfig(url: string, anonKey: string) {
  if (url.trim()) localStorage.setItem(STORAGE_URL_KEY, url.trim());
  else localStorage.removeItem(STORAGE_URL_KEY);

  if (anonKey.trim()) localStorage.setItem(STORAGE_ANON_KEY, anonKey.trim());
  else localStorage.removeItem(STORAGE_ANON_KEY);

  cachedClient = null;
  cachedConfigKey = '';
}

export function getPublicSupabaseClient(): SupabaseClient | null {
  const { url, anonKey } = getPublicSupabaseConfig();
  if (!url || !anonKey) return null;

  const key = `${url}::${anonKey}`;
  if (!cachedClient || cachedConfigKey !== key) {
    cachedClient = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedConfigKey = key;
  }
  return cachedClient;
}
