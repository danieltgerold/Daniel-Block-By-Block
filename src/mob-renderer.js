import { verityBossVisual, terryBossVisual } from './temple-visuals.js';
import { EntityVisibility } from './entity-visibility.js';
import { lerpAngle } from './player-animation.js';
import { shadeEntity } from './daylight-material.js';
import { cowVisual, sheepVisual, zombieVisual } from './animal-visuals.js';
import { EntityFlames } from './entity-flames.js';
import { showsFlames } from './living-effects.js';
import { jennyVisual } from './jenny-visuals.js';
import { verityVisual } from './verity-visuals.js';
import { skeletonVisual } from './skeleton-visuals.js';
import { pigVisual } from './pig-visuals.js';
import { boomerVisual } from './explosion-visuals.js';
import { chickenVisual, spiderVisual, endermanVisual } from './wildlands-mob-visuals.js';

const VISUALS = new Map([['pig', pigVisual], ['cow', cowVisual], ['sheep', sheepVisual], ['zombie', zombieVisual], ['jenny', jennyVisual], ['verity', verityVisual], ['skeleton', skeletonVisual], ['boomer', boomerVisual]]);
VISUALS.set('verity.boss',verityBossVisual).set('terry.boss',terryBossVisual);
VISUALS.set('chicken',chickenVisual).set('spider',spiderVisual).set('enderman',endermanVisual);
const LINEAR = ['headYaw', 'headPitch', 'phase', 'walkAmount', 'deathTicks', 'attackPose', 'fuse'];

const flameBounds = new WeakMap();
function mobFlameVisibility(visibility) {
  if (!flameBounds.has(visibility)) {
    const { radius, offset } = visibility.bounds;
    flameBounds.set(visibility,{bounds:{radius:radius+.45,offset},detail:visibility.detail??{distance:64,hysteresis:5}});
  }
  return flameBounds.get(visibility);
}

export class MobRenderer {
  constructor(scene) {
    this.scene = scene;
    this.visibility = new EntityVisibility();
    this.entries = new Map();
  }
  *hitboxEntries() {
    for (const [mob, entry] of this.entries) {
      if (mob.alive && entry.visible) yield { id: 'mob:' + mob.id, bounds: mob.boundsAt(entry.pose) };
    }
  }

  update(mobs, alpha, camera, animationStep = 4) {
    this.visibility.beginFrame(camera);
    const live = new Set();
    for (const mob of mobs.active) {
      const visual = VISUALS.get(mob.definition.id);
      if (!visual) continue;
      live.add(mob);
      let entry = this.entries.get(mob);
      if (!entry) { entry = {}; this.entries.set(mob, entry); }
      const pose=entry.pose??={};
      for (const axis of ['x','y','z']) pose[axis]=mob.previous[axis]+(mob[axis]-mob.previous[axis])*alpha;
      this.visibility.evaluate(pose,mobFlameVisibility(mob.definition.visibility),entry,mob.baby?.5:1);
      if (!entry.visible) {
        if (entry.rig) entry.rig.root.visible=false;
        if (entry.flames) entry.flames.root.visible=false;
        continue;
      }
      if (!entry.rig) {
        entry.rig=visual.create();
        this.scene.add(entry.rig.root);
      }
      const root=entry.rig.root;
      root.visible=true;
      root.position.set(pose.x,pose.y,pose.z);
      if (!this.visibility.updateCosmetics(entry,animationStep)) continue;
      pose.yaw=lerpAngle(mob.previous.yaw,mob.yaw,alpha);
      pose.tick=mobs.tickCount+alpha;
      for (const key of LINEAR) pose[key]=mob.previous[key]+(mob[key]-mob.previous[key])*alpha;
      const previousGraze=mob.previous.grazeTicks;
      pose.grazeTicks=mob.grazeTicks>previousGraze || mob.grazeTicks===0 && previousGraze>1
        ? mob.grazeTicks : previousGraze+(mob.grazeTicks-previousGraze)*alpha;
      pose.bowTicks=mob.bowTicks<0 ? -1 : Math.max(0,mob.previous.bowTicks)*(1-alpha)+mob.bowTicks*alpha;
      const flames=showsFlames(mobs.world,mob,mob.bounds);
      if (flames && !entry.flames) {
        entry.flames=new EntityFlames();
        this.scene.add(entry.flames.root);
      }
      if (entry.flames) {
        entry.flames.root.visible=flames;
        if (flames) entry.flames.update(pose,mob.width,mob.height,this.visibility.cameraPosition,pose.tick);
      }
      visual.pose(entry.rig,mob,pose);
      shadeEntity(root,mobs.world,{...pose,y:pose.y+mob.height*.6},mob.definition.id!=='pig' && mob.hurtTicks>0,entry.simplified);
    }
    for (const [mob, entry] of this.entries) {
      if (live.has(mob)) continue;
      if (entry.rig) VISUALS.get(mob.definition.id).dispose?.(entry.rig);
      entry.rig?.root.removeFromParent();
      entry.flames?.root.removeFromParent();
      this.entries.delete(mob);
    }
  }
}
