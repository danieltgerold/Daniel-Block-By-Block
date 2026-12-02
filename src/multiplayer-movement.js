import { MOVEMENT } from './movement.js';
import { tickHeldItemAnimation } from './player-animation.js';

export const MOVE_KEYS = ['KeyW','KeyS','KeyA','KeyD','Space','ShiftLeft','KeyR'];
export const MAX_COMMANDS = 32;
const bits = new Map(MOVE_KEYS.map((key,index)=>[key,1<<index]));
const horizontalBits = 15;
const edgeLimit = 20;
export const neutralCommand = (yaw=0,pitch=0) => [0,0,yaw,pitch,[]];
const fields = [
  'x','y','z','vx','vy','vz','grounded','sprinting','flying','speed','size','crouching','eyeOffset',
  'jumpCooldown','jumpTicks','jumpApex','jumpStartY','jumpInProgress','jumpCount','sprintImpulseCount','lastJump',
  'fovMultiplier','fallDistance','landingFallDistance','damageFallDistance','landingDamageDistance',
  'inWater','inLava','climbing','waterEntrySpeed',
];

export class MovementInput {
  mask = 0;
  edges = [];
  key(code, down) {
    const bit=bits.get(code);
    if (!bit || Boolean(this.mask&bit)===down) return;
    this.mask ^= bit;
    if(this.edges.length<edgeLimit) this.edges.push(down?bit:-bit);
  }
  clear() {this.mask=0;this.edges.length=0;}
  command(sequence,yaw,pitch) {return [sequence,this.mask,yaw,pitch,this.edges.splice(0)];}
}

export function validatedMovement(command) {
  if(!Array.isArray(command)||command.length!==5) return null;
  const [seq,mask,yaw,pitch,edges]=command;
  if(!Number.isSafeInteger(seq)||seq<=0||!Number.isInteger(mask)||mask<0||mask>127||
    !Number.isFinite(yaw)||!Number.isFinite(pitch)||!Array.isArray(edges)||edges.length>edgeLimit
    ||!edges.every(edge=>[1,2,4,8,16,32,64].includes(Math.abs(edge))&&typeof edge==='number')) return null;
  return [seq,mask,Math.atan2(Math.sin(yaw),Math.cos(yaw)),Math.max(-1.56,Math.min(1.56,pitch)),edges];
}

export function applyMovement(controller, command) {
  const [,mask,yaw,pitch,edges]=command;
  let taps=0;
  const edge = (key,down) => {
    if(down) {
      if(!controller.heldKeys.has(key)) {controller.keyDown(key);taps|=bits.get(key);}
    } else if(controller.heldKeys.has(key))controller.keyUp(key);
  };
  for(const signed of edges)edge(MOVE_KEYS[Math.log2(Math.abs(signed))],signed>0);
  for(const [key,bit] of bits)edge(key,Boolean(mask&bit));
  const controls=controller.readInput();
  const arrows=mask|(taps&horizontalBits);
  controls.forward=Number(Boolean(arrows&1))-Number(Boolean(arrows&2));
  controls.right=Number(Boolean(arrows&8))-Number(Boolean(arrows&4));
  return {...controls,yaw,pitch,jump:controls.jump||Boolean(taps&16),sprint:controls.sprint||Boolean(taps&64),
    forwardHeld:Boolean(arrows&1),backHeld:Boolean(arrows&2)};
}

export function movementState(controller) {
  const player=controller.player;
  return {
    body:Object.fromEntries(fields.map(field=>[field,player[field]]).filter(([,value])=>value!==undefined)),
    animation:{...player.animation},steps:controller.totalSteps,
    forward: Number.isFinite(controller.lastForwardPressTick)?controller.lastForwardPressTick:null,
    space: Number.isFinite(controller.lastSpacePressTick)?controller.lastSpacePressTick:null,
    mask: MOVE_KEYS.reduce((mask,key)=>mask|(controller.heldKeys.has(key)?bits.get(key):0),0),
    modifiers: controller.movementModifiers(),
    ride: controller.world?.boats?.predictionState(player.riding,controller),
  };
}

