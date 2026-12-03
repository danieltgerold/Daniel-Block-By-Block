import { VoxelWorld } from './voxel-world.js';
import { installTemples, travelTemple } from './temple-progression.js';
import { TempleHUD } from './temple-hud.js';
import './temple.css';
import { trySleep } from './bed.js';
import { DIRECTIONS } from './block-shapes.js';
import * as THREE from 'three';
import { MOVEMENT } from './movement.js';
import { setSkyLoss, shadeEntity } from './daylight-material.js';
import { WorldSky } from './world-sky.js';
import { EntityFlames, ScreenFlames, flameFrame } from './entity-flames.js';
import { showsFlames } from './living-effects.js';
import { PLAYER_HALF_WIDTH, playerBounds } from './voxel-world.js';
import { ChunkRenderer } from './chunk-renderer.js';
import { BlockOutline } from './block-outline.js';
import { EntityHitboxes } from './entity-hitboxes.js';
import { ArrowRenderer } from './arrow-renderer.js';
import { MobRenderer } from './mob-renderer.js';
import { BoatRenderer } from './boat-renderer.js';
import { ImpactAudio } from './impact-audio.js';
import { BackgroundMusic } from './background-music.js';
import { CaveAmbience } from './cave-ambience.js';
import { connectAudioSettings } from './audio-settings.js';
import { PlayerMotionAudio } from './movement-audio.js';
import { PrimedTntRenderer } from './explosion-visuals.js';
import { GameplayHUD, gameSimulationRunning, updateCrosshair } from './gameplay-hud.js';
import { InventoryUI } from './inventory-ui.js';
import { InventoryPreview } from './inventory-preview.js';
import { applyPlayerSkin, PlayerSkinPreference, skinPortrait } from './player-skin.js';
import { SkinEditor } from './skin-editor.js';
import { DroppedItemRenderer } from './dropped-item-renderer.js';
import { FallingBlockRenderer } from './falling-block-renderer.js';
import { getFaceMaterial, getFaceTexture } from './block-assets.js';
import { updateTerrainFlame } from './terrain-materials.js';
import { BlockParticles } from './block-particles.js';
import { BlockParticleRenderer } from './block-particle-renderer.js';
import { AdaptiveVisualQuality } from './visual-quality.js';
import { RenderPreferences, renderDistanceSettings } from './render-preferences.js';
import { applyCameraReaction } from './player-reactions.js';
import { BlockPlacement } from './block-placement.js';
import { GameMenu } from './game-menu.js';
import { CompanionPanel } from './companion-ui.js';
import { TitleMenu } from './title-menu.js';
import { WorldSaveQueue, WorldStore } from './world-store.js';
import { captureWorld, DEFAULT_WORLD_VIEW, downloadWorld, trimLegacySavedMobs } from './world-save.js';
import { PlayerInventory } from './inventory.js';
import { SignEditor, SignTextRenderer } from './wood-sign-ui.js';
import { textureIcon } from './block-icons.js';
import { KeyBindings } from './key-bindings.js';
import { BlockBreaking } from './block-breaking.js';
import { BreakingIndicator } from './breaking-indicator.js';
import { ChatUI, isTextEntry } from './chat-ui.js';
import { createPlayerModel, animatePlayerModel, nextCameraMode, updatePlayerCamera,
  createEmptyHand, updateEmptyHand, sizeFirstPersonView, renderPlayerScene, syncEquipment } from './player-visuals.js';
import { MultiplayerService } from './multiplayer-client.js';
import './style.css';
import './menu-art/escape-menu-art.css';
import './game-menu.css';
import './companion-ui.css';
import './title-menu.css';
import './skin-editor.css';

const canvas = document.querySelector('#world');
const startButton = document.querySelector('#start');
const startNote = document.querySelector('#start-note');
const quitButton = document.querySelector('#quit-to-title');
const saveError = document.querySelector('#world-save-error');
const saveNotice = document.querySelector('#world-save-notice');
const saveRecovery = document.querySelector('#world-save-recovery');
const worldStore = new WorldStore();
const crosshair = document.querySelector('#crosshair');
let profileStorage = null;
try { profileStorage = window.localStorage; } catch { /* Session settings still work. */ }
const renderPreferences = new RenderPreferences(document,profileStorage,()=>resizeRenderer());
const skinPreference = new PlayerSkinPreference(document,profileStorage);
const templeHUD = new TempleHUD(document);
let session = null, world = null, controller = null, inventoryUI = null, chunks = null;
let renderer, inventoryPreview, skinPreview, skinEditor, particleRenderer, breaking, placement;
let signEditor;
let companionPanel, nextCompanionUpdate = 0;
let yaw = 0;
let pitch = -0.12;
let active = false;
let enteredPlay = false;
let previousTime = null;
const performanceProfile=new URLSearchParams(location.search).get('profile');

