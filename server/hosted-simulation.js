import { installTemples, travelTemple } from '../src/temple-progression.js';
import { VoxelWorld } from '../src/voxel-world.js';
import { BlockBreaking } from '../src/block-breaking.js';
import { BlockPlacement } from '../src/block-placement.js';
import { takePlayerHit } from '../src/armor-combat.js';
import { CreativeInventory } from '../src/creative-inventory.js';
import { trySleep } from '../src/bed.js';
import { MovementController } from '../src/movement.js';
import { assignedPlayerName, executeMultiplayerCommand, isOperator, PLAYER_LIMIT } from '../src/multiplayer-commands.js';
import { captureWorld, restoreWorld } from '../src/world-save.js';
import { TIME_PRESETS, WORLD_RULE_DEFAULTS, validRandomTickSpeed } from '../src/world-clock.js';
import { ITEMS } from '../src/inventory.js';
import { SMELTING } from '../src/smelting.js';
import { applyMovement, movementState, neutralCommand, validatedMovement } from '../src/multiplayer-movement.js';
import { chunkKey, CHUNK_SIZE } from '../src/voxel-world.js';


const modes = new Set(['ready','playing','menu','chat','inventory','death','sleeping','sign','companion','background']);
const chunkAt = value => Math.floor(value/CHUNK_SIZE);
const cellChunk = at => chunkKey(chunkAt(at.x),chunkAt(at.z));
const editData = ({x,y,z,id,state}) => {
  if(id==='water'||id==='lava')return [x,y,z,Number(id==='lava'),(state.level??0)+8*Number(state.falling)];
  return [x,y,z,id,Object.keys(state).length?state:undefined];
};
const INPUT_LIMIT=8;
const AREA_RADIUS=9;
const IN_FLIGHT_TICKS=16;
export class SessionTermination extends Error {
  constructor(code,message) {super(message);this.code=code;}
}
const slot = value=>Number.isInteger(value)&&value>=0&&value<=53;
const text = (value,max)=>typeof value==='string'&&value.length<=max;
const position = ({x,y,z})=>({x,y,z});
const nearby = (a,b,radius=192)=>Math.hypot(a.x-b.x,a.z-b.z)<=radius && Math.abs(a.y-b.y)<=128;
const playerState = controller => controller.savePlayer({includeDrops:false});
function visibleEquipment(inventory) {
  const slots=Array(41).fill(null);
  slots[inventory.selected]=inventory.mainHand;
  for(let index=36;index<=40;index++) slots[index]=inventory.slots[index];
  return slots;
}
function playerPose(member) {
  const {player:p,vitals}=member.controller;
  const {x,y,z,size,crouching,eyeOffset,animation,riding}=p;
  return {id:member.id,x,y,z,size,crouching,eyeOffset,animation,seated:Boolean(riding),dead:vitals.dead};
}

function mobPose(mob) {
  const {id,baby,sheared,woolColor,burnTicks,hurtTicks,health,gear,swelling,carried,effect,bodyPitch}=mob;
  return {id,type:mob.definition.id,bossState:mob.bossState,bossHome:mob.bossHome,baby,sheared,woolColor,burnTicks,hurtTicks,health,gear,swelling,carried,effect,bodyPitch,...mob.pose()};
}

