import * as THREE from 'three';
import { blockBoxes, DIRECTIONS } from './block-shapes.js';

const checkedLines = value => value.split(/\r?\n/).slice(0,4).map(line=>[...line].slice(0,48).join(''));

export class SignEditor {
  constructor(document,chat) {
    this.chat=chat;
    this.root=document.getElementById('sign-editor');
    this.front=document.getElementById('sign-front'); this.back=document.getElementById('sign-back');
    this.root.querySelector('form').addEventListener('submit',event=>{event.preventDefault();this.close(true);});
    this.root.querySelector('#cancel-sign').addEventListener('click',()=>this.close(false));
    this.root.addEventListener('keydown',event=>{
      if (event.key==='Escape') {event.preventDefault();event.stopPropagation();this.close(false);}
    });
  }
  open(block) {
    this.block=block;
    this.front.value=(block.state.front??[]).join('\n'); this.back.value=(block.state.back??[]).join('\n');
    this.chat.setMode('sign'); this.chat.pointerLocked=false; this.chat.requestUnlock();
    this.root.hidden=false; this.front.focus();
  }
  close(save) {
    if (!this.block) return;
    const {x,y,z,id}=this.block, world=this.chat.controller.world;
    const current=world.blockAt(x,y,z);
    if(save&&current?.id===id) {
      const front=checkedLines(this.front.value),back=checkedLines(this.back.value);
      const network=this.chat.service.multiplayer;
      if(network)network.send({type:'sign',front,back});
      else world.setBlock(x,y,z,id,{...current.state,front,back});
    }
    this.hide(); this.chat.setMode('ready'); this.chat.resume();
  }
  hide() { this.root.hidden=true; this.block=null; }
}

const geometry=new THREE.PlaneGeometry(.86,.34);
export class SignTextRenderer {
  constructor(scene,document) { this.scene=scene; this.document=document; this.entries=new Map(); }
  remove(key) {
    const entry=this.entries.get(key);
    entry.mesh.removeFromParent(); entry.mesh.material.map.dispose(); entry.mesh.material.dispose(); this.entries.delete(key);
  }
  update(world,camera) {
    const visible=new Set();
    for (const [cell,block] of world.signs) {
      if ((block.x-camera.position.x)**2+(block.y-camera.position.y)**2+(block.z-camera.position.z)**2>48**2) continue;
      for (const [face,sign] of [['front',1],['back',-1]]) {
        const lines=block.state[face];
        if (!lines?.some(Boolean)) continue;
        const id=cell+':'+face; visible.add(id);
        const signature=JSON.stringify(lines), old=this.entries.get(id);
        if (old?.block===block && old.signature===signature) continue;
        if (old) this.remove(id);
        const canvas=this.document.createElement('canvas');canvas.width=256;canvas.height=96;
        const context=canvas.getContext('2d');
        context.fillStyle='#30241a';context.font='bold 18px sans-serif';context.textAlign='center';context.textBaseline='middle';
        lines.forEach((line,index)=>context.fillText(line,128,15+index*22,250));
        const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.magFilter=THREE.NearestFilter;
        const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({map:texture,alphaTest:.5,polygonOffset:true,polygonOffsetFactor:-1}));
        const [x0,y0,z0,x1,y1,z1]=blockBoxes(block,'selection')[0], [dx,,dz]=DIRECTIONS[block.state.facing];
        mesh.position.set(block.x+(x0+x1)/2+sign*dx*.061,block.y+(y0+y1)/2,block.z+(z0+z1)/2+sign*dz*.061);
        mesh.rotation.y=Math.atan2(sign*dx,sign*dz);this.scene.add(mesh);this.entries.set(id,{mesh,block,signature});
      }
    }
    for (const key of this.entries.keys()) if (!visible.has(key)) this.remove(key);
  }
}
