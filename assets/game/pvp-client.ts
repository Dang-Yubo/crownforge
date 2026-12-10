import type { BattleState } from './battle-types.ts';
import type { ArchonDeck } from './decks.ts';

export interface PvpSessionInfo {
  readonly serverUrl: string;
  readonly code: string;
  readonly token: string;
  readonly side: 'p1' | 'p2';
}

export interface PvpRoomUpdate {
  readonly kind: 'room-update';
  readonly code: string;
  readonly status: 'waiting' | 'playing';
  readonly seq: number;
  readonly myKey: 'p1' | 'p2';
  readonly state: BattleState | null;
}

export function defaultPvpServerUrl(): string {
  const loc = globalThis.location;
  if (!loc) return 'http://127.0.0.1:57590';
  // If already served through our unified PvP + Game Gateway (HTTP 57590 or HTTPS 57591 or any HTTPS proxy/tunnel), use same-origin!
  if (loc.port === '57590' || loc.port === '57591' || loc.protocol === 'https:') {
    return loc.origin;
  }
  const host = loc.hostname || '127.0.0.1';
  return `http://${host}:57590`;
}

export class PvpClient {
  private es: EventSource | null = null;
  public session: PvpSessionInfo | null = null;

  async createRoom(serverUrl: string, deck: ArchonDeck): Promise<PvpSessionInfo> {
    const base = serverUrl.replace(/\/+$/, '');
    const res = await fetch(`${base}/api/room/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deck }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `创建房间失败 (${res.status})`);
    this.session = { serverUrl: base, code: data.code, token: data.token, side: 'p1' };
    return this.session;
  }

  async joinRoom(serverUrl: string, code: string, deck: ArchonDeck): Promise<{ session: PvpSessionInfo; state: BattleState | null }> {
    const base = serverUrl.replace(/\/+$/, '');
    const res = await fetch(`${base}/api/room/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: code.trim().toUpperCase(), deck }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `加入房间失败 (${res.status})`);
    this.session = { serverUrl: base, code: data.code, token: data.token, side: 'p2' };
    return { session: this.session, state: data.state ?? null };
  }

  connectStream(onUpdate: (upd: PvpRoomUpdate) => void, onError: (msg: string) => void): void {
    this.disconnectStream();
    if (!this.session) return;
    const url = `${this.session.serverUrl}/api/room/stream?code=${encodeURIComponent(this.session.code)}&token=${encodeURIComponent(this.session.token)}`;
    const es = new EventSource(url);
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as PvpRoomUpdate;
        onUpdate(parsed);
      } catch {
        // ignore malformed frame
      }
    };
    es.onerror = () => {
      onError('房间连接中断，正在尝试重连...');
    };
    this.es = es;
  }

  async sendAction(cmd: string, val = '', flank?: string): Promise<void> {
    if (!this.session) return;
    const res = await fetch(`${this.session.serverUrl}/api/room/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: this.session.code,
        token: this.session.token,
        cmd,
        val,
        flank,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `操作同步失败 (${res.status})`);
    }
  }

  disconnectStream(): void {
    if (this.es) {
      this.es.close();
      this.es = null;
    }
  }

  leave(): void {
    this.disconnectStream();
    this.session = null;
  }
}
