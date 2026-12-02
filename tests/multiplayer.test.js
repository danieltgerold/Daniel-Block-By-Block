import assert from 'node:assert/strict';
import test from 'node:test';
import { HostedSimulation } from '../server/hosted-simulation.js';
import { createLocalWorld } from '../src/local-worlds.js';
import { captureWorld, restoreWorld } from '../src/world-save.js';
import { multiplayerCompletions } from '../src/multiplayer-commands.js';
import { MovementController, MOVEMENT } from '../src/movement.js';
import { MovementPrediction, applyMovement, movementState } from '../src/multiplayer-movement.js';
import { SnapshotTimeline } from '../src/snapshot-timeline.js';

function hostedWorld() {
  const snapshot=captureWorld(createLocalWorld({name:'Multiplayer test',gameMode:'creative'}));
  const room=new HostedSimulation({snapshot,owner:'owner',ownerName:'Player1',key:'K7MX-P4DR',profiles:{},bans:{}});
  function join(id) {
    const messages=[];
    const player=room.connect(id,'Player1',packet=>messages.push(packet),()=>{});
    return {player,messages,send:packet=>room.receive(player,packet),chat:text=>room.receive(player,{type:'chat',text})};
  }
  return {room,join};
}

test('online targeting requires @ and resolves the quoted assigned name case-insensitively',()=>{
  const {room,join}=hostedWorld(), owner=join('owner'), guest=join('guest');
  assert.deepEqual(multiplayerCompletions('/speed @pla',owner.player,room.players),['/speed @Player1 ','/speed @"Player1 (2)" ']);
  assert.deepEqual(multiplayerCompletions('/speed ',guest.player,room.players),[]);
  owner.chat('/speed Player1 500');
  assert.equal(owner.messages.at(-1).text,'Use /speed @Player1 500');
  guest.chat('/speed @Player1 500');
  assert.match(guest.messages.at(-1).text,/permission/);
  owner.chat('/op @"Player1 (2)"');
  guest.chat('/speed @"PLAYER1 (2)" 500');
  assert.equal(guest.player.controller.settings.speed,500);
  assert.notEqual(owner.player.controller.settings.speed,500);
  owner.chat('/deop @"Player1 (2)"');
  assert.deepEqual(multiplayerCompletions('/speed ',guest.player,room.players),[]);
});

test('shared physics ticks once, and guest state survives owner disconnect and checkpoint',()=>{
  const {room,join}=hostedWorld(), owner=join('owner'), guest=join('guest');
  owner.chat('/give @Player1 stone 4');
  owner.chat('/give @"Player1 (2)" dirt 3');
  owner.chat('/summon pig ~2 ~ ~');
  assert.ok(room.world.mobs.entities.some(mob=>mob.definition.id==='pig'));
  const before=room.world.clock.dayTime;
  owner.send({type:'mode',mode:'menu'});
  for(let i=0;i<10;i++)room.tick();
  room.disconnect(owner.player);
  for(let i=0;i<10;i++)room.tick();
  assert.equal(room.world.clock.dayTime,before+20);
  assert.equal(guest.player.controller.inventory.slots[0].id,'dirt');
  const state=room.checkpoint();
  const saved=restoreWorld(state.snapshot);
  assert.equal(saved.controller.inventory.slots[0].id,'stone');
  room.disconnect(guest.player);
  const restarted=new HostedSimulation(state);
  const resumed=restarted.connect('guest','Player1',()=>{},()=>{});
  assert.equal(resumed.name,'Player1 (2)');
  assert.equal(resumed.controller.inventory.slots[0].count,3);
});


function movementRig(kind) {
  const world=createLocalWorld({gameMode:'creative'}).world;
  if(kind==='swim'||kind==='boat') {
    for(let x=-2;x<=2;x++)for(let z=-12;z<=3;z++)world.setBlock(x,4,z,'water');
  }
  const controller=new MovementController(world,{shared:true});
  controller.setGameMode('creative');
  if(kind==='swim')controller.teleport({x:.5,y:4.15,z:.5});
  if(kind==='boat') {
    world.boats.load([{id:1,wood:'oak',x:.5,y:4.75,z:.5,yaw:0}]);
    assert.ok(world.boats.board([...world.boats.entities][0],controller));
  }
  return {world,controller};
}

