import { MULTIPLAYER_PROTOCOL, normalizeWorldKey, multiplayerCompletions, isOperator } from './multiplayer-commands.js';
import { VoxelWorld } from './voxel-world.js';
import { MovementController } from './movement.js';
import { animatePlayerModel, createPlayerModel, syncEquipment } from './player-visuals.js';
import { interpolatePlayerAnimation } from './player-animation.js';
import { shadeEntity } from './daylight-material.js';
import { SERVER_ID } from './chat.js';
import { createNameTag } from './entity-name-tag.js';

const credentialKey = 'templecraft.online-profile.v1';
const movementKeys = new Set(['KeyW','KeyA','KeyS','KeyD','Space','ShiftLeft','KeyR']);
const mouseActions = new Set(['attack','use','pick']);
const mix = (a,b,t) => a + (b - a) * t;

export class MultiplayerService {
  constructor(storage) { this.storage=storage; }
  async profile() {
    if (!this.credential) {
      try { this.credential=this.storage?.getItem(credentialKey); } catch { /* Private storage is optional. */ }
    }
    if (this.credential) return this.credential;
    this.registration ??= this.request('profile',{},null).then(({token}) => {
      this.credential=token;
      try { this.storage?.setItem(credentialKey,token); } catch { /* Available until the page closes. */ }
      return token;
    }).finally(()=>{this.registration=null;});
    return this.registration;
  }
  async request(path, body, token = undefined) {
    const credential = token === undefined ? await this.profile() : token;
    const response=await fetch('/api/multiplayer/'+path,{method:'POST',
      headers:{'Content-Type':'application/json',...(credential&&{Authorization:'Bearer '+credential})},
      body:JSON.stringify(body)});
    let data;
    try { data=await response.json(); }
    catch { throw new Error('This server does not have the Templecraft multiplayer service.'); }
    if(!response.ok) throw new Error(data.error||'The multiplayer service is unavailable.');
    return data;
  }
  async connect(rawKey,name) {
    const key = normalizeWorldKey(rawKey);
    if (!key) throw new Error('Enter the eight-character world key.');
    await this.request('join',{key,name,version:MULTIPLAYER_PROTOCOL});
    const url=new URL('/api/multiplayer/socket', location.href);
    url.protocol=url.protocol==='https:'?'wss:':'ws:';
    url.search=new URLSearchParams({key,name});
    const socket=new WebSocket(url,['templecraft-v1',this.credential]);
    const channel=new MultiplayerChannel(socket);
    return await new Promise((resolve,reject)=>{
      const rejectJoin=message=>{clearTimeout(timeout);channel.close();reject(new Error(message));};
      const timeout=setTimeout(()=>rejectJoin('The world took too long to respond.'),20000);
      channel.onDisconnect=rejectJoin;
      channel.onWelcome=packet=>{
        clearTimeout(timeout);
        try {
          const world=new VoxelWorld();world.load(packet.world);world.networkReplica=true;
          const controller=new MovementController(world);
          controller.loadPlayer(packet.player);
          controller.sharedSimulation=true;controller.predictOnly=true;
          channel.onDisconnect=null;
          resolve({name:packet.title,world,controller,view:packet.view,channel});
        } catch(error) { rejectJoin(error.message); }
      };
    });
  }
}

