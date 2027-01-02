// Authoritative browser-side multiplayer room/match host for Deepwater v7 ("God vs. Survivors").
// Runs directly on whoever created the lobby; connects to host via loopback and guests via WebRTC DataChannels.
import { computeGodBudget, computeKillBounty, toolCost, isToolAllowedForGod } from './economy.js';

const COLORS = ['#4fd1e0', '#86e3b0', '#ffc163', '#ff7a6b', '#d79bff', '#79a8ff', '#ff9ec7', '#c5e86c'];
const DEFAULT_SETTINGS = {
  spawnMode: 'random',        // 'random' | 'city' | 'ship'
  lives: 3,                   // 1..10
  timeLimitSec: 300,          // 120..900
  godChoice: 'random',        // 'random' | playerId
  visibility: 'ping',         // 'hidden' | 'ping' | 'always'
  survivorWeapons: 'unarmed', // 'unarmed' | 'firearms'
  budgetTier: 'balanced',     // 'tight' | 'balanced' | 'chaos'
  shipCount: 4,               // 2..6
};

const PING_INTERVAL = 30;
const PING_DURATION = 5;
const RESPAWN_DELAY_MS = 3000;
const MAX_PLAYERS = 12;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function generateLobbyCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function sanitizeName(name) {
  const s = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 20);
  return s || 'Player';
}

function sanitizeSettings(patch, current, playerIds) {
  const s = { ...current };
  if (patch.spawnMode && ['random', 'city', 'ship'].includes(patch.spawnMode)) s.spawnMode = patch.spawnMode;
  if (Number.isFinite(Number(patch.lives))) s.lives = clamp(Math.round(Number(patch.lives)), 1, 10);
  if (Number.isFinite(Number(patch.timeLimitSec))) s.timeLimitSec = clamp(Math.round(Number(patch.timeLimitSec)), 30, 900);
  if (patch.visibility && ['hidden', 'ping', 'always'].includes(patch.visibility)) s.visibility = patch.visibility;
  if (patch.survivorWeapons && ['unarmed', 'firearms'].includes(patch.survivorWeapons)) s.survivorWeapons = patch.survivorWeapons;
  if (patch.budgetTier && ['tight', 'balanced', 'chaos'].includes(patch.budgetTier)) s.budgetTier = patch.budgetTier;
  if (Number.isFinite(Number(patch.shipCount))) s.shipCount = clamp(Math.round(Number(patch.shipCount)), 2, 6);
  if (patch.godChoice !== undefined) {
    s.godChoice = patch.godChoice === 'random' || playerIds.has(patch.godChoice) ? patch.godChoice : 'random';
  }
  return s;
}

function makeId() {
  if (globalThis.crypto?.randomUUID) return 'p_' + globalThis.crypto.randomUUID().slice(0, 8);
  return 'p_' + Math.random().toString(16).slice(2, 10);
}

export class HostSession {
  /**
   * @param {string} code 6-digit numeric lobby code
   * @param {{ send: (peerId: string, obj: object) => void, disconnect?: (peerId: string) => void }} transport
   */
  constructor(code, transport) {
    this.code = String(code || generateLobbyCode());
    this.transport = transport;
    this.players = new Map(); // id -> player state
    this.hostId = null;
    this.settings = { ...DEFAULT_SETTINGS };
    this.state = 'lobby'; // 'lobby' | 'preparing' | 'playing' | 'ended'
    this.chat = [];
    this.match = null;
    this._tickTimer = null;
    this._respawnTimers = new Map();
    this._prepTimer = null;
    this._roundNum = 0;
  }

  publicPlayers() {
    return [...this.players.values()].map(p => ({
      id: p.id,
      name: p.name,
      isHost: p.id === this.hostId,
      ready: p.ready,
      role: p.role,
      lives: p.lives,
      alive: p.alive,
      kills: p.kills,
      deaths: p.deaths,
      color: p.color,
    }));
  }

