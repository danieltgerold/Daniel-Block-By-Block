import { ChatService, LocalPlayerProfile, SERVER_ID } from './chat.js';

import { DeveloperSequence } from './developer-sequence.js';
import { DEFAULT_BINDINGS, inputCode, KeyBindings } from './key-bindings.js';
const movementActions = new Set(['forward', 'left', 'back', 'right', 'jump', 'sneak', 'sprint']);
const worldActions = new Set(['attack', 'use', 'pick']);
const inventoryAction = action => action === 'drop' || action === 'swap' || action?.startsWith('hotbar');
const consume = event => { event.preventDefault(); event.stopImmediatePropagation(); };

export const isTextEntry = target => Boolean(target?.closest?.('input, textarea, select, [contenteditable="true"]'));

// All game/chat/menu keyboard routing lives here, so text fields cannot leak
// WASD, F5, jump, or mining input into gameplay. No pointer-lock mock is used in
// production; tests inject only the browser capture/unlock boundaries.
export class ChatUI {
  constructor({ document, window, controller, clearInput, requestCapture, requestUnlock,
    onModeChange = () => {}, onCameraCycle = () => {}, onHitboxToggle = () => {}, onGameAction = () => {}, inventoryUI = null, gameMenu = null, storage, bindings = new KeyBindings(storage), createId, broadcast, now, initialMode = 'menu' }) {
    this.document = document;
    this.window = window;
    this.controller = controller;
    this.clearInput = clearInput;
    this.requestCapture = requestCapture;
    this.requestUnlock = requestUnlock;
    this.onModeChange = onModeChange;
    this.onCameraCycle = onCameraCycle;
    this.onHitboxToggle = onHitboxToggle;
    Object.assign(this, { inventoryUI, gameMenu, bindings, onGameAction });
    this.f3Held = false;
    this.heldInputs = new Map();
    this.now = now ?? (() => performance.now());
    this.lastMessageAt = -Infinity;
    this.pointerLocked = false;
    this.mode = null;
    this.developerSequence = new DeveloperSequence({ now });
    this.completion = null;
    this.elements = Object.fromEntries(['chat-panel', 'chat-log', 'chat-form', 'chat-input',
      'name-form', 'player-name', 'name-error', 'resume-note', 'chat-completions'].map(id => [id, document.getElementById(id)]));
    try { storage?.removeItem('block-by-block.first-person-body'); } catch { /* Remove obsolete preference when storage allows. */ }
    this.profile = new LocalPlayerProfile(storage, createId);
    this.service = new ChatService({ profile: this.profile, controller, broadcast });
    this.elements['player-name'].value = this.profile.player.displayName;
    this.clearDebugKeys = () => { this.f3Held = false; this.heldInputs.clear(); };
    this.onBlur = () => {
      this.clearDebugKeys();
      this.clearInput({ preserveMomentum: !this.controller?.vitals?.dead });
    };
    this.onVisibilityChange = () => { if (document.hidden) this.onBlur(); };
    this.inputListeners = {
      keydown: event => this.handleKeyDown(event),
      mousedown: event => this.handleMouseDown(event),
      keyup: event => this.releaseInput(event),
      mouseup: event => this.releaseInput(event),
      contextmenu: event => { if (this.mode === 'playing') event.preventDefault(); },
      blur: this.onBlur,
    };
    for (const [type, listener] of Object.entries(this.inputListeners)) window.addEventListener(type, listener, type !== 'blur');
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.elements['name-form'].addEventListener('submit', event => {
      event.preventDefault();
      if (this.controller || this.mode !== 'title-settings' || this.gameMenu && this.gameMenu.page !== 'player') return;
      const field = this.elements['player-name'];
      const result = this.profile.rename(field.value);
      this.elements['name-error'].textContent = result.ok
        ? (result.persisted ? '' : 'Name changed for this session; browser storage is unavailable.') : result.error;
      field.setAttribute('aria-invalid', String(!result.ok));
      if (result.ok) field.value = this.profile.player.displayName;
    });
    this.elements['chat-form'].addEventListener('submit', event => {
      event.preventDefault();
      if (this.mode === 'chat') this.closeChat(true);
      if (this.mode === 'sleeping') this.sendFromBed();
    });
    this.elements['resume-note'].addEventListener('click', () => this.resume());
    this.elements['chat-input'].addEventListener('input', () => {
      this.completion = null;
      this.renderCompletions(this.service.completions(this.elements['chat-input'].value));
    });
    this.unsubscribe = this.service.subscribe(() => { this.lastMessageAt = this.now(); this.renderHistory(); });
    this.setMode(initialMode);
  }