function dropPose(pile) {
  return {id:pile.id,item:pile.item,x:pile.x,y:pile.y,z:pile.z,born:pile.born,phase:pile.phase,count:String(pile.count),stackData:pile.stackData};
}
export class HostedSimulation {
  constructor(state) {
    this.state=state;
    const restored=restoreWorld(state.snapshot);
    this.world=restored.world; this.drops=restored.controller.drops;
    installTemples(this.world);
    this.world.onlineSimulation=true;
    this.world.onTempleMessage=(controller,message)=>{const member=[...this.members.values()].find(m=>m.controller===controller);if(member)this.reply(member,message);};
    this.tickId=state.tick??0;
    this.epochPrefix=crypto.randomUUID().slice(0,8);this.motionSerial=0;
    this.members=new Map();
    this.edits=new Map();
    this.events=[];
    this.add(state.owner,state.ownerName,restored.controller);
    this.owner=this.members.get(state.owner);
    this.owner.aim={...restored.view};
    this.world.getPlayers=()=>this.present().map(member=>member.controller.player);
    this.world.getMobSpawningPlayers=()=>this.present().map(member=>member.controller.player);
    this.world.getMobEncounterPlayers=()=>this.present().filter(m=>!m.controller.vitals.dead).map(m=>m.controller.player);
    this.world.getLivingPlayers=()=>this.present().filter(m=>!m.controller.vitals.dead).map(m=>m.controller.player);
    this.world.getPlayerTargets=()=>this.present().filter(m=>m.controller.gameMode==='survival'&&!m.controller.vitals.dead&&!m.controller.sleeping).map(m=>m.controller.player);
    this.world.getPlayerTarget=at=>this.closest(this.world.getPlayerTargets(),at);
    this.world.getLivingPlayer=()=>this.actor?.controller.player ?? this.world.getLivingPlayers()[0];
    this.world.hitPlayer=(damage,source,attacker,direction,body)=> {
      const c=body ? this.present().find(m=>m.controller.player===body)?.controller
        : this.actor?.controller ?? this.present().find(m=>m.controller.player===this.world.getPlayerTarget(attacker))?.controller;
      return c ? takePlayerHit(c,damage,source,attacker,direction) : 0;
    };
    this.world.getGameMode=body=>(body ? this.present().find(m=>m.controller.player===body) : this.actor)?.controller.gameMode ?? 'survival';
    this.world.playerWearsPumpkin=body=>(this.present().find(m=>m.controller.player===body)??this.owner).controller.inventory.slots[36]?.id==='carved.pumpkin';
    this.world.getPlayerAim=body=>(this.present().find(m=>m.controller.player===body)??this.owner).aim;
    this.world.hasHeldFood=id=>this.present().some(m=>[m.controller.inventory.mainHand,m.controller.inventory.offhand].some(s=>s?.id===id));
    this.world.teleportFromPearl=(owner,point,direction)=>this.present()
      .find(m=>m.controller.player===owner || m.id===owner?.networkId)?.controller.landPearl(owner,point,direction);
    this.world.pickupArrow=body=> {
      const c=this.present().find(m=>m.controller.player===body)?.controller;
      return Boolean(c?.inventory.capacity('arrow') && c.inventory.insert('arrow',1)===0n);
    };
    this.world.subscribe(edit=>{
      const {x,y,z,id,state}=edit;
      this.edits.set([x,y,z].join(','),{x,y,z,id,state});
    });
    this.world.onSound=(sound,at,detail)=>{
      if(this.events.length<128) this.events.push({sound,at:at&&position(at),detail});
    };
  }