export function restoreMovement(controller,state) {
  const player=controller.player;
  Object.assign(player,state.body);
  player.animation={...state.animation};
  controller.totalSteps=state.steps;
  controller.lastForwardPressTick=state.forward??-Infinity;
  controller.lastSpacePressTick=state.space??-Infinity;
  controller.flightToggles=0;
  controller.sprintRequested=false;
  controller.heldKeys.clear();
  MOVE_KEYS.forEach((key,index)=>{if(state.mask&(1<<index))controller.heldKeys.add(key);});
  player.riding=state.ride ? controller.world.boats.predictedBoat(state.ride,controller) : null;
  controller.matchPreviousPose();
}

export class MovementPrediction {
  constructor(controller) {this.controller=controller;this.pending=[];this.sequence=0;this.epoch=null;}
  input=new MovementInput();
  corrections=0;
  hardCorrections=0;
  lastCorrection=0;
  step(frame, yaw, pitch, send) {
    if(this.epoch===null)return;
    const controller=this.controller;
    controller.accumulator+=frame;
    while(controller.accumulator+1e-9>=MOVEMENT.fixedStep && this.pending.length<MAX_COMMANDS) {
      const command=this.input.command(this.sequence+1,yaw,pitch);
      if(!send(command,this.epoch)){this.input.edges.unshift(...command[4]);break;}
      this.sequence++;
      this.pending.push(command);
      this.simulate(command);
      controller.reactions.tick();
      controller.particles?.step();
      controller.accumulator=Math.max(0,controller.accumulator-MOVEMENT.fixedStep);
    }
    controller.accumulator=Math.min(controller.accumulator,MOVEMENT.fixedStep);
  }
  simulate(command) {
    const controller=this.controller;
    const motion=applyMovement(controller,command);
    controller.movementStep(motion,true,this.modifiers,{ prediction:true });
    tickHeldItemAnimation(controller.player.animation,controller.inventory.mainHand,controller.inventory.offhand);
    controller.totalSteps++;
  }
  reset() {
    this.input.clear();
    this.epoch=null;this.sequence=0;this.pending.length=0;this.offset=null;
    this.controller.accumulator=0;
  }
  reconcile({state,ack,epoch},now) {
    const controller=this.controller, player=controller.player;
    const nextRide=state.ride?.id??null, oldRide=player.riding?.id??null;
    const reset=this.epoch!==epoch;
    const transition=nextRide!==oldRide;
    const before={x:player.x,y:player.y,z:player.z},previous=controller.previous;
    if(reset) {
      this.pending.length=0;
      this.sequence=Math.max(this.sequence,ack);
      this.epoch=epoch;
    } else this.pending=this.pending.filter(command=>command[0]>ack);
    restoreMovement(controller,state);
    this.modifiers=state.modifiers;
    if(!reset) for(const cmd of this.pending)this.simulate(cmd);
    const dx=before.x-player.x,dy=before.y-player.y,dz=before.z-player.z;
    const distance=Math.hypot(dx,dy,dz);
    this.lastCorrection=reset?0:distance;
    if(reset || transition || distance>2.5) {
      if(!reset&&distance>2.5)this.hardCorrections++;
      this.offset=null;
      controller.matchPreviousPose();
      return;
    }
    if(distance<.002){if(!this.pending.length)controller.previous=previous;return;}
    this.corrections++;
    const current=this.visualOffset(now);
    this.offset={x:dx+current.x,y:dy+current.y,z:dz+current.z,time:now};
  }
  visualOffset(now) {
    if(!this.offset)return {x:0,y:0,z:0};
    const weight=Math.max(0,1-(now-this.offset.time)/120);
    return {x:this.offset.x*weight,y:this.offset.y*weight,z:this.offset.z*weight};
  }
}
