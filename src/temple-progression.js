import { STORAGE, OFFHAND } from './inventory.js';
import { templeSites, buildSanctuary, buildThirdTemple } from './temple-structures.js';
import { THIRD_ARRIVAL, THIRD_TEMPLE } from './temple-content.js';

const slots=[...STORAGE,OFFHAND];
const slotOf=(inventory,id)=>slots.find(i=>inventory.slots[i]?.id===id);
const has=(inventory,id)=>slotOf(inventory,id)!==undefined;
const pointEqual=(a,b)=>a&&b&&a.x===b.x&&a.y===b.y&&a.z===b.z;
const near=(a,b)=>a&&b&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=7;
const reply=(controller,text)=>{controller.world.onTempleMessage?.(controller,text);return true;};
function award(controller,id,message) {
  const inv=controller.inventory;
  if(has(inv,id))return reply(controller,'You already carry this relic.');
  if(!inv.capacity(id))return reply(controller,'Make room in your inventory, then return to the altar.');
  inv.insert(id,1);return reply(controller,message);
}
export function installTemples(world) {
  if(world.temples)return world.temples;
  const sites=templeSites(world);
  const state={version:1,dimension:'overworld',sites,altars:{},bosses:{},defeated:{verity:false,terry:false},restored:false,opened:false,worlds:{},returns:{}};
  world.temples=state;
  state.altars.jenny=buildSanctuary(world,sites.jenny);
  state.altars.ruin=buildSanctuary(world,sites.ruin,{radius:3,height:3,ruin:true});
  state.altars.verity=buildSanctuary(world,sites.verity,{radius:11,height:8});
  world.batchEdits(()=>{
    const a=state.altars.verity;
    for(const dx of [-2,2])for(let dy=0;dy<5;dy++)world.setBlock(a.x+dx,a.y+dy,a.z,'gold.block');
    for(let dx=-2;dx<=2;dx++)world.setBlock(a.x+dx,a.y+5,a.z,'gold.block');
  });
  const jenny=world.mobs.spawn('jenny',{...sites.jenny,x:sites.jenny.x+2.5,z:sites.jenny.z+.5},{force:true});
  state.jenny=jenny.id;
  // Sanctuary Jenny stays beside her altar; summoned companions are unaffected.
  const verity=world.mobs.spawn('verity.boss',{...sites.verity,x:sites.verity.x+.5,z:sites.verity.z+.5},{force:true});
  state.bosses.verity=verity.id;
  return state;
}

export function talkTemple(controller,mob) {
  const world=controller.world,state=world.temples;
  if(world.networkReplica||!state||state.dimension!=='overworld'||mob.id!==state.jenny||!mob.alive||!near(controller.player,mob))return false;
  const inv=controller.inventory;
  if(!state.restored) {
    const offering=slotOf(inv,'temple.offering');
    if(offering===undefined)return reply(controller,`Jenny: Restore our sanctuary. Recover the Votive Offering from the ruined shrine at ${state.sites.ruin.x}, ${state.sites.ruin.z}, then bring it to me.`);
    // Check capacity after the exchange without mutating the live inventory.
    const freed=inv.slots[offering].count===1&&offering!==OFFHAND;
    if(!freed&&!inv.capacity('temple.jenny.seal'))return reply(controller,'Jenny: Make room for the Seal of Restoration first.');
    inv.consumeSlot(offering);inv.insert('temple.jenny.seal',1);state.restored=true;
    return reply(controller,`Jenny: The sanctuary is restored. Take this seal to the altar of Judgment at ${state.sites.verity.x}, ${state.sites.verity.z}. Verity guards the other seal.`);
  }
  if(!state.opened)return award(controller,'temple.jenny.seal','Jenny: Carry the Seal of Restoration to Verity’s altar.');
  return reply(controller,'Jenny: The way to the Third Temple is open. You may return here whenever you need.');
}