  attachWorld(controller, inventoryUI = null) {
    this.controller = this.service.controller = controller;
    this.inventoryUI = inventoryUI;
    this.pointerLocked = false;
    this.clearDebugKeys();
    this.developerSequence.index = 0;
    this.service.messages.length = 0;
    this.lastMessageAt = -Infinity;
    this.elements['chat-input'].value = '';
    this.renderHistory();
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    if (mode !== 'playing') this.clearDebugKeys();
    if (!this.chatOpen) { this.completion = null; this.renderCompletions([]); }
    this.clearInput({ preserveMomentum: !this.controller?.vitals?.dead });
    this.document.body.classList.toggle('chat-open', this.chatOpen);
    this.document.body.classList.toggle('sleeping-chat', mode === 'sleeping');
    this.document.body.classList.toggle('inventory-open', mode === 'inventory');
    this.elements['resume-note'].hidden = mode !== 'ready';
    this.onModeChange(mode);
    this.renderHistory();
  }

  get chatOpen() { return this.mode === 'chat' || this.mode === 'sleeping'; }
  focusDraft() {
    const field=this.elements['chat-input'];
    field.focus({preventScroll:true});
    field.setSelectionRange(field.value.length,field.value.length);
    this.completion=null;
    this.renderCompletions(this.service.completions(field.value));
  }

  openChat(prefix = '') {
    if (this.controller?.vitals?.dead) return;
    if (!['playing', 'ready'].includes(this.mode)) return;
    this.setMode('chat');
    this.pointerLocked = false;
    this.requestUnlock();
    const field = this.elements['chat-input'];
    field.value = prefix === '/' ? '/' : '';
    this.focusDraft();
  }

  closeChat(submit = false) {
    const field = this.elements['chat-input'];
    if (submit) this.service.submit(field.value);
    field.value = '';
    field.blur();
    this.setMode('ready');
    this.resume();
  }

  openInventory(size = 2) {
    if (this.controller?.vitals?.dead) return;
    if (!this.inventoryUI || !['playing', 'ready'].includes(this.mode)) return;
    this.setMode('inventory'); this.pointerLocked = false; this.requestUnlock(); this.inventoryUI.open(size);
  }
  closeInventory() {
    this.inventoryUI?.close(); this.setMode('ready'); this.resume();
  }
  openFurnace(entity) {
    if (!entity || !this.inventoryUI || !['playing', 'ready'].includes(this.mode)) return;
    this.setMode('inventory'); this.pointerLocked = false; this.requestUnlock(); this.inventoryUI.openFurnace(entity);
  }
  openChest(chest) {
    if (!chest || this.controller?.vitals?.dead || !this.inventoryUI || !['playing','ready'].includes(this.mode)) return;
    this.setMode('inventory'); this.pointerLocked = false; this.requestUnlock(); this.inventoryUI.openChest(chest);
  }

  setSleeping(sleeping) {
    const field=this.elements['chat-input'];
    if (sleeping) {
      field.value='';
      this.setMode('sleeping');
      this.pointerLocked = false;
      this.requestUnlock();
      this.focusDraft();
    } else if (this.mode === 'sleeping') {
      if (field.value && !this.leavingBed && !this.controller.vitals?.dead) {
        this.setMode('chat'); this.focusDraft();
      } else {
        field.value=''; field.blur(); this.setMode('ready');
      }
    }
  }
  leaveBed() {
    this.leavingBed=true;
    try { this.controller.leaveBed(); } finally { this.leavingBed=false; }
    this.resume();
  }
  sendFromBed() {
    const field=this.elements['chat-input'], message=field.value;
    field.value=''; this.completion=null; this.renderCompletions([]);
    this.service.submit(message);
    if (this.mode==='sleeping') field.focus({preventScroll:true});
  }
  resume() {
    if (!this.controller) return;
    if (['sleeping','chat','inventory','death','sign','companion'].includes(this.mode)) return;
    // Capture may be denied after Escape's browser unlock gesture. In that case
    // stay ready, with a real click-to-resume button instead of opening the menu.
    Promise.resolve(this.requestCapture()).catch(() => {
      this.elements['resume-note'].hidden = false;
    });
  }