test('prediction replays the unacknowledged ticks without a backward correction from packet age',()=>{
  for(const kind of ['walk','sprint','jump','fly','swim','boat']){
    const authority=movementRig(kind),client=movementRig(kind);
    const prediction=new MovementPrediction(client.controller),delayed=[];
    const envelope=ack=>({state:movementState(authority.controller),epoch:'start',ack});
    prediction.reconcile(envelope(0),0);
    prediction.input.key('KeyW',true);
    if(kind==='sprint')prediction.input.key('KeyR',true);
    if(kind==='jump'||kind==='swim')prediction.input.key('Space',true);
    if(kind==='fly')for (const down of [true,false,true,false])prediction.input.key('Space',down);
    let maxQueue=0,swam=false;
    for(let tick=1;tick<=80;tick++){
      if(kind==='boat'&&tick===5)prediction.input.key('KeyD',true);
      if(kind==='boat'&&tick===15)prediction.input.key('KeyD',false);
      if(kind==='jump'&&tick===8)prediction.input.key('Space',false);
      if(kind==='fly'&&tick===10)prediction.input.key('Space',true);
      if(kind==='fly'&&tick===24)prediction.input.key('Space',false);
      prediction.step(MOVEMENT.fixedStep,0,0,command=>{
        authority.controller.update(.05,applyMovement(authority.controller,command));
        if(kind==='boat'&&authority.controller.player.riding)authority.world.boats.tick();
        if(tick%2===0){
          const last=delayed.at(-1)?.at??0;
          delayed.push({at:Math.max(last,tick+(tick<30?2:tick%6===0?3:1)),packet:envelope(command[0])});
        }
        return true;
      });
      while(delayed[0]?.at<=tick)prediction.reconcile(delayed.shift().packet,tick*50);
      maxQueue=Math.max(maxQueue,prediction.pending.length);
      swam||=Boolean(client.controller.player.inWater);
      assert.ok(Math.abs(client.controller.player.x-authority.controller.player.x)<1e-8,kind+' x');
      assert.ok(Math.abs(client.controller.player.y-authority.controller.player.y)<1e-8,kind+' y');
      assert.ok(Math.abs(client.controller.player.z-authority.controller.player.z)<1e-8,kind+' z');
    }
    assert.ok(maxQueue<=5);
    assert.equal(prediction.corrections,0,kind+' corrections');
    assert.equal(prediction.hardCorrections,0,kind+' hard corrections');
    assert.ok(client.controller.player.z<.4,kind+' moved');
    if(kind==='fly')assert.ok(client.controller.player.flying);
    if(kind==='jump')assert.ok(client.controller.player.jumpCount);
    if(kind==='swim')assert.ok(swam,'the route exercised swimming physics');
  }
});

test('the server applies one numbered movement command per tick and bounds stale input',()=>{
  const {room,join}=hostedWorld(),owner=join('owner');
  const {player}=owner, y=player.controller.player.y;
  owner.send({type:'mode',mode:'playing'});
  for(let seq=1;seq<=20;seq++)
    owner.send({type:'move',epoch:player.epoch,command:[seq,1,0,0,[]]});
  assert.equal(player.ack,0);
  assert.equal(player.queue.length,8);
  room.tick();
  assert.equal(player.ack,13);
  assert.equal(player.controller.totalSteps,1);
  assert.equal(player.controller.player.y,y);
  for(let i=0;i<12;i++)room.tick();
  assert.equal(player.ack,20);
  assert.equal(player.controller.heldKeys.size,0);
  owner.send({type:'mode',mode:'background'});
  const time=room.world.clock.dayTime;
  const packets=owner.messages.length;
  for(let i=0;i<20;i++)room.tick();
  assert.equal(room.world.clock.dayTime,time+20);
  assert.equal(owner.messages.length,packets);
  owner.send({type:'mode',mode:'ready'});
  owner.send({type:'sync'});
  assert.equal(owner.messages.at(-1).type,'welcome');
  assert.equal(owner.messages.at(-1).key,'K7MX-P4DR');
});

test('renaming retains identity, operator and saved inventory, and cannot evade a ban',()=>{
  const {room,join}=hostedWorld(),owner=join('owner'),guest=join('guest');
  owner.chat('/op @"Player1 (2)"');
  owner.chat('/give @"Player1 (2)" dirt 3');
  room.disconnect(guest.player);
  const renamed=room.connect('guest','Builder',()=>{},()=>{},{rename:true});
  assert.equal(renamed.id,'guest');
  assert.equal(renamed.name,'Builder');
  assert.equal(renamed.role,'operator');
  assert.equal(renamed.controller.inventory.slots[0].count,3);
  assert.ok(multiplayerCompletions('/speed @b',owner.player,room.players).includes('/speed @Builder '));
  owner.chat('/ban @Builder');
  assert.throws(()=>room.connect('guest','AnotherName',()=>{},()=>{},{rename:true}),/banned/);
  const state=room.checkpoint();state.key='ABC2-D34E';
  assert.throws(()=>new HostedSimulation(state).connect('guest','AnotherName',()=>{},()=>{},{rename:true}),/banned/);
});

test('remote interpolation advances monotonically on its server tick buffer and stops on a gap',()=>{
  const timeline=new SnapshotTimeline();
  let sample,last=0;
  for(let now=0;now<=1000;now+=10) {
    if(now%100===0)timeline.add({tick:now/50},now);
    sample=timeline.sample(now);
    const tick=sample.before.tick+(sample.after.tick-sample.before.tick)*sample.alpha;
    assert.ok(now===0||tick>=last);
    last=tick;
  }
  assert.ok(last>=16&&last<19);
  for(let now=1010;now<=1700;now+=10)sample=timeline.sample(now);
  assert.equal(sample.after.tick,20);
  assert.equal(sample.alpha,1);
});

test('a block-use press keeps its aim when an older movement input is still queued',()=>{
  const {room,join}=hostedWorld(),owner=join('owner');
  owner.chat('/give @Player1 dirt 8');
  owner.send({type:'mode',mode:'playing'});
  owner.send({type:'move',epoch:owner.player.epoch,command:[1,0,0,0,[]]});
  owner.send({type:'action',action:'use',down:true,yaw:0,pitch:-.95});
  owner.send({type:'action',action:'use',down:false,yaw:0,pitch:-.95});
  room.tick();
  assert.equal(room.world.blockIdAt(0,4,-1),'dirt');
});
