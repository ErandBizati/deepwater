// Client-side Multiplayer Mode controller ("God vs. Survivors").
// True host-based P2P: whoever creates the lobby runs HostSession in their browser and shares a 6-digit code.
import { HostSession, generateLobbyCode } from './hostSession.js';
import { P2PHost, P2PGuest, normalizeCode, formatCode } from '../net/p2p.js';
import { toolCost, toolCostLabel, isToolAllowedForGod, formatDollars } from './economy.js';
import { generateShipPlan, resolveSurvivorSpawn, getGodOverview } from './spawns.js';
import { RemoteAvatars } from './avatars.js';

const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export class MultiplayerManager {
  constructor(G) {
    this.G = G;
    this.hostSession = null;
    this.p2pHost = null;
    this.guestPeer = null;
    this._peerToPlayer = new Map(); // remotePeerId -> playerId (host only)
    this._playerToPeer = new Map(); // playerId -> remotePeerId (host only)
    this.avatars = new RemoteAvatars(G);

    this.active = false;
    this.state = 'idle'; // 'idle' | 'connecting' | 'lobby' | 'preparing' | 'playing' | 'ended'
    this.signalStatus = 'idle'; // 'idle' | 'connecting' | 'online' | 'local' | 'p2p'
    this.connectStatus = '';
    this.selfId = null;
    this.isHost = false;
    this.roomCode = '';
    this.name = localStorage.getItem('dw_mp_name') || `Player${Math.floor(100 + Math.random() * 899)}`;

    this.lobby = null;
    this.players = [];
    this.settings = null;
    this.role = null; // 'god' | 'survivor' | 'spectator'
    this.godId = null;
    this.godDollars = 0;
    this.maxBudget = 0;
    this.spent = 0;
    this.timeLeft = 0;
    this.lives = 0;
    this.maxLives = 3;
    this.alive = false;
    this.pingActive = false;
    this.nextPingIn = 0;
    this.spawnLabel = '';

    this._holdAcc = 0;
    this._holdSendT = 0;
    this._stateSendT = 0;
    this._worldSendT = 0;
    this._deathSent = false;
    this._respawnLeft = 0;
    this._pauseOpen = false;
    this._lastMatchSummary = null;
    this._listeners = new Set();

    this._buildHud();
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    for (const fn of this._listeners) {
      try { fn(this); } catch (e) { console.error('mp listener', e); }
    }
  }

  _send(obj) {
    if (this.isHost && this.hostSession && this.selfId) {
      // Zero-latency in-memory loopback to local HostSession
      this.hostSession.onMessage(this.selfId, obj);
      return true;
    }
    if (this.guestPeer?.connected) {
      return this.guestPeer.send(obj);
    }
    return false;
  }

  _buildHud() {
    this.hudRoot = el('div', 'mp-hud');
    this.hudRoot.hidden = true;

    this.topBar = el('div', 'mp-topbar dw-g');
    this.roleBadge = el('span', 'mp-role', 'SURVIVOR');
    this.timerEl = el('span', 'mp-timer', '05:00');
    this.aliveEl = el('span', 'mp-stat', '');
    this.budgetEl = el('span', 'mp-budget', '');
    this.pingEl = el('span', 'mp-ping', '');
    this.topBar.append(this.roleBadge, this.timerEl, this.aliveEl, this.budgetEl, this.pingEl);

    this.survCard = el('div', 'mp-surv dw-g');
    this.livesEl = el('div', 'mp-lives', '');
    this.zoneEl = el('div', 'mp-zone', '');
    this.gearEl = el('div', 'mp-gear', '');
    this.survCard.append(this.livesEl, this.zoneEl, this.gearEl);

    this.banner = el('div', 'mp-banner dw-g');
    this.banner.hidden = true;

    this.pauseModal = el('div', 'mp-modal');
    this.pauseModal.hidden = true;
    const pCard = el('div', 'mp-modal-card dw-g');
    pCard.innerHTML = '<h2>Multiplayer</h2><p class="mp-sub">Match is still running live.</p>';
    const pBtns = el('div', 'mp-modal-btns');
    this.bResume = el('button', 'mp-btn primary', 'Resume');
    this.bLobby = el('button', 'mp-btn', 'Back to Lobby');
    this.bLeave = el('button', 'mp-btn danger', 'Leave to Main Menu');
    this.bResume.onclick = () => this.togglePauseMenu(false);
    this.bLobby.onclick = () => { this.togglePauseMenu(false); this.requestRematch(); };
    this.bLeave.onclick = () => { this.togglePauseMenu(false); this.leave(); };
    pBtns.append(this.bResume, this.bLobby, this.bLeave);
    pCard.append(pBtns);
    this.pauseModal.append(pCard);

    this.endModal = el('div', 'mp-modal');
    this.endModal.hidden = true;
    this.endCard = el('div', 'mp-modal-card mp-end-card dw-g');
    this.endModal.append(this.endCard);

    this.hudRoot.append(this.topBar, this.survCard, this.banner, this.pauseModal, this.endModal);
    document.body.appendChild(this.hudRoot);
  }

  setName(name) {
    const clean = String(name || '').trim().slice(0, 20) || 'Player';
    this.name = clean;
    try { localStorage.setItem('dw_mp_name', clean); } catch {}
    if (this.active) this._send({ type: 'set_name', name: clean });
  }

  async host({ name } = {}) {
    this._closeTransport();
    if (name) this.setName(name);
    const code = generateLobbyCode();
    this.roomCode = code;
    this.isHost = true;
    this.active = true;
    this.state = 'lobby';
    this.signalStatus = 'connecting';
    this._peerToPlayer.clear();
    this._playerToPeer.clear();

    const hostSelfId = 'p_host';
    this.selfId = hostSelfId;

    this.hostSession = new HostSession(code, {
      send: (playerId, obj) => {
        if (playerId === hostSelfId) {
          queueMicrotask(() => {
            if (this.hostSession) this._onMsg(obj);
          });
          return;
        }
        const peerId = this._playerToPeer.get(playerId);
        if (peerId && this.p2pHost) this.p2pHost.sendTo(peerId, obj);
      },
      disconnect: playerId => {
        const peerId = this._playerToPeer.get(playerId);
        if (peerId) {
          this._playerToPeer.delete(playerId);
          this._peerToPlayer.delete(peerId);
          this.p2pHost?.closePeer(peerId);
        }
      },
    });

    this.p2pHost = new P2PHost(code, {
      onSignalStatus: st => {
        this.signalStatus = st;
        this._emit();
      },
      onPeerOpen: () => {},
      onPeerMessage: (peerId, msg) => {
        if (!this.hostSession || !msg || typeof msg.type !== 'string') return;
        let playerId = this._peerToPlayer.get(peerId);
        if (msg.type === 'hello') {
          if (playerId) return;
          const pid = 'p_' + (globalThis.crypto?.randomUUID?.().slice(0, 8) || Math.random().toString(16).slice(2, 10));
          this._peerToPlayer.set(peerId, pid);
          this._playerToPeer.set(pid, peerId);
          const p = this.hostSession.addPlayer(msg.name || 'Player', { id: pid });
          if (!p) {
            this._peerToPlayer.delete(peerId);
            this._playerToPeer.delete(pid);
            this.p2pHost?.sendTo(peerId, { type: 'error', text: 'Lobby is full.' });
            this.p2pHost?.closePeer(peerId);
          }
          return;
        }
        if (playerId) {
          this.hostSession.onMessage(playerId, msg);
        }
      },
      onPeerClose: peerId => {
        const playerId = this._peerToPlayer.get(peerId);
        if (playerId) {
          this._peerToPlayer.delete(peerId);
          this._playerToPeer.delete(playerId);
          this.hostSession?.removePlayer(playerId);
        }
      },
    });

    this.hostSession.addPlayer(this.name, { isHost: true, id: hostSelfId });
    this.p2pHost.start();
    this._emit();
    return code;
  }

  async join({ code, name } = {}) {
    this._closeTransport();
    if (name) this.setName(name);
    const clean = normalizeCode(code);
    if (clean.length < 4) throw new Error('Enter the 6-digit lobby code.');

    this.roomCode = clean;
    this.isHost = false;
    this.state = 'connecting';
    this.signalStatus = 'connecting';
    this.connectStatus = `Finding lobby ${formatCode(clean)}…`;
    this._emit();

    const guest = new P2PGuest(clean, {
      onStatus: txt => {
        this.connectStatus = txt;
        this._emit();
      },
      onMessage: msg => this._onMsg(msg),
      onClose: () => {
        if (this.state !== 'idle') {
          this.G.hud?.toast?.('Host closed the lobby', 3200);
          this.leave(true);
        }
      },
    });
    this.guestPeer = guest;

    try {
      await guest.connect();
      this.active = true;
      this.signalStatus = 'p2p';
      this.connectStatus = '';
      guest.send({ type: 'hello', name: this.name });
      this._emit();
      return clean;
    } catch (e) {
      this._closeTransport();
      this.state = 'idle';
      this.signalStatus = 'idle';
      this.connectStatus = '';
      this._emit();
      throw e;
    }
  }

  _closeTransport() {
    if (this.p2pHost) {
      this.p2pHost.close();
      this.p2pHost = null;
    }
    if (this.hostSession) {
      this.hostSession.dispose();
      this.hostSession = null;
    }
    if (this.guestPeer) {
      this.guestPeer.close();
      this.guestPeer = null;
    }
    this._peerToPlayer.clear();
    this._playerToPeer.clear();
  }

  setReady(ready) {
    this._send({ type: 'set_ready', ready: !!ready });
  }

  updateSettings(patch) {
    this._send({ type: 'update_settings', settings: patch });
  }

  sendChat(text) {
    if (String(text || '').trim()) this._send({ type: 'chat', text });
  }

  startMatch(allowSolo = false) {
    this._send({ type: 'start_match', allowSolo: !!allowSolo });
  }

  requestRematch() {
    this._send({ type: 'rematch' });
  }

  leave(goToMenu = true) {
    if (!this.isHost && this.guestPeer?.connected) {
      this.guestPeer.send({ type: 'leave' });
    }
    this._teardownMatch();
    this._closeTransport();
    this.active = false;
    this.state = 'idle';
    this.signalStatus = 'idle';
    this.connectStatus = '';
    this.selfId = null;
    this.isHost = false;
    this.roomCode = '';
    this.lobby = null;
    this.players = [];
    this.role = null;
    this.endModal.hidden = true;
    this.pauseModal.hidden = true;
    this.hudRoot.hidden = true;
    if (goToMenu) this.G.menu?.show('main');
    this._emit();
  }

  togglePauseMenu(force) {
    if (!this.active || (this.state !== 'playing' && this.state !== 'ended')) return;
    const open = force !== undefined ? !!force : !this._pauseOpen;
    this._pauseOpen = open;
    this.pauseModal.hidden = !open;
    this.bLobby.hidden = !this.isHost;
    if (open) {
      if (document.pointerLockElement) document.exitPointerLock?.();
    } else if (this.role === 'survivor' && this.alive && this.G.player?.on) {
      try { this.G.player.lock?.(); } catch {}
    }
  }

  _onMsg(msg) {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.yourId && !this.selfId) this.selfId = msg.yourId;
    switch (msg.type) {
      case 'welcome': {
        this.selfId = msg.id;
        this.roomCode = msg.code;
        this.isHost = !!msg.isHost;
        this.state = 'lobby';
        this.active = true;
        this._emit();
        break;
      }
      case 'lobby_state': {
        this.roomCode = msg.code;
        this.isHost = msg.hostId === this.selfId;
        this.lobby = msg;
        this.players = msg.players || [];
        this.settings = msg.settings;
        if (this.state === 'playing' || this.state === 'ended' || this.state === 'preparing') {
          if (msg.state === 'lobby') {
            this._teardownMatch();
            this.state = 'lobby';
            this.endModal.hidden = true;
            this.pauseModal.hidden = true;
            this.hudRoot.hidden = true;
            this.G.menu?.show('lobby');
          }
        } else {
          this.state = msg.state || 'lobby';
          this.G.menu?.show('lobby');
        }
        this._emit();
        break;
      }
      case 'chat': {
        if (this.lobby) {
          this.lobby.chat = [...(this.lobby.chat || []).slice(-39), msg.entry];
        }
        this._emit();
        break;
      }
      case 'system': {
        this.G.hud?.toast?.(msg.text, 2800);
        break;
      }
      case 'error': {
        this.G.hud?.toast?.(msg.text, 3400);
        this._emit();
        break;
      }
      case 'preparing': {
        this.state = 'preparing';
        this.endModal.hidden = true;
        this.showBanner('Preparing match world…', 4000);
        this._emit();
        break;
      }
      case 'prepare_match': {
        const plan = generateShipPlan(this.G, msg.seed, msg.shipCount);
        const weather = { timeOfDay: 15.8, wind: 6, cloudCover: 0.42, storm: 0 };
        this._send({ type: 'match_plan', shipPlan: plan, weather });
        break;
      }
      case 'match_start': {
        this._startMatch(msg);
        break;
      }
      case 'match_tick': {
        this.timeLeft = msg.timeLeft;
        this.godDollars = msg.godDollars;
        this.maxBudget = msg.maxBudget;
        this.spent = msg.spent;
        this.pingActive = !!msg.pingActive;
        this.nextPingIn = msg.nextPingIn || 0;
        this.players = msg.players || this.players;
        this.avatars.syncPlayers(this.players, this.selfId);
        this._paintHud();
        this.G.hud?.refreshCost?.();
        break;
      }
      case 'god_dollars': {
        this.godDollars = msg.godDollars;
        this.spent = msg.spent;
        if (msg.delta > 0) {
          this.showBanner(`+${formatDollars(msg.delta)} — ${msg.reason || 'Kill bounty'}`, 2600);
          if (this.budgetEl) {
            this.budgetEl.classList.add('gain');
            clearTimeout(this._gainT);
            this._gainT = setTimeout(() => this.budgetEl?.classList.remove('gain'), 900);
          }
        }
        this._paintHud();
        this.G.hud?.refreshCost?.();
        break;
      }
      case 'tool_denied': {
        if (Number.isFinite(msg.godDollars)) this.godDollars = msg.godDollars;
        this._paintHud();
        this.G.hud?.refreshCost?.();
        this.G.hud?.toast?.(msg.reason || 'Not enough God Dollars', 1800);
        if (this.G.tools?.down) this.G.tools.stop();
        break;
      }
      case 'tool_exec': {
        this.G.tools?.applyRemote?.(msg);
        break;
      }
      case 'p_state': {
        this.avatars.applyState(msg);
        break;
      }
      case 'p_left': {
        this.avatars.remove(msg.id);
        break;
      }
      case 'world_sync': {
        if (!this.isHost) this._applyWorldSync(msg);
        break;
      }
      case 'player_eliminated': {
        this.players = msg.players || this.players;
        this.avatars.syncPlayers(this.players, this.selfId);
        const msgTxt = msg.spectating
          ? `${msg.name} was eliminated!`
          : `${msg.name} died (${msg.livesLeft} ${msg.livesLeft === 1 ? 'life' : 'lives'} left)`;
        this.G.hud?.toast?.(msgTxt, 2800);
        if (msg.id === this.selfId) {
          this.lives = msg.livesLeft;
          this.alive = false;
          if (msg.spectating) {
            this._enterSpectator();
            this.showBanner('Out of lives — Spectating', 4000);
          } else {
            this._respawnLeft = 3.0;
            this.showBanner(`Killed! Respawning in 3s (${msg.livesLeft} left)`, 3100);
          }
        }
        this._paintHud();
        break;
      }
      case 'respawn': {
        if (this.role === 'survivor' && this.state === 'playing') {
          this.lives = msg.livesLeft;
          this.alive = true;
          this._deathSent = false;
          this._respawnLeft = 0;
          this._spawnLocalSurvivor(msg.seed);
          this._paintHud();
        }
        break;
      }
      case 'p_respawned': {
        this.players = msg.players || this.players;
        this.avatars.syncPlayers(this.players, this.selfId);
        this._paintHud();
        break;
      }
      case 'match_end': {
        this._handleMatchEnd(msg);
        break;
      }
    }
  }

  _startMatch(msg) {
    const G = this.G;
    this.state = 'playing';
    this.active = true;
    this.godId = msg.godId;
    this.settings = msg.settings;
    this.godDollars = msg.godDollars;
    this.maxBudget = msg.maxBudget;
    this.spent = 0;
    this.timeLeft = msg.timeLeft;
    this.players = msg.players || [];
    this.maxLives = msg.settings?.lives || 3;
    this.pingActive = msg.settings?.visibility === 'always';
    this.nextPingIn = msg.settings?.visibility === 'ping' ? 12 : 0;
    this._deathSent = false;
    this._respawnLeft = 0;
    this._pauseOpen = false;
    this._holdAcc = 0;

    const me = this.players.find(p => p.id === this.selfId);
    const isGod = !!this.selfId && msg.godId === this.selfId;
    this.role = isGod ? 'god' : (me?.role || 'survivor');
    this.lives = me?.lives ?? this.maxLives;
    this.alive = this.role === 'god' ? true : (me?.alive !== false);

    G.menu?.hide();
    this.endModal.hidden = true;
    this.pauseModal.hidden = true;
    this.hudRoot.hidden = false;

    this.avatars.clear();
    G.actions?.prepareMatchScene?.(msg.shipPlan || [], msg.weather || null);
    if (G.hud?.live) G.hud.live.want = null;
    this.avatars.syncPlayers(this.players, this.selfId);

    G.tools.gate = (phase, info) => this._gateTool(phase, info);

    if (this.role === 'god') {
      if (G.player?.on) G.player.release(true);
      G.player.lockedToFoot = false;
      G.player.mpWeapons = null;
      G.control = 'camera';
      G.rig.setMode('free');
      const v = getGodOverview(G);
      G.camera.position.set(v.pos[0], v.pos[1], v.pos[2]);
      G.rig.yaw = v.yaw;
      G.rig.pitch = v.pitch;
      G.rig.snap = true;
      G.hud?.setVisible?.(true, true);
      G.hud?.setMode?.('camera');
      G.hud?.setMpLock?.('god');
      G.tools.set('look');
      G.hud?.setTool?.('look');
      this.showBanner(`You are GOD — Budget: ${formatDollars(this.godDollars)}`, 4000);
    } else if (this.role === 'survivor') {
      G.hud?.setMpLock?.('survivor');
      const mySeed = (msg.seed || 1337) ^ this._hashStr(this.selfId);
      this._spawnLocalSurvivor(mySeed);
      const gearNote = this.settings.survivorWeapons === 'firearms' ? 'Firearms allowed (Tab)' : 'Unarmed — run, hide, survive!';
      this.showBanner(`SURVIVE! ${gearNote}`, 4200);
    } else {
      this._enterSpectator();
    }

    this._paintHud();
    this._emit();
  }

  _spawnLocalSurvivor(seed) {
    const G = this.G;
    const sp = resolveSurvivorSpawn(G, this.settings?.spawnMode || 'random', seed);
    this.spawnLabel = sp.label || (sp.zone === 'ship' ? 'Ship' : 'City');
    if (G.player?.on) G.player.release(true);
    G.player.mpWeapons = this.settings?.survivorWeapons || 'unarmed';
    G.player.lockedToFoot = true;
    const p = G.player.take({ pos: sp.pos, yaw: sp.yaw });
    if (p && p.health) {
      p.health.dead = null;
      p.health.blood = p.health.full || 5;
      p.health.aware = 1;
      p.health.pain = 0;
    }
    this.alive = true;
    this._deathSent = false;
    G.hud?.toast?.(`Spawned: ${this.spawnLabel}`, 2400);
  }

  _enterSpectator() {
    const G = this.G;
    this.role = 'spectator';
    if (G.player?.on) G.player.release(true);
    G.player.lockedToFoot = false;
    G.player.mpWeapons = 'unarmed';
    G.control = 'camera';
    G.rig.setMode('free');
    G.hud?.setMpLock?.('spectator');
    this._paintHud();
  }

  _teardownMatch() {
    const G = this.G;
    this.avatars.clear();
    if (G.tools) G.tools.gate = null;
    if (G.player) {
      G.player.lockedToFoot = false;
      G.player.mpWeapons = null;
      if (G.player.on) G.player.release(true);
    }
    G.hud?.setMpLock?.(null);
    this.role = null;
    this.banner.hidden = true;
  }

  _gateTool(phase, info) {
    if (this.state !== 'playing') return true;
    if (this.role !== 'god') return false;
    if (!info || info.id === 'look') return true;
    if (!isToolAllowedForGod(info.id)) {
      this.G.hud?.toast?.('Locked in multiplayer', 1600);
      return false;
    }

    if (phase === 'release') {
      if (this._holdAcc > 0) {
        this._send({ type: 'tool_use', id: info.id, kind: info.kind, power: info.power, phase: 'release', dt: 0, o: info.o, d: info.d });
        this._holdAcc = 0;
      }
      return true;
    }

    if (phase === 'press') {
      const cost = toolCost(info.id, info.kind, info.power, 'press', 0);
      if (cost > this.godDollars) {
        this.G.hud?.toast?.(`Need ${formatDollars(cost)} (have ${formatDollars(this.godDollars)})`, 1800);
        return false;
      }
      this.godDollars = Math.max(0, this.godDollars - cost);
      this._holdAcc = 0;
      this._holdSendT = 0;
      const hit = this.G.tools?.target?.(info.o, info.d) || null;
      this._send({
        type: 'tool_use',
        id: info.id,
        kind: info.kind,
        power: info.power,
        phase: 'press',
        dt: 0,
        o: info.o,
        d: info.d,
        hit: hit ? { point: hit.point, normal: hit.normal, dist: hit.dist, sea: !!hit.sea, ground: !!hit.ground } : null,
      });
      this._paintHud();
      this.G.hud?.refreshCost?.();
      return true;
    }

    if (phase === 'hold') {
      const perSec = toolCost(info.id, info.kind, info.power, 'hold', 1);
      if (perSec <= 0) return true;
      this._holdAcc += info.dt;
      this._holdSendT += info.dt;
      const est = Math.round(perSec * info.dt);
      if (est > this.godDollars && this.godDollars <= 0) {
        this.G.hud?.toast?.('Out of God Dollars!', 1800);
        return false;
      }
      if (this._holdSendT >= 0.15) {
        const dtChunk = this._holdAcc;
        this._holdAcc = 0;
        this._holdSendT = 0;
        const cost = toolCost(info.id, info.kind, info.power, 'hold', dtChunk);
        if (cost > this.godDollars) {
          this.G.hud?.toast?.('Out of God Dollars!', 1800);
          return false;
        }
        this.godDollars = Math.max(0, this.godDollars - cost);
        this._send({
          type: 'tool_use',
          id: info.id,
          kind: info.kind,
          power: info.power,
          phase: 'hold',
          dt: dtChunk,
          o: info.o,
          d: info.d,
        });
        this._paintHud();
        this.G.hud?.refreshCost?.();
      }
      return true;
    }
    return true;
  }

  getToolCostInfo(id, kind, power) {
    if (this.state !== 'playing' || this.role !== 'god') return null;
    const label = toolCostLabel(id, kind, power);
    const press = toolCost(id, kind, power, 'press', 0);
    const perSec = toolCost(id, kind, power, 'hold', 1);
    const free = press === 0 && perSec === 0;
    const need = press > 0 ? press : Math.ceil(perSec * 0.2);
    return {
      label,
      free,
      canAfford: isToolAllowedForGod(id) && (free || this.godDollars >= need),
    };
  }

  _handleMatchEnd(msg) {
    this.state = 'ended';
    this._lastMatchSummary = msg;
    if (this.G.tools) this.G.tools.gate = null;
    if (document.pointerLockElement) document.exitPointerLock?.();

    const godWon = msg.winner === 'god';
    const godName = (msg.players || []).find(p => p.id === msg.godId)?.name || 'God';
    const rows = (msg.players || [])
      .map(p => {
        const tag = p.role === 'god' ? 'GOD' : p.lives > 0 ? `Survived (${p.lives} left)` : 'Eliminated';
        const stat = p.role === 'god' ? `${p.kills} kills` : `${p.deaths} deaths`;
        return `<div class="mp-end-row"><span><b>${this._esc(p.name)}</b> <small>${tag}</small></span><span>${stat}</span></div>`;
      })
      .join('');

    const earnedTxt = msg.earned > 0 ? ` (+${formatDollars(msg.earned)} earned)` : '';
    this.endCard.innerHTML = `
      <h2 class="${godWon ? 'god-win' : 'surv-win'}">${godWon ? 'GOD WINS' : 'SURVIVORS WIN'}</h2>
      <p class="mp-sub">${this._esc(msg.reason || '')} · ${fmtTime(msg.elapsed)} · ${this._esc(godName)} spent ${formatDollars(msg.spent)} of ${formatDollars(msg.maxBudget)}${earnedTxt}</p>
      <div class="mp-end-list">${rows}</div>
      <div class="mp-modal-btns">
        ${this.isHost ? '<button class="mp-btn primary" data-act="rematch">Back to Lobby</button>' : '<span class="mp-wait">Waiting for host to return to lobby…</span>'}
        <button class="mp-btn danger" data-act="leave">Main Menu</button>
      </div>
    `;
    this.endCard.querySelector('[data-act="rematch"]')?.addEventListener('click', () => this.requestRematch());
    this.endCard.querySelector('[data-act="leave"]')?.addEventListener('click', () => this.leave());
    this.endModal.hidden = false;
    this._paintHud();
  }

  _applyWorldSync(msg) {
    const list = msg.vessels;
    if (!Array.isArray(list)) return;
    const vessels = this.G.vessels || [];
    for (const s of list) {
      const e = vessels[s.i];
      if (!e) continue;
      const b = e.main?.();
      if (!b || !b.alive) continue;
      const drift = Math.hypot(s.p[0] - b.pos[0], s.p[1] - b.pos[1], s.p[2] - b.pos[2]);
      if (drift > 0.65) {
        const blend = drift > 8 ? 0.85 : 0.25;
        b.pos[0] += (s.p[0] - b.pos[0]) * blend;
        b.pos[1] += (s.p[1] - b.pos[1]) * blend;
        b.pos[2] += (s.p[2] - b.pos[2]) * blend;
        if (Array.isArray(s.v)) {
          b.vel[0] = s.v[0]; b.vel[1] = s.v[1]; b.vel[2] = s.v[2];
        }
        if (Array.isArray(s.q) && b.quat) {
          b.quat[0] = s.q[0]; b.quat[1] = s.q[1]; b.quat[2] = s.q[2]; b.quat[3] = s.q[3];
        }
      }
    }
  }

  update(dt, real) {
    if (!this.active) return;

    this.avatars.update(real || dt || 0.016, {
      active: this.state === 'playing',
      role: this.role,
      visibility: this.settings?.visibility || 'ping',
      pingActive: this.pingActive,
    });

    if (this.state !== 'playing') return;

    if (this._respawnLeft > 0) {
      this._respawnLeft = Math.max(0, this._respawnLeft - (real || 0.016));
      if (this._respawnLeft > 0) {
        this.banner.textContent = `Killed! Respawning in ${Math.ceil(this._respawnLeft)}s (${this.lives} left)`;
        this.banner.hidden = false;
      }
    }

    if (this.role === 'survivor' && this.G.player?.on && this.alive) {
      const P = this.G.player;
      const p = P.p;
      this._stateSendT += real || 0.016;
      if (this._stateSendT >= 0.055) {
        this._stateSendT = 0;
        const pos = P.d?.pos || p.pos;
        const vel = P.d?.vel || p.vel || [0, 0, 0];
        const ref = P.c?.ref || p.ref || null;
        this._send({
          type: 'p_state',
          pos: [+pos[0].toFixed(2), +pos[1].toFixed(2), +pos[2].toFixed(2)],
          vel: [+vel[0].toFixed(2), +vel[1].toFixed(2), +vel[2].toFixed(2)],
          yaw: +(P.d?.yaw ?? p.yaw ?? 0).toFixed(3),
          st: P.c?.mode === 'swim' ? 'swim' : 'stand',
          shipId: ref?.v?.id ?? null,
          loc: ref && P.c?.loc ? [+P.c.loc[0].toFixed(2), +P.c.loc[1].toFixed(2), +P.c.loc[2].toFixed(2)] : null,
          hp: p.health ? +(p.health.volume ?? 1).toFixed(2) : 1,
        });
      }

      const y = (P.d?.pos || p.pos)?.[1] ?? 0;
      if (!this._deathSent && (p.alive === false || y < -150)) {
        this._deathSent = true;
        const cause = y < -150 ? 'Lost at sea' : (p.health?.dead || 'Eliminated');
        this._send({ type: 'player_died', cause });
      }
    }

    if (this.isHost) {
      this._worldSendT += real || 0.016;
      if (this._worldSendT >= 0.4) {
        this._worldSendT = 0;
        const vessels = [];
        for (let i = 0; i < (this.G.vessels || []).length; i++) {
          const b = this.G.vessels[i].main?.();
          if (!b || !b.alive) continue;
          vessels.push({
            i,
            p: [+b.pos[0].toFixed(2), +b.pos[1].toFixed(2), +b.pos[2].toFixed(2)],
            v: [+b.vel[0].toFixed(2), +b.vel[1].toFixed(2), +b.vel[2].toFixed(2)],
            q: b.quat ? [+b.quat[0].toFixed(4), +b.quat[1].toFixed(4), +b.quat[2].toFixed(4), +b.quat[3].toFixed(4)] : null,
          });
        }
        this._send({ type: 'world_sync', t: this.G.world?.time || 0, vessels });
      }
    }
  }

  _paintHud() {
    if (!this.hudRoot || this.hudRoot.hidden) return;
    const role = (this.role || 'survivor').toUpperCase();
    this.roleBadge.textContent = role;
    this.roleBadge.dataset.role = this.role || 'survivor';
    this.timerEl.textContent = fmtTime(this.timeLeft);
    this.timerEl.classList.toggle('low', this.timeLeft <= 30);

    const survivors = (this.players || []).filter(p => p.role === 'survivor');
    const aliveCount = survivors.filter(p => p.alive).length;
    const livesTotal = survivors.reduce((n, p) => n + (p.lives || 0), 0);
    this.aliveEl.textContent = `${aliveCount} alive · ${livesTotal} lives`;

    const isGod = this.role === 'god';
    this.budgetEl.hidden = !isGod;
    if (isGod) {
      this.budgetEl.textContent = formatDollars(this.godDollars);
      this.budgetEl.classList.toggle('low', this.godDollars < 120);
    }

    const vis = this.settings?.visibility || 'ping';
    this.pingEl.hidden = !isGod || vis === 'hidden';
    if (isGod && vis !== 'hidden') {
      if (vis === 'always') this.pingEl.textContent = 'Radar: ON';
      else this.pingEl.textContent = this.pingActive ? 'PING ACTIVE' : `Ping in ${this.nextPingIn}s`;
      this.pingEl.classList.toggle('hot', this.pingActive && vis === 'ping');
    }

    const isSurv = this.role === 'survivor';
    this.survCard.hidden = !isSurv;
    if (isSurv) {
      const pips = '●'.repeat(Math.max(0, this.lives)) + '○'.repeat(Math.max(0, this.maxLives - this.lives));
      this.livesEl.textContent = `Lives ${this.lives}/${this.maxLives}  ${pips}`;
      this.zoneEl.textContent = `Zone: ${this.spawnLabel || 'Map'}`;
      this.gearEl.textContent = this.settings?.survivorWeapons === 'firearms' ? 'Tab: Firearms · Esc: Menu' : 'Unarmed · Esc: Menu';
    }
  }

  showBanner(text, ms = 3000) {
    this.banner.textContent = text;
    this.banner.hidden = false;
    clearTimeout(this._bt);
    this._bt = setTimeout(() => { this.banner.hidden = true; }, ms);
  }

  _hashStr(s) {
    let h = 2166136261;
    const str = String(s || '');
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  _esc(s) {
    return String(s ?? '').replace(/[<&>]/g, c => ({ '<': '&lt;', '&': '&gt;', '&': '&amp;' }[c]));
  }
}
