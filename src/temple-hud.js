import { templeHint } from './temple-progression.js';
export class TempleHUD {
  constructor(document) {
    this.root=document.createElement('aside');this.root.className='temple-hud';
    this.root.innerHTML='<div class="temple-boss" hidden><strong></strong><meter min="0" max="1"></meter><span></span></div><p class="temple-hint"></p>';
    document.body.append(this.root);
    this.boss=this.root.querySelector('.temple-boss');this.name=this.boss.querySelector('strong');
    this.health=this.boss.querySelector('meter');this.attack=this.boss.querySelector('span');this.hint=this.root.querySelector('p');
    this.root.hidden=true;
  }
  update(world,player,visible) {
    this.root.hidden=!visible||!world?.temples;if(this.root.hidden)return;
    this.root.classList.toggle('third-temple',world.temples.dimension==='third-temple');
    this.hint.textContent=templeHint(world,player);
    const mob=world.mobs.entities.find(m=>m.definition.boss&&m.alive&&Math.hypot(m.x-player.x,m.z-player.z)<30&&Math.abs(m.y-player.y)<12);
    this.boss.hidden=!mob;
    if(mob) {
      this.name.textContent=mob.definition.name;this.health.value=mob.health/mob.definition.health;
      this.health.setAttribute('aria-label',`${mob.definition.name}: ${Math.ceil(mob.health)} health`);
      this.attack.textContent=mob.bossState?.phase==='windup'?(mob.bossState.kind==='cross'?'ORACLE CROSS · Leave the marked lanes':mob.bossState.kind==='wave'?'SHOCKWAVE · Jump clear':'JUDGMENT · Leave the marked circle')
        :mob.bossState?.phase==='recover'?'RECOVERING · Strike now':'Approach the sanctuary';
    }
  }
}