  closest(players,at) {
    if(!at) return players[0];
    let best, distance=Infinity;
    for(const player of players) {
      const d=(at.x-player.x)**2+(at.y-player.y)**2+(at.z-player.z)**2;
      if(d<distance) {best=player;distance=d;}
    }
    return best;
  }
  present() { return this.players.filter(m=>!m.waitingToEnter); }
  get players() { return [...this.members.values()].filter(m=>m.online); }
  get bans() { return Object.entries(this.state.bans).map(([id,name])=>({id,name})); }
  add(id,base,existing) {
    const known=this.state.profiles[id];
    const name = known && (known.key===this.state.key || known.base===base)
      ? known.name : assignedPlayerName(base,Object.entries(this.state.profiles).filter(([other])=>other!==id).map(([,p])=>p.name));
    const role=id===this.state.owner ? 'owner' : known?.role ?? 'guest';
    const controller=existing??new MovementController(this.world,{shared:true});
    controller.sharedSimulation=true;
    controller.drops=this.drops;
    if(!existing && known?.player) controller.loadPlayer(known.player);
    controller.player.networkId=id;
    const member={ id,name,role,controller,aim:known?.aim??{yaw:0,pitch:-.12},mode:'ready',online:false,ack:0,received:0,queue:[],pressAims:[] };
    controller.getAim=()=>({yaw:controller.limitBoatAim(member.aim.yaw),pitch:member.aim.pitch});
    controller.inventory.subscribe(()=>{ member.inventoryDirty=true; member.equipmentDirty=true; });
    const canInteract=()=>member.online && member.mode==='playing' && !controller.vitals.dead && !controller.sleeping;
    member.breaking=new BlockBreaking({controller,world:this.world,getAim:controller.getAim,canInteract});
    member.placement=new BlockPlacement({controller,world:this.world,getAim:controller.getAim,canInteract,onUse:block=>{
      if(block.definition.interaction==='bed') { trySleep(controller,block,message=>this.reply(member,message)); return true; }
      if(block.definition.interaction==='chest') { this.openChest(member,block); return true; }
      if(block.definition.interaction==='crafting.table'||block.definition.interaction==='furnace') {
        this.mode(member,'inventory');
        if(block.definition.interaction==='furnace') {
          member.furnaceAt=position(block);
          controller.inventory.openFurnace(this.world.furnaceAt(block.x,block.y,block.z));
        } else controller.inventory.crafting.begin(3);
        member.send?.({type:'openInventory',size:3,furnace:member.furnaceAt});
        return true;
      }
      if(block.definition.interaction==='sign'){
        this.mode(member,'sign');member.signAt=position(block);
        member.send?.({type:'openSign',at:member.signAt});return true;
      }
      return false;
    }});
    controller.onTick=()=>{
      member.breaking.tick();
      member.placement.tick(member.pressAims);
      if(!controller.placementPresses)member.pressAims.length=0;
    };
    controller.onDeath=()=>{this.mode(member,'death');this.resetMotion(member);};
    controller.onTeleport=()=>this.resetMotion(member);
    controller.onRespawn=()=>this.resetMotion(member);
    const onDamage=controller.vitals.onDamage;
    controller.vitals.onDamage=event=>{onDamage?.(event);member.damage=event;};
    controller.onSleepChange=sleeping=>this.mode(member,sleeping?'sleeping':'ready');
    this.members.set(id,member);
    this.state.profiles[id]={...known,name,role,base,key:this.state.key};
    return member;
  }
  connect(id,base,send,close,{rename=false,waitingToEnter=false}={}) {
    if(Object.hasOwn(this.state.bans,id)) throw new SessionTermination('banned','You are banned from this world.');
    if(id!==this.state.owner && this.players.filter(p=>p.role!=='owner'&&p.id!==id).length>=PLAYER_LIMIT-1) throw new SessionTermination('full','This world is full.');
    if(!this.state.profiles[id] && Object.keys(this.state.profiles).length>=256) throw new Error('This world has reached its profile limit.');
    const oldBase=this.state.profiles[id]?.base;
    const member=this.members.get(id)??this.add(id,base);
    const known=this.state.profiles[id];
    if(rename && oldBase!==base) {
      member.name=assignedPlayerName(base,Object.entries(this.state.profiles).filter(([other])=>other!==id).map(([,p])=>p.name));
      Object.assign(known,{name:member.name,base});
    }
    if(member.online) {
      const previous=member.close;
      this.mode(member,'ready');
      previous?.('replaced','This profile connected from another tab.');
    }
    member.online=true; member.waitingToEnter=waitingToEnter; member.send=send; member.close=close;
    member.ack=member.received=0;
    member.reportedTick=this.tickId;
    this.baseline(member);
    if(id!==this.state.owner) this.system(member.name+' joined the world.');
    this.roster();
    return member;
  }
  disconnect(member,announce=true) {
    if(!member.online) return;
    member.online=false;
    this.mode(member,'ready');
    this.remember(member);
    if(member!==this.owner) {
      this.world.boats.dismount(member.controller,{forced:true,move:false});
      member.breaking.dispose();this.members.delete(member.id);
    }
    if(announce) { this.system(member.name+' left the world.'); this.roster(); }
  }
  remember(m) {
    const profile={...this.state.profiles[m.id],name:m.name,role:m.role,aim:m.aim};
    if(m===this.owner)delete profile.player; // The owner already has a world-level player snapshot.
    else profile.player=playerState(m.controller);
    this.state.profiles[m.id]=profile;
  }
  send(packet) { for(const m of this.players) m.send(packet); }
  roster() {
    const players=this.players.map(({id,name,role})=>({id,name,role}));
    for(const m of this.players) m.send({type:'roster',players,role:m.role,bans:m.role==='owner'?this.bans:[]});
  }
  reply(member,text) { member.send?.({type:'chat',senderId:'server',senderName:'server',kind:'system',text}); }
  system(text) { this.send({type:'chat',senderId:'server',senderName:'server',kind:'system',text}); }
  moderate(action,target,reason,reply) {
    if(action==='op'||action==='deop') {
      target.role=action==='op'?'operator':'guest';
      this.remember(target);this.roster();reply(target.name+(action==='op'?' is now an operator.':' is now a guest.'));
    } else if(action==='unban') {
      delete this.state.bans[target.id];this.roster();reply('Unbanned '+target.name+'.');
    } else {
      if(action==='ban') this.state.bans[target.id]=target.name;
      const kick=target.close;
      this.disconnect(target);
      kick?.(action==='ban'?'banned':'kicked',(action==='ban'?'You were banned from this world.':'You were kicked from this world.')+(reason?' '+reason.slice(0,150):''));
      reply((action==='ban'?'Banned ':'Kicked ')+target.name+'.');
    }
    this.onModeration?.();
  }
  mode(m,next) {
    if(!modes.has(next) || m.mode===next) return;
    if(m.mode==='inventory'){
      m.chestSession?.unsubscribe(); m.chestSession=null;
      m.controller.inventory.close();m.furnaceAt=null;m.inventoryDirty=true;
    }
    if(m.mode==='playing'&&next!=='playing')this.resetMotion(m);
    m.mode=next;
    if(next!=='playing') {m.attackHeld=m.useHeld=false;m.placement.release(true);m.pressAims.length=0;m.controller.pause({preserveMomentum:true});m.queue.length=0;m.lastCommand=null;}
  }
  openChest(member, at) {
    const chest = this.world.chests.open(at), controller = member.controller;
    if (!chest || !this.world.chests.canUse(chest,controller.eyePosition(),controller.effective.reach)) return;
    this.mode(member,'inventory');
    const token = (member.chestSerial ?? 0) + 1;
    member.chestSerial = token;
    const unsubscribe = chest.subscribe(() => { if (chest.removed) this.closeChest(member); });
    member.chestSession = {chest,token,unsubscribe};
    controller.inventory.openChest(chest);
    member.send?.({type:'openInventory',chest:{token,slots:chest.snapshot()}});
  }
  closeChest(member) {
    const opened = member.chestSession;
    if (!opened) return;
    this.mode(member,'ready');
    member.send?.({type:'closeChest',token:opened.token});
  }
  chestInReach(member) {
    const {controller,chestSession} = member;
    return this.world.chests.canUse(chestSession.chest,controller.eyePosition(),controller.effective.reach);
  }
  resetMotion(member) {
    member.epoch=this.epochPrefix+'-'+(++this.motionSerial);
    member.received=member.ack;
    member.queue.length=0;member.lastCommand=null;member.pressAims.length=0;
    member.controller.clearHeldInputs();
  }

