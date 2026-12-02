import { MULTIPLAYER_PROTOCOL, MULTIPLAYER_SOCKET_PROTOCOL, normalizeWorldKey, multiplayerCompletions, isOperator } from './multiplayer-commands.js';
import { VoxelWorld } from './voxel-world.js';
import { MovementController } from './movement.js';
import { MovementPrediction } from './multiplayer-movement.js';
import { SnapshotTimeline } from './snapshot-timeline.js';
import { animatePlayerModel, createPlayerModel, syncEquipment } from './player-visuals.js';
import { interpolatePlayerAnimation } from './player-animation.js';
import { disposeOwnedEntityMaterial, shadeEntity } from './daylight-material.js';
import { SERVER_ID } from './chat.js';
import { createNameTag } from './entity-name-tag.js';
import { BoatSystem } from './boats.js';
import { EntityVisibility } from './entity-visibility.js';
import { ChestView } from './chests.js';

const credentialKey = 'templecraft.online-profile.v1';
const maxBacklog = 12;
const terminalCodes = new Map([[4403,'You are banned from this world.'],[4404,'You were kicked from this world.'],
  [4406,'Refresh Templecraft to use the latest multiplayer version.'],[4409,'This profile connected from another tab.'],
  [4410,'The owner saved and ended this session.'],[4429,'This world is full.'],[4400,'This connection was closed by the server.']]);
const mouseActions = new Set(['attack','use','pick']);
const mix = (a,b,t) => a + (b-a)*t;
const cell = ([x,y,z]) => x+','+y+','+z;
function applyEdit(world,[x,y,z,id,state]) {
  if(typeof id==='number')world.setBlock(x,y,z,id===0?'water':'lava',{level:state&7,falling:Boolean(state&8)});
  else world.setBlock(x,y,z,id,state);
}

function applyTerrain(world, batches) {
  const count=batches.reduce((n,p)=>n+(p.edits?.length??0)+(p.regions?.reduce((sum,[,edits])=>sum+edits.length,0)??0),0);
  if(!count&&!batches.some(p=>p.regions?.length))return;
  world.batchNetworkEdits(()=>{
    for(const packet of batches) {
      for(const [key,edits] of packet.regions??[]){
        const [cx,cz]=key.split(',').map(Number);
        const incoming=new Set(edits.map(cell));
        for(const {x,y,z} of [...world.editsInChunk(cx,cz)])if(!incoming.has(cell([x,y,z])))
          world.setBlock(x,y,z,world.baseIdAt(y,x,z),world.generator?.decoration(x,y,z)?.state);
        for(const edit of edits)applyEdit(world,edit);
      }
      for(const edit of packet.edits??[])applyEdit(world,edit);
    }
  },count>12);
}

export class MultiplayerService {
  constructor(storage) {this.storage=storage;}
  storedCredential() {
    try { return this.credential ?? this.storage?.getItem(credentialKey); }
    catch { return this.credential; }
  }
  async profile() {
    this.credential ??= this.storedCredential();
    if(this.credential)return this.credential;
    this.registration??=this.request('profile',{},null).then(({token})=>{
      this.credential=token;
      try {this.storage?.setItem(credentialKey,token);} catch {}
      return token;
    }).finally(()=>{this.registration=null;});
    return this.registration;
  }
  async request(path,body,token=undefined) {
    const credential=token===undefined?await this.profile():token;
    const response=await fetch('/api/multiplayer/'+path,{method:'POST',
      headers:{'Content-Type':'application/json',...(credential&&{Authorization:'Bearer '+credential})},
      body:JSON.stringify(body),signal:AbortSignal.timeout(18000)});
    let data;
    try {data=await response.json();}
    catch {throw new Error('The Templecraft multiplayer service did not respond.');}
    if(!response.ok)throw Object.assign(new Error(data.error||'The multiplayer service is unavailable.'),{code:data.code});
    return data;
  }
  async connect(rawKey,name,{rename=false}={}) {
    const key=normalizeWorldKey(rawKey);
    if(!key)throw new Error('Enter the eight-character world key.');
    await this.request('join',{key,name,version:MULTIPLAYER_PROTOCOL});
    const channel=new MultiplayerChannel(this,key,name);
    const packet=await channel.open(rename);
    const world=new VoxelWorld();
    world.networkReplica=true;
    world.load({...packet.world,edits:[]});
    applyTerrain(world,[packet]);
    const controller=new MovementController(world);
    controller.loadPlayer(packet.player);
    controller.sharedSimulation=true;
    return {name:packet.title,world,controller,view:packet.view,channel,initial:packet};
  }
}

