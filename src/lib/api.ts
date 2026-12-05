const TOKEN_KEY = 'crowdguard_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) msg = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
    } catch {
      // ignore parse error
    }
    throw new Error(msg);
  }

  return res.json();
}

export function speakInstruction(text: string): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.98;
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function statusColorMeta(status: string) {
  switch (status?.toLowerCase()) {
    case 'red':
      return {
        label: 'Critical',
        badge: 'bg-red-500/20 text-red-300 border-red-500/40',
        dot: 'bg-red-500',
        hex: '#ef4444',
        text: 'text-red-400',
      };
    case 'orange':
      return {
        label: 'High',
        badge: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
        dot: 'bg-orange-500',
        hex: '#f97316',
        text: 'text-orange-400',
      };
    case 'yellow':
      return {
        label: 'Moderate',
        badge: 'bg-amber-400/20 text-amber-300 border-amber-400/40',
        dot: 'bg-amber-400',
        hex: '#eab308',
        text: 'text-amber-300',
      };
    default:
      return {
        label: 'Low',
        badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
        dot: 'bg-emerald-500',
        hex: '#10b981',
        text: 'text-emerald-400',
      };
  }
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}
