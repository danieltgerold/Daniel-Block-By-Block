import { armorStats } from './armor-combat.js';
import { vitalIcon } from './vital-icons.js';
import { MAX_PLAYER_AIR } from './player-vitals.js';
// Round halves away from zero consistently, without ever displaying "-0".
export const roundCoordinate = value => Math.sign(value) * Math.round(Math.abs(value)) || 0;
export const coordinateText = feet => ['x', 'y', 'z'].map(axis => `${axis.toUpperCase()}: ${roundCoordinate(feet[axis])}`).join('  ');
const SIMULATION_MODES = new Set(['playing','ready','inventory','chat','menu','death','sleeping','sign','companion']);
export const gameSimulationRunning = mode => SIMULATION_MODES.has(mode);
export function updateCrosshair(element, mode, cameraMode) {
  element.hidden = mode !== 'playing' || cameraMode !== 0;
}

export class GameplayHUD {
  constructor(document, storage = null) {
    this.root = document.getElementById('world-hud');
    this.coordinates = document.getElementById('coordinates');
    this.fps = document.getElementById('fps');
    this.survival = document.getElementById('survival-hud');
    this.saturation = document.getElementById('saturation-value');
    this.vitalRows = new Map();
    for (const kind of ['armor','health','hunger','air']) {
      const row = document.getElementById(`${kind}-bar`);
      if (!row) continue;
      row.replaceChildren();
      const icons = Array.from({length:10},()=>{const icon=document.createElement('img');icon.alt='';icon.width=18;icon.height=18;row.append(icon);return icon;});
      this.vitalRows.set(kind,{row,icons});
    }
    this.listeners = [];
    for (const [name, output] of [['coordinates', this.coordinates], ['fps', this.fps]]) {
      const toggle = document.getElementById(`show-${name}`);
      const key = `block-by-block.show-${name}`;
      let enabled = true;
      try { enabled = storage?.getItem(key) !== 'false'; } catch { /* Default on without storage. */ }
      toggle.checked = enabled;
      output.hidden = !enabled;
      const change = () => {
        output.hidden = !toggle.checked;
        try { storage?.setItem(key, String(toggle.checked)); } catch { /* Keep the session setting. */ }
      };
      toggle.addEventListener('change', change);
      this.listeners.push(() => toggle.removeEventListener('change', change));
    }
    this.resetFrames();
  }
  resetFrames() { this.lastFrame = null; this.elapsed = 0; this.frames = 0; }
  updatePosition(feet) { const text=coordinateText(feet);if(this.coordinates.textContent!==text)this.coordinates.textContent=text; }
  updateVitals(controller, mode) {
    const v = controller.vitals;
    const armor = controller.inventory ? armorStats(controller.inventory).defense : 0;
    const previous=this.lastVitals;
    if(previous && previous.armor === armor && previous.health===v.health && previous.hunger===v.hunger && previous.saturation===v.saturation
      && previous.air===v.air && previous.eyesUnderwater===v.eyesUnderwater && previous.developer===controller.developerMode && previous.gameMode===controller.gameMode && previous.mode===mode)return;
    this.lastVitals={armor,health:v.health,hunger:v.hunger,saturation:v.saturation,air:v.air,eyesUnderwater:v.eyesUnderwater,developer:controller.developerMode,gameMode:controller.gameMode,mode};
    this.survival.hidden = controller.gameMode !== 'survival' || v.dead || !['playing','ready','chat'].includes(mode);
    for (const [kind,{row,icons}] of this.vitalRows) {
      if (kind === 'air') {
        const air = Math.max(0,v.air ?? MAX_PLAYER_AIR);
        row.hidden = !v.eyesUnderwater && air === MAX_PLAYER_AIR;
        row.setAttribute('aria-label','Air: '+air+' / '+MAX_PLAYER_AIR);
        const shown = Math.ceil(air/30);
        const full = v.eyesUnderwater ? Math.ceil((air-2)/30) : shown;
        icons.forEach((icon,i)=>{
          icon.hidden = i>=shown;
          const fill = i<full ? '2' : '1';
          if (!icon.hidden && icon.dataset.fill!==fill) {
            icon.src=vitalIcon('air',Number(fill)); icon.dataset.fill=fill;
          }
        });
        continue;
      }
      const current = kind === 'armor' ? armor : v[kind];
      const value = Math.ceil(current);
      if (kind === 'armor') row.hidden = armor === 0;
      const label = kind[0].toUpperCase() + kind.slice(1) + ': ' + current + ' / 20';
      if(row.getAttribute('aria-label') !== label)row.setAttribute('aria-label',label);
      icons.forEach((icon,i)=>{const fill=Math.max(0,Math.min(2,value-i*2));if(icon.dataset.fill!==String(fill)){icon.src=vitalIcon(kind,fill);icon.dataset.fill=String(fill);}});
    }
    this.saturation.hidden = !controller.developerMode;
    const text = `Saturation: ${v.saturation.toFixed(1)} / ${v.hunger}`;
    if(this.saturation.textContent !== text)this.saturation.textContent = text;
  }
  renderedFrame(time, feet) {
    this.updatePosition(feet);
    if (this.lastFrame !== null) {
      const delta = time - this.lastFrame;
      // A hidden tab or suspended browser is not a rendered-frame sample.
      if (delta <= 0 || delta > 1000) { this.elapsed = 0; this.frames = 0; }
      else { this.elapsed += delta; this.frames++; }
      if (this.elapsed >= 500) {
        this.fps.textContent = `FPS: ${Math.round(this.frames * 1000 / this.elapsed)}`;
        this.elapsed = 0; this.frames = 0;
      }
    }
    this.lastFrame = time;
  }
  dispose() { for (const remove of this.listeners) remove(); }
}