let cameraMode = 0;
let developerMode = false;
const pumpkinMask=document.createElement('img');
pumpkinMask.className='pumpkin-mask'; pumpkinMask.alt=''; pumpkinMask.src=textureIcon('pumpkin.mask'); pumpkinMask.hidden=true;
document.body.append(pumpkinMask);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#c6dfe9', 55, 140);
const sky = new WorldSky(scene);
const playerModel = createPlayerModel();
scene.add(playerModel);
const hitboxes = new EntityHitboxes(scene);
const mobRenderer = new MobRenderer(scene);
const boatRenderer = new BoatRenderer(scene);
const signText=new SignTextRenderer(scene,document);
const arrowRenderer = new ArrowRenderer(scene);
const impactAudio = new ImpactAudio();
const music = new BackgroundMusic(document);
connectAudioSettings(document,profileStorage,impactAudio,music);
function unlockAudio() {
  impactAudio.unlock();
  music.unlock();
}
document.addEventListener('pointerdown',unlockAudio,{ capture:true });
document.addEventListener('keydown',unlockAudio,{ capture:true });
document.addEventListener('click', event => {
  if (event.target.closest?.('button:not(:disabled):not(.inventory-slot)')) impactAudio.play('ui.click');
}, { capture:true });
document.addEventListener('change', event => {
  if (event.target.matches?.('#intro select, #intro input:is([type=range],[type=checkbox])')) impactAudio.play('ui.click');
});
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 500);
camera.rotation.order = 'YXZ';
const emptyHand = createEmptyHand(camera.aspect);
applySelectedSkin();
const playerFlames = new EntityFlames(), screenFlames = new ScreenFlames();
scene.add(playerFlames.root);
let showScreenFlames = false;

// Reuse crisp block textures and materials across all generated ground layers.
const droppedRenderer = new DroppedItemRenderer(scene);
const fallingRenderer = new FallingBlockRenderer(scene);
const primedTntRenderer = new PrimedTntRenderer(scene);
let visualQuality, renderMs = 0;
const selection = new BlockOutline();
selection.visible = false;
scene.add(selection);
const breakingIndicator = new BreakingIndicator(); scene.add(breakingIndicator);

function targetBlock(feet = controller.renderState()) {
  return controller.targetBlock(feet, yaw, pitch);
}

function clearInput(options) {
  session?.channel?.clearControls();
  controller?.pause(options);
}
function runGameAction(action, pressed) {
  if (!session) return;
  if(session.channel)return session.channel.action(action,pressed,yaw,pitch);
  if (action === 'use') {
    if (pressed) placement.press(); else placement.release();
  } else if (action === 'attack') {
    if (pressed) breaking.press(); else controller.setMining(false);
  } else if (action === 'pick' && pressed && placement.canInteract()) controller.pickBlock(yaw, pitch);
}
function renderInputMode(mode) {
  active = mode === 'playing';
  session?.channel?.mode(mode);
  if (active && !enteredPlay) { enteredPlay = true; controller.melee.startCharged(); }
  gameMenu.open(mode === 'menu' || mode === 'title-settings', mode === 'title-settings' ? 'settings' : 'home');
  if (mode !== 'sign') signEditor?.hide();
  if (mode !== 'companion') companionPanel?.hide();
  document.getElementById('bed-controls').hidden = mode !== 'sleeping';
  document.getElementById('death-screen').hidden = mode !== 'death';
  updateCrosshair(crosshair, mode, cameraMode);
  document.body.classList.toggle('is-playing', active);
  hud.root.hidden = !session || ['menu','death','reconnecting'].includes(mode);
  document.getElementById('reconnect-screen').hidden=mode!=='reconnecting';
  if (inventoryUI) inventoryUI.hotbar.hidden = !['playing', 'ready', 'chat'].includes(mode);
  if (!session) {
    hud.survival.hidden = true;
    pumpkinMask.hidden = true;
    document.body.classList.remove('underwater');
  }
}

const hud = new GameplayHUD(document, profileStorage);
const bindings = new KeyBindings(profileStorage);
const skinSelectButton = document.getElementById('select-player-skin');
const skinChoices = document.getElementById('player-skin-choices');
const skinSelectionStatus = document.getElementById('skin-selection-status');

function applySelectedSkin() {
  const texture = skinPreference.texture;
  applyPlayerSkin(playerModel,texture);
  applyPlayerSkin(emptyHand.rig,texture);
  if (inventoryPreview) applyPlayerSkin(inventoryPreview.model,texture);
}
function refreshSkinPreview() {
  const previewCanvas = document.getElementById('skin-preview');
  document.getElementById('skin-preview-name').textContent = skinPreference.name;
  try {
    skinPreview ??= new InventoryPreview(previewCanvas, new PlayerInventory());
    applyPlayerSkin(skinPreview.model,skinPreference.texture);
    setSkyLoss(0);
    skinPreview.render(true);
  } catch { previewCanvas.setAttribute('aria-label', '3D skin preview unavailable on this device'); }
}
skinSelectButton.addEventListener('click', () => {
  const opening = skinChoices.hidden;
  if (opening) skinChoices.replaceChildren(...skinPreference.choices.map(({ id,name }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'esc-button skin-choice';
    button.dataset.skinChoice = id;
    button.setAttribute('aria-pressed',String(id === skinPreference.selection));
    const label = document.createElement('span');
    label.textContent = name;
    button.append(skinPortrait(document,skinPreference.pixelsFor(id)),label);
    return button;
  }));
  skinChoices.hidden = !opening;
  skinSelectButton.setAttribute('aria-expanded',String(opening));
});
skinChoices.addEventListener('click', event => {
  const id = event.target.closest('button')?.dataset.skinChoice;
  if (!id || !skinPreference.select(id)) return;
  applySelectedSkin();
  refreshSkinPreview();
  for (const button of skinChoices.querySelectorAll('button')) {
    button.setAttribute('aria-pressed',String(button.dataset.skinChoice === id));
  }
  skinSelectionStatus.textContent = 'Skin selected for this session.';
  skinSelectionStatus.hidden = skinPreference.persisted;
});
const gameMenu = new GameMenu(document, window, null, bindings, clearInput, {
  onTitle: showTitle, showSkin() {
    skinChoices.hidden = true;
    skinSelectButton.setAttribute('aria-expanded','false');
    skinSelectionStatus.hidden = skinPreference.persisted !== false;
    refreshSkinPreview();
  },
  openSkinEditor() {
    try {
      skinEditor ??= new SkinEditor(document,skinPreference,() => {
        applySelectedSkin();
        gameMenu.show('skins');
      });
      setSkyLoss(0);
      skinEditor.open();
    } catch {
      document.getElementById('skin-editor-status').textContent = 'The 3D skin editor is unavailable on this device.';
      document.getElementById('save-player-skin').disabled = true;
    }
  },
  closeSkinEditor() { skinEditor?.close(); },
});
function unlockMouse() { if (document.pointerLockElement === canvas) document.exitPointerLock(); }
const chatUI = new ChatUI({ document, window, controller: null, clearInput, requestCapture: captureMouse,
  requestUnlock: unlockMouse, initialMode: 'title',
  onModeChange: renderInputMode, gameMenu, bindings, onGameAction: runGameAction,
  onCameraCycle: () => { controller.reactions.clearHurt(); cameraMode = nextCameraMode(cameraMode); },
  onHitboxToggle: () => renderPreferences.setHitboxes(!renderPreferences.showHitboxes), storage: profileStorage });