  worldRules() {
    const {worlds,returns,...temples}=this.world.temples??{};
    return {temples,difficulty:this.world.difficulty,raining:this.world.raining,
      ...Object.fromEntries(Object.keys(WORLD_RULE_DEFAULTS).map(key=>[key,this.world[key]]))};
  }

  area(member,radius,limit=Infinity) {
    const {x,z}=member.controller.player,cx=chunkAt(x),cz=chunkAt(z);
    const center=chunkKey(cx,cz);
    if(member.center!==center){
      member.center=center;
      for(const key of member.covered) {
        const [xx,zz]=key.split(',').map(Number);
        if(Math.max(Math.abs(xx-cx),Math.abs(zz-cz))>AREA_RADIUS)member.covered.delete(key);
      }
      member.areaRing=0;
    }
    const regions=[];
    for(let ring=0;ring<=radius;ring++)for(let dz=-ring;dz<=ring;dz++)for(let dx=-ring;dx<=ring;dx++) {
      if(Math.max(Math.abs(dx),Math.abs(dz))!==ring)continue;
      const key=chunkKey(cx+dx,cz+dz);
      if(member.covered.has(key))continue;
      member.covered.add(key);
      // An empty region also tells the client to remove edits it cached on an earlier visit.
      if(this.world.chunkEdits.has(key)||member.sentRegions.has(key)){
        const edits=[...this.world.editsInChunk(cx+dx,cz+dz)].map(editData);
        regions.push([key,edits]);
        if(edits.length)member.sentRegions.add(key);else member.sentRegions.delete(key);
        if(regions.length>=limit)return regions;
      }
    }
    if(radius===AREA_RADIUS)member.areaRing=AREA_RADIUS;
    return regions;
  }

