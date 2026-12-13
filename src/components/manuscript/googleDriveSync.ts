/**
 * Lightweight browser-side Google Drive API v3 helper using Google Identity Services (GIS).
 * Allows saving & updating manuscript .docx files directly into a Google Drive folder
 * without requiring any backend secret.
 */

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const CLIENT_ID_STORAGE_KEY = 'labflow_gdrive_client_id';

let cachedAccessToken: string | null = null;
let tokenExpiresAt = 0;

export function getSavedGoogleClientId(): string {
  return localStorage.getItem(CLIENT_ID_STORAGE_KEY) || '';
}

export function saveGoogleClientId(clientId: string): void {
  localStorage.setItem(CLIENT_ID_STORAGE_KEY, clientId.trim());
}

export function hasValidGoogleDriveToken(): boolean {
  return Boolean(cachedAccessToken && Date.now() < tokenExpiresAt - 30_000);
}

export function clearGoogleDriveToken(): void {
  cachedAccessToken = null;
  tokenExpiresAt = 0;
}

function loadGisScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((window as any).google?.accounts?.oauth2) {
      resolve();
      return;
    }
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Googleログインスクリプトの読み込みに失敗しました')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Googleログインスクリプトの読み込みに失敗しました（ネットワーク接続を確認してください）'));
    document.head.appendChild(script);
  });
}

export async function requestGoogleDriveAccessToken(clientId: string, interactive = true): Promise<string> {
  if (hasValidGoogleDriveToken() && cachedAccessToken) {
    return cachedAccessToken;
  }
  const cleanId = clientId.trim();
  if (!cleanId) {
    throw new Error('Google OAuth Client ID を入力してください');
  }
  await loadGisScript();
  const googleOAuth = (window as any).google?.accounts?.oauth2;
  if (!googleOAuth) {
    throw new Error('Google Identity Services の初期化に失敗しました');
  }

  return new Promise<string>((resolve, reject) => {
    const client = googleOAuth.initTokenClient({
      client_id: cleanId,
      scope: DRIVE_SCOPE,
      callback: (resp: any) => {
        if (resp?.error) {
          reject(new Error(`Google認証エラー: ${resp.error_description || resp.error}`));
          return;
        }
        if (!resp?.access_token) {
          reject(new Error('アクセストークンを取得できませんでした'));
          return;
        }
        cachedAccessToken = resp.access_token;
        const expiresIn = Number(resp.expires_in) || 3500;
        tokenExpiresAt = Date.now() + expiresIn * 1000;
        resolve(resp.access_token);
      },
      error_callback: (err: any) => {
        reject(new Error(err?.message || 'Googleログインがキャンセルされました'));
      },
    });
    client.requestAccessToken({ prompt: interactive ? 'consent' : '' });
  });
}

async function ensureDriveFolder(token: string, folderName: string): Promise<string> {
  const safeName = (folderName || 'LabFlow_Manuscripts').trim().replace(/'/g, "\\'");
  const query = encodeURIComponent(
    `name='${safeName}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&spaces=drive`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!searchRes.ok) {
    throw new Error(`Google Drive フォルダ検索に失敗しました (HTTP ${searchRes.status})`);
  }
  const searchJson = await searchRes.json();
  if (searchJson.files && searchJson.files.length > 0) {
    return searchJson.files[0].id as string;
  }

  // Create folder if not found
  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName.trim() || 'LabFlow_Manuscripts',
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Google Drive フォルダの作成に失敗しました (HTTP ${createRes.status})`);
  }
  const created = await createRes.json();
  return created.id as string;
}

export async function uploadDocxToGoogleDrive(params: {
  clientId: string;
  folderName: string;
  fileName: string;
  docxBlob: Blob;
  existingFileId?: string;
}): Promise<{ fileId: string; webViewLink?: string }> {
  const token = await requestGoogleDriveAccessToken(params.clientId, !hasValidGoogleDriveToken());
  const folderId = await ensureDriveFolder(token, params.folderName || 'LabFlow_Manuscripts');

  const metadata: Record<string, any> = {
    name: params.fileName.endsWith('.docx') ? params.fileName : `${params.fileName}.docx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
  if (!params.existingFileId) {
    metadata.parents = [folderId];
  }

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', params.docxBlob);

  const isUpdate = Boolean(params.existingFileId);
  const url = isUpdate
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(params.existingFileId!)}?uploadType=multipart&fields=id,webViewLink`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink`;

  let res = await fetch(url, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });

  // If the previously stored fileId was deleted in Drive, recreate cleanly
  if (isUpdate && res.status === 404) {
    const createMeta = { ...metadata, parents: [folderId] };
    const retryForm = new FormData();
    retryForm.append('metadata', new Blob([JSON.stringify(createMeta)], { type: 'application/json' }));
    retryForm.append('file', params.docxBlob);
    res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: retryForm,
      }
    );
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive への保存に失敗しました (HTTP ${res.status}) ${errText}`);
  }

  const data = await res.json();
  return {
    fileId: data.id as string,
    webViewLink: data.webViewLink as string | undefined,
  };
}