signEditor = new SignEditor(document,chatUI);
companionPanel = new CompanionPanel(document,chatUI);
const multiplayer = new MultiplayerService(profileStorage);
const lastOnlineNameKey='templecraft.last-online-name.v1';
const activeOnlineKey='templecraft.active-online.v2';
function rememberOnline(next) {
  try {
    sessionStorage.setItem(activeOnlineKey,JSON.stringify({key:next.channel.key,name:next.channel.profileName,record:next.record}));
  } catch { /* Browser storage is optional. */ }
}
function forgetOnline() {try {sessionStorage.removeItem(activeOnlineKey);} catch {}}
function onlineName() {
  try {return profileStorage?.getItem(lastOnlineNameKey)||chatUI.profile.player.displayName;}
  catch {return chatUI.profile.player.displayName;}
}
const activeWorldKey=document.getElementById('active-world-key');
const copyActiveWorldKey=document.getElementById('copy-active-world-key');
copyActiveWorldKey.addEventListener('click',async()=>{
  const current=session;
  try {
    await navigator.clipboard.writeText(current.channel.key);
    copyActiveWorldKey.textContent='Copied';
    setTimeout(()=>{if(session===current)copyActiveWorldKey.textContent='Copy World Key';},1300);
  } catch { copyActiveWorldKey.textContent='Select the key to copy'; }
});

const titleMenu = new TitleMenu(document, {
  store: worldStore, onPlay: enterWorld, onHost: hostWorld,
  recoverHosted: async (record,endActive) => multiplayer.request('recover',{
    worldId:record.id,revision:record.revision,endActive,
  },await hostingCredential(record)),
  needsHostedDelete: record => Boolean(record.deleting || record.online || record.hosted
    || record.hosted === undefined && multiplayer.storedCredential()),
  onDeleteHosted: async record => {
    const token = await hostingCredential(record);
    let result;
    try { result = await multiplayer.request('delete',{worldId:record.id},token); }
    catch (error) { throw Object.assign(new Error(`${error.message} The local save is still available to export.`),{code:error.code}); }
    if (!result.deleted && !result.missing) throw new Error('The server did not confirm deletion. The local save is still available to export.');
  },
  onlineName,
  onJoin:async(key,name)=>{
    const next=await multiplayer.connect(key,name,{rename:true});
    if(next.channel.role==='owner'){
      // An owner joining with their key can still synchronize the originating local slot.
      const saved=readOnlineSession();
      if(saved?.key===next.channel.key)next.record=saved.record;
    }
    try {profileStorage?.setItem(lastOnlineNameKey,name);} catch {}
    openOnline(next);
  },
  onSettings: () => chatUI.setMode('title-settings'),
});