  baseline(member) {
    // Reset the stream without replacing the hosted world or its key.
    if(member.mode!=='sleeping'&&member.mode!=='death')this.mode(member,'ready');
    this.resetMotion(member);
    member.covered=new Set();member.sentRegions=new Set();member.center=null;member.areaRing=0;
    member.rev=member.reportedRev=0;member.reportedTick=this.tickId;
    member.lastSent=this.tickId;member.behind=false;
    member.lastRules=null;member.lastSettings=null;member.lastVitals=null;member.lastFurnace=null;
    member.lastBreaking=null;member.inventoryDirty=true;member.equipmentSeen=new Map();
    const {world,tickId:tick}=this;
    const header={version:this.state.snapshot.world.version,type:world.type,seed:world.seed,generatorVersion:world.generatorVersion,
      terrain:{baseY:world.baseY,layers:world.layers},dayTime:world.clock.dayTime,...this.worldRules()};
    const regions=this.area(member,2);
    member.send({type:'welcome',id:member.id,key:this.state.key,role:member.role,name:member.name,title:this.state.snapshot.name,
      tick,epoch:member.epoch,ack:member.ack,world:header,regions,player:playerState(member.controller),view:member.aim,
      state:movementState(member.controller),mode:member.mode,sleeping:member.controller.sleeping});
  }

