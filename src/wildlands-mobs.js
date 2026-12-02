import { clearShortcut, PIG, planPath, steerRoute, tickGroundMob } from './pig.js';
import { livingFluid, moveLivingMob } from './living-movement.js';
import { guardMobTravel, mobInHazard } from './mob-navigation.js';
import { angleDifference, SWING_TICKS } from './player-animation.js';
import { nightSkyLoss } from './world-light.js';
import { sunlightExposed } from './zombie.js';
import { sturdyFace } from './fire-system.js';
import { cactusSupported } from './wildlands-blocks.js';
import { regionalSpecial } from './difficulty.js';
import { BLOCK_TYPES } from './block-types.js';
import { groundPlantSupported } from './tree-growth.js';

const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const drop = (world,mob,id,count) => { if (count) world.emitDrop({id,count},{x:mob.x,y:mob.y+.2,z:mob.z}); };
export const CHICKEN = Object.freeze({
  ...PIG,id:'chicken',food:'wheat.seeds',foods:['wheat.seeds','pumpkin.seeds','melon.seeds'],width:.4,height:.7,health:4,fallDrag:.6,
  panicSpeed:2.75/20*1.4,visibility:{bounds:{radius:.85,offset:{y:.4}}},
  tickState(mob,system) {
    PIG.tickState(mob,system);
    if (mob.baby) return;
    const {world} = system, interval = () => 6000+Math.floor(world.random()*6000);
    mob.eggTimer ??= interval();
    if (--mob.eggTimer <= 0) {
      drop(world,mob,'egg',1);
      world.onSound?.('chicken.egg',mob);
      mob.eggTimer = interval();
    }
  },
  onDeath(mob,{world}) {
    if (mob.baby) return;
    drop(world,mob,'feather',Math.floor(world.random()*3));
    drop(world,mob,mob.burnTicks ? 'cooked.chicken' : 'raw.chicken',1);
  },
});
const eye = (at, height=at.definition?.eyeHeight ?? at.eyeOffset ?? 1.62) => ({x:at.x,y:at.y+height,z:at.z});
function clearSight(world,from,to) {
  const direction = {x:to.x-from.x,y:to.y-from.y,z:to.z-from.z}, length=Math.hypot(direction.x,direction.y,direction.z);
  return !length || !world.raycastRaw(from,direction,length,{solidOnly:true,collisionShapes:true});
}
function pursue(mob,target,system,speed,damage,{freeze=false,climb=false}={}) {
  const {world,tickCount:tick} = system;
  const dx=target.x-mob.x,dz=target.z-mob.z,length=Math.hypot(dx,dz), yaw=Math.atan2(-dx,-dz);
  mob.yaw+=angleDifference(mob.yaw,yaw)*.3;
  mob.headYaw=angleDifference(mob.yaw,yaw);
  mob.headPitch=Math.atan2(eye(target).y-eye(mob).y,length);
  const attack = !freeze && length < (mob.width+.6*(target.size??1))*.5+.65 && Math.abs(target.y-mob.y) < mob.height
    && clearSight(world,eye(mob),eye(target));
  if (attack && !mob.attackTicks) {
    mob.attackTicks = 20;
    const { swingTicks } = mob.definition;
    if (swingTicks) mob.previous.attackPose = mob.attackPose = swingTicks;
    if (mob.definition.id === 'spider') world.onSound?.('mob.attack',mob,'spider');
    world.hitPlayer?.(damage,'melee',mob,undefined,target);
  }
  if (!mob.launched && (mob.grounded || climb)) {
    if (!attack && !freeze && tick >= (mob.chaseAt??0) && system.requestPath()) {
      const ratio=Math.min(1,7/(length||1)), goal={x:mob.x+dx*ratio,y:target.y,z:mob.z+dz*ratio};
      mob.path=clearShortcut(world,mob,goal)?[goal]:planPath(mob,world,{score:at=>-distance(at,target)});
      mob.routeStart={x:mob.x,z:mob.z}; mob.lookAheadAt=tick; mob.chaseAt=tick+15+mob.id%7;
    }
    const next=attack||freeze?null:steerRoute(mob,world,tick) ?? (climb ? target : null);
    const vx=next?next.x-mob.x:0,vz=next?next.z-mob.z:0, rate=Math.min(.7,speed/(Math.hypot(vx,vz)||1));
    mob.vx+=(vx*rate-mob.vx)*.5; mob.vz+=(vz*rate-mob.vz)*.5;
  }
  guardMobTravel(world,mob,tick);
  const motion=moveLivingMob(world,mob,{stepHeight:.6});
  if (motion.blocked.x || motion.blocked.z) mob.chaseAt = Math.min(mob.chaseAt ?? tick+5,tick+5);
  if (climb && !mob.launched && (motion.blocked.x || motion.blocked.z) && !motion.blocked.y) {
    mob.climbing=true; mob.vy=.2;
  } else if (mob.climbing) { mob.climbing=false; mob.vy=Math.min(mob.vy,0); }
  if (mob.y < -64) { mob.health=0; mob.deathTicks=20; }
}
function brightness(world,mob) {
  const [sky,light]=world.light.levels(Math.floor(mob.x),Math.floor(mob.y),Math.floor(mob.z));
  return Math.max(sky-nightSkyLoss(world.clock.phase),light)/15;
}
export const SPIDER = Object.freeze({
  id:'spider',health:16,width:1.4,height:.9,eyeHeight:.65,poisonImmune:true,suffocates:true,
  visibility:{bounds:{radius:1.7,offset:{y:.55}}},wander:{speed:.165},
  onSpawn(mob,system,natural) {
    const {world}=system;
    if (natural && world.difficulty===3 && world.random()<.10*regionalSpecial(world,mob)) {
      mob.effect=['speed','speed','strength','regeneration','invisibility'][Math.floor(world.random()*5)];
    }
  },
  onHurt(mob,attacker,system) { if (attacker && (system?.world.getPlayerTargets?.()??[system?.world.getPlayerTarget?.(mob)]).includes(attacker)) mob.engaged=true; },
  tick(mob,system) {
    const {world,tickCount} = system, target=world.getPlayerTarget?.(mob);
    if (mob.attackTicks>0) mob.attackTicks--;
    if (mob.effect==='regeneration' && tickCount%50===0) mob.health=Math.min(16,mob.health+1);
    const range=target?distance(mob,target):Infinity, dark=brightness(world,mob)<.5;
    if (range>16 || !dark && mob.engaged && world.random()<.01) mob.engaged=false;
    else if (!mob.engaged && dark && range<=16 && clearSight(world,eye(mob),eye(target))) { mob.engaged=true; mob.chaseAt=0; mob.path.length=0; }
    if (!target || !mob.engaged || mobInHazard(world,mob)) {
      mob.climbing=false; tickGroundMob(mob,system); return;
    }
    if (mob.grounded && range>=2 && range<=4 && world.random()<.2) {
      const dx=target.x-mob.x,dz=target.z-mob.z, horizontal=Math.hypot(dx,dz)||1;
      mob.vx=mob.vx*.2+.4*dx/horizontal; mob.vz=mob.vz*.2+.4*dz/horizontal;
      mob.vy=.4; mob.launched=true;
    }
    pursue(mob,target,system,mob.effect==='speed'?.20:.165,mob.effect==='strength'?5:2,{climb:true});
  },
  onDeath(mob,{world,tickCount}) {
    drop(world,mob,'string',Math.floor(world.random()*3));
    if (tickCount-mob.lastPlayerHit<=100 && world.random()<1/3) drop(world,mob,'spider.eye',1);
  },
});

