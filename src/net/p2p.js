// Serverless WebRTC P2P transport using public WebTorrent signaling trackers + local /ws fallback.
// Zero npm dependencies; gameplay traffic flows directly host <-> guest over RTCDataChannel.

export const PUBLIC_TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.webtorrent.dev',
];

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const CHUNK_SIZE = 14000;

export function normalizeCode(input) {
  return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function formatCode(code) {
  const c = normalizeCode(code);
  return c.length === 6 ? `${c.slice(0, 3)} ${c.slice(3)}` : c;
}

export function codeToInfoHash(code) {
  const clean = normalizeCode(code).padStart(6, '0');
  return ('dwv7room' + clean).padEnd(20, '0').slice(0, 20);
}

function makePeerId(role = 'G') {
  const rand = Math.random().toString(36).slice(2, 12).toUpperCase().padEnd(10, '0');
  return `DW-${role}-${rand}`.padEnd(20, '0').slice(0, 20);
}

function localSignalUrl() {
  if (typeof location === 'undefined' || !location.host) return null;
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return null;
  const h = location.hostname;
  const isLocal = h === 'localhost' || h === '127.0.0.1' || /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(h);
  if (!isLocal) return null;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/ws`;
}

function relayList() {
  const list = [];
  const local = localSignalUrl();
  if (local) list.push({ url: local, isLocal: true });
  for (const url of PUBLIC_TRACKERS) list.push({ url, isLocal: false });
  return list;
}

function waitIceComplete(pc, timeoutMs = 1800) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise(resolve => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      pc.removeEventListener('icegatheringstatechange', onChange);
      clearTimeout(timer);
      resolve();
    };
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

function sendJsonChannel(dc, obj) {
  if (!dc || dc.readyState !== 'open') return false;
  const raw = JSON.stringify(obj);
  if (raw.length <= CHUNK_SIZE) {
    try { dc.send(raw); return true; } catch { return false; }
  }
  const mid = Math.random().toString(36).slice(2, 8);
  const total = Math.ceil(raw.length / CHUNK_SIZE);
  try {
    for (let i = 0; i < total; i++) {
      dc.send(JSON.stringify({ _dwChunk: mid, i, n: total, d: raw.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE) }));
    }
    return true;
  } catch {
    return false;
  }
}

function makeChunkAssembler(onJson) {
  const pending = new Map();
  return data => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg && msg._dwChunk) {
      let entry = pending.get(msg._dwChunk);
      if (!entry) {
        entry = { parts: new Array(msg.n), got: 0, n: msg.n };
        pending.set(msg._dwChunk, entry);
      }
      if (entry.parts[msg.i] === undefined) {
        entry.parts[msg.i] = msg.d;
        entry.got++;
      }
      if (entry.got >= entry.n) {
        pending.delete(msg._dwChunk);
        try { onJson(JSON.parse(entry.parts.join(''))); } catch {}
      }
      return;
    }
    onJson(msg);
  };
}

export class P2PHost {
  /**
   * @param {string} code
   * @param {{ onPeerOpen, onPeerMessage, onPeerClose, onSignalStatus }} handlers
   */
  constructor(code, handlers = {}) {
    this.code = normalizeCode(code);
    this.infoHash = codeToInfoHash(this.code);
    this.peerId = makePeerId('H');
    this.handlers = handlers;
    this.sockets = []; // { ws, isLocal, open }
    this.peers = new Map(); // remotePeerId -> { pc, dc, open }
    this._seenOffers = new Map(); // `${remotePeerId}:${offerId}` -> ts
    this._announceTimer = null;
    this._closed = false;
  }

  start() {
    this.handlers.onSignalStatus?.('connecting');
    for (const entry of relayList()) {
      this._connectRelay(entry);
    }
    this._announceTimer = setInterval(() => this._reannounceAll(), 55000);
  }

  _updateStatus() {
    if (this._closed) return;
    const anyPublic = this.sockets.some(s => s.open && !s.isLocal);
    const anyLocal = this.sockets.some(s => s.open && s.isLocal);
    if (anyPublic) this.handlers.onSignalStatus?.('online');
    else if (anyLocal) this.handlers.onSignalStatus?.('local');
    else this.handlers.onSignalStatus?.('connecting');
  }

  _connectRelay(entry) {
    let ws;
    try {
      ws = new WebSocket(entry.url);
    } catch {
      return;
    }
    const rec = { ws, isLocal: entry.isLocal, open: false };
    let everOpened = false;
    this.sockets.push(rec);

    ws.addEventListener('open', () => {
      if (this._closed) { try { ws.close(); } catch {} return; }
      everOpened = true;
      rec.open = true;
      this._announce(ws);
      this._updateStatus();
    });

    ws.addEventListener('message', ev => {
      if (this._closed) return;
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.offer && msg.peer_id && msg.peer_id !== this.peerId) {
        this._handleOffer(ws, msg);
      }
    });

    ws.addEventListener('close', () => {
      rec.open = false;
      this._updateStatus();
      if (entry.isLocal && !everOpened) return;
      if (!this._closed) {
        setTimeout(() => {
          if (this._closed) return;
          const idx = this.sockets.indexOf(rec);
          if (idx >= 0) this.sockets.splice(idx, 1);
          this._connectRelay(entry);
        }, entry.isLocal ? 3000 : 5000);
      }
    });

    ws.addEventListener('error', () => {
      rec.open = false;
    });
  }

  _announce(ws) {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify({
        action: 'announce',
        info_hash: this.infoHash,
        peer_id: this.peerId,
        numwant: 10,
        uploaded: 0,
        downloaded: 0,
        left: 1,
      }));
    } catch {}
  }

  _reannounceAll() {
    for (const s of this.sockets) {
      if (s.open) this._announce(s.ws);
    }
  }

  async _handleOffer(ws, msg) {
    const remoteId = msg.peer_id;
    const offerId = msg.offer_id || 'o1';
    const key = `${remoteId}:${offerId}`;
    const existingTs = this._seenOffers.get(key);
    if (existingTs && Date.now() - existingTs < 15000) return;
    this._seenOffers.set(key, Date.now());

    // Replace stale peer connection from same remoteId if not open
    const prev = this.peers.get(remoteId);
    if (prev?.open) return;
    if (prev) this.closePeer(remoteId);

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peerRec = { pc, dc: null, open: false };
    this.peers.set(remoteId, peerRec);

    const onMsg = makeChunkAssembler(obj => {
      this.handlers.onPeerMessage?.(remoteId, obj);
    });

    const cleanup = () => {
      if (this.peers.get(remoteId) !== peerRec) return;
      const wasOpen = peerRec.open;
      peerRec.open = false;
      this.peers.delete(remoteId);
      try { peerRec.dc?.close(); } catch {}
      try { pc.close(); } catch {}
      if (wasOpen) this.handlers.onPeerClose?.(remoteId);
    };

    pc.ondatachannel = ev => {
      const dc = ev.channel;
      peerRec.dc = dc;
      dc.onopen = () => {
        peerRec.open = true;
        this.handlers.onPeerOpen?.(remoteId);
      };
      dc.onmessage = m => onMsg(m.data);
      dc.onclose = cleanup;
      dc.onerror = cleanup;
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') cleanup();
    };

    try {
      await pc.setRemoteDescription(msg.offer);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitIceComplete(pc, 1800);
      if (this._closed || ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({
        action: 'announce',
        info_hash: this.infoHash,
        peer_id: this.peerId,
        to_peer_id: remoteId,
        offer_id: offerId,
        answer: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
      }));
    } catch (e) {
      console.warn('P2PHost offer handling failed', e);
      cleanup();
    }
  }

  sendTo(peerId, obj) {
    const rec = this.peers.get(peerId);
    if (!rec?.dc) return false;
    return sendJsonChannel(rec.dc, obj);
  }

  closePeer(peerId) {
    const rec = this.peers.get(peerId);
    if (!rec) return;
    this.peers.delete(peerId);
    try { rec.dc?.close(); } catch {}
    try { rec.pc?.close(); } catch {}
  }

  close() {
    this._closed = true;
    if (this._announceTimer) {
      clearInterval(this._announceTimer);
      this._announceTimer = null;
    }
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    for (const s of this.sockets) {
      try { s.ws.close(); } catch {}
    }
    this.sockets.length = 0;
  }
}

export class P2PGuest {
  /**
   * @param {string} code
   * @param {{ onOpen, onMessage, onClose, onStatus }} handlers
   */
  constructor(code, handlers = {}) {
    this.code = normalizeCode(code);
    this.infoHash = codeToInfoHash(this.code);
    this.peerId = makePeerId('G');
    this.handlers = handlers;
    this.pc = null;
    this.dc = null;
    this.connected = false;
    this._sockets = [];
    this._closed = false;
    this._answered = false;
  }

  connect(timeoutMs = 14000) {
    if (this.code.length < 4) {
      return Promise.reject(new Error('Enter a valid 6-digit lobby code.'));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = err => {
        if (settled) return;
        settled = true;
        this.close();
        reject(err instanceof Error ? err : new Error(String(err)));
      };

      const totalTimer = setTimeout(() => {
        fail(new Error(`Lobby ${formatCode(this.code)} not found or host unreachable.`));
      }, timeoutMs);

      const onMsg = makeChunkAssembler(obj => {
        this.handlers.onMessage?.(obj);
      });

      const pc = this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const dc = this.dc = pc.createDataChannel('dw', { ordered: true });
      const offerId = 'o' + Math.random().toString(36).slice(2, 8);

      dc.onopen = () => {
        clearTimeout(totalTimer);
        this.connected = true;
        this._closeSignaling(); // gameplay runs directly P2P from here
        if (!settled) {
          settled = true;
          resolve(this.code);
        }
        this.handlers.onOpen?.();
      };

      dc.onmessage = ev => onMsg(ev.data);
      dc.onclose = () => {
        const wasConnected = this.connected;
        this.connected = false;
        if (!settled) fail(new Error('Connection closed before joining lobby.'));
        if (wasConnected) this.handlers.onClose?.();
      };
      dc.onerror = () => {
        if (!settled) fail(new Error('Could not establish peer-to-peer connection.'));
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          if (!settled) fail(new Error('Direct connection blocked by NAT/firewall.'));
          else if (this.connected) {
            this.connected = false;
            this.handlers.onClose?.();
          }
        }
      };

      this.handlers.onStatus?.('Preparing connection…');
      pc.createOffer()
        .then(offer => pc.setLocalDescription(offer))
        .then(() => waitIceComplete(pc, 1800))
        .then(() => {
          if (this._closed || settled) return;
          const offerPayload = {
            action: 'announce',
            info_hash: this.infoHash,
            peer_id: this.peerId,
            numwant: 10,
            uploaded: 0,
            downloaded: 0,
            left: 1,
            offers: [{
              offer_id: offerId,
              offer: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
            }],
          };
          this.handlers.onStatus?.(`Finding lobby ${formatCode(this.code)}…`);

          const sendOffer = ws => {
            if (this._closed || this._answered || ws.readyState !== WebSocket.OPEN) return;
            try { ws.send(JSON.stringify(offerPayload)); } catch {}
          };

          for (const entry of relayList()) {
            let ws;
            try { ws = new WebSocket(entry.url); } catch { continue; }
            this._sockets.push(ws);
            ws.addEventListener('open', () => sendOffer(ws));
            ws.addEventListener('message', async ev => {
              if (this._closed || this._answered) return;
              let msg;
              try { msg = JSON.parse(ev.data); } catch { return; }
              if (msg.answer && msg.offer_id === offerId) {
                this._answered = true;
                this.handlers.onStatus?.('Connecting directly to host…');
                try {
                  await pc.setRemoteDescription(msg.answer);
                } catch (e) {
                  fail(e);
                }
              }
            });
          }

          // Retry announce once at 4.5s in case host just started or relay lagged
          setTimeout(() => {
            if (this._closed || this._answered || settled) return;
            for (const ws of this._sockets) sendOffer(ws);
          }, 4500);
        })
        .catch(fail);
    });
  }

  send(obj) {
    return sendJsonChannel(this.dc, obj);
  }

  _closeSignaling() {
    for (const ws of this._sockets) {
      try { ws.close(); } catch {}
    }
    this._sockets.length = 0;
  }

  close() {
    this._closed = true;
    this.connected = false;
    this._closeSignaling();
    try { this.dc?.close(); } catch {}
    try { this.pc?.close(); } catch {}
    this.dc = null;
    this.pc = null;
  }
}
