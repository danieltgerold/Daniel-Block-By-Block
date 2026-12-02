import assert from 'node:assert/strict';
import test from 'node:test';
import { HostedSimulation } from '../server/hosted-simulation.js';
import { createLocalWorld } from '../src/local-worlds.js';
import { captureWorld, restoreWorld } from '../src/world-save.js';
import { multiplayerCompletions } from '../src/multiplayer-commands.js';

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