function placeTeleport(mob,world,sample) {
  const x=Math.floor(sample.x), z=Math.floor(sample.z), highest=Math.floor(sample.y);
  if (![x,z,highest].every(Number.isSafeInteger)) return false;
  for (let step=0;step<=64 && highest-step>world.baseY-1;step++) {
    const y=highest-step;
    if (!sturdyFace(world,x,y-1,z,0,1,0)) continue;
    const at={x:sample.x,y,z:sample.z};
    if (!world.mobs.canOccupy(at,mob.width,mob.height,mob)) return false;
    world.onMobEffect?.(mob,'portal');
    world.onSound?.('enderman.teleport',mob);
    Object.assign(mob,at,{vx:0,vy:0,vz:0,grounded:true,launched:false});
    mob.path.length=0; mob.chaseAt=0; mob.previous=mob.pose();
    world.onMobEffect?.(mob,'portal');
    world.onSound?.('enderman.teleport',mob);
    return true;
  }
  return false;
}
function teleportRandom(mob,world,attempts=1) {
  const r=world.random;
  for (let i=0;i<attempts;i++) if (placeTeleport(mob,world,{x:mob.x+(r()-.5)*64,y:mob.y+Math.floor(r()*64)-32,z:mob.z+(r()-.5)*64})) return true;
  return false;
}
function teleportToward(mob,world,target) {
  const dx=target.x-mob.x,dz=target.z-mob.z,length=Math.hypot(dx,dz)||1,r=world.random;
  return placeTeleport(mob,world,{x:mob.x+dx/length*16+(r()-.5)*8,y:target.y+Math.floor(r()*16)-8,z:mob.z+dz/length*16+(r()-.5)*8});
}
function staring(world,mob,player) {
  const from=eye(player), to=eye(mob), dx=to.x-from.x,dy=to.y-from.y,dz=to.z-from.z;
  const length=Math.hypot(dx,dy,dz), {yaw,pitch}=world.getPlayerAim?.(player) ?? {yaw:player.animation?.aimYaw??0,pitch:player.animation?.aimPitch??0};
  const dot=(-Math.sin(yaw)*Math.cos(pitch)*dx+Math.sin(pitch)*dy-Math.cos(yaw)*Math.cos(pitch)*dz)/length;
  return length>0 && dot>1-.025/length && clearSight(world,from,to);
}
const holdable = new Set(['dirt','grass.block','podzol','sand','gravel','cactus','pumpkin','carved.pumpkin','melon','tnt',
  'dandelion','poppy','brown.mushroom','red.mushroom','blue.orchid','allium','azure.bluet','oxeye.daisy','cornflower','lily.of.the.valley']);
