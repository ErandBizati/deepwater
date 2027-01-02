// Lightweight browser WebSocket client for Deepwater multiplayer.

export function normalizeWsUrl(input) {
  const raw = String(input || '').trim();
  const sameOriginProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  if (!raw) return `${sameOriginProto}//${location.host}/ws`;
  if (/^wss?:\/\//i.test(raw)) {
    const u = new URL(raw);
    if (!u.pathname || u.pathname === '/') u.pathname = '/ws';
    return u.toString();
  }
  if (/^https?:\/\//i.test(raw)) {
    const u = new URL(raw);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    if (!u.pathname || u.pathname === '/') u.pathname = '/ws';
    return u.toString();
  }
  // Host or ip[:port]
  const hasPort = /:\d+$/.test(raw);
  const hostPort = hasPort ? raw : `${raw}:${location.port || '4177'}`;
  return `${sameOriginProto}//${hostPort}/ws`;
}

export class NetClient {
  constructor() {
    this.ws = null;
    this.url = '';
    this.connected = false;
    this._listeners = new Map();
  }

  on(event, fn) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return () => this._listeners.get(event)?.delete(fn);
  }

  _emit(event, data) {
    const set = this._listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try { fn(data); } catch (e) { console.error('NetClient handler', event, e); }
    }
  }

  connect(address) {
    this.disconnect();
    this.url = normalizeWsUrl(address);
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws;
      try {
        ws = new WebSocket(this.url);
      } catch (e) {
        reject(e);
        return;
      }
      this.ws = ws;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch {}
          reject(new Error(`Timed out connecting to ${this.url}`));
        }
      }, 7000);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        this.connected = true;
        if (!settled) {
          settled = true;
          resolve(this.url);
        }
        this._emit('open', this.url);
      });

      ws.addEventListener('message', ev => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        this._emit('msg', msg);
      });

      ws.addEventListener('error', err => {
        clearTimeout(timer);
        this._emit('error', err);
        if (!settled) {
          settled = true;
          reject(new Error(`Could not connect to ${this.url}`));
        }
      });

      ws.addEventListener('close', ev => {
        clearTimeout(timer);
        const wasConnected = this.connected;
        this.connected = false;
        if (this.ws === ws) this.ws = null;
        if (!settled) {
          settled = true;
          reject(new Error(`Connection closed (${ev.code})`));
        }
        if (wasConnected) this._emit('close', ev);
      });
    });
  }

  send(obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  disconnect() {
    this.connected = false;
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try { ws.close(1000, 'bye'); } catch {}
    }
  }
}
