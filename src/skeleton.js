import { DRAW_TICKS } from './bow-use.js';
import { livingFluid, moveLivingMob } from './living-movement.js';
import { guardMobTravel, mobInHazard } from './mob-navigation.js';
import { angleDifference } from './player-animation.js';
import { clearShortcut, planPath, steerRoute, tickGroundMob } from './pig.js';
import { sunlightBurn, sunlightExposed } from './zombie.js';

const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const eye = (at,height) => ({ x:at.x,y:at.y+height,z:at.z });
const lowBody = target => (target.height ?? (target.crouching ? 1.5 : 1.8)*(target.size ?? 1))/3;
function aimAt(world, from, target) {
  const aim = { x:target.x-from.x,y:target.y+lowBody(target)-from.y,z:target.z-from.z };
  const reach = Math.hypot(aim.x,aim.y,aim.z);
  return world.raycastRaw(from,aim,reach,{solidOnly:true,collisionShapes:true}) ? null : aim;
}
function setRoute(mob,world,tick,goal,score) {
  mob.path = goal && clearShortcut(world,mob,goal) ? [goal] : planPath(mob,world,{score});
  mob.routeStart = {x:mob.x,z:mob.z};
  mob.lookAheadAt = tick;
}
function steer(mob, x, z, speed) {
  const length = Math.hypot(x,z), rate = length ? Math.min(.75,speed/length) : 0;
  mob.vx += (x*rate-mob.vx)*.45;
  mob.vz += (z*rate-mob.vz)*.45;
}
function seekShade(mob,system) {
  const {world,tickCount:tick} = system;
  if (!sunlightExposed(world,mob)) { mob.shading=false; return false; }
  if (!mob.shading && mob.grounded && tick >= (mob.nextShade ?? 0) && system.requestPath()) {
    const path = planPath(mob,world,{score:at=>sunlightExposed(world,at,mob.definition.eyeHeight)
      ? 0 : 12-distance(at,mob)});
    mob.nextShade=tick+60;
    if (path.length) {
      mob.shading=true; mob.path=path;
      mob.routeStart={x:mob.x,z:mob.z}; mob.lookAheadAt=tick;
    }
  }
  if (!mob.shading) return false;
  const to = steerRoute(mob,world,tick);
  if (!to) { mob.shading=false; return false; }
  if (!mob.launched && mob.grounded) steer(mob,to.x-mob.x,to.z-mob.z,.145);
  return true;
}

export const SKELETON = Object.freeze({
  id:'skeleton',width:.6,height:1.99,eyeHeight:1.74,health:20,suffocates:true,
  visibility:{bounds:{radius:1.65,offset:{y:.95}}},
  tickState(mob,{ world }) {
    sunlightBurn(world,mob);
    mob.recovery = Math.max(0,(mob.recovery ?? 0)-1);
  },
  tick(mob,system) {
    const {world,tickCount:tick} = system;
    const target = mob.rangedAttacker?.alive && distance(mob,mob.rangedAttacker)<=16
      ? mob.rangedAttacker : world.getPlayerTarget?.(mob);
    const medium = livingFluid(world,mob);
    if (mobInHazard(world,mob) || medium.inWater) {
      mob.bowTicks=-1;
      mob.rangedTarget=null;
      tickGroundMob(mob,system);
      return;
    }
    const eligible = target && distance(mob,target)<=16;
    const from = eye(mob,mob.definition.eyeHeight-.1);
    const aim = eligible ? aimAt(world,from,target) : null;
    if (mob.rangedTarget !== target) {
      mob.bowTicks=-1;
      mob.sightTicks=0;
      mob.lastSight=-Infinity;
      mob.chaseAt=0;
      mob.rangedTarget=aim ? target : null;
    }
    if (aim) {
      mob.lastSight=tick;
      mob.sightTicks=(mob.sightTicks ?? 0)+1;
    } else mob.sightTicks=0;
    if (!eligible || tick-(mob.lastSight ?? -Infinity)>=60) mob.bowTicks=-1;

    if (seekShade(mob,system)) {
      mob.bowTicks=-1;
      guardMobTravel(world,mob,tick);
      moveLivingMob(world,mob,{medium,stepHeight:.6});
      return;
    }
    if (!eligible || tick-(mob.lastSight ?? -Infinity)>100) {
      tickGroundMob(mob,system);
      return;
    }
    const dx=target.x-mob.x, dz=target.z-mob.z, length=Math.hypot(dx,dz);
    const yaw=Math.atan2(-dx,-dz);
    mob.yaw+=angleDifference(mob.yaw,yaw)*.28;
    mob.headYaw=angleDifference(mob.yaw,yaw);
    mob.headPitch=Math.atan2(target.y+lowBody(target)-from.y,length);
    const strafing = aim && length<=15 && mob.sightTicks>=20;
    if (mob.grounded && !mob.launched) {
      if (strafing) {
        mob.path.length=0;
        const side=(Math.floor((tick+mob.id*7)/24)%2===0?1:-1), back=length<7.5?-.8:0;
        steer(mob,side*dz+back*dx,-side*dx+back*dz,.10);
      } else {
        if (tick >= (mob.chaseAt ?? 0) && system.requestPath()) {
          const scale=Math.min(.8,6/(length||1)), to={x:mob.x+dx*scale,y:target.y,z:mob.z+dz*scale};
          setRoute(mob,world,tick,to,at=>-distance(at,target));
          mob.chaseAt=tick+14+mob.id%5;
        }
        const to=steerRoute(mob,world,tick);
        steer(mob,to?to.x-mob.x:0,to?to.z-mob.z:0,.15);
      }
    }
    if (mob.bowTicks >= 0) {
      mob.bowTicks=Math.min(DRAW_TICKS,mob.bowTicks+1);
      if (aim && length<=15 && mob.bowTicks===DRAW_TICKS) {
        if (world.arrows.spawn(from,{...aim,y:aim.y+.2*length},{shooter:mob,speed:1.6,spread:6})) world.onSound?.('bow.shoot',from);
        mob.bowTicks=-1;
        mob.recovery=40;
      }
    } else if (strafing && !mob.recovery) mob.bowTicks=0;

    guardMobTravel(world,mob,tick);
    const motion=moveLivingMob(world,mob,{medium,stepHeight:.6});
    if (motion.blocked.x || motion.blocked.z) mob.chaseAt=Math.min(mob.chaseAt ?? tick+4,tick+4);
    if (mob.y<-64) { mob.health=0; mob.deathTicks=20; }
  },
  onDeath(mob,{world,tickCount}) {
    const at={x:mob.x,y:mob.y+.25,z:mob.z};
    for (const id of ['bone','arrow']) {
      const count=Math.floor(world.random()*3);
      if (count) world.emitDrop({id,count},at);
    }
    if (!mob.gear && tickCount-mob.lastPlayerHit<=100 && world.random()<.085) {
      world.emitDrop({id:'bow',count:1,damage:1+Math.floor(world.random()*383)},at);
    }
  },
});
