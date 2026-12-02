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


const modes = new Set(['ready','playing','menu','chat','inventory','death','sleeping','sign','companion']);
const keys = new Set(['KeyW','KeyS','KeyA','KeyD','Space','ShiftLeft','KeyR']);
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
const pose = entity => ({
  ...position(entity),vx:entity.vx,vy:entity.vy,vz:entity.vz,eyeOffset:entity.eyeOffset,
  animation:{...entity.animation},crouching:entity.crouching,flying:entity.flying,grounded:entity.grounded,burnTicks:entity.burnTicks,
});
export class HostedSimulation {
  constructor(state) {
    this.state=state;
    const restored=restoreWorld(state.snapshot);
    this.world=restored.world; this.drops=restored.controller.drops;
    this.tickId=state.tick??0;
    this.members=new Map();
    this.edits=new Map();
    this.events=[];
    this.add(state.owner,state.ownerName,restored.controller);
    this.owner=this.members.get(state.owner);
    this.owner.aim={...restored.view};
    this.world.getPlayers=()=>this.present().map(member=>member.controller.player);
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
  present() { return [...this.members.values()].filter(m=>m.online || m.id===this.state.owner); }
  get players() { return this.present().filter(m=>m.online); }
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
    const member={ id,name,role,controller,aim:known?.aim??{yaw:0,pitch:-.12},mode:'ready',online:false,sequence:0,lastInput:this.tickId };
    controller.getAim=()=>({yaw:controller.limitBoatAim(member.aim.yaw),pitch:member.aim.pitch});
    controller.inventory.subscribe(()=>{ member.inventoryDirty=true; });
    const canInteract=()=>member.online && member.mode==='playing' && !controller.vitals.dead && !controller.sleeping;
    member.breaking=new BlockBreaking({controller,world:this.world,getAim:controller.getAim,canInteract});
    member.placement=new BlockPlacement({controller,world:this.world,getAim:controller.getAim,canInteract,onUse:block=>{
      if(block.definition.interaction==='bed') { trySleep(controller,block,message=>this.reply(member,message)); return true; }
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
    controller.onTick=()=>{member.breaking.tick();member.placement.tick();};
    controller.onDeath=()=>this.mode(member,'death');
    const onDamage=controller.vitals.onDamage;
    controller.vitals.onDamage=event=>{onDamage?.(event);member.damage=event;};
    controller.onSleepChange=sleeping=>this.mode(member,sleeping?'sleeping':'ready');
    this.members.set(id,member);
    this.state.profiles[id]={...known,name,role,base,key:this.state.key};
    return member;
  }
  connect(id,base,send,close) {
    if(Object.hasOwn(this.state.bans,id)) throw new Error('You are banned from this world.');
    if(id!==this.state.owner && this.players.filter(p=>p.role!=='owner'&&p.id!==id).length>=PLAYER_LIMIT-1) throw new Error('This world is full.');
    if(!this.state.profiles[id] && Object.keys(this.state.profiles).length>=256) throw new Error('This world has reached its profile limit.');
    const member=this.members.get(id)??this.add(id,base);
    if(member.online) {
      const previous=member.close;
      this.mode(member,'ready');
      previous?.('This profile connected from another tab.');
    }
    member.online=true; member.send=send; member.close=close; member.sequence=0;
    const {player,...world}=this.world.save();
    send({type:'welcome',id,key:this.state.key,role:member.role,name:member.name,title:this.state.snapshot.name,
      tick:this.tickId,world,player:playerState(member.controller),view:member.aim});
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
    this.state.profiles[m.id]={...this.state.profiles[m.id],name:m.name,role:m.role,player:playerState(m.controller),aim:m.aim};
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
      kick?.((action==='ban'?'You were banned from this world.':'You were kicked from this world.')+(reason?' '+reason.slice(0,150):''));
      reply((action==='ban'?'Banned ':'Kicked ')+target.name+'.');
    }
    this.onModeration?.();
  }
  mode(m,next) {
    if(!modes.has(next) || m.mode===next) return;
    if(m.mode==='inventory'){
      m.controller.inventory.close();m.furnaceAt=null;m.inventoryDirty=true;
    }
    m.mode=next;
    if(next!=='playing') {m.attackHeld=m.useHeld=false;m.placement.release(true);m.controller.pause({preserveMomentum:true});}
  }
  receive(m,packet) {
    this.actor=m;
    try { return this.handle(m,packet); } finally { this.actor=null; }
  }
  handle(m,packet) {
    if(!m.online || !packet || typeof packet!=='object') return;
    const c=m.controller;
    if(packet.type==='chat' && text(packet.text,512)){
      const message=packet.text.trim();
      if(!message) return;
      if(message.startsWith('/')) return executeMultiplayerCommand(this,m,message,t=>this.reply(m,t));
      this.send({type:'chat',senderId:m.id,senderName:m.name,kind:'player',text:message});
      return;
    }
    if(packet.type==='mode'){
      if(['playing','ready','menu','chat'].includes(packet.mode)) this.mode(m,packet.mode);
      else if(packet.mode==='inventory' && ['ready','playing'].includes(m.mode) && !c.vitals.dead) {
        this.mode(m,'inventory'); if(c.gameMode!=='creative')c.inventory.crafting.begin(2);
      }
      return;
    }
    if(packet.type==='settings' && m.mode==='menu') return this.settings(m,packet);
    if(packet.type==='respawn' && c.vitals.dead){c.respawn();this.mode(m,'ready');return;}
    if(packet.type==='wake' && c.sleeping){c.leaveBed();return;}
    if(packet.type==='inventory') return this.inventoryAction(m,packet.method,packet.args);
    if(packet.type==='sign'&&m.mode==='sign'&&m.signAt){
      const at=m.signAt,block=this.world.blockAt(at.x,at.y,at.z);
      const validLines=lines=>Array.isArray(lines)&&lines.length<=4&&lines.every(line=>text(line,96));
      if(block?.definition.interaction==='sign' && nearby(c.player,block,c.effective.reach) && validLines(packet.front)&&validLines(packet.back))
        this.world.setBlock(at.x,at.y,at.z,block.id,{...block.state,front:packet.front,back:packet.back});
      m.signAt=null;this.mode(m,'ready');return;
    }
    if(m.mode!=='playing' || c.vitals.dead || c.sleeping) return;
    if(packet.type==='input' && Number.isSafeInteger(packet.sequence) && packet.sequence>m.sequence
      && Number.isFinite(packet.yaw) && Number.isFinite(packet.pitch)) {
      m.aim={yaw:Math.atan2(Math.sin(packet.yaw),Math.cos(packet.yaw)),pitch:Math.max(-1.56,Math.min(1.56,packet.pitch))};
      m.sequence=packet.sequence;m.lastInput=this.tickId;
    }
    if(packet.type==='key' && keys.has(packet.code) && typeof packet.down==='boolean'){
      m.lastInput=this.tickId;
      if(packet.down)c.keyDown(packet.code);else c.keyUp(packet.code);
    }
    if(packet.type==='action' && typeof packet.down==='boolean'){
      if(packet.action==='attack' && Boolean(m.attackHeld)!==packet.down) {m.attackHeld=packet.down;if(packet.down)m.breaking.press();else c.setMining(false);}
      if(packet.action==='use' && Boolean(m.useHeld)!==packet.down) {m.useHeld=packet.down;if(packet.down)m.placement.press();else m.placement.release();}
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
  inventoryAction(m,method,args) {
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
    const valid=i=>slot(i)&&inv.isSlot(i);
    if(method==='click'&&valid(a)&&(b===0||b===2))return inv.click(a,b);
    if(method==='drag'&&Array.isArray(a)&&a.length<=53&&a.every(valid)&&(b===0||b===2))return inv.drag(a,b);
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
  tick() {
    this.tickId++;
    const players=this.present();
    for(const m of players){
      this.actor=m;
      if(this.tickId-m.lastInput>15 && m.mode==='playing') {m.attackHeld=m.useHeld=false;m.controller.clearHeldInputs();m.placement.release(true);}
      m.controller.update(.05,{...m.aim,gameplayEnabled:m.online&&m.mode==='playing'});
      m.controller.player.networkId=m.id;
    }
    this.actor=null;
    this.world.step(.05);
    this.drops.step(null,{collectors:players.filter(m=>!m.controller.vitals.dead).map(({controller})=>controller)});
    if(this.tickId%2===0)this.publish();
  }
  publish() {
    const edits=[...this.edits.values()];this.edits.clear();
    const events=this.events.splice(0);
    const bodies=this.players.map(m=>({id:m.id,name:m.name,...pose(m.controller.player),size:m.controller.size,
      dead:m.controller.vitals.dead,slots:visibleEquipment(m.controller.inventory),selected:m.controller.inventory.selected}));
    const entities=this.world.mobs.active.map(m=>({...m.save(),hurtTicks:m.hurtTicks,pose:m.pose()}));
    const drops=this.drops.save();
    const boatEntities=new Map([...this.world.boats.entities].map(boat=>[boat.id,boat]));
    const boats=this.world.boats.save().map(at=> {
      const boat=boatEntities.get(at.id);
      return {...at,previous:boat.previous,leftPhase:boat.leftPhase,rightPhase:boat.rightPhase,hurtTicks:boat.hurtTicks,hurtSign:boat.hurtSign};
    });
    const arrows=this.world.arrows.entities.map(({shooter,...arrow})=>arrow);
    const falling=this.world.falling.entities;
    const primed=[...this.world.explosions.primed];
    for(const m of this.players){
      const c=m.controller, at=c.player;
      const inventory=m.inventoryDirty ? c.inventory.save() : undefined;
      m.inventoryDirty=false;
      const furnace=c.inventory.furnace?.toJSON();
      const target=m.breaking.target;
      const breaking=target?{...position(target),progress:m.breaking.progress}:null;
      const damage=m.damage;
      m.damage=null;
      m.send({type:'tick',tick:this.tickId,sequence:m.sequence,mode:m.mode,edits,events:events.filter(e=>!e.at||nearby(e.at,at,32)),
        breaking,damage,eyesUnderwater:c.vitals.eyesUnderwater,riding:c.player.riding?.id,sleeping:c.sleeping,settings:c.settings,gameMode:c.gameMode,body:pose(at),vitals:c.vitals.toJSON(),inventory,furnace,
        daytime:this.world.clock.dayTime,difficulty:this.world.difficulty,rules:Object.fromEntries(Object.keys(WORLD_RULE_DEFAULTS).map(k=>[k,this.world[k]])),
        players:bodies.filter(p=>p.id!==m.id&&nearby(p,at)),mobs:entities.filter(e=>nearby(e,at)),
        drops:{...drops,piles:drops.piles.filter(e=>nearby(e,at))},boats:boats.filter(e=>nearby(e,at)),
        arrows:arrows.filter(e=>nearby(e,at)),falling:falling.filter(e=>nearby(e,at)),primed:primed.filter(e=>nearby(e,at))});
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