async function hostWorld(record,snapshot) {
  const token = await multiplayer.profile(), owner = await hostOwner(token);
  if (record.hostOwner && record.hostOwner !== owner) throw new Error('Use the profile that previously hosted this world.');
  record=await worldStore.beginHosting(record,owner);
  const name=chatUI.profile.player.displayName;
  const result=await multiplayer.request('host',{worldId:record.id,revision:record.revision,
    snapshot:trimLegacySavedMobs(snapshot),name});
  if(result.snapshot) {
    await worldStore.finishHosting(record,trimLegacySavedMobs(result.snapshot));
    await titleMenu.loadSlots();
    titleMenu.show('worlds');
    titleMenu.slotStatus.textContent='The hosted save was recovered. You can open or host it again.';
    return;
  }
  openOnline({...await multiplayer.connect(result.key,name),record});
}
async function hostOwner(token) {
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
}
async function hostingCredential(record) {
  const token = multiplayer.storedCredential();
  if (!token || record.hostOwner && record.hostOwner !== await hostOwner(token)) {
    throw Object.assign(new Error('The original hosting profile is unavailable. The local save is still available to export.'),{code:'credential'});
  }
  return token;
}
function openOnline(next) {
  next.channel.onDisconnect=message=>{
    titleMenu.onlineSession=null;
    titleMenu.show('multiplayer');
    titleMenu.onlineStatus.textContent=message;
  };
  titleMenu.ready(next);
}
function readOnlineSession() {
  try {return JSON.parse(sessionStorage.getItem(activeOnlineKey));} catch {return null;}
}
async function recoverOnlineSession() {
  const saved=readOnlineSession();
  if(!saved)return;
  let record;
  if(saved.record){
    try {
      record=(await worldStore.list()).find(r=>r.id===saved.record.id&&r.revision===saved.record.revision&&r.online&&!r.deleting);
      if(!record){forgetOnline();return;}
    } catch { return; }
  }
  titleMenu.show('multiplayer');
  await titleMenu.run(titleMenu.onlineStatus,async()=>{
    try {
      const next=await multiplayer.connect(saved.key,saved.name);
      if(record)next.record=record;
      openOnline(next);
    } catch(error) {
      if(error.code)forgetOnline();
      throw error;
    }
  });
}
function beginOnlinePlay(next) {
  const {channel}=next;
  const updateMenu=()=>{
    gameMenu.onlinePermission(channel);
    if(gameMenu.page==='world'&&!gameMenu.root.hidden)gameMenu.syncWorld();
  };
  chatUI.service.multiplayer=channel;
  activeWorldKey.hidden=false;
  activeWorldKey.querySelector('strong').textContent=channel.key;
  copyActiveWorldKey.textContent='Copy World Key';
  quitButton.textContent=channel.role==='owner'&&next.record?'Save & Quit':'Leave World';
  rememberOnline(next);
  updateMenu();
  channel.attach(next,{chatUI,inventoryUI,scene,
    onSound:(sound,at,detail)=>world.onSound?.(sound,at,detail),
    onRoster:updateMenu,
    onReconnect:()=>{
      if(session!==next||next.quitting)return;
      if(inventoryUI.isOpen)inventoryUI.close();
      chatUI.setMode('reconnecting');
      unlockMouse();
      previousTime=null;
    },
    onResync:()=>{
      if(inventoryUI.isOpen)inventoryUI.close();
      chatUI.setMode('reconnecting');
      unlockMouse();
    },
    onFresh:packet=>{
      chunks.dispose();
      chunks=new ChunkRenderer(world,scene);
      applyRenderDistance();
      ({yaw,pitch}=packet.view);
      previousTime=null;
      updateMenu();
      if(controller.vitals.dead)chatUI.showDeath();
      else if(controller.sleeping)chatUI.setSleeping(true);
      else chatUI.setMode('ready');
    },
    onWorld:()=>{if(gameMenu.page==='world'&&!gameMenu.root.hidden)gameMenu.syncWorld();},
    onSign:at=>{const block=world.blockAt(at.x,at.y,at.z);if(block)signEditor.open(block);},
    onClose:message=>{
      if(session!==next || next.quitting)return;
      leaveWorld();
      titleMenu.show('multiplayer');
      titleMenu.onlineStatus.textContent=message;
    }});
}

function showTitle() {
  impactAudio.listener = null;
  music.setScene('title');
  chatUI.setMode('title');
  titleMenu.show('title');
}

function connectWorld() {
  world.onTempleMessage = (_controller,text) => chatUI.service.reply(text);
  const getAim = () => ({ yaw:controller.limitBoatAim(yaw), pitch });
  const canInteract = () => active && document.pointerLockElement === canvas && document.hasFocus() && !document.hidden;
  const onEdit = (x, y, z) => chunks.invalidateBlock(x, z, true);
  breaking = new BlockBreaking({ controller, world, getAim, canInteract, onBreak: onEdit });
  placement = new BlockPlacement({ controller, world, getAim, canInteract, onPlace: onEdit,
    onTalk: mob => companionPanel.open(mob), onUse: block => {
    if (block.definition.interaction === 'sign') { signEditor.open(block); return true; }
    if (block.definition.interaction === 'bed') {
      if (trySleep(controller, block, message => chatUI.service.reply(message))) world.onSound?.('bed.use',block);
      return true;
    }
    if (block.definition.interaction === 'furnace') { chatUI.openFurnace(world.furnaceAt(block.x, block.y, block.z)); return true; }
    if (block.definition.interaction === 'chest') { chatUI.openChest(world.chests.open(block)); return true; }
    if (block.definition.interaction !== 'crafting.table') return false;
    chatUI.openInventory(3);
    return true;
  } });
  controller.getAim = getAim;
  world.onCompanionMessage = (mob,text) => chatUI.service.deliver({
    senderId:`companion:${mob.id}`,senderName:mob.definition.name,text,kind:'companion',
  });
  const motionAudio = new PlayerMotionAudio(world,impactAudio,controller.player);
  world.onSound = (event,at,detail) => impactAudio.play(event,at,detail);
  controller.onTick = player => {
    motionAudio.tick(player,controller.sleeping,controller.totalSteps);
    if (!active) return;
    breaking.tick();
    placement.tick();
  };
  controller.onTeleport = () => { motionAudio.reset(controller.player); breaking.cancel(); previousTime = null; refreshWorldView(); };
  controller.onSleepChange = sleeping => chatUI.setSleeping(sleeping);
  controller.onDeath = () => { impactAudio.play('player.death'); controller.leaveBed(); chatUI.showDeath(); };
  controller.onRespawn = () => { motionAudio.reset(controller.player); previousTime = null; hud.updateVitals(controller, chatUI.mode); refreshWorldView(); };
  const showDamage = controller.vitals.onDamage;
  const damageCues = { fall:'fall', fire:'burn', burn:'burn', lava:'burn', drowning:'drown', cactus:'thorns', poison:'poison', starvation:'starve' };
  controller.vitals.onDamage = event => {
    showDamage?.(event);
    if (!controller.vitals.dead) impactAudio.play(damageCues[event.source] ? 'player.hurt.' + damageCues[event.source] : 'player.hurt');
  };
  controller.melee.onImpact = ({ critical, target, weak, weapon }) => {
    const detail = world.boats.entities.has(target) ? 'boat' : weapon ? 'weapon' : 'fist';
    const event = detail === 'boat' ? 'melee.boat' : critical ? 'melee.critical' : weak ? 'melee.weak' : 'melee.hit';
    impactAudio.play(event,target,detail);
  };
  controller.eating.onBite = kind => impactAudio.play('food.' + kind);
  controller.drops.onPickup = () => impactAudio.play('item.pickup');
  const particles = controller.particles;
  world.onWorldEffect = (kind, at) => {
    particles.burst(kind, at, kind === 'flame' ? 2 : 10);
    if (kind === 'fizz') impactAudio.play('liquid.fizz',at);
  };
  world.onArrowTrail = at => particles.burst('critical', at, 1);
  world.onThrowableImpact = (kind, at) => {
    impactAudio.play('projectile.' + kind + '.hit',at);
    if (kind === 'ender.pearl') particles.burst('portal', at, 10);
    else particles.foodCrumbs(kind, at, { x:0, y:.2, z:0 }, 8);
  };
  world.onFuse = (at, kind) => impactAudio.play(kind === 'boomer' ? 'boomer.prime' : 'explosion.fuse',at);
  world.onTntSmoke = at => particles.burst('smoke', at, 1);
  world.onBlast = (at, power, blocks, kind) => {
    impactAudio.play(kind === 'boomer' ? 'boomer.blast' : 'explosion.blast',at);
    particles.explosion(at, blocks);
  };
}

