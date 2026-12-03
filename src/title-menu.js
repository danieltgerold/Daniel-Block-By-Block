import { DIFFICULTIES } from './difficulty.js';
import { CREATION_RULES, GAME_MODES, WORLD_TYPES, createLocalWorld } from './local-worlds.js';
import { TEMPLECRAFT_SPLASHES } from './menu-art/title/templecraft-splashes.js';
import { captureWorld, downloadWorld, parseWorldExport, restoreWorld, trimLegacySavedMobs } from './world-save.js';
import { WORLD_SLOTS } from './world-store.js';
import { DEFAULT_DAY_TIME, WORLD_RULE_DEFAULTS, validRandomTickSpeed } from './world-clock.js';
import { resolveSeed } from './generated-terrain.js';

import { validateName } from './chat.js';

export class TitleMenu {
  constructor(document, { onPlay, onHost, onJoin, onlineName, onSettings, store, recoverHosted, needsHostedDelete, onDeleteHosted, random = Math.random }) {
    Object.assign(this, { document, onPlay, onHost, onJoin, onlineName, onSettings, store, recoverHosted, needsHostedDelete, onDeleteHosted, random });
    this.root = document.getElementById('title-menu');
    this.views = [...this.root.querySelectorAll('[data-title-view]')];
    this.form = document.getElementById('create-world');
    this.formStatus = document.getElementById('create-world-status');
    this.seedField = document.getElementById('world-seed-field');
    this.slotList = document.getElementById('world-slots');
    this.slotStatus = document.getElementById('world-slots-status');
    this.fileInput = document.getElementById('import-world-file');
    this.rulesForm = document.getElementById('saved-world-rules');
    this.rulesStatus = document.getElementById('saved-rules-status');
    this.ruleName = document.getElementById('saved-rules-name');
    this.deleteName = document.getElementById('delete-world-name');
    this.deleteStatus = document.getElementById('delete-world-status');
    this.records = new Map();
    this.fields = {};
    for (const field of this.form.querySelectorAll('[name]')) this.fields[field.name] = field;
    this.defaults = { name: 'New World', type: 'generated', seed:'', gameMode: 'survival', difficulty: '2',
      dayTime: String(DEFAULT_DAY_TIME), randomTickSpeed: String(WORLD_RULE_DEFAULTS.randomTickSpeed) };
    for (const [field, entries] of [
      ['type', Object.entries(WORLD_TYPES).map(([id, { label }]) => [id, label])],
      ['gameMode', Object.entries(GAME_MODES)],
      ['difficulty', DIFFICULTIES.entries()],
    ]) {
      for (const [value, label] of entries) {
        const option = document.createElement('option');
        option.textContent = label; option.value = String(value);
        this.fields[field].append(option);
      }
    }
    for (const form of [this.form,this.rulesForm]) {
      const speed = form.elements.randomTickSpeed;
      for (const [key, label] of Object.entries(CREATION_RULES)) {
        const row = this.element('label',label,'esc-setting'), input = this.element('input');
        input.type = 'checkbox'; input.name = key;
        row.append(input); speed.parentElement.before(row);
        if (form === this.form) this.fields[key] = input;
      }
    }
    this.root.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (button?.dataset.titlePage) this.openPage(button.dataset.titlePage);
      else if (button?.dataset.slotAction) this.slotAction(button.dataset.slotAction, Number(button.dataset.slot));
    });
    this.onlineStatus = document.getElementById('multiplayer-status');
    this.joinName=document.getElementById('join-player-name');
    const nameError=document.getElementById('join-name-error');
    const validate=()=>{
      const result=validateName(this.joinName.value);
      nameError.textContent=result.ok?'':result.error;
      this.joinName.setAttribute('aria-invalid',String(!result.ok));
      return result;
    };
    this.joinName?.addEventListener('input',validate);
    document.getElementById('join-world-form')?.addEventListener('submit',event=>{
      event.preventDefault();
      const result=validate();
      if(!result.ok){this.joinName.focus();return;}
      this.run(this.onlineStatus,()=>this.onJoin(document.getElementById('join-world-key').value,result.name));
    });
    document.getElementById('enter-online-world')?.addEventListener('click', () => {
      const session = this.onlineSession;
      if (!session) return;
      this.onlineSession = null;
      this.onPlay(session);
    });
    document.getElementById('cancel-online-world')?.addEventListener('click', () => {
      this.onlineSession?.channel.close();
      this.onlineSession=null;
      this.show('multiplayer');
    });
    document.getElementById('copy-title-world-key')?.addEventListener('click', async () => {
      const status = document.getElementById('online-ready-status');
      try { await navigator.clipboard.writeText(this.onlineSession.channel.key); status.textContent='World key copied.'; }
      catch { status.textContent='Select the displayed world key to copy it.'; }
    });
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files[0];
      this.fileInput.value = '';
      this.importWorld(file);
    });
    this.rulesForm.addEventListener('submit', event => {
      event.preventDefault();
      if (this.page === 'rules') this.saveRules();
    });
    document.getElementById('confirm-world-delete').addEventListener('click', () => {
      if (this.page === 'delete') this.deleteWorld();
    });
    this.localDeleteButton = document.getElementById('offer-local-world-delete');
    this.localDeleteButton?.addEventListener('click',()=>{
      if (this.page!=='delete' || this.busy || this.localDeleteButton.hidden) return;
      document.getElementById('local-delete-world-name').textContent=this.selected.name;
      document.getElementById('local-delete-status').textContent='';
      this.show('local-delete');
    });
    document.getElementById('confirm-local-world-delete')?.addEventListener('click',()=>{
      if(this.page==='local-delete')this.deleteWorld(true);
    });
    document.getElementById('confirm-end-hosting')?.addEventListener('click',()=>{
      if(this.page==='end-hosting')this.run(document.getElementById('end-hosting-status'),()=>this.playSolo(this.selected,true));
    });
    this.form.addEventListener('submit', event => {
      event.preventDefault();
      if (this.page === 'create') this.create();
    });
    this.fields.type.addEventListener('change',() => this.syncSeed());
    this.fields.seed.addEventListener('change',() => this.syncSeed());
    this.root.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || this.page === 'title') return;
      event.preventDefault();
      this.openPage(['create','rules','delete','local-delete','end-hosting'].includes(this.page) ? 'worlds' : 'title');
    });
  }

  async openPage(page, slot) {
    if (this.busy) return;
    if (page === 'host') { this.hosting=true; page='worlds'; }
    else if (page==='worlds' && this.page==='title') this.hosting=false;
    if (page==='title' && this.page==='worlds' && this.hosting) page='multiplayer';
    if (page === 'create' && this.page !== 'create') {
      if (!WORLD_SLOTS.includes(slot) || this.records.has(slot)) return;
      this.slot = slot;
      for (const [key, value] of Object.entries(this.defaults)) this.fields[key].value = value;
      for (const key of Object.keys(CREATION_RULES)) this.fields[key].checked = WORLD_RULE_DEFAULTS[key];
      this.formStatus.textContent = '';
      this.syncSeed();
    }
    this.show(page);
    if (page === 'worlds') await this.refreshSlots();
    if (page === 'settings') this.onSettings();
  }

  async run(status, action) {
    if (this.busy) return;
    this.busy = true;
    this.root.setAttribute('aria-busy','true');
    status.textContent = '';
    try { await action(); }
    catch (error) {
      status.textContent = error?.message || 'World storage could not complete the operation. Try again.';
      if (error?.name === 'WorldConflictError') {
        this.show('worlds');
        this.slotStatus.textContent = error.message;
        try { await this.loadSlots(); } catch { this.renderSlots(); }
      }
    } finally {
      this.busy = false;
      this.root.removeAttribute('aria-busy');
    }
  }

  async loadSlots() {
    this.records = new Map((await this.store.list()).map(record=>[record.slot,record]));
    this.renderSlots();
  }
  refreshSlots() { return this.run(this.slotStatus, () => this.loadSlots()); }

  renderSlots() {
    this.document.getElementById('world-slots-title').textContent=this.hosting?'Host World':'Singleplayer';
    this.slotList.replaceChildren(...WORLD_SLOTS.map(slot => {
      const record = this.records.get(slot);
      const row = this.element('section', '', 'world-slot');
      const heading = this.element('h2', record ? 'Slot '+slot+' ? '+record.name : 'Slot '+slot+' ? Empty');
      const actions = this.element('div', '', 'world-slot-actions');
      if (record) {
        const date = new Date(record.lastPlayed).toLocaleString([], { dateStyle:'medium', timeStyle:'short' });
        row.append(heading, this.element('p', WORLD_TYPES[record.type].label+' ? '+GAME_MODES[record.gameMode]),
          this.element('p','Last played '+date,'world-slot-date'));
        if (record.deleting) actions.append(this.slotButton(slot,'export','Export'));
        else if (this.hosting) {
          actions.append(this.slotButton(slot,'host',record.online?'Reconnect':'Host World',true));
          if(record.online)actions.append(this.slotButton(slot,'export','Export'));
        }
        else {
          actions.append(this.slotButton(slot,'play','Play',true));
          if(!record.online)actions.append(this.slotButton(slot,'rules','Game Rules'));
          actions.append(this.slotButton(slot,'export','Export'));
        }
        actions.append(this.slotButton(slot,'delete',record.deleting?'Retry Delete':'Delete'));
      } else {
        row.append(heading);
        actions.append(this.slotButton(slot,'create','Create World',true), this.slotButton(slot,'import','Import World'));
      }
      row.append(actions);
      return row;
    }));
  }

  element(tag, text = '', className = '') {
    const element = this.document.createElement(tag);
    element.textContent = text;
    element.className = className;
    return element;
  }

  slotButton(slot, action, title, primary = false) {
    const button = this.element('button', title, primary ? 'esc-button is-primary' : 'esc-button');
    button.type = 'button';
    button.dataset.slotAction = action;
    button.dataset.slot = slot;
    return button;
  }

  slotAction(action, slot) {
    if (this.busy || this.page !== 'worlds') return;
    const record = this.records.get(slot);
    if (action === 'create') { this.openPage('create',slot); return; }
    if (action === 'import' && !record) { this.importSlot = slot; this.fileInput.click(); return; }
    if (!record) return;
    if (action === 'delete') {
      this.selected = record;
      this.deleteName.textContent = record.name;
      const note = this.document.getElementById('delete-hosted-note');
      if (note) {
        note.hidden = !this.needsHostedDelete?.(record);
        note.textContent = record.online ? 'This will also end the active session, revoke its World Key, and delete the hosted save.'
          : 'Any hosted copy and its World Key will also be removed.';
      }
      this.deleteStatus.textContent = '';
      if(this.localDeleteButton)this.localDeleteButton.hidden=true;
      this.show('delete');
    } else if (action === 'rules') {
      this.run(this.slotStatus, async () => {
        const snapshot = await this.store.read(record);
        this.selected = record;
        for (const key of Object.keys(CREATION_RULES)) this.rulesForm.elements[key].checked = snapshot.world[key];
        this.rulesForm.elements.randomTickSpeed.value = snapshot.world.randomTickSpeed;
        this.rulesStatus.textContent = '';
        this.ruleName.textContent = record.name;
        this.show('rules');
      });
    } else if (action === 'host' || action === 'play' || action === 'export') {
      this.run(this.slotStatus, async () => {
        if(action==='play')return this.playSolo(record);
        const snapshot = await this.store.read(record);
        if (action === 'export') downloadWorld(this.document,snapshot);
        else await this.onHost(record,snapshot);
      });
    }
  }
  async playSolo(record,endActive=false) {
    let snapshot=await this.store.read(record);
    if(record.online){
      const result=await this.recoverHosted(record,endActive);
      if(result.status==='active'){
        this.selected=record;
        this.document.getElementById('end-hosting-world-name').textContent=record.name;
        this.document.getElementById('end-hosting-status').textContent='';
        this.show('end-hosting');
        return;
      }
      const missing=result.status==='missing';
      if(result.status==='saved')snapshot=result.snapshot;
      else if(!missing)throw new Error('Could not recover the hosted save. Try again.');
      snapshot=trimLegacySavedMobs(snapshot);
      const restored=restoreWorld(snapshot);
      record=await this.store.finishHosting(record,snapshot,{missing});
      this.onPlay({...restored,record});
    } else this.onPlay({...restoreWorld(snapshot),record});
  }

  importWorld(file) {
    if (!file || this.page !== 'worlds') return;
    const slot = this.importSlot;
    return this.run(this.slotStatus, async () => {
      const snapshot = parseWorldExport(await file.text());
      restoreWorld(snapshot); // Validate the snapshot with the game loaders before committing it.
      await this.store.create(slot,snapshot);
      await this.loadSlots();
      this.slotStatus.textContent = 'World imported into slot '+slot+'.';
    });
  }

  saveRules() {
    return this.run(this.rulesStatus, async () => {
      await this.store.updateRules(this.selected,this.readRules(this.rulesForm.elements));
      this.show('worlds');
      await this.loadSlots();
      this.slotStatus.textContent = 'Game rules saved.';
    });
  }

  deleteWorld(localOnly=false) {
    const status=localOnly?this.document.getElementById('local-delete-status'):this.deleteStatus;
    return this.run(status, async () => {
      const hosted = Boolean(this.needsHostedDelete?.(this.selected));
      if (hosted && !localOnly) {
        this.selected = await this.store.beginHostedDelete(this.selected);
        try { await this.onDeleteHosted(this.selected); }
        catch(error){
          if(error.code==='credential' && this.localDeleteButton)this.localDeleteButton.hidden=false;
          throw error;
        }
      }
      await this.store.delete(this.selected, hosted||localOnly);
      this.show('worlds');
      await this.loadSlots();
      this.slotStatus.textContent = localOnly?'Local copy deleted.':'World deleted.';
    });
  }
  syncSeed() {
    this.seedField.hidden = this.fields.type.value !== 'generated';
    if (!this.seedField.hidden) this.fields.seed.value = resolveSeed(this.fields.seed.value);
  }

  show(page) {
    if(page==='multiplayer'&&this.page!==page&&this.joinName) {
      this.joinName.value=this.onlineName?.()??'';
      this.joinName.setAttribute('aria-invalid','false');
      this.document.getElementById('join-name-error').textContent='';
    }
    if (page === 'title' && this.page !== 'title') {
      this.hosting=false;
      this.document.getElementById('title-splash').textContent =
        TEMPLECRAFT_SPLASHES[Math.floor(this.random() * TEMPLECRAFT_SPLASHES.length)];
    }
    this.page = page;
    this.document.body.classList.toggle('title-view', Boolean(page));
    this.root.hidden = !page || page === 'settings';
    for (const view of this.views) {
      view.hidden = view.dataset.titleView !== page;
      if (!view.hidden) view.querySelector('h1[tabindex], button')?.focus({ preventScroll: true });
    }
  }

  create() {
    return this.run(this.formStatus, async () => {
      const fields = this.fields;
      this.syncSeed();
      const session = createLocalWorld({ name: fields.name.value, type: fields.type.value, gameMode: fields.gameMode.value,
        seed:fields.seed.value, difficulty:Number(fields.difficulty.value), dayTime:fields.dayTime.valueAsNumber,
        rules:this.readRules(fields) });
      session.world.mobs.spawnStartingCompanions(session.controller.player);
      const snapshot=captureWorld(session);
      const record = await this.store.create(this.slot, snapshot);
      if(this.hosting) await this.onHost(record,snapshot);
      else this.onPlay({ ...session, record });
    });
  }

  ready(session) {
    this.onlineSession=session;
    this.document.getElementById('title-world-key').textContent=session.channel.key;
    this.document.getElementById('online-ready-status').textContent='';
    this.show('online-ready');
  }

  readRules(fields) {
    const rules = Object.fromEntries(Object.keys(CREATION_RULES).map(key => [key, fields[key].checked]));
    rules.randomTickSpeed = fields.randomTickSpeed.valueAsNumber;
    if (!validRandomTickSpeed(rules.randomTickSpeed)) throw new Error('Random tick speed must be a whole number from 0 to 12.');
    return rules;
  }
}