class MultiplayerChannel {
  constructor(socket) {
    Object.assign(this,{socket,sequence:0,lastAim:0,players:[],bans:[],role:'guest',closed:false});
    this.queued=[];
    socket.addEventListener('message',event=>{
      const packet=JSON.parse(event.data);
      if(packet.type==='welcome'){
        Object.assign(this,{id:packet.id,role:packet.role,name:packet.name,key:packet.key,tick:packet.tick});
        this.onWelcome?.(packet);return;
      }
      if(packet.type==='error') {this.reason=packet.error;return;}
      if(packet.type==='ended') {this.reason='The owner saved and ended this session.';return;}
      if(packet.type==='roster') Object.assign(this,{players:packet.players,bans:packet.bans,role:packet.role});
      if(this.onPacket)this.onPacket(packet);
      else if(packet.type==='tick') {
        // Keep every ordered block edit, and coalesce repeated entity states while on the ready screen.
        const previous=this.queued.at(-1);
        if(previous?.type==='tick'){
          packet.edits=[...previous.edits,...packet.edits];
          packet.inventory??=previous.inventory;
          this.queued.pop();
        }
        this.queued.push(packet);
      } else this.queued.push(packet);
    });
    socket.addEventListener('close',()=>{
      if(!this.closed){this.closed=true;this.onDisconnect?.(this.reason||'Lost connection to the hosted world.');}
    });
    socket.addEventListener('error',()=>{this.reason??='Could not connect to the hosted world.';});
  }
  send(packet) {
    if(!this.closed && this.socket.readyState===WebSocket.OPEN) this.socket.send(JSON.stringify(packet));
  }
  close() { this.closed=true;this.socket.close(); }
  get canEditWorld() { return isOperator(this.role); }
  completions(text) {return multiplayerCompletions(text,this,this.players,this.bans);}
  chat(text) {this.send({type:'chat',text});}
  mode(mode) {this.send({type:'mode',mode});}
  setting(key,value) {this.send({type:'settings',key,value});}
  aim(yaw,pitch,force=false) {
    const now=performance.now();
    if(!force && now-this.lastAim<50) return;
    this.lastAim=now;
    this.send({type:'input',sequence:++this.sequence,yaw,pitch});
  }
  action(action,down,yaw,pitch) {
    if(!mouseActions.has(action))return;
    this.aim(yaw,pitch,true);this.send({type:'action',action,down});
  }
  attach(session,{chatUI,inventoryUI,scene,onSound,onRoster,onClose,onSign,onWorld}) {
    const {world,controller}=session;
    const replica=new RemotePlayers(scene,world);
    this.replica=replica;
    const inventory=controller.inventory;
    const invoke=(method,...args)=>this.send({type:'inventory',method,args});
    for(const method of ['click','drag','shift','shiftMatching','collect','swap','drop','dropCursor','takeFurnaceOutputTo']) inventory[method]=(...args)=>invoke(method,...args);
    const select=inventory.select.bind(inventory);
    inventory.select=index=>{select(index);invoke('select',index);};
    inventory.fillFurnaceInput=(repeat,recipe)=>invoke('fillFurnaceInput',repeat,recipe?.input);
    inventory.crafting.fill=(...args)=>invoke('craft.fill',...args);
    inventory.crafting.take=(options={})=>invoke('craft.take',{...options,repeat:Boolean(options.repeat)});
    for(const method of ['click','hotbar','drop','clone','fill','remove','destroy','discardCursor']) {
      inventoryUI.creative.model[method]=(...args)=>invoke('creative.'+method,...args);
    }
    const keyDown=controller.keyDown.bind(controller),keyUp=controller.keyUp.bind(controller);
    controller.keyDown=(code,repeat=false)=>{
      if(!repeat && movementKeys.has(code) && !controller.heldKeys.has(code))this.send({type:'key',code,down:true});
      keyDown(code,repeat);
    };
    controller.keyUp=code=>{if(movementKeys.has(code))this.send({type:'key',code,down:false});keyUp(code);};
    const clear=controller.clearHeldInputs.bind(controller);
    controller.clearHeldInputs=()=>{
      for(const code of controller.heldKeys)this.send({type:'key',code,down:false});
      if(chatUI.mode==='playing') {
        this.send({type:'action',action:'attack',down:false});this.send({type:'action',action:'use',down:false});
      }
      clear();
    };
    controller.respawn=()=>{this.send({type:'respawn'});};
    controller.leaveBed=()=>this.send({type:'wake'});
    this.onDisconnect=onClose;

    this.onPacket=packet=>{
      if(packet.type==='chat') chatUI.service.deliver({...packet,senderId:packet.senderName==='server'?SERVER_ID:packet.senderId});
      if(packet.type==='roster'){replica.prune(this.players);onRoster(this);chatUI.refreshSuggestions();}
      if(packet.type==='openInventory'){
        if(packet.furnace)chatUI.openFurnace(world.furnaceAt(packet.furnace.x,packet.furnace.y,packet.furnace.z));
        else chatUI.openInventory(packet.size);
      }
      if(packet.type==='openSign')onSign?.(packet.at);
      if(packet.type!=='tick'||packet.tick<=this.tick)return;
      this.tick=packet.tick;
      if(packet.gameMode!==controller.gameMode){
        controller.setGameMode(packet.gameMode);
        if(inventoryUI.isOpen) { inventoryUI.close(); inventoryUI.open(); }
      }
      for(const [key,value] of Object.entries(packet.settings))if(controller.settings[key]!==value)controller.configure(key,value);
      controller.vitals.restore(packet.vitals);
      controller.vitals.eyesUnderwater=packet.eyesUnderwater;
      if(packet.damage)controller.vitals.onDamage?.(packet.damage);
      if(packet.sleeping && !controller.sleeping){controller.sleeping=packet.sleeping;chatUI.setSleeping(true);}
      else if(!packet.sleeping && controller.sleeping){controller.sleeping=null;chatUI.setSleeping(false);}
      if(controller.vitals.dead) chatUI.showDeath();

      for(const {x,y,z,id,state} of packet.edits)world.setBlock(x,y,z,id,state);
      if(controller.breaking) {
        const at=packet.breaking;
        controller.breaking.target=at?world.blockAt(at.x,at.y,at.z):null;
        controller.breaking.progress=at?.progress??0;
      }
      controller.reconcilePosition(packet.body);
      controller.player.burnTicks=packet.body.burnTicks;
      if(!controller.vitals.dead && chatUI.mode==='death')chatUI.setMode('ready');

      for(const key of ['swingAge','swingHand','swingSerial','eating','eatHand','eatAge','eatRecovery','recoveryAge','drinking','bowHand','bowTicks']) {
        controller.player.animation[key]=packet.body.animation[key];
      }
      if(packet.inventory){
        inventory.slots.splice(0,50,...packet.inventory.slots);
        inventory.cursor=packet.inventory.cursor;inventory.selected=packet.inventory.selected;
        inventory.changed();
      }
      if(packet.furnace && inventory.furnace){Object.assign(inventory.furnace,packet.furnace);inventory.changed();}
      const worldChanged=world.difficulty!==packet.difficulty||Object.entries(packet.rules).some(([k,v])=>world[k]!==v);
      world.clock.dayTime=packet.daytime;world.difficulty=packet.difficulty;Object.assign(world,packet.rules);
      if(worldChanged)onWorld?.();
      for(const event of packet.events)onSound(event.sound,event.at,event.detail);
      replica.updateSnapshot(packet.players);
      world.mobs.networkSnapshot(packet.mobs);
      world.boats.networkSnapshot(packet.boats);
      controller.player.riding=[...world.boats.entities].find(boat=>boat.id===packet.riding)??null;
      world.arrows.entities=packet.arrows;world.falling.entities=packet.falling;
      world.explosions.primed=new Set(packet.primed);
      const previous=new Map(controller.drops.piles.map(pile=>[pile.id,pile]));
      controller.drops.load(packet.drops);
      for(const pile of controller.drops.piles){
        const last=previous.get(pile.id);
        if(last)pile.previous={x:last.x,y:last.y,z:last.z};
      }
      this.receivedAt=performance.now();
    };
    for(const packet of this.queued)this.onPacket(packet);
    this.queued.length=0;
  }
  get alpha() { return this.receivedAt===undefined?0:Math.min(1,(performance.now()-this.receivedAt)/100); }
}

