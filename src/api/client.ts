const API_BASE = '/api';

class ApiClient {
  private async request<T>(url: string, options?: RequestInit): Promise<T> {
    const token = localStorage.getItem('labflow-auth-token');
    
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE}${url}`, {
      headers: {
        ...headers,
        ...options?.headers,
      },
      ...options,
    });

    const parseJsonSafely = async (res: Response): Promise<any> => {
      const text = await res.text();
      if (!text) return undefined;
      try {
        return JSON.parse(text);
      } catch {
        const trimmed = text.trim().toLowerCase();
        if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
          throw new Error(
            'API が JSON ではなく HTML を返しました。バックエンドサーバー（ポート 3001）が古いバージョンで起動中の可能性があります。LabFlow サーバーを再起動してください。 / API returned HTML instead of JSON. Please restart the LabFlow backend server (port 3001).'
          );
        }
        throw new Error(`Invalid JSON response (HTTP ${res.status})`);
      }
    };

    if (!response.ok) {
      // If unauthorized and we're not on the login/register page, clear token and redirect (optional, better handled by AuthContext)
      let errMsg = `HTTP ${response.status}`;
      try {
        const error = await parseJsonSafely(response);
        if (error?.message) errMsg = error.message;
      } catch (parseErr: any) {
        if (parseErr?.message) errMsg = parseErr.message;
      }
      throw new Error(errMsg);
    }

    // Handle 204 No Content
    if (response.status === 204) {
      return undefined as T;
    }

    return (await parseJsonSafely(response)) as T;
  }

  get<T>(url: string): Promise<T> {
    return this.request<T>(url);
  }

  post<T>(url: string, data?: unknown): Promise<T> {
    return this.request<T>(url, {
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  put<T>(url: string, data?: unknown): Promise<T> {
    return this.request<T>(url, {
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  delete<T>(url: string): Promise<T> {
    return this.request<T>(url, {
      method: 'DELETE',
    });
  }

  async upload<T>(url: string, formData: FormData): Promise<T> {
    const token = localStorage.getItem('labflow-auth-token');
    const headers: Record<string, string> = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const response = await fetch(`${API_BASE}${url}`, {
      method: 'POST',
      headers,
      body: formData,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({ message: 'Upload failed' }));
      throw new Error(error.message || `HTTP ${response.status}`);
    }
    return response.json();
  }
}

export const api = new ApiClient();