export function useTemple(controller,block) {
  const world=controller.world,state=world.temples;
  if(world.networkReplica||!state||!block||block.id!=='temple.altar'||!near(controller.player,block))return false;
  const inv=controller.inventory;
  if(state.dimension===THIRD_TEMPLE) {
    if(pointEqual(block,state.third.return)) {world.templeTravel='overworld';return reply(controller,'Returning to the overworld. Hosted travelers return together.');}
    if(pointEqual(block,state.third.crown))return state.defeated.terry
      ?award(controller,'temple.crown','The Third Temple is at peace. Take its crown, and return through the outer court.')
      :reply(controller,'The inner sanctuary is guarded by Terry Davis.');
    return false;
  }
  if(pointEqual(block,state.altars.ruin))return award(controller,'temple.offering','Return this Votive Offering to Jenny’s sanctuary.');
  if(pointEqual(block,state.altars.jenny)) {
    // The altar remains usable if Jenny was killed, so the world cannot soft-lock.
    return talkTemple(controller,{...block,id:state.jenny,alive:true});
  }
  if(!pointEqual(block,state.altars.verity))return false;
  if(!state.defeated.verity)return reply(controller,'Verity guards the Seal of Judgment. Face him in the court.');
  if(!state.opened) {
    if(!has(inv,'temple.verity.seal'))return award(controller,'temple.verity.seal','Verity is defeated. Bring both seals to this altar to open the Third Temple.');
    if(!state.restored||!has(inv,'temple.jenny.seal'))return reply(controller,'The threshold requires the Seal of Restoration from Jenny and the Seal of Judgment.');
    inv.consumeSlot(slotOf(inv,'temple.jenny.seal'));
    inv.consumeSlot(slotOf(inv,'temple.verity.seal'));
    state.opened=true;
  }
  world.templeTravel=THIRD_TEMPLE;
  return reply(controller,'The Third Temple opens. Hosted travelers enter together.');
}

// Called between simulation ticks, never inside a block or mob iteration.
export function travelTemple(world,controllers,createWorld) {
  const target=world.templeTravel; let state=world.temples;
  world.templeTravel=null;
  if(!state||!['overworld',THIRD_TEMPLE].includes(target)||target===state.dimension||target===THIRD_TEMPLE&&!state.opened)return false;
  if(controllers.some(c=>c.vitals.dead)) {world.onTempleMessage?.(controllers[0],'Everyone must respawn before the party travels.');return false;}
  const current=state.dimension;
  const players=controllers.map((c,i)=>{
    c.pause();c.leaveBed();world.boats.dismount(c,{forced:true,move:false});c.inventory.close();
    const key=c.player.networkId??'local',data=c.savePlayer({includeDrops:false});
    state.returns[key]??={};state.returns[key][current]={x:data.x,y:data.y,z:data.z,bedSpawn:data.bedSpawn};
    return {c,key,data,i};
  });
  const {temples,player,...snapshot}=world.save();
  state.worlds[current]={world:snapshot,drops:controllers[0].drops.save()};
  let destination;
  if(!state.worlds[target]) {
    const third=createWorld({layers:[],baseY:0});
    third.doMobSpawning=false;third.doDaylightCycle=false;third.clock.dayTime=6000;
    third.difficulty=world.difficulty;
    state.third=buildThirdTemple(third);
    if(!state.defeated.terry) {
      const boss=third.mobs.spawn('terry.boss',{...state.third.terry,x:.5,z:-12.5},{force:true});
      state.bosses.terry=boss.id;
    }
    const {temples:_,player:ignored,...saved}=third.save();
    destination={world:saved,drops:{time:0,serial:0,piles:[]}};
  } else {
    destination=state.worlds[target];
  }
  state.dimension=target;
  // The same VoxelWorld object keeps existing subscriptions and controller wiring.
  world.load({...destination.world,temples:state});
  // Use the updated temples reference after load (world.load replaces the object).
  state = world.temples;
  // Spawn Terry fresh after load (MobSystem.load only restores companions).
  if(target===THIRD_TEMPLE && !state.defeated.terry && !world.mobs.entities.some(m=>m.definition.id==='terry.boss')) {
    const boss=world.mobs.spawn('terry.boss',{...state.third.terry,x:.5,z:-12.5},{force:true});
    state.bosses.terry=boss.id;
  }
  for(const {c,key,data,i} of players) {
    const arrival=state.returns[key][target]??(target===THIRD_TEMPLE?{...THIRD_ARRIVAL,x:THIRD_ARRIVAL.x+i*1.5,bedSpawn:null}:{...state.sites.verity,bedSpawn:null});
    c.loadPlayer({...data,...arrival,drops:destination.drops});
    if(key!=='local')c.player.networkId=key;
  }
  return true;
}

export function templeHint(world,player) {
  const s=world.temples;if(!s)return '';
  if(s.dimension===THIRD_TEMPLE)return s.defeated.terry?'THE THIRD TEMPLE · Claim the crown at the inner altar. Return through the outer court.':'THE THIRD TEMPLE · Enter the inner sanctuary. The outer-court altar returns you home.';
  for(const id of ['jenny','verity','ruin'])if(Math.hypot(player.x-s.sites[id].x,player.z-s.sites[id].z)<18)
    return id==='jenny'?'SANCTUARY OF RESTORATION · Speak to Jenny or use the lit altar.':id==='verity'?'SANCTUARY OF JUDGMENT · Defeat Verity, then use the lit altar.':'RUINED SHRINE · Use the lit altar to recover the offering.';
  return `Sanctuary of Restoration: ${s.sites.jenny.x}, ${s.sites.jenny.z} · Sanctuary of Judgment: ${s.sites.verity.x}, ${s.sites.verity.z}`;
}