  onPointerLockChange(locked) {
    if (!this.controller) { if (locked) this.requestUnlock(); return; }
    this.pointerLocked = locked;
    if (locked) {
      if (['sleeping','chat','inventory','death','sign','companion'].includes(this.mode)) { this.requestUnlock(); return; }
      this.setMode('playing');
    } else if (this.mode === 'playing') {
      this.setMode('menu');
    }
  }

  pause() {
    if (!this.controller) return;
    if (this.mode === 'sleeping') { this.clearDebugKeys(); return; }
    if (this.mode === 'death') { this.requestUnlock(); return; }
    if (this.mode === 'inventory') this.inventoryUI?.close();
    this.elements['chat-input'].value = '';
    this.elements['chat-input'].blur();
    this.pointerLocked = false;
    this.setMode('menu');
    this.clearInput({preserveMomentum:!this.controller.vitals?.dead});
    this.requestUnlock();
  }

  handleKeyDown(event) {
    const { code } = event, escape = event.key === 'Escape' || code === 'Escape';
    if (['menu', 'title-settings'].includes(this.mode) && this.gameMenu?.handleKeyDown(event)) { consume(event); return; }
    if (!this.controller) return;
    if (['companion','reconnecting'].includes(this.mode)) return;
    const debugKey = code === 'F3' || event.key === 'F3';
    const action = this.bindings.action(code, this.f3Held);
    if (this.mode === 'sleeping') {
      if (escape) { consume(event); if (!event.repeat) this.leaveBed(); return; }
      if (debugKey || code==='F5' || action==='camera') { consume(event); return; }
      if (event.target===this.elements['chat-input']) {
        if (this.service.multiplayer && ['ArrowUp','ArrowDown'].includes(event.key) && this.service.completions(this.elements['chat-input'].value).length) {
          consume(event);this.highlightSuggestion(event.key==='ArrowUp'?-1:1);
        } else if (event.key==='Tab') { consume(event); this.complete(event.shiftKey); }
        else if (!event.isComposing && event.key==='Enter') { consume(event); if (!event.repeat) this.sendFromBed(); }
      }
      return;
    }
    if (this.mode === 'death') {
      if (escape || debugKey || action === 'camera' || code === 'F5') consume(event);
      else event.stopPropagation();
      return;
    }
    if (this.mode === 'playing' && debugKey) {
      if (!event.repeat) this.f3Held = true;
      this.developerSequence.feed(event);
      consume(event); return;
    }
    if (!this.service.multiplayer && this.developerSequence.feed(event)) {
      consume(event);
      if (this.controller.enableDeveloperMode()) this.service.reply('You have entered developer mode.');
      return;
    }
    if (this.developerSequence.index > 0 && !isTextEntry(event.target) && (!action || DEFAULT_BINDINGS[action] === code)) {
      consume(event); return;
    }
    if (this.mode === 'inventory') {
      if (this.inventoryUI?.creative?.active && (code === 'Tab'
        || ['Enter','Space'].includes(code) && event.target.closest?.('[data-creative-tab], [data-destroy]'))) {
        event.stopPropagation(); return;
      }
      if (isTextEntry(event.target) && !escape) {
        if (debugKey || code === 'F5') event.preventDefault();
        event.stopPropagation(); return;
      }
      consume(event);
      if (escape || action === 'inventory') { if (!event.repeat) this.closeInventory(); }
      else this.inventoryUI?.handleKey(this.inventoryEvent(action, event));
      return;
    }
    if (this.mode === 'chat') {
      if(this.service.multiplayer && ['ArrowUp','ArrowDown'].includes(event.key) && this.service.completions(this.elements['chat-input'].value).length) {
        consume(event);this.highlightSuggestion(event.key==='ArrowUp'?-1:1);return;
      }
      if (event.key === 'Tab') { consume(event); this.complete(event.shiftKey); return; }
      if (code === 'F5' || debugKey) { consume(event); return; }
      if (!event.isComposing && (event.key === 'Enter' || escape)) {
        consume(event);
        if (!event.repeat) this.closeChat(!escape);
      }
      return;
    }
    if (isTextEntry(event.target) || !['playing', 'ready'].includes(this.mode)) return;
    if (escape && this.mode === 'playing') {
      consume(event);
      if (!event.repeat) this.pause();
      return;
    }
    if (event.isComposing) return;
    if (this.pressAction(action, code, event) || this.mode === 'playing' && code === 'F5') consume(event);
  }

