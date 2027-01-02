// Remote player avatars (real v7 Persons) and screen-space nameplate / radar ping overlay.

const _v = { x: 0, y: 0, z: 0 };

function toWorldOnShip(G, shipId, loc, out) {
  if (!shipId || !loc) return false;
  const e = (G.vessels || []).find(v => v.vessel.id === shipId);
  if (!e) return false;
  const b = e.main?.();
  if (!b || !b.matrix) return false;
  const m = b.matrix;
  out.x = m[0] * loc[0] + m[4] * loc[1] + m[8] * loc[2] + m[12];
  out.y = m[1] * loc[0] + m[5] * loc[1] + m[9] * loc[2] + m[13];
  out.z = m[2] * loc[0] + m[6] * loc[1] + m[10] * loc[2] + m[14];
  return true;
}

export class RemoteAvatars {
  constructor(G) {
    this.G = G;
    this.avatars = new Map(); // id -> { id, name, color, role, alive, person, pos, targetPos, yaw, targetYaw, vel, st, shipId, loc, lastSeen, pingPos, pingAt }
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'mp-overlay';
    document.body.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this._wasPing = false;
    this._onResize = () => this.resize();
    addEventListener('resize', this._onResize);
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.w = innerWidth;
    this.h = innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
  }

  syncPlayers(players, selfId) {
    const aliveIds = new Set();
    for (const pl of players || []) {
      if (pl.id === selfId) continue;
      aliveIds.add(pl.id);
      let av = this.avatars.get(pl.id);
      if (!av) {
        av = {
          id: pl.id,
          name: pl.name,
          color: pl.color || '#4fd1e0',
          role: pl.role,
          alive: pl.alive,
          person: null,
          pos: [0, -500, 0],
          targetPos: [0, -500, 0],
          yaw: 0,
          targetYaw: 0,
          vel: [0, 0, 0],
          st: 'stand',
          shipId: null,
          loc: null,
          lastSeen: 0,
          pingPos: null,
          pingAt: 0,
        };
        this.avatars.set(pl.id, av);
      } else {
        av.name = pl.name;
        av.color = pl.color || av.color;
        av.role = pl.role;
        av.alive = pl.alive;
      }
      if (av.role !== 'survivor' || !av.alive) {
        this._removePerson(av);
      }
    }
    for (const [id, av] of this.avatars) {
      if (!aliveIds.has(id)) {
        this._removePerson(av);
        this.avatars.delete(id);
      }
    }
  }

  applyState(msg) {
    const av = this.avatars.get(msg.id);
    if (!av) return;
    if (Array.isArray(msg.pos) && msg.pos.length === 3) {
      av.targetPos[0] = msg.pos[0];
      av.targetPos[1] = msg.pos[1];
      av.targetPos[2] = msg.pos[2];
      if (!av.lastSeen) {
        av.pos[0] = msg.pos[0];
        av.pos[1] = msg.pos[1];
        av.pos[2] = msg.pos[2];
      }
    }
    if (Array.isArray(msg.vel) && msg.vel.length === 3) {
      av.vel[0] = msg.vel[0];
      av.vel[1] = msg.vel[1];
      av.vel[2] = msg.vel[2];
    }
    if (Number.isFinite(msg.yaw)) {
      av.targetYaw = msg.yaw;
      if (!av.lastSeen) av.yaw = msg.yaw;
    }
    av.st = msg.st || 'stand';
    av.alive = msg.alive !== false;
    av.shipId = msg.shipId ?? null;
    av.loc = Array.isArray(msg.loc) ? msg.loc.slice(0, 3) : null;
    av.lastSeen = performance.now();

    if (av.role === 'survivor' && av.alive && !av.person) {
      this._spawnPerson(av);
    }
  }

  remove(id) {
    const av = this.avatars.get(id);
    if (!av) return;
    this._removePerson(av);
    this.avatars.delete(id);
  }