function enterWorld(next) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  canvas.hidden = false;
  visualQuality = new AdaptiveVisualQuality();
  renderMs = 0;
  resizeRenderer();
  inventoryPreview ??= new InventoryPreview(document.getElementById('inventory-preview'), next.controller.inventory);
  applyPlayerSkin(inventoryPreview.model,skinPreference.texture);
  session = next;
  next.caveAmbience = new CaveAmbience();
  ({ world, controller } = next);
  if(!next.channel)installTemples(world);
  controller.developerMode = developerMode;
  ({ yaw, pitch } = next.view ?? DEFAULT_WORLD_VIEW);
  cameraMode = 0; enteredPlay = false; previousTime = null;
  if(!next.channel){
    next.saves = new WorldSaveQueue(worldStore,next.record,() => captureWorld(next, { yaw, pitch }));
    next.autosave = setInterval(() => saveSession({ automatic:true }),20000);
  }
  showSaveError('');
  startNote.textContent = '';
  hud.resetFrames();
  controller.particles = new BlockParticles(world, { quality: visualQuality });
  particleRenderer = new BlockParticleRenderer(scene);
  chunks = new ChunkRenderer(world, scene);
  applyRenderDistance();
  inventoryUI = new InventoryUI({ inventory: controller.inventory, document, window,
    getGameMode: () => controller.gameMode, getDeveloperMode: () => controller.developerMode,
    onClose: () => chatUI.closeInventory(), onGameplayDrop: () => controller.requestSwing() });
  inventoryPreview.inventory = controller.inventory;
  inventoryUI.preview = inventoryPreview;
  chatUI.attachWorld(controller, inventoryUI);
  gameMenu.controller = controller;
  connectWorld();
  if(next.channel)beginOnlinePlay(next);
  titleMenu.show(null);
  music.setScene('world');
  canvas.setAttribute('aria-label', next.name);
  if (controller.vitals.dead) chatUI.showDeath();
  else { chatUI.setMode('ready'); chatUI.resume(); }
  if(document.hidden)next.channel?.suspend();
  else renderer.setAnimationLoop(animate);
}

function leaveWorld() {
  templeHUD.root.hidden=true;
  renderer.setAnimationLoop(null);
  clearInterval(session.autosave);
  if(session.channel)forgetOnline();
  session.channel?.close();
  session.channel?.replica?.dispose();
  chatUI.service.multiplayer=null;
  gameMenu.onlinePermission();
  activeWorldKey.hidden=true;
  quitButton.textContent='Save & Quit';
  showSaveError('');
  active = false;
  developerMode = controller.developerMode;
  clearInput();
  world.boats.clear();
  boatRenderer.clear();
  chatUI.attachWorld(null);
  unlockMouse();
  signEditor.hide();
  inventoryUI.dispose();
  inventoryPreview.inventory = null;
  breaking.dispose();
  chunks.dispose();
  particleRenderer.dispose();
  selection.visible = breakingIndicator.visible = false;
  breakingIndicator.target = breakingIndicator.boxes = breakingIndicator.faces = null;
  hitboxes.update([], 0, false);
  droppedRenderer.update({ time: 0, piles: [] });
  fallingRenderer.update({ entities: [] }, 0, camera);
  primedTntRenderer.update({ primed: new Set() }, 0, camera);
  mobRenderer.update({ active: [] }, 0, camera);
  arrowRenderer.update({ entities: [] }, 0, camera);
  for (const key of signText.entries.keys()) signText.remove(key);
  renderer.renderLists.dispose();
  cameraMode = 0;
  gameMenu.controller = null;
  session = world = controller = inventoryUI = chunks = particleRenderer = breaking = placement = null;
  canvas.hidden = true;
  showTitle();
}