  inventoryEvent(action, event) {
    const code = inventoryAction(action) || action === 'chat' ? DEFAULT_BINDINGS[action]
      : ['ArrowUp', 'ArrowDown'].includes(event.code) ? event.code : undefined;
    return { code, repeat: event.repeat, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey };
  }

  handleMouseDown(event) {
    if (this.mode === 'menu' || this.mode === 'title-settings') {
      if (this.gameMenu?.handleMouseDown(event)) consume(event);
      return;
    }
    const code = inputCode(event), action = this.bindings.action(code, this.f3Held);
    if (this.mode === 'inventory') {
      if (isTextEntry(event.target)) return;
      if (action === 'inventory') { consume(event); this.closeInventory(); }
      else if (inventoryAction(action) || action === 'chat') {
        consume(event); this.inventoryUI?.handleKey(this.inventoryEvent(action, event));
      }
    } else if (this.mode === 'playing' && this.pressAction(action, code, event)) consume(event);
  }

  pressAction(action, code, event) {
    if (!action) return false;
    const repeat = event.repeat || this.heldInputs.has(code);
    if (action === 'chat' || action === 'command' || action === 'inventory') {
      if ((action === 'chat' || action === 'command') && (event.ctrlKey || event.metaKey || event.altKey)
        && !/^(Control|Meta|Alt)/.test(code)) return false;
      if (!repeat) {
        if (action === 'inventory') this.openInventory();
        else this.openChat(action === 'command' ? '/' : '');
      }
      return true;
    }
    if (this.mode !== 'playing') return false;
    if (inventoryAction(action)) this.inventoryUI?.gameplayKey(this.inventoryEvent(action, event));
    else if (!repeat) {
      this.heldInputs.set(code, action);
      if(movementActions.has(action)){
        if(this.service.multiplayer)this.service.multiplayer.inputKey(DEFAULT_BINDINGS[action],true);
        else this.controller.keyDown(DEFAULT_BINDINGS[action]);
      }
      else if (worldActions.has(action)) this.onGameAction(action, true);
      else if (action === 'camera') this.onCameraCycle();
      else if (action === 'hitboxes') this.onHitboxToggle();
    }
    return true;
  }

  releaseInput(event) {
    const code = inputCode(event);
    if (code === 'F3' || event.key === 'F3') this.f3Held = false;
    const action = this.heldInputs.get(code);
    if (!action) return;
    this.heldInputs.delete(code);
    if(movementActions.has(action)){
      if(this.service.multiplayer)this.service.multiplayer.inputKey(DEFAULT_BINDINGS[action],false);
      else this.controller.keyUp(DEFAULT_BINDINGS[action]);
    }
    if (worldActions.has(action)) this.onGameAction(action, false);
  }

  refreshSuggestions(index = this.completion?.index ?? -1) {
    if(!this.chatOpen)return;
    const matches=this.service.completions(this.elements['chat-input'].value);
    this.renderCompletions(matches,index);
  }

  highlightSuggestion(direction) {
    const matches=this.service.completions(this.elements['chat-input'].value);
    if (!matches.length) return;
    const index=this.completion?.index??(direction===1?-1:0);
    this.completion={index:(index+direction+matches.length)%matches.length};
    this.refreshSuggestions(this.completion.index);
  }

  fillSuggestion(value) {
    const field=this.elements['chat-input'];
    field.value=value;
    field.focus({preventScroll:true});
    field.setSelectionRange(value.length,value.length);
    this.completion=null;
    this.refreshSuggestions();
  }