class MultiplayerChannel {
  constructor(service,key,profileName) {
    Object.assign(this,{service,key,profileName,players:[],bans:[],role:'guest',closed:false,hidden:document.hidden});
    this.changes=[];this.messages=[];this.timeline=new SnapshotTimeline();
    this.equipment=new Map();
    this.profiled=new URLSearchParams(location.search).has('profile');
  }
  open(rename=false) {
    const url=new URL('/api/multiplayer/socket',location.href);
    url.protocol=url.protocol==='https:'?'wss:':'ws:';
    url.search=new URLSearchParams({key:this.key,name:this.profileName,rename:rename?'1':'0'});
    const socket=this.socket=new WebSocket(url,[MULTIPLAYER_SOCKET_PROTOCOL,this.service.credential]);
    this.lastMessage=performance.now();
    return new Promise((resolve,reject)=>{
      let ready=false;
      const timer=setTimeout(()=>{if(!ready)socket.close();},15000);
      socket.addEventListener('message',event=>{
        if(this.socket!==socket||this.closed)return;
        this.lastMessage=performance.now();
        const packet=JSON.parse(event.data);
        if(packet.type==='terminal'){
          clearTimeout(timer);
          if(!ready){
            if(packet.code!=='owner-absent'||!this.live)this.close();
            else socket.close();
            reject(Object.assign(new Error(packet.error),{terminal:packet.code!=='owner-absent',code:packet.code}));
          }
          else this.terminate(packet.error);
          return;
        }
        this.receive(packet);
        if(packet.type==='welcome'&&!ready){
          ready=true;clearTimeout(timer);resolve(packet);
        }
      });
      socket.addEventListener('close',event=>{
        clearTimeout(timer);
        const reason=terminalCodes.get(event.code);
        if(!ready)reject(Object.assign(new Error(reason||'Could not connect to the hosted world.'),{terminal:Boolean(reason)}));
        if(this.socket!==socket||this.closed||!ready)return;
        if(reason)this.terminate(reason);
        else if(this.live)this.scheduleReconnect();
        else this.onDisconnect?.('Lost connection to the hosted world.');
      });
    });
  }
  receive(packet) {
    switch(packet.type){
      case 'welcome':
        this.latestWelcome=packet;
        this.prediction?.reset();
        this.changes.length=0;this.timeline.clear();this.equipment.clear();this.newest=null;
        this.rev=0;this.lastTick=packet.tick;
        Object.assign(this,{id:packet.id,role:packet.role,name:packet.name,key:packet.key});
        this.attempt=0;
        if(this.live)this.send({type:'entered'});
        if(this.hidden)this.mode('background');
        break;
      case 'roster':
        Object.assign(this,{players:packet.players,bans:packet.bans,role:packet.role});
        this.rosterChanged=true;
        break;
      case 'changes':
        if(this.changes.length<maxBacklog)this.changes.push(packet);
        else this.needsSync=true;
        break;
      case 'snapshot':
        if(!this.hidden){
          this.newest=packet;
          this.timeline.add(packet,performance.now());
        }
        break;
      default:
        if(this.messages.length<32)this.messages.push(packet);
    }
  }
  send(packet,{movement=false}={}) {
    if(this.closed||this.socket?.readyState!==WebSocket.OPEN)return false;
    if(this.socket.bufferedAmount>64*1024){
      if(!movement)this.socket.close(4001,'Synchronize connection');
      return false;
    }
    this.socket.send(JSON.stringify(packet));
    return true;
  }
  close() {
    this.closed=true;
    clearTimeout(this.reconnectTimer);this.reconnectTimer=null;
    this.socket?.close();
  }
  terminate(message) {this.close();this.onDisconnect?.(message);}
  scheduleReconnect(immediate=false) {
    if(this.closed)return;
    if(!this.reconnecting){
      this.reconnecting=true;this.prediction?.reset();
      this.onReconnect?.();
    }
    if(this.reconnectTimer||this.dialing||this.hidden)return;
    const delay=immediate?0:Math.min(12000,500*2**Math.min(5,this.attempt??0));
    this.reconnectTimer=setTimeout(async()=>{
      this.reconnectTimer=null;
      this.dialing=true;
      try {
        // An HTTP check exposes terminal bans and ended keys that a failed upgrade cannot.
        await this.service.request('join',{key:this.key,name:this.profileName,version:MULTIPLAYER_PROTOCOL});
        if(!this.closed)await this.open();
      } catch(error) {
        if(error.terminal||error.code&&error.code!=='owner-absent')this.terminate(error.message);
        else this.attempt=(this.attempt??0)+1;
      } finally {
        this.dialing=false;
        if(!this.closed&&this.socket?.readyState!==WebSocket.OPEN)this.scheduleReconnect();
      }
    },delay);
  }
  suspend() {
    this.hidden=true;
    this.clearControls();
    this.mode('background');
    this.prediction?.reset();
    this.timeline.clear();this.newest=null;
  }
  resume() {
    if(!this.hidden)return;
    this.hidden=false;
    this.lastMessage=performance.now();
    if(this.socket?.readyState!==WebSocket.OPEN){this.scheduleReconnect(true);return;}
    this.clearControls();
    this.reconnecting=true;
    this.onReconnect?.();
    this.mode('ready');this.send({type:'sync'});
  }
  get canEditWorld() {return isOperator(this.role);}
  completions(text) {return multiplayerCompletions(text,this,this.players,this.bans);}
  chat(text) {this.send({type:'chat',text});}
  mode(mode) {
    this.playing=mode==='playing';
    if(mode!=='reconnecting')this.send({type:'mode',mode});
  }
  setting(key,value) {this.send({type:'settings',key,value});}
  inputKey(code,down) {this.prediction?.input.key(code,down);}
  clearControls() {
    this.prediction?.input.clear();
    for(const action of ['attack','use'])this.send({type:'action',action,down:false,cancel:true});
  }
  action(action,down,yaw,pitch) {
    if(mouseActions.has(action)&&!this.reconnecting)this.send({type:'action',action,down,yaw,pitch});
  }
  attach(session,{chatUI,inventoryUI,scene,onSound,onRoster,onClose,onSign,onWorld,onReconnect,onResync,onFresh}) {
    const {world,controller,initial}=session;
    this.session=session;
    this.replica=new RemotePlayers(scene,world);
    this.renderBoats=new BoatSystem(world);
    this.prediction=new MovementPrediction(controller);
    this.live=true;
    this.send({type:'entered'});
    this.onDisconnect=onClose;this.onReconnect=onReconnect;
    const inventory=controller.inventory;
    const invoke=(method,...args)=>this.send({type:'inventory',method,args,chestToken:inventory.chest?.token});
    for(const method of ['click','drag','shift','shiftMatching','collect','swap','drop','dropCursor','takeFurnaceOutputTo'])
      inventory[method]=(...args)=>invoke(method,...args);
    const select=inventory.select.bind(inventory);
    inventory.select=index=>{select(index);invoke('select',index);};
    inventory.fillFurnaceInput=(repeat,recipe)=>invoke('fillFurnaceInput',repeat,recipe?.input);
    inventory.crafting.fill=(...args)=>invoke('craft.fill',...args);
    inventory.crafting.take=(options={})=>invoke('craft.take',{...options,repeat:Boolean(options.repeat)});
    for(const method of ['click','hotbar','drop','clone','fill','remove','destroy','discardCursor'])
      inventoryUI.creative.model[method]=(...args)=>invoke('creative.'+method,...args);
    controller.respawn=()=>this.send({type:'respawn'});
    controller.leaveBed=()=>this.send({type:'wake'});

    this.applyWelcome=packet=>{
      const fresh=packet!==initial;
      if(fresh){
        onResync();
        this.pendingChestState = null;
        world.load({...packet.world,edits:[]});
        applyTerrain(world,[packet]);
        const onTeleport=controller.onTeleport;
        controller.onTeleport=null;
        try {controller.loadPlayer(packet.player);}
        finally {controller.onTeleport=onTeleport;}
        this.replica.dispose();this.renderedSnapshot=null;
      }
      this.prediction.reset();
      this.prediction.reconcile(packet,performance.now());
      this.reconnecting=false;
      this.latestWelcome=null;
      controller.sleeping=packet.sleeping??null;
      if(fresh)onFresh(packet);
      this.acknowledge(packet.tick);
    };

    this.applyEvents=packet=>{
      if(packet.type==='chat')chatUI.service.deliver({...packet,senderId:packet.senderName==='server'?SERVER_ID:packet.senderId});
      if(packet.type==='openInventory'){
        if (packet.chest) {
          const next = this.pendingChestState?.token===packet.chest.token ? this.pendingChestState : packet.chest;
          const chest = ChestView.fromSlots(next.slots);
          chest.token = packet.chest.token;
          if (next===this.pendingChestState) this.pendingChestState=null;
          chatUI.openChest(chest);
        } else if(packet.furnace)chatUI.openFurnace(world.furnaceAt(packet.furnace.x,packet.furnace.y,packet.furnace.z));
        else chatUI.openInventory(packet.size);
      }
      if (packet.type==='closeChest' && inventory.chest?.token===packet.token) chatUI.closeInventory();
      if(packet.type==='openSign')onSign(packet.at);
    };

    this.applyChanges=packet=>{
      if(packet.settings){
        const {gameMode,...settings}=packet.settings;
        const reopen=controller.gameMode!==gameMode&&inventoryUI.isOpen&&inventory.crafting.size===2&&!inventory.furnace&&!inventory.chest;
        if(controller.gameMode!==gameMode)controller.setGameMode(gameMode);
        const changed=Object.fromEntries(Object.entries(settings).filter(([key,value])=>controller.settings[key]!==value));
        controller.configureSettings(changed,{confirmed:true});
        if(reopen){inventoryUI.close();inventoryUI.open();}
      }
      if(packet.vitals){
        controller.vitals.restore(packet.vitals);
        controller.vitals.eyesUnderwater=packet.vitals.eyesUnderwater;
        controller.player.burnTicks=packet.vitals.burnTicks;
      }
      if(packet.damage)controller.vitals.onDamage?.(packet.damage);
      if(Object.hasOwn(packet,'sleeping')){
        const wasSleeping=Boolean(controller.sleeping);
        controller.sleeping=packet.sleeping;
        if(wasSleeping!==Boolean(controller.sleeping))chatUI.setSleeping(Boolean(controller.sleeping));
      }
      if(controller.vitals.dead)chatUI.showDeath();
      else if(chatUI.mode==='death')chatUI.setMode('ready');
      if(Object.hasOwn(packet,'breaking')&&controller.breaking){
        const at=packet.breaking;
        controller.breaking.target=at?world.blockAt(at.x,at.y,at.z):null;
        controller.breaking.progress=at?.progress??0;
      }
      if(packet.inventory){
        inventory.slots.splice(0,50,...packet.inventory.slots);
        inventory.cursor=packet.inventory.cursor;inventory.selected=packet.inventory.selected;
        inventory.changed();
      }
      if(packet.furnace&&inventory.furnace){Object.assign(inventory.furnace,packet.furnace);inventory.changed();}
      if (packet.chest) {
        if (inventory.chest?.token === packet.chest.token) inventory.chest.update(packet.chest.slots);
        else this.pendingChestState = packet.chest;
      }
      if(packet.rules){Object.assign(world,packet.rules);onWorld();}
      for(const {sound,at,detail} of packet.events??[])onSound(sound,at,detail);
      for(const [id,selected,slots] of packet.equipment??[])
        this.equipment.set(id,{selected,slots,mainHand:slots[selected],offhand:slots[40]});
    };
    this.applyRoster=()=>{
      this.replica.prune(this.players);
      onRoster(this);
      chatUI.refreshSuggestions();
    };
    this.applyWelcome(this.latestWelcome??initial);
  }
  acknowledge(tick) {
    this.lastTick=tick;
    this.send({type:'received',tick,rev:this.rev});
  }
  frame(seconds,yaw,pitch,active,time) {
    if(!this.reconnecting&&!this.closed&&performance.now()-this.lastMessage>3500){
      this.socket.close(4001,'Connection timed out');
      this.scheduleReconnect();
    }
    const began=this.profiled?performance.now():0;
    const work=this.latestWelcome||this.changes.length||this.newest;
    if(this.latestWelcome)this.applyWelcome(this.latestWelcome);
    if(this.rosterChanged){this.rosterChanged=false;this.applyRoster();}
    if(this.needsSync) {
      this.needsSync=false;this.changes.length=0;
      this.reconnecting=true;this.onReconnect?.();
      this.send({type:'sync'});
    }
    if(this.changes.length){
      const batch=this.changes.splice(0).filter(packet=>packet.rev>this.rev);
      if(batch.length&&batch[0].rev!==this.rev+1){
        this.reconnecting=true;this.onReconnect?.();this.send({type:'sync'});
      } else {
        applyTerrain(this.session.world,batch);
        for(const packet of batch){this.applyChanges(packet);this.rev=packet.rev;}
      }
    }
    for(const packet of this.messages.splice(0))this.applyEvents(packet);
    if(this.newest&&!this.reconnecting){
      const packet=this.newest;
      this.newest=null;
      if(packet.tick>this.lastTick){
        this.session.world.boats.networkSnapshot(packet.boats);
        const corrections=this.prediction.corrections+this.prediction.hardCorrections;
        this.prediction.reconcile(packet,time);
        if(this.profiled&&corrections<this.prediction.corrections+this.prediction.hardCorrections)
          performance.mark('templecraft movement correction',{detail:this.prediction.lastCorrection});
        this.session.world.clock.dayTime=packet.daytime;
        this.acknowledge(packet.tick);
      }
    }
    if(active&&this.playing&&!this.reconnecting&&!this.session.controller.vitals.dead)
      this.prediction.step(seconds,yaw,pitch,(command,epoch)=>this.send({type:'move',command,epoch},{movement:true}));
    if(this.session.controller.vitals.dead)this.session.controller.reactions.advanceDeath(seconds);
    this.sampleEntities(time);
    if(this.profiled&&work)performance.measure('templecraft network batch',{start:began,end:performance.now()});
  }
  sampleEntities(now) {
    const pair=this.timeline.sample(now);
    if(!pair)return;
    const {before,after,alpha}=pair;
    this.alpha=alpha;
    if(this.renderedSnapshot===after&&this.renderedPrevious===before)return;
    this.renderedSnapshot=after;this.renderedPrevious=before;
    const {world,controller}=this.session;
    const names=new Map(this.players.map(player=>[player.id,player.name]));
    this.replica.updateSnapshot(after.players.filter(p=>names.has(p.id)),before.players,names,this.equipment);
    world.mobs.networkSnapshot(after.mobs,before.mobs);
    this.renderBoats.networkSnapshot(after.boats,before.boats);
    world.arrows.entities=after.arrows;world.falling.entities=after.falling;
    world.explosions.primed=new Set(after.primed);
    controller.drops.networkSnapshot(after.drops,before.drops,after.dropTime);
  }
  get boatView() {
    const boat=this.session?.controller.player.riding;
    if(!boat||boat.riders[0]!==this.session.controller)return this.renderBoats;
    return {world:this.session.world,localBoat:boat,localAlpha:this.session.controller.accumulator/.05,
      entities:new Set([...this.renderBoats.entities].filter(other=>other.id!==boat.id).concat(boat))};
  }
  visualOffset(now) {return this.prediction.visualOffset(now);}
}