  snapshot() {
    const survivors = Math.max(1, this.players.size > 1 ? this.players.size - 1 : 1);
    return {
      type: 'lobby_state',
      code: this.code,
      state: this.state,
      hostId: this.hostId,
      settings: this.settings,
      previewBudget: computeGodBudget(survivors, this.settings.lives, this.settings.budgetTier),
      killBounty: computeKillBounty(this.settings.budgetTier, false),
      survivorCountPreview: survivors,
      players: this.publicPlayers(),
      chat: this.chat.slice(-24),
    };
  }

  _send(id, obj) {
    if (!this.players.has(id)) return;
    const payload = obj && (obj.type === 'welcome' || obj.type === 'lobby_state' || obj.type === 'match_start')
      ? { ...obj, yourId: id }
      : obj;
    try { this.transport.send(id, payload); } catch {}
  }

  broadcast(obj, exceptId = null) {
    for (const id of this.players.keys()) {
      if (exceptId && id === exceptId) continue;
      this._send(id, obj);
    }
  }

  addPlayer(name, { isHost = false, id = null } = {}) {
    if (this.players.size >= MAX_PLAYERS) return null;
    const pid = id || makeId();
    const color = COLORS[this.players.size % COLORS.length];
    const p = {
      id: pid,
      name: sanitizeName(name),
      ready: false,
      role: this.state === 'playing' ? 'spectator' : 'survivor',
      lives: 0,
      alive: false,
      kills: 0,
      deaths: 0,
      survivedSec: 0,
      color,
    };
    this.players.set(pid, p);
    if (isHost || !this.hostId) this.hostId = pid;
    this._send(pid, { type: 'welcome', id: pid, code: this.code, isHost: pid === this.hostId });
    this.broadcastLobby();
    if (this.state === 'playing' && this.match) {
      this._send(pid, {
        type: 'match_start',
        seed: this.match.seed,
        godId: this.match.godId,
        settings: this.match.settings,
        shipPlan: this.match.shipPlan,
        weather: this.match.weather,
        godDollars: this.match.godDollars,
        maxBudget: this.match.maxBudget,
        timeLeft: this.match.timeLeft,
        players: this.publicPlayers(),
        round: this._roundNum,
      });
    }
    return p;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    const rt = this._respawnTimers.get(id);
    if (rt) {
      clearTimeout(rt);
      this._respawnTimers.delete(id);
    }
    if (this.settings.godChoice === id) this.settings.godChoice = 'random';
    if (this.players.size === 0) {
      this.dispose();
      return;
    }
    if (this.state === 'playing' && this.match) {
      if (id === this.match.godId) {
        this.endMatch('survivors', 'God disconnected');
        return;
      }
      this.broadcast({ type: 'p_left', id });
      this.checkWinCondition();
    }
    this.broadcastLobby();
  }

  broadcastLobby() {
    this.broadcast(this.snapshot());
  }

  _clearTimers() {
    if (this._tickTimer) {
      clearInterval(this._tickTimer);
      this._tickTimer = null;
    }
    if (this._prepTimer) {
      clearTimeout(this._prepTimer);
      this._prepTimer = null;
    }
    for (const t of this._respawnTimers.values()) clearTimeout(t);
    this._respawnTimers.clear();
  }

  dispose() {
    this._clearTimers();
    this.players.clear();
    this.match = null;
    this.state = 'lobby';
  }