function showSaveError(message) {
  saveError.textContent = message;
  saveRecovery.hidden = !message;
  saveNotice.textContent = message ? 'World save failed. Open the Game Menu to retry or export a backup.' : '';
  saveNotice.hidden = !message;
}

async function saveSession({ automatic = false, quit = false } = {}) {
  const current = session;
  if (!current?.saves || current.quitting || automatic && current.saves.pending) return;
  if (quit) {
    current.quitting = true;
    quitButton.disabled = true;
    quitButton.textContent = 'Saving?';
    gameMenu.panel.inert = true;
  }
  try {
    await current.saves.save();
    if (session === current) {
      showSaveError('');
      if (quit) leaveWorld();
    }
  } catch (error) {
    if (session === current) showSaveError(error?.name === 'WorldConflictError'
      ? 'Another tab changed this slot. Export a backup of this session to keep your changes.'
      : 'Could not save this world. Your last successful save is safe. Try again or export a backup.');
  } finally {
    if (quit) {
      current.quitting = false;
      gameMenu.panel.inert = false;
      quitButton.disabled = false;
      quitButton.textContent = 'Save & Quit';
    }
  }
}

async function endOnlinePlay(current) {
  if(current.quitting||!current.record||current.channel.role!=='owner')return;
  current.quitting=true;quitButton.disabled=true;gameMenu.panel.inert=true;
  try {
    current.confirmedSave??=await multiplayer.request('end',{worldId:current.record.id,key:current.channel.key});
    await worldStore.finishHosting(current.record,trimLegacySavedMobs(current.confirmedSave.snapshot));
    if(session===current)leaveWorld();
  } catch(error) {
    showSaveError(error.message||'Could not synchronize the hosted save. Try again.');
  } finally {
    current.quitting=false;quitButton.disabled=false;gameMenu.panel.inert=false;
  }
}

quitButton.addEventListener('click', () => {
  if(chatUI.mode!=='menu')return;
  if(!session.channel)saveSession({quit:true});
  else if(session.channel.role==='owner'&&session.record)endOnlinePlay(session);
  else leaveWorld();
});
document.getElementById('retry-world-save').addEventListener('click',()=>{
  if(session?.channel)endOnlinePlay(session);
  else saveSession();
});
document.getElementById('leave-reconnect').addEventListener('click',()=>{if(session?.channel)leaveWorld();});
document.getElementById('export-world-backup').addEventListener('click', async()=>{
  const current=session;
  if(!current)return;
  try {
    const snapshot=current.channel
      ? current.confirmedSave?.snapshot??await worldStore.read(current.record)
      : captureWorld(current,{yaw,pitch});
    downloadWorld(document,snapshot);
  } catch {showSaveError('Could not export this backup. Try again.');}
});

document.getElementById('leave-bed').addEventListener('click', () => chatUI.leaveBed());
document.getElementById('respawn').addEventListener('click', () => chatUI.respawn());