function carryBlock(mob,world) {
  if (!world.mobGriefing) return;
  const r=world.random, carrying=mob.carried;
  if (r()>=(carrying ? .001 : .1)) return;
  const range=carrying?1:2, offset=() => Math.floor(r()*(2*range+1))-range;
  const x=Math.floor(mob.x)+offset(), y=Math.floor(mob.y)+Math.floor(r()*(carrying?3:4)), z=Math.floor(mob.z)+offset();
  if (!carrying) {
    const block=world.blockAt(x,y,z);
    if (!holdable.has(block?.id) && !block?.definition.tags.includes('small.flowers')) return;
    const from=eye(mob), aim={x:x+.5-from.x,y:y+.5-from.y,z:z+.5-from.z};
    const hit=world.raycastRaw(from,aim,Math.hypot(aim.x,aim.y,aim.z));
    if (hit?.x===x && hit.y===y && hit.z===z && world.setBlock(x,y,z,false)) mob.carried={id:block.id,state:block.state};
    return;
  }
  if (world.hasBlock(x,y,z) || world.blockIdAt(x,y-1,z)==='bedrock' || !sturdyFace(world,x,y-1,z,0,1,0)
    || carrying.id==='cactus' && !cactusSupported(world,{x,y,z})
    || BLOCK_TYPES.get(carrying.id)?.tags.includes('small.flowers') && !groundPlantSupported(world,{x,y,z})
    || !world.canPlaceBlock(x,y,z,world.getPlayers?.()??[],carrying.id,carrying.state)) return;
  if (world.setBlock(x,y,z,carrying.id,carrying.state)) mob.carried=null;
}
function anger(mob,system,staredAt = false) {
  if (!mob.angry) system.world.onSound?.(staredAt ? 'enderman.stare' : 'enderman.scream',mob);
  mob.angry=true;
  mob.angerUntil=system.tickCount+(20+Math.floor(system.world.random()*20))*20;
}
function exposedToRain(world, mob) {
  const { x, y, z, height } = mob;
  return world.raining && !world.hasSolidInBox({ x:x-.01, y:y+height, z:z-.01 },
    { x:x+.01, y:Number.MAX_SAFE_INTEGER, z:z+.01 });
}
export const ENDERMAN = Object.freeze({
  id:'enderman',health:40,width:.6,height:2.9,eyeHeight:2.55,suffocates:true,swingTicks:SWING_TICKS,
  visibility:{bounds:{radius:1.85,offset:{y:1.4}}},wander:{speed:.165},
  avoidProjectile(mob,world) { teleportRandom(mob,world,64); return true; },
  onHurt(mob,attacker,system) { if (attacker && (system?.world.getPlayerTargets?.()??[system?.world.getPlayerTarget?.(mob)]).includes(attacker)) anger(mob,system); },
  tickState(mob) {
    if (mob.attackTicks > 0) mob.attackTicks--;
    if (mob.attackPose > 0) mob.attackPose--;
  },
  tick(mob,system) {
    const {world,tickCount:tick}=system;
    const target=world.getPlayerTarget?.(mob), range=target?distance(mob,target):Infinity;
    const stares=range<=64 && !world.playerWearsPumpkin?.(target) && staring(world,mob,target);
    if (livingFluid(world,mob).inWater || exposedToRain(world,mob)) {
      system.takeDamage(mob,1,null,null,'water');
      if (mob.alive) teleportRandom(mob,world,8);
      if (!mob.alive) return;
    }
    if (mob.angry && tick%20===mob.id%20 && sunlightExposed(world,mob) && world.random()<.1) {
      mob.angry=false; mob.stareTicks=0; teleportRandom(mob,world,8);
    }
    if (range>64 && tick>=(mob.angerUntil??0)) mob.angry=false;
    if (!mob.angry) {
      mob.stareTicks=stares?(mob.stareTicks??0)+1:0;
      if (mob.stareTicks===5) {anger(mob,system,true);mob.chaseAt=0;mob.path.length=0;}
    }
    if ((tick+mob.id)%2===0) carryBlock(mob,world);
    if ((tick+mob.id)%10===0) world.onMobEffect?.(mob,'portal');
    if (!mob.angry || range>64 || mobInHazard(world,mob)) { tickGroundMob(mob,system); return; }
    if (stares && range<=4 && tick>=(mob.nextTeleport??0)) {
      mob.nextTeleport=tick+10;
      if (teleportRandom(mob,world,8)) return;
    }
    mob.farTicks=range>16&&!stares?(mob.farTicks??0)+1:0;
    if (mob.farTicks>=30) { mob.farTicks=0; if (teleportToward(mob,world,target)) return; }
    pursue(mob,target,system,.245,7,{freeze:stares&&range<=16});
  },
  onDeath(mob,{world}) {
    drop(world,mob,'ender.pearl',Math.floor(world.random()*2));
    if (mob.carried) { drop(world,mob,mob.carried.id,1); mob.carried=null; }
  },
});