  receive(m,packet) {
    this.actor=m;
    try { return this.handle(m,packet); } finally { this.actor=null; }
  }
  handle(m,packet) {
    if(!m.online || !packet || typeof packet!=='object') return;
    const c=m.controller;
    if(packet.type==='received'){
      if(Number.isSafeInteger(packet.tick)&&packet.tick>=m.reportedTick&&packet.tick<=m.lastSent
          &&Number.isSafeInteger(packet.rev)&&packet.rev>=m.reportedRev&&packet.rev<=m.rev){
        m.reportedTick=packet.tick;m.reportedRev=packet.rev;
        if(m.behind&&m.mode!=='background')this.baseline(m);
      }
      return;
    }
    if(packet.type==='sync'){if(m.mode!=='background')this.baseline(m);return;}
    if(packet.type==='chat' && text(packet.text,512)){
      const message=packet.text.trim();
      if(!message) return;
      if(message.startsWith('/')) return executeMultiplayerCommand(this,m,message,t=>this.reply(m,t));
      this.send({type:'chat',senderId:m.id,senderName:m.name,kind:'player',text:message});
      return;
    }
    if(packet.type==='mode'){
      if(['playing','ready','menu','chat','background'].includes(packet.mode)) this.mode(m,packet.mode);
      else if(packet.mode==='inventory' && ['ready','playing'].includes(m.mode) && !c.vitals.dead) {
        this.mode(m,'inventory'); if(c.gameMode!=='creative')c.inventory.crafting.begin(2);
      }
      return;
    }
    if(packet.type==='settings' && m.mode==='menu') return this.settings(m,packet);
    if(packet.type==='respawn' && c.vitals.dead){c.respawn();this.mode(m,'ready');return;}
    if(packet.type==='wake' && c.sleeping){c.leaveBed();return;}
    if(packet.type==='inventory') return this.inventoryAction(m,packet.method,packet.args,packet.chestToken);
    if(packet.type==='sign'&&m.mode==='sign'&&m.signAt){
      const at=m.signAt,block=this.world.blockAt(at.x,at.y,at.z);
      const validLines=lines=>Array.isArray(lines)&&lines.length<=4&&lines.every(line=>text(line,96));
      if(block?.definition.interaction==='sign' && nearby(c.player,block,c.effective.reach) && validLines(packet.front)&&validLines(packet.back))
        this.world.setBlock(at.x,at.y,at.z,block.id,{...block.state,front:packet.front,back:packet.back});
      m.signAt=null;this.mode(m,'ready');return;
    }
    if(m.mode!=='playing' || c.vitals.dead || c.sleeping) return;
    if(packet.type==='move' && packet.epoch===m.epoch) {
      const cmd=validatedMovement(packet.command);
      if(!cmd||cmd[0]<=m.received)return;
      m.received=cmd[0];
      if(m.queue.length>=INPUT_LIMIT)m.queue.shift();
      m.queue.push(cmd);
    }
    if(packet.type==='action' && typeof packet.down==='boolean'){
      const aim=validatedMovement([1,0,packet.yaw,packet.pitch,[]]);
      if(aim)m.aim={yaw:aim[2],pitch:aim[3]};
      m.lastAction=this.tickId;
      if(packet.action==='attack' && Boolean(m.attackHeld)!==packet.down) {m.attackHeld=packet.down;if(packet.down)m.breaking.press();else c.setMining(false);}
      if(packet.action==='use' && Boolean(m.useHeld)!==packet.down) {
        m.useHeld=packet.down;
        if(packet.down){
          if(m.pressAims.length<INPUT_LIMIT && m.placement.press())m.pressAims.push(c.getAim());
        } else {
          m.placement.release(packet.cancel===true);
          if(packet.cancel)m.pressAims.length=0;
        }
      }
      if(packet.action==='pick'&&packet.down)c.pickBlock(m.aim.yaw,m.aim.pitch);
    }
  }
  settings(m,{key,value}) {
    if(!isOperator(m.role)) return this.reply(m,'You do not have permission to change world settings.');
    if(key==='gameMode'&&['survival','creative'].includes(value)) return m.controller.setGameMode(value);
    if(key==='difficulty'&&Number.isInteger(value)&&value>=0&&value<=3)return this.world.setDifficulty(value);
    if(key==='time'&&(Object.hasOwn(TIME_PRESETS,value)||Number.isInteger(value))) return this.world.clock.set(String(value));
    if(key==='phase'&&Number.isInteger(value))return this.world.clock.setPhase(value);
    if(key==='randomTickSpeed'&&validRandomTickSpeed(value))this.world[key]=value;
    else if(Object.hasOwn(WORLD_RULE_DEFAULTS,key)&&typeof WORLD_RULE_DEFAULTS[key]==='boolean'&&typeof value==='boolean')this.world[key]=value;
  }
  inventoryAction(m,method,args,chestToken) {
    if(typeof method!=='string'||!Array.isArray(args)||args.length>5||m.controller.vitals.dead)return;
    const {inventory:inv,gameMode}=m.controller, [a,b,c]=args;
    if(method==='select'&&['playing','inventory'].includes(m.mode)&&Number.isInteger(a)&&a>=-1&&a<=9)return inv.select(a);
    if(m.mode==='playing'){
      if(method==='swap'&&a===inv.selected&&b===40)inv.swap(a,b);
      if(method==='drop'&&a===inv.selected&&typeof b==='boolean')inv.drop(a,b);
      return;
    }
    if(m.mode!=='inventory')return;
    if(m.furnaceAt&&!inv.furnace?.removed&& !nearby(m.controller.player,m.furnaceAt,12)){this.mode(m,'ready');return;}
    if (m.chestSession) {
      if (!this.chestInReach(m)) { this.closeChest(m); return; }
      if (chestToken!==m.chestSession.token || method.startsWith('craft.') || method.startsWith('creative.')) return;
    } else if (chestToken!==undefined) return;
    const valid=i=>inv.isSlot(i);
    if(method==='click'&&valid(a)&&(b===0||b===2))return inv.click(a,b);
    if(method==='drag'&&Array.isArray(a)&&a.length<=(inv.chest?41+inv.chest.size:53)&&a.every(valid)&&(b===0||b===2))return inv.drag(a,b);
    if(method==='shift'&&valid(a))return inv.shift(a);
    if(method==='shiftMatching'&&ITEMS.has(a)&&typeof b==='boolean'&&typeof c==='boolean')return inv.shiftMatching(a,b,c);
    if(method==='collect'&&ITEMS.has(a))return inv.collect(a);
    if(method==='swap'&&valid(a)&&valid(b))return inv.swap(a,b);
    if(method==='drop'&&valid(a)&&typeof b==='boolean')return inv.drop(a,b);
    if(method==='dropCursor'&&typeof a==='boolean')return inv.dropCursor(a);
    if(method==='takeFurnaceOutputTo'&&valid(a))return inv.takeFurnaceOutputTo(a);
    if(method==='fillFurnaceInput'&&typeof a==='boolean'&&SMELTING.has(b))return inv.fillFurnaceInput(a,SMELTING.get(b));
    if(method==='craft.fill'&&text(a,128)&&typeof b==='boolean')return inv.crafting.fill(a,b);
    if(method==='craft.take'&&a&&['cursor','drop','inventory','slot'].includes(a.destination)&&typeof a.repeat==='boolean'
      &&(a.destination!=='slot'||valid(a.slot)))return inv.crafting.take(a);
    if(gameMode!=='creative'||!method?.startsWith('creative.'))return;
    const catalog=new CreativeInventory(inv,()=>true);
    if(method==='creative.click'&&ITEMS.has(a)&&[0,1,2].includes(b)&&typeof c==='boolean')return catalog.click(a,b,c);
    if(method==='creative.hotbar'&&ITEMS.has(a)&&slot(b))return catalog.hotbar(a,b);
    if(method==='creative.drop'&&ITEMS.has(a)&&typeof b==='boolean')return catalog.drop(a,b);
    if(method==='creative.clone'&&valid(a))return catalog.clone(a);
    if(method==='creative.fill'&&Array.isArray(a)&&a.length<=41&&a.every(valid))return catalog.fill(a);
    if(method==='creative.remove'&&valid(a))return catalog.remove(a);
    if(method==='creative.destroy'&&typeof a==='boolean')return catalog.destroy(a);
    if(method==='creative.discardCursor'&&typeof a==='boolean')return catalog.discardCursor(a);
  }
  tick({publish=true}={}) {
    this.tickId++;
    const players=this.present();
    for(const m of players){
      this.actor=m;
      const c=m.controller;
      const active=m.online&&m.mode==='playing';
      const cmd=active ? m.queue.shift() : null;
      let movement;
      if(cmd){
        m.ack=cmd[0];m.lastCommand=cmd;m.lastApplied=this.tickId;
        m.aim={yaw:cmd[2],pitch:cmd[3]};
        movement=applyMovement(c,cmd);
      } else if(active){
        const previous=m.lastCommand;
        const keep=previous&&this.tickId-m.lastApplied<=2;
        movement=applyMovement(c,keep?[previous[0],previous[1],previous[2],previous[3],[]]:neutralCommand(m.aim.yaw,m.aim.pitch));
        if(!keep&&this.tickId-Math.max(m.lastApplied??0,m.lastAction??0)>8) {
          m.attackHeld=m.useHeld=false;
          c.setMining(false);
          m.placement.release(true);
        }
      }
      c.update(.05,{...m.aim,...movement,gameplayEnabled:active});
      c.player.networkId=m.id;
    }
    this.actor=null;
    this.world.step(.05);
    if(this.world.templeTravel && travelTemple(this.world,[...this.members.values()].map(m=>m.controller),options=>new VoxelWorld(options))) {
      this.edits.clear();this.events.length=0;
      for(const m of this.members.values()){this.mode(m,'ready');this.resetMotion(m);if(m.online)this.baseline(m);}
    }
    this.drops.step(null,{collectors:players.filter(m=>!m.controller.vitals.dead).map(({controller})=>controller)});
    if(this.tickId%2===0)this.snapshotDue=true;
    if(publish)this.flushSnapshots();
  }