  onMessage(id, msg) {
    const p = this.players.get(id);
    if (!p || !msg || typeof msg.type !== 'string') return;
    const isHost = id === this.hostId;

    switch (msg.type) {
      case 'set_name': {
        p.name = sanitizeName(msg.name);
        this.broadcastLobby();
        break;
      }
      case 'set_ready': {
        if (this.state !== 'lobby') return;
        p.ready = !!msg.ready;
        this.broadcastLobby();
        break;
      }
      case 'update_settings': {
        if (!isHost || this.state !== 'lobby') return;
        this.settings = sanitizeSettings(msg.settings || {}, this.settings, this.players);
        this.broadcastLobby();
        break;
      }
      case 'chat': {
        const text = String(msg.text || '').trim().slice(0, 180);
        if (!text) return;
        const entry = { id, name: p.name, color: p.color, text, ts: Date.now() };
        this.chat.push(entry);
        if (this.chat.length > 40) this.chat.shift();
        this.broadcast({ type: 'chat', entry });
        break;
      }
      case 'start_match': {
        if (!isHost || this.state !== 'lobby') return;
        this.beginPreparing(!!msg.allowSolo);
        break;
      }
      case 'match_plan': {
        if (!isHost || this.state !== 'preparing' || !this.match) return;
        this.launchMatch(msg.shipPlan, msg.weather);
        break;
      }
      case 'tool_use': {
        this.handleToolUse(p, msg);
        break;
      }
      case 'p_state': {
        if (this.state !== 'playing') return;
        this.broadcast({
          type: 'p_state',
          id,
          pos: msg.pos,
          vel: msg.vel,
          yaw: msg.yaw,
          st: msg.st,
          alive: p.alive,
          shipId: msg.shipId ?? null,
          loc: msg.loc ?? null,
          hp: msg.hp ?? 1,
          wep: msg.wep ?? null,
        }, id);
        break;
      }
      case 'world_sync': {
        if (!isHost || this.state !== 'playing') return;
        this.broadcast({ type: 'world_sync', t: msg.t, vessels: msg.vessels }, id);
        break;
      }
      case 'player_died': {
        this.handlePlayerDied(p, msg.cause || '');
        break;
      }
      case 'rematch': {
        if (!isHost) return;
        this.returnToLobby();
        break;
      }
      case 'leave': {
        this.removePlayer(id);
        this.transport.disconnect?.(id);
        break;
      }
    }
  }

  beginPreparing(allowSolo = false) {
    if (this.players.size < 2 && !allowSolo) {
      this._send(this.hostId, {
        type: 'error',
        text: 'Need at least 2 players to start (or use Solo Test).',
      });
      return;
    }

    this.state = 'preparing';
    this._roundNum++;
    const ids = [...this.players.keys()];
    let godId = this.settings.godChoice;
    if (godId === 'random' || !this.players.has(godId)) {
      godId = ids[Math.floor(Math.random() * ids.length)];
    }

    const survivors = [];
    for (const p of this.players.values()) {
      p.kills = 0;
      p.deaths = 0;
      p.survivedSec = 0;
      p.ready = false;
      if (p.id === godId) {
        p.role = 'god';
        p.lives = 0;
        p.alive = true;
      } else {
        p.role = 'survivor';
        p.lives = this.settings.lives;
        p.alive = true;
        survivors.push(p.id);
      }
    }

    const seed = Math.floor(Math.random() * 2147483647) || 1337;
    const budget = computeGodBudget(Math.max(1, survivors.length), this.settings.lives, this.settings.budgetTier);

    this.match = {
      seed,
      godId,
      survivorIds: survivors,
      soloTest: survivors.length === 0,
      settings: { ...this.settings },
      shipPlan: [],
      weather: { timeOfDay: 15.8, wind: 6, cloudCover: 0.42, storm: 0 },
      maxBudget: budget,
      godDollars: budget,
      spent: 0,
      earned: 0,
      timeLeft: this.settings.timeLimitSec,
      elapsed: 0,
      pingActive: false,
      pingTimer: this.settings.visibility === 'ping' ? 12 : 0,
      nextPingIn: this.settings.visibility === 'ping' ? 12 : 0,
      startedAt: 0,
    };

    this._send(this.hostId, {
      type: 'prepare_match',
      seed,
      shipCount: this.settings.shipCount,
      godId,
      settings: this.match.settings,
    });
    this.broadcast({ type: 'preparing', godId, settings: this.match.settings });

    if (this._prepTimer) clearTimeout(this._prepTimer);
    this._prepTimer = setTimeout(() => {
      if (this.state === 'preparing' && this.match) this.launchMatch([], null);
    }, 6000);
  }