class RemotePlayers {
  constructor(scene,world) {Object.assign(this,{scene,world});this.entries=new Map();}
  remove(id) {
    const entry=this.entries.get(id);
    if(!entry)return;
    this.scene.remove(entry.model);
    entry.tag.material.map.dispose();
    entry.tag.material.dispose();
    this.entries.delete(id);
  }
  prune(players) {
    const wanted=new Set(players.map(player=>player.id));
    for(const id of this.entries.keys())if(!wanted.has(id))this.remove(id);
  }
  updateSnapshot(players) {
    this.prune(players);
    for(const player of players){
      let entry=this.entries.get(player.id);
      if(!entry){
        const model=createPlayerModel(),tag=createNameTag(player.name,1.875,document);
        this.scene.add(model);model.add(tag);
        this.entries.set(player.id,entry={model,tag,next:player});
      }
      entry.previous=entry.next;entry.next=player;
    }
  }
  render(alpha) {
    for(const {model,tag,previous,next} of this.entries.values()){
      const position={...next,x:mix(previous.x,next.x,alpha),y:mix(previous.y,next.y,alpha),z:mix(previous.z,next.z,alpha)};
      const pose=interpolatePlayerAnimation(previous.animation,next.animation,alpha);
      const inventory={slots:next.slots,mainHand:next.slots[next.selected],offhand:next.slots[40]};
      animatePlayerModel(model,position,pose,1,inventory);
      syncEquipment(model,inventory,pose);
      shadeEntity(model,this.world,{...position,y:position.y+(next.eyeOffset??1.62)});
      tag.position.y=next.crouching?1.84:2.13;
      model.visible=!next.dead;
    }
  }
  hitboxEntries() {
    return [...this.entries].filter(([,e])=>e.model.visible).map(([id,{model,next}])=>({id:'remote:'+id,
      x:model.position.x,y:model.position.y,z:model.position.z,size:next.size,crouching:next.crouching}));
  }
  dispose() {for(const id of this.entries.keys())this.remove(id);}
}