async function captureMouse() {
  if (!session || session.quitting || !['ready', 'menu'].includes(chatUI.mode)) return false;
  const current = session;
  if (isTextEntry(document.activeElement)) document.activeElement.blur();
  try {
    if (!canvas.requestPointerLock) throw new Error('Pointer lock unavailable');
    await canvas.requestPointerLock();
    if (session !== current) { unlockMouse(); return false; }
    startNote.textContent = '';
    if (document.pointerLockElement === canvas) chatUI.onPointerLockChange(true);
    return true;
  } catch {
    if (session !== current) return false;
    startNote.textContent = 'Mouse capture was blocked. Click again, or open this page directly in a desktop browser.';
    if (chatUI.mode === 'ready') document.getElementById('resume-note').hidden = false;
    return false;
  }
}
startButton.addEventListener('click', captureMouse);
canvas.addEventListener('click', () => { if (chatUI.mode === 'ready') captureMouse(); });
canvas.addEventListener('wheel', event => {
  if (!active) return;
  event.preventDefault(); controller.inventory.select(controller.inventory.selected + Math.sign(event.deltaY));
}, { passive: false });
document.addEventListener('pointerlockchange', () => chatUI.onPointerLockChange(document.pointerLockElement === canvas));
document.addEventListener('pointerlockerror', () => {
  startNote.textContent = 'Mouse capture was blocked. Click again, or open this page directly in a desktop browser.';
});
document.addEventListener('mousemove', event => {
  if (!active) return;
  yaw = controller.limitBoatAim(yaw - event.movementX * 0.002);
  pitch = THREE.MathUtils.clamp(pitch - event.movementY * 0.002, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
});
function releaseMouse() {
  previousTime=null;
  if(!session)return;
  if(chatUI.mode==='playing')chatUI.pause();
  else clearInput({preserveMomentum:true});
  unlockMouse();
}
window.addEventListener('blur', releaseMouse);
function suspendGame() {
  releaseMouse();
  if(session?.channel)session.channel.suspend();
  else saveSession({automatic:true});
  if(session)renderer.setAnimationLoop(null);
}
function resumeGame() {
  previousTime=null;
  if(!session)return;
  session.channel?.resume();
  hud.resetFrames();
  renderer.setAnimationLoop(animate);
}
document.addEventListener('visibilitychange',()=>document.hidden?suspendGame():resumeGame());
window.addEventListener('pagehide',suspendGame);
window.addEventListener('pageshow',event=>{if(event.persisted&&!document.hidden)resumeGame();});
window.addEventListener('online',()=>{if(session?.channel?.reconnecting)session.channel.scheduleReconnect(true);});
function resizeRenderer() {
  if (!renderer) return;
  const { clientWidth:width, clientHeight:height } = canvas;
  if (!width || !height) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  // Reserve the hotbar slot height plus its border, bottom offset and a gap.
  sizeFirstPersonView(emptyHand,width,height,Math.min(38,.077*width)+27);
  const preferred = renderPreferences.pixelRatio(window.devicePixelRatio);
  const ratio = visualQuality?.pixelRatio(preferred) ?? preferred;
  if (renderer.getPixelRatio()!==ratio || canvas.width!==Math.floor(width*ratio) || canvas.height!==Math.floor(height*ratio)) {
    renderer.setDrawingBufferSize(width,height,ratio);
  }
}
window.addEventListener('resize', resizeRenderer);
new ResizeObserver(resizeRenderer).observe(canvas);

function applyRenderDistance() {
  const preferred=renderPreferences.appliedRenderDistance;
  const {distance,fogNear,fogFar,cameraFar}=renderDistanceSettings(visualQuality.distance(preferred));
  if (chunks.viewDistance===distance && camera.far===cameraFar) return;
  chunks.viewDistance=distance;
  scene.fog.near=fogNear;
  scene.fog.far=fogFar;
  camera.far=cameraFar;
  camera.updateProjectionMatrix();
}
function animate(time) {
  if (!session||document.hidden) return;
  const { x,y,z } = controller.player;
  impactAudio.listener = { x,y:y+controller.eyeHeight,z,yaw };
  const preferredRatio = renderPreferences.pixelRatio(window.devicePixelRatio);
  const { processingMs:chunkMs, uploadBytes, drawCalls } = chunks.stats;
  if(performanceProfile!=='fixed')visualQuality.recordFrame(time,{
    active: ['playing','ready'].includes(chatUI.mode) && !document.hidden && document.hasFocus(),
    chunkMs, uploadBytes, drawCalls:drawCalls.opaque+drawCalls.cutout+drawCalls.blend, renderMs,
    pixelRatio:preferredRatio, renderDistance:renderPreferences.appliedRenderDistance,
  });
  if (renderer.getPixelRatio()!==visualQuality.pixelRatio(preferredRatio)) resizeRenderer();
  const dt = previousTime === null ? 0 : (time - previousTime) / 1000;
  previousTime = time;
  if (active && !controller.vitals.dead && !controller.vitals.eyesUnderwater && impactAudio.volume > 0
    && session.caveAmbience.update(Math.min(dt,.25),world,impactAudio.listener)) {
    const angle = Math.random() * Math.PI * 2;
    impactAudio.play('ambient.cave',{x:x+5*Math.cos(angle),y:y+controller.eyeHeight,z:z+5*Math.sin(angle)});
  }
  const simulationStarted=performanceProfile?performance.now():0;
  if(session.channel){
    session.channel.frame(Math.min(dt,.2),yaw,pitch,active,time);
    world.light.tick(256);
  }
  else if(gameSimulationRunning(chatUI.mode))controller.update(dt,{yaw,pitch,gameplayEnabled:active});
  if(!session.channel && world.templeTravel && travelTemple(world,[controller],options=>new VoxelWorld(options))) {
    chunks.dispose();chunks=new ChunkRenderer(world,scene);applyRenderDistance();
    previousTime=null;breaking.cancel();refreshWorldView();
  }
  templeHUD.update(world,controller.player,['playing','ready'].includes(chatUI.mode));
  if (chatUI.mode === 'companion' && time >= nextCompanionUpdate) {
    companionPanel.update();
    nextCompanionUpdate = time + 100;
  }
  const simulationMs=performanceProfile?performance.now()-simulationStarted:0;
  applyRenderDistance();
  const position = refreshWorldView();
  chatUI.updateVisibility();
  const renderStarted=performance.now();
  if(performanceProfile){renderer.info.autoReset=false;renderer.info.reset();}
  renderPlayerScene(renderer, scene, camera, controller.sleeping || controller.vitals.dead ? null : emptyHand, cameraMode, sky.skyScene,
    showScreenFlames ? screenFlames : null);
  renderMs=performance.now()-renderStarted;
  if(performanceProfile)window.dispatchEvent(new CustomEvent('templecraft-frame',{detail:{
    time,dt:dt*1000,simulationMs,renderMs,chunkMs:chunks.stats.processingMs,buildMs:chunks.stats.buildMs??chunks.stats.processingMs,
    prepareMs:chunks.stats.prepareMs,
    uploadMs:chunks.stats.uploadMs??null,uploadBytes:chunks.stats.uploadBytes,draws:renderer.info.render.calls,
    geometries:renderer.info.memory.geometries,loaded:chunks.stats.loadedChunks,pending:chunks.stats.pendingJobs??0,
    dropped:controller.drops.piles.length,mobs:world.mobs.active.length,quality:visualQuality.settings.name,
    renderDistance:visualQuality.distance(renderPreferences.appliedRenderDistance),pixelRatio:renderer.getPixelRatio(),
  }}));
  if (!session.channel && controller.inventory.chest && !world.chests.canUse(controller.inventory.chest,controller.eyePosition(),controller.effective.reach)) chatUI.closeInventory();
  if (inventoryUI.isOpen && !controller.inventory.furnace && !controller.inventory.chest && (inventoryUI.creative.active
    ? inventoryUI.creative.tab === 'inventory' : controller.inventory.crafting.size === 2)) {
    setSkyLoss(0);
    inventoryUI.preview.render();
    setSkyLoss(sky.skyLoss);
  }
  hud.renderedFrame(time, position);
  hud.updateVitals(controller,chatUI.mode);
}

function refreshWorldView() {
  const authoritativeVisual=controller.renderState();
  const position={...authoritativeVisual};
  if(session.channel){
    const offset=session.channel.visualOffset(performance.now());
    for(const axis of ['x','y','z'])position[axis]+=offset[axis];
  }
  const reaction = controller.reactions.pose(controller.accumulator/.05);
  position.animation.deathProgress = reaction.deathProgress;
  const visibleInventory = controller.deathEquipment ?? controller.inventory;
  updateCrosshair(crosshair, chatUI.mode, cameraMode);
  const playerLight = { x: position.x, y: position.y + position.eyeHeight, z: position.z };
  if (cameraMode === 0) {
    playerModel.visible=false;
    updateEmptyHand(emptyHand, position.animation, visibleInventory);
    shadeEntity(emptyHand.scene, world, playerLight);
  } else {
    animatePlayerModel(playerModel, position, position.animation, cameraMode, visibleInventory);
    syncEquipment(playerModel, visibleInventory, position.animation);
    shadeEntity(playerModel, world, playerLight);
  }
  const bed = controller.sleeping;
  if (bed) {
    const [dx,,dz] = DIRECTIONS[bed.facing];
    const center = { x:bed.x+.5-dx*.95, y:bed.y+.65, z:bed.z+.5-dz*.95 };
    const bedYaw = Math.atan2(dx,dz);
    playerModel.position.set(center.x,center.y,center.z);
    playerModel.rotation.set(-Math.PI/2,bedYaw+Math.PI,0,'YXZ');
    const eye = {x:bed.x+.5, y:bed.y+.57, z:bed.z+.5, eyeHeight:.22, size:position.size};
    playerModel.visible = cameraMode !== 0;
    updatePlayerCamera(camera,cameraMode,eye,bedYaw,-.23,world);
  } else updatePlayerCamera(camera, cameraMode, position, controller.limitBoatAim(yaw, controller.accumulator / .05), pitch, world);
  applyCameraReaction(camera,emptyHand.camera,reaction,cameraMode,renderPreferences.damageTilt);
  const submerged=world.fluids.submerged(camera.position);
  document.body.classList.toggle('underwater',submerged);
  gameMenu.syncTime();
  const fov = renderPreferences.fov * position.fovMultiplier;
  if (Math.abs(camera.fov - fov) > 1e-8) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  sky.update(world.clock, camera, world.temples?.dimension);
  if (world.fire.pending.size) {
    const fire=flameFrame(controller.totalSteps);
    getFaceMaterial('fire').map=getFaceTexture(fire);
    updateTerrainFlame(fire);
  }
  const entityAlpha=session.channel?.alpha??controller.accumulator/.05;
  session.channel?.replica.render(entityAlpha,camera,visualQuality.settings.animationStep);
  // Camera pose/FOV must be current before entity culling, including F5 changes.
  droppedRenderer.update(controller.drops, entityAlpha, camera, visualQuality);
  fallingRenderer.update(world.falling, entityAlpha, camera);
  primedTntRenderer.update(world.explosions, entityAlpha, camera);
  mobRenderer.update(world.mobs, entityAlpha, camera, visualQuality.settings.animationStep);
  boatRenderer.update(session.channel?.boatView??world.boats, entityAlpha, camera, visualQuality.settings.animationStep);
  signText.update(world,camera);
  pumpkinMask.hidden=cameraMode!==0 || !world.playerWearsPumpkin() || controller.vitals.dead;
  arrowRenderer.update(world.arrows,entityAlpha,camera);
  const body = controller.player;
  const burning = !controller.vitals.dead && showsFlames(world, body, playerBounds(body));
  const tick = controller.totalSteps + controller.accumulator / MOVEMENT.fixedStep;
  showScreenFlames = burning && cameraMode === 0;
  playerFlames.root.visible = burning && cameraMode !== 0;
  if (showScreenFlames) screenFlames.update(tick, camera.aspect);
  if (playerFlames.root.visible) {
    const height = body.crouching ? MOVEMENT.crouchHeight : MOVEMENT.playerHeight;
    const feet = controller.sleeping ? playerModel.position : position;
    playerFlames.update(feet, 2 * PLAYER_HALF_WIDTH * body.size, height * body.size, camera.position, tick);
  }
  particleRenderer.update(controller.particles, controller.accumulator / .05, camera);
  chunks.update(camera,position,{workScale:visualQuality.chunkWorkScale});
  const target = active ? targetBlock() : null;
  selection.update(target, world);
  breakingIndicator.update(breaking, target, world, camera);
  if (renderPreferences.showHitboxes) hitboxes.update([{ id: chatUI.profile.player.id, ...authoritativeVisual, local: true }, ...controller.drops.piles.map(p => ({
    id: `drop:${p.id}`, bounds: { min: { x: p.x - .125, y: p.y, z: p.z - .125 }, max: { x: p.x + .125, y: p.y + .25, z: p.z + .125 } },
  })), ...(session.channel?.replica.hitboxEntries()??[]), ...mobRenderer.hitboxEntries(), ...boatRenderer.hitboxEntries()], cameraMode, true);
  else if(hitboxes.group.visible)hitboxes.update([],cameraMode,false);
  return position;
}
showTitle();
recoverOnlineSession();
