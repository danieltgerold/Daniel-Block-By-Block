export const DEFAULT_RENDER_DISTANCE=10;
const validDistance=value=>Number.isInteger(value) && value>=4 && value<=24;
export function renderDistanceSettings(chunks=DEFAULT_RENDER_DISTANCE) {
  const scale=chunks/DEFAULT_RENDER_DISTANCE;
  return {distance:chunks*16, fogNear:55*scale, fogFar:140*scale, cameraFar:chunks*16+360};
}
export const RENDER_SCALES = Object.freeze([.5,.75,1,1.5,2]);
export function renderPixelRatio(deviceRatio=1,scale=1) {
  return Math.min(Number.isFinite(deviceRatio)&&deviceRatio>0?deviceRatio:1,scale);
}
// Local visual preferences only. They never change gameplay or HUD CSS pixels.
export class RenderPreferences {
  constructor(document,storage=null,onResolutionChange=()=>{}) {
    this.storage = storage;
    this.removers=[];
    this.hitboxField = document.getElementById('show-hitboxes');
    this.hitboxStatus = document.getElementById('hitbox-status');
    this.showHitboxes = false;
    try { this.showHitboxes = storage?.getItem('block-by-block.show-hitboxes') === 'true'; } catch { /* Use the default. */ }
    const fov = document.getElementById('field-of-view'), fovValue = document.getElementById('field-of-view-value');
    this.fov = 75;
    const validFov = value => Number.isInteger(value) && value >= 30 && value <= 110;
    try {
      const value = Number(storage?.getItem('block-by-block.fov'));
      if (validFov(value)) this.fov = value;
    } catch { /* Use the default. */ }
    if (fov) {
      fov.value = String(this.fov); fovValue.value = `${this.fov}°`;
      const change = () => {
        const value = Number(fov.value);
        if (!validFov(value)) return;
        this.fov = value; fovValue.value = `${value}°`;
        try { storage?.setItem('block-by-block.fov', String(value)); } catch { /* Keep the session value. */ }
      };
      fov.addEventListener('input', change);
      this.removers.push(() => fov.removeEventListener('input', change));
    }
    if (this.hitboxField) {
      this.hitboxField.checked = this.showHitboxes;
      const change = () => this.setHitboxes(this.hitboxField.checked);
      this.hitboxField.addEventListener('change', change);
      this.removers.push(() => this.hitboxField.removeEventListener('change', change));
    }
    const distanceField=document.getElementById('render-distance'), distanceValue=document.getElementById('render-distance-value');
    const distanceKey='block-by-block.render-distance';
    this.renderDistance=DEFAULT_RENDER_DISTANCE;
    try {
      const saved=Number(storage?.getItem(distanceKey));
      if (validDistance(saved)) this.renderDistance=saved;
    } catch { /* Keep the default. */ }
    this.appliedRenderDistance=this.renderDistance;
    if (distanceField) {
      const show=()=>{
        distanceField.value=String(this.renderDistance);
        distanceValue.value=this.renderDistance+' chunks';
      };
      const commit=()=>{
        clearTimeout(this.distanceTimer);
        this.appliedRenderDistance=this.renderDistance;
        try {storage?.setItem(distanceKey,String(this.renderDistance));} catch { /* Keep the session value. */ }
      };
      const change=()=>{
        const value=Number(distanceField.value);
        if (!validDistance(value)) return;
        this.renderDistance=value;
        show();
        clearTimeout(this.distanceTimer);
        this.distanceTimer=setTimeout(commit,140);
      };
      show();
      distanceField.addEventListener('input',change);
      distanceField.addEventListener('change',commit);
      this.removers.push(()=>{distanceField.removeEventListener('input',change);distanceField.removeEventListener('change',commit);});
    }
    for(const [name,allowed,fallback] of [['render-scale',RENDER_SCALES,1],['damage-tilt',[0,.5,1],1]]) {
      const field=document.getElementById(name),key=`block-by-block.${name}`;
      let value=fallback;
      try { const saved=storage?.getItem(key);if(saved!==null&&saved!==undefined&&allowed.includes(Number(saved)))value=Number(saved); } catch { /* Session settings remain usable. */ }
      this[name]=value;field.value=String(value);
      const change=()=>{
        const next=Number(field.value);if(!allowed.includes(next))return;
        this[name]=next;
        try {storage?.setItem(key,String(next));}catch{/* Keep session value. */}
        if(name==='render-scale')onResolutionChange();
      };
      field.addEventListener('change',change);this.removers.push(()=>field.removeEventListener('change',change));
    }
  }
  setHitboxes(enabled) {
    this.showHitboxes = Boolean(enabled);
    try { this.storage?.setItem('block-by-block.show-hitboxes', String(this.showHitboxes)); } catch { /* Keep the session value. */ }
    if (this.hitboxField) this.hitboxField.checked = this.showHitboxes;
    if (this.hitboxStatus) {
      this.hitboxStatus.textContent = this.showHitboxes ? 'Hitboxes: ON' : 'Hitboxes: OFF';
      clearTimeout(this.hitboxTimer);
      this.hitboxTimer = setTimeout(() => { this.hitboxStatus.textContent = ''; }, 1800);
    }
  }
  pixelRatio(deviceRatio) {return renderPixelRatio(deviceRatio,this['render-scale']);}
  get damageTilt() {return this['damage-tilt'];}
  dispose(){clearTimeout(this.hitboxTimer);clearTimeout(this.distanceTimer);for(const remove of this.removers)remove();}
}
