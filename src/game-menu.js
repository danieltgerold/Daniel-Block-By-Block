import { CONTROL_GROUPS, CONTROL_NAMES, DEFAULT_BINDINGS, describeBinding, inputCode, validBinding } from './key-bindings.js';
import { DIFFICULTIES } from './difficulty.js';

const pageTitles = { home: 'Game Menu', settings: 'Settings', controls: 'Controls', display: 'Display',
  world: 'World Settings', player: 'Player', skins: 'Skins', 'skin-editor': 'Edit Skin', audio: 'Audio' };

export class GameMenu {
  constructor(document, window, controller, bindings, clearInput, { onTitle = () => {}, showSkin = () => {}, openSkinEditor = () => {}, closeSkinEditor = () => {} } = {}) {
    Object.assign(this, { document, controller, bindings, clearInput, onTitle, showSkin, openSkinEditor, closeSkinEditor });
    this.home = 'home';
    this.root = document.getElementById('intro');
    this.panel = this.root.querySelector('.esc-panel');
    this.title = document.getElementById('intro-title');
    this.capture = document.getElementById('binding-capture');
    this.note = document.getElementById('binding-note');
    this.replaceButton = document.getElementById('replace-binding');
    this.rows = document.getElementById('control-bindings');
    this.time = document.getElementById('time-of-day');
    this.timeValue = document.getElementById('time-of-day-value');
    this.randomTicks = document.getElementById('random-tick-speed');
    this.randomValue = document.getElementById('random-tick-speed-value');
    this.difficulty = document.getElementById('world-difficulty');
    this.difficultyValue = document.getElementById('world-difficulty-value');
    this.difficulty?.addEventListener('input', () => {
      const world = this.controller?.world;
      if (!world) return;
      if(this.online) {if(this.online.canEditWorld)this.online.setting('difficulty',Number(this.difficulty.value));return;}
      world.setDifficulty(Number(this.difficulty.value));
      this.difficultyValue.value = DIFFICULTIES[world.difficulty];
    });
    this.ruleButtons = [...this.root.querySelectorAll('[data-world-rule]')];
    this.modeButtons = [...this.root.querySelectorAll('[data-game-mode]')];
    this.pages = [...this.root.querySelectorAll('[data-menu-view]')];
    this.root.addEventListener('click', event => this.click(event));
    this.time.addEventListener('pointerdown', () => { this.draggingTime = true; });
    for (const name of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(name, () => { this.draggingTime = false; });
    this.time.addEventListener('input', () => this.setTime(Number(this.time.value)));
    this.randomTicks.addEventListener('input', () => {
      if (!this.controller) return;
      if(this.online) {if(this.online.canEditWorld)this.online.setting('randomTickSpeed',Number(this.randomTicks.value));return;}
      this.controller.world.randomTickSpeed = Number(this.randomTicks.value);
      this.randomValue.value = this.randomTicks.value;
    });
    // A captured press must not also click a button or open a context menu.
    for (const name of ['mouseup', 'click', 'auxclick', 'contextmenu']) window.addEventListener(name, event => {
      if (this.capturedMouse !== event.button || name === 'click' && event.detail === 0) return;
      event.preventDefault(); event.stopImmediatePropagation();
    }, true);
    this.show('home', false);
  }

  open(visible, home = 'home') {
    this.home = home;
    this.root.hidden = !visible;
    this.capturedMouse = null;
    if (visible) this.show(home);
    else {
      if (this.page === 'skin-editor') this.closeSkinEditor();
      this.pending = null;
      this.draggingTime = false;
    }
  }

  show(page, focus = true) {
    if (page === 'player' && (this.controller || this.home !== 'settings')) return;
    if(this.online && !this.online.canEditWorld && page!=='home')return;
    if (this.page === 'skin-editor' && page !== 'skin-editor') this.closeSkinEditor();
    this.page = page;
    this.pending = null;
    this.draggingTime = false;
    this.capture.hidden = true;
    for (const view of this.pages) view.hidden = view.dataset.menuView !== page;
    this.title.textContent = pageTitles[page];
    if (page === 'controls') this.renderBindings();
    if (page === 'world') this.syncWorld();
    if (page === 'skins') this.showSkin();
    if (page === 'skin-editor') this.openSkinEditor();
    this.panel.scrollTop = 0;
    if (focus) this.title.focus({ preventScroll: true });
  }

  click(event) {
    const button = event.target.closest('button');
    if (!button || this.panel.inert) return;
    const { menuPage, binding, resetBinding, worldRule, gameMode, timePreset } = button.dataset;
    const world = this.controller?.world;
    if(this.online && (worldRule || gameMode || timePreset!==undefined)) {
      if(!this.online.canEditWorld)return;
      if(worldRule)this.online.setting(worldRule,!world[worldRule]);
      else if(gameMode)this.online.setting('gameMode',gameMode);
      else this.setTime(Number(timePreset));
      return;
    }
    if (menuPage === 'title') this.onTitle();
    else if (menuPage) this.show(menuPage === 'home' ? this.home : menuPage);
    else if (binding) this.beginBinding(binding);
    else if (resetBinding) this.propose(resetBinding, DEFAULT_BINDINGS[resetBinding]);
    else if (button.id === 'reset-bindings') {
      this.bindings.reset(); this.clearInput({ preserveMomentum: true }); this.finishBinding();
    } else if (button.id === 'replace-binding' && this.pending?.code) {
      this.assign(this.pending.action, this.pending.code, true);
    } else if (button.id === 'cancel-binding') this.finishBinding(this.pending?.action);
    else if (world && worldRule) { world[worldRule] = !world[worldRule]; this.syncWorld(); }
    else if (world && gameMode) { this.controller.setGameMode(gameMode); this.syncWorld(); }
    else if (world && timePreset !== undefined) this.setTime(Number(timePreset));
  }

  onlinePermission(channel = null) {
    this.online=channel;
    const locked=Boolean(channel&&!channel.canEditWorld);
    for(const button of this.root.querySelectorAll('[data-menu-view="home"] [data-menu-page]')) {
      if(['settings','world','controls','display','audio','skins'].includes(button.dataset.menuPage))button.hidden=locked;
    }
    if(locked&&this.page!=='home'&&!this.root.hidden)this.show('home');
  }

  renderBindings() {
    const create = (tag, text, className) => {
      const element = this.document.createElement(tag);
      element.textContent = text;
      element.className = className;
      return element;
    };
    this.rows.replaceChildren(...CONTROL_GROUPS.map(([group, controls]) => {
      const section = create('section', '', 'esc-key-group');
      section.append(create('h2', group, ''));
      for (const [action, label] of controls) {
        const row = create('div', '', 'esc-key-row');
        const bind = create('button', describeBinding(this.bindings.values[action], action), 'esc-button');
        bind.type = 'button'; bind.dataset.binding = action;
        bind.setAttribute('aria-label', `${label}, ${bind.textContent}`);
        const reset = create('button', 'Reset', 'esc-button');
        reset.type = 'button'; reset.dataset.resetBinding = action;
        reset.setAttribute('aria-label', `Reset ${label}`);
        row.append(create('span', label, ''), bind, reset);
        section.append(row);
      }
      return section;
    }));
  }

  beginBinding(action) {
    this.pending = { action };
    this.note.textContent = `${CONTROL_NAMES[action]} · ${describeBinding(this.bindings.values[action], action)}. Press a key or mouse button.`;
    this.replaceButton.hidden = true;
    this.capture.hidden = false;
    this.capture.scrollIntoView?.({ block: 'nearest' });
    this.clearInput({ preserveMomentum: true });
  }

  propose(action, code) {
    const conflict = this.bindings.conflict(action, code);
    if (!conflict) { this.assign(action, code); return; }
    this.pending = { action, code };
    this.note.textContent = `${describeBinding(code, action)} is assigned to ${CONTROL_NAMES[conflict]}. Replace it with ${CONTROL_NAMES[action]}?`;
    this.replaceButton.hidden = false;
    this.capture.hidden = false;
    this.replaceButton.focus();
  }

  assign(action, code, replace = false) {
    this.bindings.set(action, code, replace);
    this.clearInput({ preserveMomentum: true });
    this.finishBinding(action);
  }

  finishBinding(action) {
    this.pending = null;
    this.capture.hidden = true;
    this.renderBindings();
    this.rows.querySelector(`[data-binding="${action}"]`)?.focus({ preventScroll: true });
  }

  handleKeyDown(event) {
    if (this.panel.inert) return true;
    if (event.key === 'Escape' || event.code === 'Escape') {
      if (!event.repeat) {
        if (this.pending) this.finishBinding(this.pending.action);
        else if (this.page === 'skin-editor') this.show('skins');
        else if (this.page !== this.home) this.show(this.home);
        else if (this.home === 'settings') this.onTitle();
      }
      return true;
    }
    if (!this.pending || this.pending.code) return false;
    if (!event.repeat) this.captureInput(event);
    return true;
  }

  handleMouseDown(event) {
    this.capturedMouse = null;
    if (!this.pending || this.pending.code || event.target.closest?.('#cancel-binding')) return false;
    this.capturedMouse = event.button;
    this.captureInput(event);
    return true;
  }

  captureInput(event) {
    const code = inputCode(event);
    if (validBinding(code)) this.propose(this.pending.action, code);
    else this.note.textContent = 'That key is reserved or unavailable. Try another input.';
  }

  setTime(phase) {
    if(this.online) {if(this.online.canEditWorld)this.online.setting('phase',phase);return;}
    this.controller?.world.clock.setPhase(phase);
    this.syncTime(true);
  }

  syncWorld() {
    const { world, gameMode } = this.controller;
    const seed = this.document.getElementById('active-world-seed');
    if (seed) {
      seed.hidden = world.seed == null;
      seed.querySelector('output').textContent = world.seed ?? '';
    }
    for (const button of this.modeButtons) button.setAttribute('aria-pressed', String(button.dataset.gameMode === gameMode));
    for (const button of this.ruleButtons) {
      const enabled = Boolean(world[button.dataset.worldRule]);
      button.setAttribute('aria-pressed', String(enabled));
      button.textContent = enabled ? 'On' : 'Off';
    }
    this.randomTicks.value = this.randomValue.value = String(world.randomTickSpeed);
    if (this.difficulty) {
      this.difficulty.value = String(world.difficulty);
      this.difficultyValue.value = DIFFICULTIES[world.difficulty];
    }
    this.syncTime(true);
  }

  syncTime(force = false) {
    if (this.root.hidden || this.page !== 'world' || this.draggingTime && !force) return;
    const value = String(this.controller.world.clock.phase);
    if (this.time.value !== value) this.time.value = value;
    if (this.timeValue.value !== value) this.timeValue.value = value;
  }
}