const remoteVisibility = { bounds:{radius:2.2,offset:{y:1}}, detail:{distance:64,hysteresis:5} };
const emptyEquipment = { slots:[] };

class RemotePlayers {
  constructor(scene,world) {
    Object.assign(this,{scene,world});
    this.entries=new Map();
    this.visibility=new EntityVisibility();
  }
  removeTag(entry) {
    entry.tag.removeFromParent();
    entry.tag.material.map.dispose();
    entry.tag.material.dispose();
  }
  remove(id) {
    const entry=this.entries.get(id);
    if(!entry)return;
    if(entry.model){
      this.removeTag(entry);
      this.scene.remove(entry.model);
      for(const {geometry,material} of entry.owned){
        geometry.dispose();
        disposeOwnedEntityMaterial(material);
      }
    }
    this.entries.delete(id);
  }
  prune(players) {
    const wanted=new Set(players.map(player=>player.id));
    for(const id of this.entries.keys())if(!wanted.has(id))this.remove(id);
  }
  updateSnapshot(players,prior,names,equipment) {
    const before=new Map(prior.map(player=>[player.id,player]));
    this.prune(players);
    for(const player of players){
      const name=names.get(player.id);
      let entry=this.entries.get(player.id);
      if(!entry){
        this.entries.set(player.id,entry={name,position:{}});
      }
      entry.name=name;
      entry.equipment=equipment.get(player.id);
      entry.previous=before.get(player.id)??player;entry.next=player;
    }
  }
  render(alpha,camera,animationStep) {
    this.visibility.beginFrame(camera);
    for(const entry of this.entries.values()){
      const {next,previous,position,equipment}=entry;
      position.x=mix(previous.x,next.x,alpha);
      position.y=mix(previous.y,next.y,alpha);
      position.z=mix(previous.z,next.z,alpha);
      position.size=next.size;
      this.visibility.evaluate(position,remoteVisibility,entry,Math.max(1,next.size));
      if(!entry.visible||next.dead){
        if(entry.model)entry.model.visible=false;
        continue;
      }
      if(!entry.model){
        const model=entry.model=createPlayerModel();
        entry.owned=[...Object.values(model.userData.parts),...model.userData.faceDetails]
          .map(({geometry,material})=>({geometry,material}));
        this.scene.add(model);
      }
      const {model}=entry;
      if(!entry.tag||entry.tagName!==entry.name){
        if(entry.tag)this.removeTag(entry);
        entry.tag=createNameTag(entry.name,1.875,document);
        model.add(entry.tag);
        entry.tagName=entry.name;
      }
      model.visible=true;
      if(!this.visibility.updateCosmetics(entry,animationStep)){
        model.position.set(position.x,position.y+entry.poseOffset,position.z);
        continue;
      }
      const pose=interpolatePlayerAnimation(previous.animation,next.animation,alpha);
      const inventory=equipment??emptyEquipment;
      pose.seated=next.seated;
      animatePlayerModel(model,position,pose,1,inventory);
      entry.poseOffset=model.position.y-position.y;
      syncEquipment(model,inventory,pose);
      shadeEntity(model,this.world,{...position,y:position.y+(next.eyeOffset??1.62)});
      entry.tag.position.y=2.075-(pose.crouch??0)*.246;
    }
  }
  hitboxEntries() {
    return [...this.entries].filter(([,e])=>e.model?.visible).map(([id,{model,next}])=>({id:'remote:'+id,
      x:model.position.x,y:model.position.y,z:model.position.z,size:next.size,crouching:next.crouching}));
  }
  dispose() {for(const id of this.entries.keys())this.remove(id);}
}