  complete(reverse = false) {
    const field = this.elements['chat-input'];
    if (field.selectionStart !== field.value.length || field.selectionEnd !== field.value.length) return;
    if(this.service.multiplayer) {
      const matches=this.service.completions(field.value);
      const value=matches[this.completion?.index??0];
      if(value)this.fillSuggestion(value);
      return;
    }
    if (!this.completion || this.completion.lastValue !== field.value) {
      const matches = this.service.completions(field.value);
      if (!matches.length) { this.renderCompletions([]); return; }
      this.completion = { matches, index: reverse ? matches.length - 1 : 0 };
    } else {
      const state = this.completion;
      state.index = (state.index + (reverse ? -1 : 1) + state.matches.length) % state.matches.length;
    }
    const state = this.completion;
    field.value = state.matches[state.index];
    state.lastValue = field.value;
    field.setSelectionRange(field.value.length, field.value.length);
    if (state.matches.length === 1 && field.value.endsWith(' ')) {
      this.completion = null;
      this.renderCompletions(this.service.completions(field.value));
    } else this.renderCompletions(state.matches, state.index);
  }
  showDeath() {
    if (this.mode === 'death') return;
    if (this.mode === 'inventory') this.inventoryUI?.close();
    this.elements['chat-input'].value = ''; this.document.activeElement?.blur();
    this.pointerLocked = false; this.setMode('death'); this.requestUnlock();
    this.document.getElementById('respawn').focus({preventScroll:true});
  }
  respawn() {
    if (this.mode !== 'death') return;
    this.controller.respawn(); this.setMode('ready'); this.resume();
  }

  renderCompletions(matches, selected = -1) {
    const list = this.elements['chat-completions'];
    list.hidden = matches.length === 0;
    const nodes = matches.flatMap((value, index) => {
      const option = this.document.createElement('span');
      option.textContent = value.trimEnd();
      option.className = index === selected ? 'completion-selected' : '';
      option.setAttribute('role', 'option');
      if(this.service.multiplayer) {
        option.classList.add('online-completion');
        option.addEventListener('pointerdown', event=>event.preventDefault());
        option.addEventListener('click',()=>this.fillSuggestion(value));
      }
      option.setAttribute('aria-selected', String(index === selected));
      return [option, this.document.createTextNode('  ')];
    });
    list.replaceChildren(...nodes);
  }

  renderHistory() {
    if (this.mode === 'menu' && this.controller?.developerMode) {
      this.document.getElementById('start-note').textContent = '<server>: You have entered developer mode.';
    }
    const open = this.chatOpen;
    const panel = this.elements['chat-panel'];
    panel.classList.toggle('is-open', open);
    this.elements['chat-form'].hidden = !open;
    const nodes = this.service.messages.slice(open ? -50 : -8).map(message => {
      const row = this.document.createElement('li');
      const name = this.document.createElement('span');
      name.className = message.senderId === SERVER_ID ? 'chat-server' : 'chat-sender';
      name.textContent = message.senderName;
      row.append(this.document.createTextNode('<'), name, this.document.createTextNode(`>: ${message.text}`));
      return row;
    });
    const log = this.elements['chat-log'];
    log.replaceChildren(...nodes);
    log.scrollTop = log.scrollHeight;
    this.updateVisibility();
  }

  updateVisibility(time = this.now()) {
    const open = this.chatOpen;
    const age = time - this.lastMessageAt;
    const opacity = open ? 1 : Math.max(0, Math.min(1, 1 - (age - 10_000) / 1000));
    const panel = this.elements['chat-panel'];
    const hidden = ['menu', 'death', 'title', 'title-settings','reconnecting'].includes(this.mode) || (!open && (this.service.messages.length === 0 || opacity === 0));
    if(panel.hidden!==hidden)panel.hidden=hidden;
    if(panel.style.opacity!==String(opacity))panel.style.opacity=String(opacity);
  }

  dispose() {
    for (const [type, listener] of Object.entries(this.inputListeners)) this.window.removeEventListener(type, listener, type !== 'blur');
    this.document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.unsubscribe();
  }
}