  launchMatch(shipPlan, weather) {
    if (this._prepTimer) {
      clearTimeout(this._prepTimer);
      this._prepTimer = null;
    }
    if (!this.match || this.state !== 'preparing') return;
    this.state = 'playing';
    this.match.shipPlan = Array.isArray(shipPlan) ? shipPlan.slice(0, 6) : [];
    if (weather && typeof weather === 'object') this.match.weather = weather;
    this.match.startedAt = Date.now();

    this.broadcast({
      type: 'match_start',
      seed: this.match.seed,
      godId: this.match.godId,
      settings: this.match.settings,
      shipPlan: this.match.shipPlan,
      weather: this.match.weather,
      godDollars: this.match.godDollars,
      maxBudget: this.match.maxBudget,
      timeLeft: this.match.timeLeft,
      players: this.publicPlayers(),
      round: this._roundNum,
    });

    if (this._tickTimer) clearInterval(this._tickTimer);
    this._tickTimer = setInterval(() => this.tick(), 1000);
  }

  tick() {
    if (this.state !== 'playing' || !this.match) return;
    const m = this.match;
    m.elapsed++;
    m.timeLeft = Math.max(0, m.timeLeft - 1);

    for (const p of this.players.values()) {
      if (p.role === 'survivor' && (p.alive || p.lives > 0)) p.survivedSec = m.elapsed;
    }

    if (m.settings.visibility === 'ping') {
      if (m.pingActive) {
        m.pingTimer--;
        if (m.pingTimer <= 0) {
          m.pingActive = false;
          m.pingTimer = PING_INTERVAL - PING_DURATION;
        }
        m.nextPingIn = 0;
      } else {
        m.pingTimer--;
        if (m.pingTimer <= 0) {
          m.pingActive = true;
          m.pingTimer = PING_DURATION;
        }
        m.nextPingIn = Math.max(0, m.pingTimer);
      }
    } else {
      m.pingActive = m.settings.visibility === 'always';
      m.nextPingIn = 0;
    }

    this.broadcast({
      type: 'match_tick',
      timeLeft: m.timeLeft,
      godDollars: m.godDollars,
      maxBudget: m.maxBudget,
      spent: m.spent,
      pingActive: m.pingActive,
      nextPingIn: m.nextPingIn,
      players: this.publicPlayers(),
    });

    if (m.timeLeft <= 0) {
      this.endMatch('survivors', 'Time expired!');
    }
  }

  handleToolUse(player, msg) {
    if (this.state !== 'playing' || !this.match) return;
    const m = this.match;
    if (player.id !== m.godId) {
      this._send(player.id, { type: 'tool_denied', reason: 'Only God can use sandbox tools.', godDollars: m.godDollars });
      return;
    }
    const id = String(msg.id || '');
    const kind = String(msg.kind || '');
    const power = Number.isFinite(Number(msg.power)) ? Number(msg.power) : null;
    const phase = msg.phase === 'hold' ? 'hold' : msg.phase === 'release' ? 'release' : 'press';
    const dt = phase === 'hold' ? clamp(Number(msg.dt) || 0, 0, 0.5) : 0;

    if (!isToolAllowedForGod(id)) {
      this._send(player.id, { type: 'tool_denied', reason: 'Locked in multiplayer.', godDollars: m.godDollars });
      return;
    }

    const cost = toolCost(id, kind, power, phase, dt);
    if (cost > m.godDollars) {
      this._send(player.id, {
        type: 'tool_denied',
        reason: `Need $${cost} GD (have $${m.godDollars} GD)`,
        id,
        cost,
        godDollars: m.godDollars,
      });
      return;
    }

    m.godDollars = Math.max(0, m.godDollars - cost);
    m.spent += cost;

    if (cost > 0) {
      this._send(player.id, { type: 'god_dollars', godDollars: m.godDollars, spent: m.spent, delta: -cost, id });
    }

    this.broadcast({
      type: 'tool_exec',
      id,
      kind,
      power,
      phase,
      dt,
      o: msg.o,
      d: msg.d,
      hit: msg.hit || null,
      seed: msg.seed || Math.floor(Math.random() * 1e9),
    }, player.id);
  }