  flushSnapshots() {
    if(!this.snapshotDue)return;
    this.snapshotDue=false;
    this.publish();
  }

  publish() {
    const edits=[...this.edits.values()];this.edits.clear();
    const events=this.events.splice(0);
    const players=this.players;
    const customized=this.worldRules();
    const rulesSignature=JSON.stringify(customized);
    for(const player of players) {
      if(player.equipmentDirty||!player.equipment){
        player.equipment=visibleEquipment(player.controller.inventory);
        player.equipmentVersion=(player.equipmentVersion??0)+1;
        player.equipmentDirty=false;
      }
    }
    for(const m of players){
      if(m.mode==='background')continue;
      if (m.chestSession && !this.chestInReach(m)) this.closeChest(m);
      if(m.rev-m.reportedRev>=8){
        m.behind=true;continue;
      }
      const c=m.controller,at=c.player;
      const [cx,cz]=[chunkAt(at.x),chunkAt(at.z)];
      const center=chunkKey(cx,cz);
      const regions=m.center!==center||m.areaRing<AREA_RADIUS ? this.area(m,2).concat(this.area(m,AREA_RADIUS,8)) : [];
      const localEdits=[];
      for(const edit of edits){
        const key=cellChunk(edit);
        if(m.covered.has(key)){
          localEdits.push(editData(edit));
          if(this.world.chunkEdits.has(key))m.sentRegions.add(key);
        }
      }
      const changes={type:'changes',tick:this.tickId};
      const distinct=(key,value,signature=JSON.stringify(value))=>{
        if(m[key]===signature)return false;
        m[key]=signature;return true;
      };
      if(regions.length)changes.regions=regions;
      if(localEdits.length)changes.edits=localEdits;
      if(distinct('lastRules',customized,rulesSignature))changes.rules=customized;
      const settings={...c.settings,gameMode:c.gameMode};
      if(distinct('lastSettings',settings))changes.settings=settings;
      const vitals={...c.vitals.toJSON(),eyesUnderwater:c.vitals.eyesUnderwater,burnTicks:c.player.burnTicks};
      if(distinct('lastVitals',vitals))changes.vitals=vitals;
      const furnace=c.inventory.furnace?.toJSON();
      if(furnace&&distinct('lastFurnace',furnace))changes.furnace=furnace;
      if (m.chestSession) {
        const chest = {token:m.chestSession.token,slots:m.chestSession.chest.snapshot()};
        if (distinct('lastChest',chest)) changes.chest=chest;
      }
      const target=m.breaking.target;
      const breaking=target?{...position(target),progress:m.breaking.progress}:null;
      if(distinct('lastBreaking',breaking))changes.breaking=breaking;
      if(m.inventoryDirty){changes.inventory=c.inventory.save();m.inventoryDirty=false;}
      if(m.damage){changes.damage=m.damage;m.damage=null;}
      const audible=events.filter(e=>!e.at||nearby(e.at,at,32));
      if(audible.length)changes.events=audible;
      const visible=players.filter(p=>p!==m&&nearby(p.controller.player,at));
      const equipment=[];
      for(const p of visible)if(m.equipmentSeen.get(p.id)!==p.equipmentVersion){
        equipment.push([p.id,p.controller.inventory.selected,p.equipment]);m.equipmentSeen.set(p.id,p.equipmentVersion);
      }
      if(equipment.length)changes.equipment=equipment;
      if(m.lastSleeping!==Boolean(c.sleeping)){
        changes.sleeping=c.sleeping??null;m.lastSleeping=Boolean(c.sleeping);
      }
      if(Object.keys(changes).length>2){changes.rev=++m.rev;m.send(changes);}
      // The next snapshot supersedes skipped poses. Keep ordered changes
      // flowing while a slow browser catches up on snapshot acknowledgments.
      if(m.lastSent-m.reportedTick>=IN_FLIGHT_TICKS)continue;
      const boats=[...this.world.boats.entities].filter(e=>nearby(e,at)).map(({id,wood,x,y,z,yaw,leftPhase,rightPhase,hurtTicks,hurtSign,damage})=>
        ({id,wood,x,y,z,yaw,leftPhase,rightPhase,hurtTicks,hurtSign,damage}));
      const activeMobs=this.world.mobs.active.filter(e=>nearby(e,at)).map(mobPose);
      m.lastSent=this.tickId;
      m.send({type:'snapshot',tick:this.tickId,epoch:m.epoch,ack:m.ack,queue:m.queue.length,state:movementState(c),daytime:this.world.clock.dayTime,
        players:visible.map(playerPose),mobs:activeMobs,boats,dropTime:this.drops.time,
        drops:this.drops.piles.filter(e=>nearby(e,at)).map(dropPose),
        arrows:this.world.arrows.entities.filter(e=>nearby(e,at)).map(({shooter,...arrow})=>arrow),
        falling:this.world.falling.entities.filter(e=>nearby(e,at)),
        primed:[...this.world.explosions.primed].filter(e=>nearby(e,at))});
    }
  }
  checkpoint() {
    for(const member of this.members.values())this.remember(member);
    const {controller,aim}=this.owner;
    this.state.snapshot=captureWorld({name:this.state.snapshot.name,world:this.world,controller},aim);
    this.state.tick=this.tickId;
    return structuredClone(this.state);
  }
}
