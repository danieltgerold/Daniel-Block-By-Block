import { moveLivingMob } from './living-movement.js';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function visible(world,mob,player) {
  const origin={x:mob.x,y:mob.y+mob.height*.7,z:mob.z};
  const delta={x:player.x-origin.x,y:player.y+.8-origin.y,z:player.z-origin.z};
  const length=Math.hypot(delta.x,delta.y,delta.z);
  if(!length)return true;
  return !world.raycastRaw(origin,{x:delta.x/length,y:delta.y/length,z:delta.z/length},length,{solidOnly:true});
}
function tickBoss(mob,system) {
  const {world}=system,home=mob.bossHome??={x:mob.x,y:mob.y,z:mob.z};
  const player=world.getPlayerTarget?.(mob);
  const eligible=player&&distance(player,home)<(mob.definition.arenaRadius??11)&&Math.abs(player.y-home.y)<7;
  const state=mob.bossState??={phase:'idle',ticks:20,attack:0};
  mob.vx*=.5;mob.vz*=.5;
  if(!eligible) {
    state.phase='idle';state.ticks=20;
    if(distance(mob,home)>1) {mob.vx=(home.x-mob.x)*.05;mob.vz=(home.z-mob.z)*.05;}
    moveLivingMob(world,mob,{stepHeight:.6});return;
  }
  const enraged=mob.health<=mob.definition.health/2;
  mob.yaw=Math.atan2(mob.x-player.x,mob.z-player.z);
  if(--state.ticks<=0) {
    if(state.phase==='windup') {
      state.phase='recover';state.ticks=enraged?18:28;
      const kind=state.kind??(state.attack%2===0?'wave':'strike');
      const radius=mob.definition.id==='terry.boss'?5:3.5;
      // Shockwave can be jumped; the aimed strike can be sidestepped.
      for(const target of world.getPlayerTargets?.()??[player]) {
        const hit=kind==='wave' ? distance(mob,target)<radius&&target.y<mob.y+.7
          : kind==='cross' ? distance({x:state.x,z:state.z},target)<10&&(Math.abs(target.x-state.x)<1||Math.abs(target.z-state.z)<1)
          : Math.hypot(target.x-state.x,target.z-state.z)<1.5;
        if(hit&&Math.abs(target.y-mob.y)<3&&visible(world,mob,target))world.hitPlayer?.(mob.definition.damage+(enraged?1:0),'melee',mob,undefined,target);
      }
      world.onSound?.('melee.hit',mob,'weapon');
      state.attack++;
    } else {
      state.phase='windup';state.ticks=enraged?20:32;
      state.kind=mob.definition.id==='terry.boss'?['cross','strike','wave'][state.attack%3]:['wave','strike'][state.attack%2];
      state.x=state.kind==='cross'?mob.x:player.x;state.z=state.kind==='cross'?mob.z:player.z;
      world.onSound?.('boomer.prime',mob);
    }
  }
  if(state.phase==='recover'&&distance(mob,player)>2) {
    const length=distance(mob,player),speed=enraged?.13:.09;
    mob.vx=(player.x-mob.x)/length*speed;mob.vz=(player.z-mob.z)/length*speed;
  }
  // Stay in the authored arena even when knocked back.
  if(distance(mob,home)>mob.definition.arenaRadius) {mob.vx=(home.x-mob.x)*.1;mob.vz=(home.z-mob.z)*.1;}
  moveLivingMob(world,mob,{stepHeight:.6});
}
function boss(id,name,health,width,height,damage,arenaRadius) {
  return Object.freeze({id,name,boss:true,passive:true,health,width,height,damage,arenaRadius,
    knockbackResistance:.8,suffocates:false,
    onSpawn(mob) {mob.bossHome={x:mob.x,y:mob.y,z:mob.z};},
    visibility:{bounds:{radius:3,offset:{y:height/2}}},tick:tickBoss,
    onDeath(mob,{world}) {
      const state=world.temples;
      const key=id==='verity.boss'?'verity':'terry';
      if(state?.bosses[key]===mob.id)state.defeated[key]=true;
    },
  });
}
// Passive here excludes natural hostile spawning/despawning and Peaceful removal.
// Damage still follows the world's survival target selection and difficulty rules.
export const VERITY_BOSS=boss('verity.boss','Verity — Keeper of the Threshold',100,2,2,4,11);
export const TERRY_BOSS=boss('terry.boss','Terry Davis — The Third Temple',160,.9,2.7,6,20);
