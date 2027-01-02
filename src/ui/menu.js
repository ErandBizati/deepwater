// Main Menu, Mode Selection, and 6-Digit Code Multiplayer Lobby UI.
import { formatDollars } from '../mp/economy.js';
import { formatCode, normalizeCode } from '../net/p2p.js';

const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};

const esc = s => String(s ?? '').replace(/[<&>"]/g, c => ({ '<': '&lt;', '&': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

export class MainMenu {
  constructor(G) {
    this.G = G;
    this.view = null; // null | 'main' | 'mp' | 'lobby'
    this.errorText = '';
    this._unsub = null;

    if (!document.querySelector('link[data-dw-menu]')) {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = new URL('./menu.css', import.meta.url).href;
      l.dataset.dwMenu = '1';
      document.head.appendChild(l);
    }

    this.root = el('div', 'dw-menu-root');
    this.root.hidden = true;
    document.body.appendChild(this.root);

    for (const ev of ['pointerdown', 'mousedown', 'wheel', 'keydown', 'keyup']) {
      this.root.addEventListener(ev, e => e.stopPropagation());
    }

    if (G.mp) {
      this._unsub = G.mp.onChange(() => {
        if (this.view === 'lobby') this.render();
        else if (this.view === 'mp' && G.mp.state === 'connecting') {
          const st = this.root.querySelector('#mp-connect-status');
          if (st) st.textContent = G.mp.connectStatus || 'Connecting…';
        }
      });
    }
  }

  get open() {
    return this.view !== null && !this.root.hidden;
  }

  show(view = 'main') {
    this.view = view;
    this.errorText = '';
    this.root.hidden = false;
    this.G.hud?.setMpLock?.('menu');
    if (document.pointerLockElement) document.exitPointerLock?.();
    this.render();
  }

  hide() {
    this.view = null;
    this.root.hidden = true;
  }

  enterSandbox() {
    this.hide();
    this.G.hud?.setMpLock?.(null);
    this.G.renderer?.domElement?.focus?.();
  }

  render() {
    if (!this.view) return;
    if (this.view === 'main') this._renderMain();
    else if (this.view === 'mp') this._renderMpHub();
    else if (this.view === 'lobby') this._renderLobby();
  }

  _renderMain() {
    this.root.innerHTML = `
      <div class="dw-menu-card">
        <div class="dw-brand">
          <h1>Deepwater</h1>
          <p>Choose how you want to play</p>
        </div>
        <div class="dw-mode-grid">
          <button class="dw-mode-btn" data-act="sandbox">
            <span class="dw-mode-tag">Singleplayer</span>
            <b>Sandbox</b>
            <span>Full ship physics, San Marea city, weapons, disasters, fluids, magic, and free control.</span>
          </button>
          <button class="dw-mode-btn mp" data-act="multiplayer">
            <span class="dw-mode-tag">1 vs. Many</span>
            <b>Multiplayer</b>
            <span>God vs. Survivors. Share a 6-digit code — whoever creates the lobby hosts the game.</span>
          </button>
        </div>
      </div>
    `;
    this.root.querySelector('[data-act="sandbox"]').onclick = () => this.enterSandbox();
    this.root.querySelector('[data-act="multiplayer"]').onclick = () => this.show('mp');
  }

  _renderMpHub() {
    const mp = this.G.mp;
    const defaultName = esc(mp?.name || 'Player');
    const busy = mp?.state === 'connecting';

    this.root.innerHTML = `
      <div class="dw-menu-card">
        <div class="dw-menu-head">
          <h2>Multiplayer</h2>
          <button class="mp-btn sm" data-act="back">Back</button>
        </div>
        <div class="dw-field">
          <label for="mp-name">Display Name</label>
          <input id="mp-name" class="dw-input" maxlength="20" value="${defaultName}" placeholder="Your name">
        </div>
        <div class="dw-mp-hub-grid">
          <div class="dw-hub-box">
            <h3>Create a Lobby</h3>
            <p>You become the host and get a 6-digit code for your friends to join instantly.</p>
            <button class="mp-btn gold" data-act="host" ${busy ? 'disabled' : ''}>Create Lobby</button>
          </div>
          <div class="dw-hub-box">
            <h3>Join with Code</h3>
            <input id="mp-code" class="dw-input dw-code-input" maxlength="7" inputmode="numeric" autocomplete="off" placeholder="000 000">
            <button class="mp-btn primary" data-act="join" ${busy ? 'disabled' : ''}>${busy ? 'Joining…' : 'Join Lobby'}</button>
          </div>
        </div>
        <div id="mp-connect-status" class="dw-status-line">${busy ? esc(mp.connectStatus || 'Connecting…') : ''}</div>
        <div class="dw-err">${esc(this.errorText)}</div>
      </div>
    `;

    this.root.querySelector('[data-act="back"]').onclick = () => this.show('main');
    const nameInput = this.root.querySelector('#mp-name');
    const codeInput = this.root.querySelector('#mp-code');

    // Auto-format 6-digit code as "123 456"
    codeInput.addEventListener('input', () => {
      const clean = normalizeCode(codeInput.value);
      codeInput.value = clean.length > 3 ? `${clean.slice(0, 3)} ${clean.slice(3)}` : clean;
    });

    this.root.querySelector('[data-act="host"]').onclick = async () => {
      this.errorText = '';
      try {
        await mp.host({ name: nameInput.value });
        this.show('lobby');
      } catch (e) {
        this.errorText = e.message || 'Could not create lobby';
        this.render();
      }
    };

    const doJoin = async () => {
      this.errorText = '';
      const code = normalizeCode(codeInput.value);
      if (code.length < 4) {
        this.errorText = 'Enter the 6-digit code from the host.';
        this.render();
        return;
      }
      try {
        await mp.join({ code, name: nameInput.value });
        this.show('lobby');
      } catch (e) {
        this.errorText = e.message || 'Could not join lobby';
        this.render();
      }
    };

    this.root.querySelector('[data-act="join"]').onclick = doJoin;
    codeInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') doJoin();
    });
  }

  _signalPill(mp) {
    if (!mp.isHost) {
      return '<span class="dw-sig online"><i class="sig-dot"></i>Connected to Host (P2P)</span>';
    }
    if (mp.signalStatus === 'online') {
      return '<span class="dw-sig online"><i class="sig-dot"></i>Live · Ready for friends</span>';
    }
    if (mp.signalStatus === 'local') {
      return '<span class="dw-sig local"><i class="sig-dot"></i>Local / LAN ready</span>';
    }
    return '<span class="dw-sig connecting"><i class="sig-dot"></i>Going live…</span>';
  }

  _renderLobby() {
    const mp = this.G.mp;
    const lob = mp?.lobby;
    if (!lob) {
      this.root.innerHTML = `<div class="dw-menu-card"><h2>Starting lobby…</h2></div>`;
      return;
    }
    const isHost = mp.isHost;
    const s = lob.settings;
    const players = lob.players || [];
    const me = players.find(p => p.id === mp.selfId);
    const spacedCode = formatCode(lob.code);

    const pRows = players.map(p => {
      const isChosenGod = s.godChoice === p.id;
      const godTag = isChosenGod ? '<span class="dw-badge god">GOD</span>' : '';
      const hostTag = p.isHost ? '<span class="dw-badge host">HOST</span>' : '';
      const rdyTag = p.ready ? '<span class="dw-badge ready">READY</span>' : '';
      const pickBtn = isHost
        ? `<button type="button" class="dw-god-pick ${isChosenGod ? 'on' : ''}" data-make-god="${esc(p.id)}">${isChosenGod ? 'God' : 'Make God'}</button>`
        : godTag;
      return `<div class="dw-prow">
        <span><span class="dot" style="background:${esc(p.color || '#4fd1e0')}"></span>${esc(p.name)}${p.id === mp.selfId ? ' <small>(you)</small>' : ''}</span>
        <span class="dw-badges">${hostTag}${rdyTag}${pickBtn}</span>
      </div>`;
    }).join('');

    const godOpts = [
      `<option value="random" ${s.godChoice === 'random' ? 'selected' : ''}>Random each round</option>`,
      ...players.map(p => `<option value="${esc(p.id)}" ${s.godChoice === p.id ? 'selected' : ''}>${esc(p.name)}</option>`),
    ].join('');

    const seg = (key, cur, items) => `
      <div class="dw-seg-mp">
        ${items.map(([v, label]) => `<button type="button" data-set="${key}" data-val="${esc(v)}" class="${String(cur) === String(v) ? 'on' : ''}" ${!isHost ? 'disabled' : ''}>${esc(label)}</button>`).join('')}
      </div>
    `;

    const chatLines = (lob.chat || []).map(c =>
      `<div><b style="color:${esc(c.color || '#4fd1e0')}">${esc(c.name)}:</b> ${esc(c.text)}</div>`
    ).join('');

    const timeChoices = [120, 180, 300, 480, 600, 900];
    const survCount = lob.survivorCountPreview || Math.max(1, players.length - 1);

    this.root.innerHTML = `
      <div class="dw-menu-card lobby">
        <div class="dw-menu-head">
          <h2>God vs. Survivors Lobby</h2>
          <button class="mp-btn danger sm" data-act="leave">Leave Lobby</button>
        </div>

        <div class="dw-conn-bar">
          <span class="dw-code-label">Lobby Code</span>
          <span class="dw-room-code">${esc(spacedCode)}</span>
          <button class="mp-btn sm" data-act="copy">Copy Code</button>
          <span class="dw-sig-wrap">${this._signalPill(mp)}</span>
        </div>

        <div class="dw-lobby-grid">
          <div class="dw-panel">
            <h3>Players (${players.length})</h3>
            <div class="dw-plist">${pRows}</div>
            <h3 style="margin-top:6px">Chat</h3>
            <div class="dw-chat-log" id="mp-chat-log">${chatLines || '<span style="opacity:.5">Say hi…</span>'}</div>
            <form class="dw-chat-form" id="mp-chat-form">
              <input class="dw-input" id="mp-chat-in" maxlength="180" placeholder="Message lobby…">
              <button class="mp-btn sm" type="submit">Send</button>
            </form>
          </div>

          <div class="dw-panel">
            <h3>Match Settings ${isHost ? '' : '<small style="font-weight:500;opacity:.65">(Host controls)</small>'}</h3>
            <div class="dw-settings-grid">
              <div class="dw-srow full">
                <label>God Player</label>
                <select class="dw-select" data-sel="godChoice" ${!isHost ? 'disabled' : ''}>${godOpts}</select>
              </div>
              <div class="dw-srow full">
                <label>Spawn Location</label>
                ${seg('spawnMode', s.spawnMode, [['random', 'Random (City + Ships)'], ['city', 'City Only'], ['ship', 'Ships Only']])}
              </div>
              <div class="dw-srow">
                <label>Lives per Survivor <span>${s.lives}</span></label>
                <input type="range" min="1" max="10" step="1" value="${s.lives}" data-range="lives" ${!isHost ? 'disabled' : ''}>
              </div>
              <div class="dw-srow">
                <label>Ships on Map <span>${s.shipCount}</span></label>
                <input type="range" min="2" max="6" step="1" value="${s.shipCount}" data-range="shipCount" ${!isHost ? 'disabled' : ''}>
              </div>
              <div class="dw-srow full">
                <label>Time Limit</label>
                ${seg('timeLimitSec', s.timeLimitSec, timeChoices.map(t => [t, `${Math.round(t / 60)}m`]))}
              </div>
              <div class="dw-srow full">
                <label>God Dollars Budget Tier</label>
                ${seg('budgetTier', s.budgetTier, [['tight', 'Tight'], ['balanced', 'Balanced'], ['chaos', 'Chaos']])}
              </div>
              <div class="dw-srow full">
                <label>Survivor Visibility to God</label>
                ${seg('visibility', s.visibility, [['hidden', 'Hidden'], ['ping', 'Radar Ping (30s)'], ['always', 'Always Visible']])}
              </div>
              <div class="dw-srow full">
                <label>Survivor Gear</label>
                ${seg('survivorWeapons', s.survivorWeapons, [['unarmed', 'Unarmed (Run / Hide)'], ['firearms', 'Firearms Allowed']])}
              </div>
              <div class="dw-srow full">
                <div class="dw-budget-preview">
                  <span>Starting God Dollars (${survCount} ${survCount === 1 ? 'survivor' : 'survivors'})</span>
                  <span>${formatDollars(lob.previewBudget)}${lob.killBounty ? ` (+$${lob.killBounty} / kill)` : ''}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="dw-lobby-foot">
          <span style="font-size:12.5px;color:rgba(226,238,243,.68)">
            ${isHost
              ? (players.length < 2 ? `Share code ${spacedCode} — or press Solo Test to preview.` : 'Ready to launch when everyone is set.')
              : 'Waiting for the host to start the match.'}
          </span>
          <div class="dw-lobby-actions">
            ${!isHost ? `<button class="mp-btn ${me?.ready ? 'gold' : 'primary'}" data-act="ready">${me?.ready ? 'Unready' : 'Ready'}</button>` : ''}
            ${isHost && players.length < 2 ? '<button class="mp-btn" data-act="solo">Solo Test (as God)</button>' : ''}
            ${isHost ? `<button class="mp-btn gold" data-act="start" ${players.length < 2 ? 'disabled' : ''}>Start Match</button>` : ''}
          </div>
        </div>
      </div>
    `;

    this.root.querySelector('[data-act="leave"]').onclick = () => mp.leave(true);
    this.root.querySelector('[data-act="copy"]').onclick = async () => {
      try {
        await navigator.clipboard.writeText(lob.code);
        this.G.hud?.toast?.(`Copied code ${spacedCode}`, 1800);
      } catch {
        this.G.hud?.toast?.(`Code: ${spacedCode}`, 2400);
      }
    };

    const chatLog = this.root.querySelector('#mp-chat-log');
    if (chatLog) chatLog.scrollTop = chatLog.scrollHeight;
    this.root.querySelector('#mp-chat-form')?.addEventListener('submit', e => {
      e.preventDefault();
      const inp = this.root.querySelector('#mp-chat-in');
      if (inp.value.trim()) {
        mp.sendChat(inp.value);
        inp.value = '';
      }
    });

    if (isHost) {
      this.root.querySelectorAll('[data-set]').forEach(btn => {
        btn.onclick = () => {
          const k = btn.dataset.set;
          const v = k === 'timeLimitSec' ? Number(btn.dataset.val) : btn.dataset.val;
          mp.updateSettings({ [k]: v });
        };
      });
      this.root.querySelectorAll('[data-range]').forEach(inp => {
        inp.onchange = () => mp.updateSettings({ [inp.dataset.range]: Number(inp.value) });
      });
      this.root.querySelectorAll('[data-sel]').forEach(sel => {
        sel.onchange = () => mp.updateSettings({ [sel.dataset.sel]: sel.value });
      });
      this.root.querySelectorAll('[data-make-god]').forEach(btn => {
        btn.onclick = () => {
          const pid = btn.dataset.makeGod;
          mp.updateSettings({ godChoice: s.godChoice === pid ? 'random' : pid });
        };
      });
      this.root.querySelector('[data-act="start"]')?.addEventListener('click', () => mp.startMatch(false));
      this.root.querySelector('[data-act="solo"]')?.addEventListener('click', () => mp.startMatch(true));
    } else {
      this.root.querySelector('[data-act="ready"]')?.addEventListener('click', () => mp.setReady(!me?.ready));
    }
  }

  dispose() {
    this._unsub?.();
    this.root.remove();
  }
}
