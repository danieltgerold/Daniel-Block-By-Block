import * as THREE from 'three';
import { createPlayerModel } from './player-visuals.js';
import { applyPlayerSkin, createSkinTexture, fillSkinFace, mirrorSkin, paintSkinStroke, skinHitPixel, updateSkinTexture } from './player-skin.js';

export class SkinEditor {
  constructor(document, preference, onSave) {
    this.window = document.defaultView;
    this.preference = preference;
    this.onSave = onSave;
    this.page = document.querySelector('[data-menu-view="skin-editor"]');
    this.canvas = document.getElementById('skin-editor-preview');
    this.colorField = document.getElementById('skin-color');
    this.status = document.getElementById('skin-editor-status');
    this.save = document.getElementById('save-player-skin');
    this.tools = [...this.page.querySelectorAll('[data-skin-tool]')];
    this.visibility = [...this.page.querySelectorAll('[data-skin-part]')];
    this.mirror = document.getElementById('mirror-player-skin');
    this.directions = document.getElementById('skin-mirror-directions');
    this.frame = null;
    this.texture = createSkinTexture(document);
    this.renderer = new THREE.WebGLRenderer({ canvas:this.canvas, antialias:false, alpha:true });
    this.renderer.setPixelRatio(Math.min(this.window.devicePixelRatio || 1,2));
    this.scene = new THREE.Scene();
    this.model = createPlayerModel(undefined,false,{ proceduralFace:false });
    this.parts = Object.values(this.model.userData.parts);
    applyPlayerSkin(this.model,this.texture);
    this.scene.add(this.model);
    this.camera = new THREE.OrthographicCamera(-1,1,1,-1,.05,20);
    this.ray = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    const resize = () => this.queueDraw();
    if (this.window.ResizeObserver) this.resizeObserver = new this.window.ResizeObserver(resize);
    else this.window.addEventListener('resize',resize);

    this.page.addEventListener('click',event => {
      const { skinTool, skinMirror } = event.target.closest('button')?.dataset ?? {};
      if (!this.pixels) return;
      if (skinTool) this.select(skinTool);
      if (skinMirror) {
        mirrorSkin(this.pixels,skinMirror);
        this.hideDirections();
        this.queueDraw(true);
        this.mirror.focus();
      }
    });
    for (const input of this.visibility) input.addEventListener('change',() => {
      this.model.userData.parts[input.dataset.skinPart].visible = input.checked;
      this.queueDraw();
    });
    this.mirror.addEventListener('click',() => {
      this.directions.hidden = !this.directions.hidden;
      this.mirror.setAttribute('aria-expanded',String(!this.directions.hidden));
    });
    this.save.addEventListener('click',() => {
      if (!this.pixels) return;
      if (this.preference.save(this.pixels)) this.onSave();
      else this.status.textContent = 'This browser could not store the skin. Your draft is still open.';
    });
    this.canvas.addEventListener('contextmenu',event => event.preventDefault());
    this.canvas.addEventListener('pointerdown',event => this.start(event));
    this.canvas.addEventListener('pointermove',event => this.move(event));
    this.canvas.addEventListener('pointerup',event => {
      this.move(event);
      this.end(event.pointerId);
    });
    for (const type of ['pointercancel','lostpointercapture']) {
      this.canvas.addEventListener(type,event => this.end(event.pointerId));
    }
  }
  open() {
    this.pixels = this.preference.draft();
    this.original = this.preference.original();
    this.yaw = 0;
    this.pitch = 0;
    this.status.textContent = '';
    this.hideDirections();
    this.select('rotate');
    for (const input of this.visibility) {
      input.checked = true;
      this.model.userData.parts[input.dataset.skinPart].visible = true;
    }
    this.save.disabled = false;
    this.resizeObserver?.observe(this.canvas);
    this.queueDraw(true);
  }
  close() {
    this.pixels = null;
    this.end(this.gesture?.id);
    this.resizeObserver?.disconnect();
    if (this.frame !== null) this.window.cancelAnimationFrame(this.frame);
    this.frame = null;
  }
  select(tool) {
    this.tool = tool;
    this.canvas.dataset.tool = tool;
    for (const button of this.tools) button.setAttribute('aria-pressed',String(button.dataset.skinTool === tool));
  }
  hideDirections() {
    this.directions.hidden = true;
    this.mirror.setAttribute('aria-expanded','false');
  }
  queueDraw(paint = false) {
    if (!this.pixels) return;
    this.dirtySkin ||= paint;
    if (this.frame !== null) return;
    this.frame = this.window.requestAnimationFrame(() => {
      this.frame = null;
      if (!this.pixels) return;
      const { width,height } = this.canvas.getBoundingClientRect();
      if (!width || !height) return;
      if (this.dirtySkin) {
        updateSkinTexture(this.texture,this.pixels);
        this.dirtySkin = false;
      }
      if (width !== this.width || height !== this.height) {
        this.renderer.setSize(width,height,false);
        this.width = width;
        this.height = height;
      }
      this.positionCamera(width/height);
      this.renderer.render(this.scene,this.camera);
    });
  }
  positionCamera(aspect) {
    const half = Math.max(1.08,.7/aspect);
    this.camera.left = -half*aspect;
    this.camera.right = half*aspect;
    this.camera.top = half;
    this.camera.bottom = -half;
    this.camera.updateProjectionMatrix();
    const mid = .9375, orbit = 3*Math.cos(this.pitch);
    this.camera.position.set(orbit*Math.sin(this.yaw),mid+3*Math.sin(this.pitch),-orbit*Math.cos(this.yaw));
    this.camera.lookAt(0,mid,0);
    this.camera.updateMatrixWorld();
  }
  pick(event) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (event.clientX-rect.left)/rect.width, y = (event.clientY-rect.top)/rect.height;
    if (!rect.width || !rect.height || x < 0 || x > 1 || y < 0 || y > 1) return null;
    this.positionCamera(rect.width/rect.height);
    this.scene.updateMatrixWorld(true);
    this.ray.setFromCamera(this.pointer.set(2*x-1,1-2*y),this.camera);
    return skinHitPixel(this.ray.intersectObjects(this.parts.filter(part => part.visible),false)[0]);
  }
  start(event) {
    if (!this.pixels || this.gesture || ![0,2].includes(event.button)) return;
    event.preventDefault();
    const tool = event.button === 2 ? 'rotate' : this.tool;
    if (tool === 'bucket') {
      const hit = this.pick(event);
      if (hit && fillSkinFace(this.pixels,hit,Number.parseInt(this.colorField.value.slice(1),16))) this.queueDraw(true);
      return;
    }
    this.gesture = { id:event.pointerId, tool, x:event.clientX, y:event.clientY, last:null };
    this.canvas.setPointerCapture(event.pointerId);
    if (tool !== 'rotate') this.stroke(event);
  }
  move(event) {
    const drag = this.gesture;
    if (!drag || drag.id !== event.pointerId) return;
    if (drag.tool === 'rotate') {
      this.yaw += (event.clientX-drag.x)*.012;
      this.pitch = THREE.MathUtils.clamp(this.pitch+(event.clientY-drag.y)*.012,-1.56,1.56);
      drag.x = event.clientX;
      drag.y = event.clientY;
      this.queueDraw();
    } else {
      const samples = event.getCoalescedEvents?.();
      for (const sample of samples?.length ? samples : [event]) this.stroke(sample);
    }
  }
  stroke(event) {
    const drag = this.gesture, to = this.pick(event);
    const paint = drag.tool === 'eraser' ? this.original : Number.parseInt(this.colorField.value.slice(1),16);
    if (to && paintSkinStroke(this.pixels,drag.last,to,paint)) this.queueDraw(true);
    drag.last = to;
  }
  end(id) {
    if (!this.gesture || this.gesture.id !== id) return;
    this.gesture = null;
    if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
  }
}