  _spawnPerson(av) {
    const M = this.G.people?.ashore?.M;
    if (!M?.spawn) return;
    try {
      const p = M.spawn({
        pos: [av.pos[0], av.pos[1], av.pos[2]],
        yaw: av.yaw,
        role: 'civil',
        faction: 'player',
        brain: false,
      });
      if (!p) return;
      p.ctl = 'remote';
      p.free = true;
      p.amb = false;
      p.isRemotePlayer = true;
      p.remoteId = av.id;
      av.person = p;
    } catch (e) {
      console.warn('remote avatar spawn failed', e);
    }
  }

  _removePerson(av) {
    if (av.person) {
      try { av.person.remove?.(); } catch {}
      av.person = null;
    }
  }

  clear() {
    for (const av of this.avatars.values()) this._removePerson(av);
    this.avatars.clear();
    this._wasPing = false;
    this.ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  dispose() {
    this.clear();
    removeEventListener('resize', this._onResize);
    this.canvas.remove();
  }

  update(dt, opts = {}) {
    const { active = false, role = 'survivor', visibility = 'ping', pingActive = false } = opts;
    const g = this.ctx;
    if (!g) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    if (!active) return;

    const G = this.G;
    const now = performance.now();
    const k = Math.min(1, Math.max(0.05, (dt || 0.016) * 14));

    // Trigger radar snapshot when ping pulse turns on
    if (pingActive && !this._wasPing && visibility === 'ping') {
      for (const av of this.avatars.values()) {
        if (av.role === 'survivor' && av.alive && av.lastSeen) {
          av.pingPos = [av.pos[0], av.pos[1] + 1.4, av.pos[2]];
          av.pingAt = now;
        }
      }
      try {
        // Subtle sonar blip for God
        if (role === 'god' && G.audio?.ctx && !G.settings?.muted) {
          const ctx = G.audio.ctx;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(880, ctx.currentTime);
          osc.frequency.exponentialRampToValueAtTime(620, ctx.currentTime + 0.25);
          gain.gain.setValueAtTime(0.08 * (G.settings.volume ?? 0.7), ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.36);
        }
      } catch {}
    }
    this._wasPing = pingActive;

    const cam = G.camera;
    const proj = G.THREE ? new G.THREE.Vector3() : null;

    for (const av of this.avatars.values()) {
      if (av.role !== 'survivor' || !av.alive || !av.lastSeen) continue;

      // Resolve world position (prefer live vessel-local attach so remote players don't lag on rolling decks)
      let tx = av.targetPos[0], ty = av.targetPos[1], tz = av.targetPos[2];
      if (av.shipId && av.loc && toWorldOnShip(G, av.shipId, av.loc, _v)) {
        tx = _v.x; ty = _v.y; tz = _v.z;
      }

      const distSnap = Math.hypot(tx - av.pos[0], ty - av.pos[1], tz - av.pos[2]);
      if (distSnap > 18) {
        av.pos[0] = tx; av.pos[1] = ty; av.pos[2] = tz;
      } else {
        av.pos[0] += (tx - av.pos[0]) * k;
        av.pos[1] += (ty - av.pos[1]) * k;
        av.pos[2] += (tz - av.pos[2]) * k;
      }

      let dyaw = av.targetYaw - av.yaw;
      dyaw -= Math.PI * 2 * Math.round(dyaw / (Math.PI * 2));
      av.yaw += dyaw * k;

      // Sync backing Person entity
      if (av.person && !av.person.gone) {
        const p = av.person;
        p.prev[0] = p.pos[0]; p.prev[1] = p.pos[1]; p.prev[2] = p.pos[2];
        p.pos[0] = av.pos[0]; p.pos[1] = av.pos[1]; p.pos[2] = av.pos[2];
        p.rpos[0] = av.pos[0]; p.rpos[1] = av.pos[1]; p.rpos[2] = av.pos[2];
        p.rel[0] = av.vel[0]; p.rel[1] = av.vel[1]; p.rel[2] = av.vel[2];
        p.vel[0] = av.vel[0]; p.vel[1] = av.vel[1]; p.vel[2] = av.vel[2];
        p.yawPrev = p.yaw;
        p.yaw = p.ryaw = av.yaw;
        p.rq[0] = p.rq[2] = 0;
        p.rq[1] = Math.sin(-av.yaw / 2);
        p.rq[3] = Math.cos(-av.yaw / 2);
        p.state = av.st === 'swim' ? 'swim' : av.st === 'dead' ? 'dead' : 'stand';
      }

      if (!proj || !cam) continue;

      // Draw markers based on viewer role & visibility setting
      const drawTag = (worldPos, style, label) => {
        proj.set(worldPos[0], worldPos[1], worldPos[2]).project(cam);
        if (proj.z < -1 || proj.z > 1) return;
        const sx = (proj.x * 0.5 + 0.5) * this.w;
        const sy = (-proj.y * 0.5 + 0.5) * this.h;
        if (sx < -40 || sx > this.w + 40 || sy < -40 || sy > this.h + 40) return;

        const d = Math.round(Math.hypot(worldPos[0] - cam.position.x, worldPos[1] - cam.position.y, worldPos[2] - cam.position.z));
        if (style === 'ally') {
          g.save();
          g.fillStyle = '#86e3b0';
          g.beginPath(); g.arc(sx, sy, 4, 0, Math.PI * 2); g.fill();
          g.font = '600 12px "Segoe UI Variable Text","Segoe UI",sans-serif';
          g.textAlign = 'center';
          g.fillStyle = 'rgba(8,20,26,0.75)';
          g.fillText(`${label} (${d}m)`, sx + 1, sy - 9);
          g.fillStyle = '#e8f8f0';
          g.fillText(`${label} (${d}m)`, sx, sy - 10);
          g.restore();
        } else if (style === 'always') {
          g.save();
          g.strokeStyle = '#ff7a6b';
          g.fillStyle = 'rgba(255,122,107,0.28)';
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(sx, sy - 9); g.lineTo(sx + 8, sy); g.lineTo(sx, sy + 9); g.lineTo(sx - 8, sy); g.closePath();
          g.fill(); g.stroke();
          g.font = '600 11px "Segoe UI Variable Text","Segoe UI",sans-serif';
          g.textAlign = 'center';
          g.fillStyle = '#ffd5cf';
          g.fillText(`${label} · ${d}m`, sx, sy - 14);
          g.restore();
        } else if (style === 'ping') {
          const age = (now - av.pingAt) / 1000;
          const fade = Math.max(0, 1 - age / 5);
          if (fade <= 0) return;
          const pulse = 14 + (age % 1.2) * 34;
          g.save();
          g.globalAlpha = fade;
          g.strokeStyle = '#ff7a6b';
          g.lineWidth = 2.5;
          g.beginPath(); g.arc(sx, sy, pulse, 0, Math.PI * 2); g.stroke();
          g.fillStyle = '#ff7a6b';
          g.beginPath(); g.arc(sx, sy, 5, 0, Math.PI * 2); g.fill();
          g.font = '700 12px "Segoe UI Variable Text","Segoe UI",sans-serif';
          g.textAlign = 'center';
          g.fillStyle = '#ffe5e0';
          g.fillText(`PING · ${d}m`, sx, sy - 14);
          g.restore();
        }
      };

      if (role === 'survivor' || role === 'spectator') {
        drawTag([av.pos[0], av.pos[1] + 2.1, av.pos[2]], 'ally', av.name);
      } else if (role === 'god') {
        if (visibility === 'always') {
          drawTag([av.pos[0], av.pos[1] + 2.1, av.pos[2]], 'always', av.name);
        } else if (visibility === 'ping' && pingActive && av.pingPos) {
          drawTag(av.pingPos, 'ping', av.name);
        }
      }
    }
  }
}