  handlePlayerDied(player, cause) {
    if (this.state !== 'playing' || !this.match) return;
    if (player.role !== 'survivor' || !player.alive) return;

    player.alive = false;
    player.deaths++;
    player.lives = Math.max(0, player.lives - 1);

    const god = this.players.get(this.match.godId);
    if (god) god.kills++;

    const finalKill = player.lives <= 0;
    const bounty = computeKillBounty(this.match.settings.budgetTier, finalKill);
    this.match.godDollars += bounty;
    this.match.earned = (this.match.earned || 0) + bounty;

    this._send(this.match.godId, {
      type: 'god_dollars',
      godDollars: this.match.godDollars,
      spent: this.match.spent,
      earned: this.match.earned,
      delta: bounty,
      reason: finalKill ? `Eliminated ${player.name}` : `Killed ${player.name}`,
    });

    this.broadcast({
      type: 'player_eliminated',
      id: player.id,
      name: player.name,
      cause: String(cause || 'Eliminated').slice(0, 60),
      livesLeft: player.lives,
      spectating: finalKill,
      bounty,
      players: this.publicPlayers(),
    });

    if (player.lives > 0) {
      const rt = setTimeout(() => {
        this._respawnTimers.delete(player.id);
        if (this.state !== 'playing' || !this.match) return;
        const p = this.players.get(player.id);
        if (!p || p.role !== 'survivor' || p.lives <= 0) return;
        p.alive = true;
        const respawnSeed = Math.floor(Math.random() * 2147483647);
        this._send(p.id, { type: 'respawn', seed: respawnSeed, livesLeft: p.lives });
        this.broadcast({ type: 'p_respawned', id: p.id, livesLeft: p.lives, players: this.publicPlayers() });
      }, RESPAWN_DELAY_MS);
      this._respawnTimers.set(player.id, rt);
    } else {
      player.role = 'spectator';
      this.checkWinCondition();
    }
  }

  checkWinCondition() {
    if (this.state !== 'playing' || !this.match || this.match.soloTest) return;
    let remaining = 0;
    for (const p of this.players.values()) {
      if (p.role === 'survivor' && (p.alive || p.lives > 0)) remaining++;
    }
    if (remaining === 0) {
      this.endMatch('god', 'All survivors eliminated!');
    }
  }

  endMatch(winner, reason) {
    if (this.state === 'ended' || !this.match) return;
    this.state = 'ended';
    this._clearTimers();

    const m = this.match;
    this.broadcast({
      type: 'match_end',
      winner,
      reason,
      godId: m.godId,
      elapsed: m.elapsed,
      spent: m.spent,
      earned: m.earned || 0,
      maxBudget: m.maxBudget,
      godDollarsLeft: m.godDollars,
      players: this.publicPlayers().map(p => {
        const raw = this.players.get(p.id);
        return { ...p, survivedSec: raw?.survivedSec || 0 };
      }),
    });
  }

  returnToLobby() {
    this._clearTimers();
    this.state = 'lobby';
    this.match = null;
    for (const p of this.players.values()) {
      p.role = 'survivor';
      p.ready = false;
      p.lives = 0;
      p.alive = false;
      p.kills = 0;
      p.deaths = 0;
      p.survivedSec = 0;
    }
    this.broadcastLobby();
  }
}
