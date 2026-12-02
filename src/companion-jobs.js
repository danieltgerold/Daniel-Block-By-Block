import { BLOCK_TYPES, blockDrops } from './block-types.js';
import { canHarvest, miningProgress, sameBreakingTarget } from './breaking-properties.js';
import { ITEMS, OFFHAND, STORAGE } from './inventory.js';
import { moveLivingMob } from './living-movement.js';
import { guardMobTravel } from './mob-navigation.js';
import { clearShortcut, planPath, steerRoute, tickGroundMob } from './pig.js';
import { angleDifference } from './player-animation.js';
import { remainingDurability, sameStack } from './stack-data.js';
import { miningWearCost } from './tool-use.js';

const RANGE = 16, REACH = 3.5, WORK_LIMIT = 2400, WAIT_LIMIT = 160;
const CALM_TICKS = 1200, HURT_CHAT_COOLDOWN = 60, ANGER_LIMIT = 3;
const hurtLines = {
  jenny: ['Hey. I was doing you a favor. Stop hitting me.', 'That hurt. Stop, please.', 'Enough. Stop hitting me. I need some space.'],
  verity: ['Stop hitting me. I’m mad, and the next job will cost extra.', 'Stop. The price just went up.', 'Stop hitting me. I’m done taking jobs until I cool off.'],
};
const common = ['carrot', 'bread', 'stick'];
const at = ({ x,y,z }) => ({ x,y,z });
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const center = b => ({ x:b.x+.5,y:b.y+.5,z:b.z+.5 });
const key = b => [b.x,b.y,b.z].join(',');
const count = (cargo, id) => cargo.reduce((n,s) => n + (id === null || s.id === id ? s.count : 0), 0);
const logId = id => id.endsWith('.log') && !id.includes('.stripped.');
const name = id => id === 'wood' ? 'tree logs' : ITEMS.get(id)?.name ?? BLOCK_TYPES.get(id)?.name ?? id;
const tools = () => [...ITEMS.values()].filter(item => item.tool);
const paymentText = payment => payment ? `${payment.count} × ${name(payment.id)}` : 'free';
const coordinateText = position => [position.x,position.y,position.z].map(n => Number(n.toFixed(1))).join(', ');
const workText = job => `${job.quantity} ${name(job.id)}${job.intent === 'break' ? ' blocks' : ''}`;
const requestedWork = order => order.tasks ? order.tasks.map(workText).join(' and ') : workText(order);
const progressRows = job => job.tasks?.map(({id,intent,quantity,done},i) => ({ id,intent,quantity,done:i === job.taskIndex ? job.done : done ?? 0 }));
const progressText = job => progressRows(job)?.map(task => `${task.done} of ${workText(task)}`).join(' and ') ?? `${job.done} of ${workText(job)}`;
const isExchange = offer => offer?.intent === 'trade' || offer?.intent === 'drop';
const savedJobFields = ['intent','id','quantity','done','goal','origin','meeting','mode','pileId','taskIndex',
  'deadline','result','reason','byHand','waitForPlan','needsTool','askedForTool','keepLoan','cargo','loan','payment'];
const savedPosition = value => value && [value.x,value.y,value.z].every(Number.isFinite);
const workIsValid = work => work && ['gather','break','pickup'].includes(work.intent)
  && (work.intent==='break' ? BLOCK_TYPES.has(work.id) : ITEMS.has(work.id)||work.id==='wood')
  && Number.isSafeInteger(work.quantity) && work.quantity>0 && Number.isSafeInteger(work.done) && work.done>=0;
const savedAim = block => block ? {...at(block),id:block.id,state:block.state} : null;
const matchingDrops = (j,id) => j.id === 'wood' ? logId(id) : j.id === id;
export const isCompanion = mob => Boolean(mob?.definition?.companion);

function harvestMatches(block, id, tool) {
  if (block.definition.unbreakable || !canHarvest(block.definition, tool)) return false;
  if (id === 'wood') return logId(block.id);
  return [.02,.5,.98].some(value => blockDrops(block, { gameMode:'survival', toolDefinition:tool, random:() => value })
    .some(stack => stack.id === id));
}

function eligibleBlock(job, block) {
  if (!block || !block.definition.solid && !block.definition.selectable) return false;
  return job.intent === 'break'
    ? block.id === job.id && (!block.definition.unbreakable || job.mode === 'creative')
    : !block.definition.unbreakable;
}

function canWork(job, block, tool) {
  return eligibleBlock(job,block) && (job.intent === 'break' || harvestMatches(block,job.id,tool));
}

function providerCheck(job) {
  const cache = new Map();
  const available = tools();
  return block => {
    if (!eligibleBlock(job,block)) return false;
    if (job.intent === 'break') return true;
    const signature = block.id + JSON.stringify(block.state);
    if (!cache.has(signature)) cache.set(signature, canWork(job,block)
      || available.some(tool => canWork(job,block,tool)));
    return cache.get(signature);
  };
}

function inTree(world, block) {
  if (!logId(block.id) || block.state.axis !== 'y') return false;
  const leaves = block.id.replace(/\.log$/, '.leaves');
  for (let y = block.y; y <= block.y + 32; y++) {
    const trunk = world.blockAt(block.x,y,block.z);
    if (y !== block.y && trunk?.id !== block.id && world.blockIdAt(block.x,y-1,block.z) !== block.id) break;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const leaf = world.blockAt(block.x+dx,y,block.z+dz);
      if (leaf?.id === leaves && leaf.state.persistent === false) return true;
    }
  }
  return false;
}

function nearbyTargets(world, job, mob) {
  const { id,origin,aimed } = job;
  const provider = providerCheck(job), found = [], visited = new Set();
  if (aimed) return provider(aimed) ? [aimed] : [];
  const xyz = [origin.x,origin.y,origin.z].map(Math.floor);
  if (!xyz.every(Number.isSafeInteger)) return found;
  const [x0,y0,z0] = xyz;
  const consider = block => {
    if (!block || distance(origin,center(block)) > RANGE || !provider(block) || visited.has(key(block))) return;
    visited.add(key(block));
    const tree = inTree(world,block);
    if (id === 'wood' && !tree) return;
    found.push({ block, tree });
  };
  for (let cx = Math.floor((x0-RANGE)/16); cx <= Math.floor((x0+RANGE)/16); cx++) {
    for (let cz = Math.floor((z0-RANGE)/16); cz <= Math.floor((z0+RANGE)/16); cz++) {
      for (const entry of world.editsInChunk(cx,cz)) consider(world.blockAt(entry.x,entry.y,entry.z));
    }
  }
  for (let y = Math.max(y0-RANGE,world.baseY); y <= Math.min(y0+RANGE,world.topY-1); y++) {
    if (world.generator) {
      for (let x=x0-RANGE;x<=x0+RANGE;x++) for (let z=z0-RANGE;z<=z0+RANGE;z++) {
        const block = world.blockAt(x,y,z);
        if (block && distance(origin,center(block)) <= RANGE) consider(block);
      }
      continue;
    }
    const definition = BLOCK_TYPES.get(world.baseIdAt(y));
    if (!definition || !provider({ id:definition.id, definition, state:definition.defaultState })) continue;
    for (let x = x0-RANGE; x <= x0+RANGE; x++) for (let z = z0-RANGE; z <= z0+RANGE; z++) {
      consider(world.blockAt(x,y,z));
    }
  }
  found.sort((a,b) => Number(b.tree)-Number(a.tree) || distance(mob,center(a.block))-distance(mob,center(b.block)));
  return found.map(({ block }) => block);
}

function lookAt(mob, target) {
  const yaw = Math.atan2(mob.x-target.x,mob.z-target.z);
  mob.yaw += angleDifference(mob.yaw,yaw)*.35;
  mob.headYaw = angleDifference(mob.yaw,yaw);
  mob.headPitch = Math.atan2(target.y - (mob.y + mob.height*.82), Math.hypot(mob.x-target.x,mob.z-target.z));
}

function eye(mob) { return { x:mob.x,y:mob.y+mob.height*.82,z:mob.z }; }
function line(world, origin, target, reach, block = null) {
  const length = distance(origin,target);
  if (length > reach) return false;
  if (length < 1e-8) return !block;
  const ray = { x:target.x-origin.x,y:target.y-origin.y,z:target.z-origin.z };
  const hit = world.raycastRaw(origin,ray,length+.001,{ solidOnly:!block, collisionShapes:!block });
  return block ? Boolean(hit && key(hit) === key(block)) : !hit;
}
function visibleBlock(world, from, block) {
  for (const { min,max } of world.boxesFor(block,'selection')) {
    const target = { x:(min.x+max.x)/2,y:(min.y+max.y)/2,z:(min.z+max.z)/2 };
    if (line(world,eye(from),target,REACH,block)) return target;
  }
  return null;
}

function pauseMotion(mob, world) {
  if (mob.grounded && !mob.launched) mob.vx = mob.vz = 0;
  moveLivingMob(world,mob,{stepHeight:.6});
}
function walk(mob, system, target, goal, routeKey) {
  const { world,tickCount:tick } = system;
  if (mob.companionRoute !== routeKey) {
    mob.companionRoute = routeKey;
    mob.companionPlanAt = 0;
    mob.path.length = 0;
  }
  if (mob.grounded && !mob.launched && tick >= (mob.companionPlanAt ?? 0) && system.requestPath()) {
    const dx = target.x-mob.x, dz = target.z-mob.z, planar = Math.hypot(dx,dz);
    const ratio = Math.min(1,6/(planar||1));
    const local = { x:mob.x+dx*ratio,y:target.y,z:mob.z+dz*ratio };
    mob.path = clearShortcut(world,mob,local) && goal.score(local) > goal.score(mob)
      ? [local] : planPath(mob,world,goal);
    mob.routeStart = { x:mob.x,z:mob.z };
    mob.lookAheadAt = tick;
    mob.companionPlanAt = tick+12+mob.id%7;
  }
  const waypoint = steerRoute(mob,world,tick);
  if (mob.grounded && !mob.launched) {
    const dx = waypoint ? waypoint.x-mob.x : 0, dz = waypoint ? waypoint.z-mob.z : 0;
    const rate = Math.min(.65,.15/(Math.hypot(dx,dz)||1));
    mob.vx += (dx*rate-mob.vx)*.5;
    mob.vz += (dz*rate-mob.vz)*.5;
    if (waypoint) lookAt(mob,{ ...waypoint,y:waypoint.y+mob.height*.82 });
  }
  guardMobTravel(world,mob,tick);
  return moveLivingMob(world,mob,{stepHeight:.6});
}

function takePayment(inventory, payment, trade = false) {
  if (!payment) return null;
  const { id,count:needed } = payment;
  if (count(STORAGE.map(i => inventory.slots[i]).filter(Boolean),id) < needed + Number(!trade)) return null;
  let left = needed;
  const paid = [];
  for (let i = STORAGE.length-1; i >= 0 && left; i--) {
    const slot = STORAGE[i], stack = inventory.slots[slot];
    if (stack?.id !== id) continue;
    const n = Math.min(stack.count,left);
    if (trade) paid.push({ ...stack,count:n });
    stack.count -= n;
    left -= n;
    if (!stack.count) inventory.slots[slot] = null;
  }
  inventory.changed();
  return trade ? paid : { id,count:needed };
}

function pickupOptions(controller, origin, id) {
  const { origin:eye, direction } = controller.interactionRay(), options = [];
  for (const pile of controller.drops.piles) {
    if (distance(origin,pile) > RANGE || id && pile.item !== id) continue;
    const delta = { x:pile.x-eye.x, y:pile.y+.1-eye.y, z:pile.z-eye.z };
    const along = delta.x*direction.x + delta.y*direction.y + delta.z*direction.z;
    const aimed = along > 0 && Math.hypot(delta.x-along*direction.x,delta.y-along*direction.y,delta.z-along*direction.z) < .5
      && line(controller.world,eye,{ ...at(pile), y:pile.y+.1 },RANGE);
    options.push({ pile,aimed });
  }
  return options.sort((a,b) => Number(b.aimed)-Number(a.aimed) || distance(origin,a.pile)-distance(origin,b.pile));
}

export class CompanionJobs {
  constructor(world) { this.world = world; this.states = new WeakMap(); }
  state(mob) {
    if (!this.states.has(mob)) this.states.set(mob,{
      behavior:'wander', trust:0, anger:0, gifts:[], recovery:[], freeUsed:false,
      job:null, offer:null, revision:0, status:'',
    });
    return this.states.get(mob);
  }
  available(mob) { return isCompanion(mob) && mob.alive && this.world.mobs.entities.includes(mob); }
  hasWork(mob) { return Boolean(this.states.get(mob)?.job); }
  spare(payment) {
    const inventory = this.controller?.inventory;
    return inventory && count(STORAGE.map(i => inventory.slots[i]).filter(Boolean),payment.id) > payment.count;
  }
  report(mob, text) {
    this.state(mob).status = text;
    this.world.onCompanionMessage?.(mob,text);
  }
  anger(mob) {
    const state = this.state(mob), tick = this.world.mobs.tickCount;
    if (state.anger && tick >= state.calmAt) {
      const levels = 1 + Math.floor((tick-state.calmAt)/CALM_TICKS);
      state.anger = Math.max(0,state.anger-levels);
      state.calmAt += levels*CALM_TICKS;
    }
    return state.anger;
  }
  hurtByPlayer(mob) {
    if (!isCompanion(mob)) return;
    const state = this.state(mob), tick = this.world.mobs.tickCount;
    state.anger = Math.min(this.anger(mob)+1,ANGER_LIMIT);
    state.calmAt = tick+CALM_TICKS;
    if (state.offer) {
      state.offer = null;
      state.revision++;
      state.status = 'Ask for a new quote. My price changed.';
    }
    if (tick < (state.nextHurtLine ?? 0)) return;
    state.nextHurtLine = tick+HURT_CHAT_COOLDOWN;
    this.world.onCompanionMessage?.(mob,(hurtLines[mob.definition.id] ?? hurtLines.verity)[state.anger-1]);
  }
  minimum(mob, quantity) {
    const s = this.state(mob), anger = this.anger(mob);
    const base = quantity <= 4 && (!s.freeUsed || s.trust >= 2) ? 0
      : quantity >= 12 && s.trust < 2 && common.some(id => this.spare({id,count:2})) ? 2
      : Number(common.some(id => this.spare({id,count:1})));
    return base+anger;
  }
  usefulTool(job, block, item) {
    return (job.mode !== 'creative' || job.intent !== 'break')
      && canWork(job,block,item) && (!canWork(job,block) || miningProgress(block.definition,item) > miningProgress(block.definition));
  }
  ownedTool(mob, job, block) {
    return this.state(mob).gifts.filter(stack => {
      const item = ITEMS.get(stack.id);
      return item?.tool && remainingDurability(item,stack) > 0 && this.usefulTool(job,block,item);
    }).sort((a,b) => miningProgress(block.definition,ITEMS.get(b.id))-miningProgress(block.definition,ITEMS.get(a.id)))[0];
  }
  findTool(job, block, toolId = null) {
    if (!block) return null;
    const inv = this.controller.inventory;
    for (const slot of [inv.selected,OFFHAND,...STORAGE]) {
      const stack = inv.slots[slot], item = ITEMS.get(stack?.id);
      if (item?.tool && (!toolId || item.id === toolId) && remainingDurability(item,stack) > 0 && this.usefulTool(job,block,item)) return { slot,stack };
    }
    return null;
  }
  toolTerms(mob, job, block) {
    if (job.intent === 'pickup' || !block || job.mode === 'creative' && job.intent === 'break') return '';
    if (!job.goal && job.tool) return (job.tool.gift ? 'I’ll keep your ' : 'I’ll return your ') + name(job.tool.id)
      + (job.tool.gift ? ' as a gift.' : ' with its wear, if it survives.');
    if (job.byHand && canWork(job,block)) return 'I’ll mine by hand.';
    const owned = this.ownedTool(mob,job,block);
    if (owned) return 'I’ll use my ' + name(owned.id) + '.';
    const held = this.findTool(job,block)?.stack;
    if (canWork(job,block)) return held ? 'I can work by hand, or use your ' + name(held.id) + ' if you lend it.'
      : 'I can work by hand.';
    const first = tools().filter(tool => canWork(job,block,tool)).sort((a,b) => a.tool.level-b.tool.level)[0];
    return 'I need ' + (first ? name(first.id) + ' or an equivalent or better tool' : 'a suitable tool')
      + (held ? '. You have a ' + name(held.id) + ' I can borrow.' : '.');
  }
  quote(mob, offer, prefix = '') {
    if (isExchange(offer)) {
      if (offer.intent === 'trade' && !offer.payment) return `What would you trade for ${workText(offer)}?`;
      const action = offer.intent === 'drop' ? 'drop' : 'give you';
      return `I can ${action} ${workText(offer)} for ${paymentText(offer.payment)}. Say “deal” if that works for you.`;
    }
    const verb = offer.intent === 'break' ? 'break' : offer.intent === 'pickup' ? 'pick up' : 'bring back';
    return [prefix,`I’ll ${verb} ${requestedWork(offer)} for ${paymentText(offer.payment)}. We’ll meet here at ${coordinateText(offer.meeting)}.`,
      this.toolTerms(mob,offer,offer.candidates?.[0]),'Say “deal” to start.'].filter(Boolean).join(' ');
  }
  plan(mob, intent, id, quantity, aimed) {
    const c = this.controller, origin = at(c.player), mode = c.gameMode;
    let prefix = '';
    const pile = intent === 'pickup' ? pickupOptions(c,origin,id)[0]?.pile : null;
    if (intent === 'pickup' && !pile) return { error:'I don’t see a matching dropped stack nearby.' };
    id ??= pile?.item ?? aimed?.id;
    if (intent === 'break' ? !BLOCK_TYPES.has(id) : !ITEMS.has(id) && id !== 'wood') return { error:'Which block or item should I look for?' };
    if (intent === 'break' && BLOCK_TYPES.get(id).unbreakable && mode !== 'creative') return { error:`I can only break ${name(id)} in Creative mode.` };
    if (aimed && intent === 'break' && aimed.id !== id) return { error:'Which block do you mean? Look at it when you open the conversation, or name a block to search for.' };
    quantity ??= aimed ? 1 : pile ? Math.min(16,Number(pile.count)) : 4;
    if (!Number.isSafeInteger(quantity) || quantity < 1) return { error:'How many? Give me a positive whole number.' };
    const offer = { intent,id,quantity,origin,mode,aimed,meeting:at(mob),pileId:pile?.id };
    if (intent !== 'pickup') {
      offer.candidates = nearbyTargets(this.world,offer,mob);
      if (!offer.candidates.length && intent === 'gather' && id === 'stone' && !aimed) {
        offer.id = 'cobblestone';
        offer.candidates = nearbyTargets(this.world,offer,mob);
        prefix = 'Mining stone with our tools gives cobblestone. Smelt it for stone.';
      }
      if (!offer.candidates.length) return { error:prefix ? prefix + ' I couldn’t find any nearby stone.' :
        id === 'wood' ? 'I don’t see any nearby trees. Try asking for a specific kind of log, or ask me to drop one.' :
        `I couldn’t find ${name(id)} nearby.` };
    }
    return { offer,prefix };
  }
  propose(mob, intent, id, quantity, { aimed = null, items = null } = {}) {
    const s = this.state(mob);
    if (s.job?.goal === 'ready' && !s.job.cargo.length && !s.job.loan) { s.job = null; s.revision++; }
    if (s.job) return this.describe(mob,true) + ' Ask me to finish or cancel this job before starting another.';
    if (this.anger(mob) >= ANGER_LIMIT) return 'I’m too upset to take a job. Give me a minute.';
    const requests = items ?? [{ id,quantity }];
    const available = [], notes = [];
    for (const item of requests) {
      const result = this.plan(mob,intent,item.id,item.quantity,aimed);
      if (result.offer) available.push(result.offer);
      if (result.error || result.prefix) notes.push(result.error || result.prefix);
    }
    if (!available.length) return notes.join(' ');
    const offer = { ...available[0] };
    if (available.length > 1) {
      offer.tasks = available;
      offer.quantity = available.reduce((total,task) => total+task.quantity,0);
      if (!Number.isSafeInteger(offer.quantity)) return 'That order is too large. How about a smaller trip?';
    }
    const minimum = this.minimum(mob,offer.quantity);
    const idToPay = common.find(id => this.spare({id,count:minimum}));
    if (minimum && !idToPay) return `I need ${minimum} bread, carrots, or sticks, with one left for you.`;
    offer.payment = minimum ? { id:idToPay,count:minimum } : null;
    s.offer = offer;
    s.revision++;
    if (!offer.payment && !offer.tool) return [...notes,this.accept(mob,offer,true)].join(' ');
    return this.quote(mob,offer,notes.join(' '));
  }
  proposeExchange(mob, action) {
    const s = this.state(mob), { intent,itemId:id } = action;
    const quantity = action.quantity ?? 1;
    if (!ITEMS.has(id) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 64) {
      return 'Tell me which item you want and how many, from one to 64.';
    }
    if (this.anger(mob) >= ANGER_LIMIT) return 'Give me a minute to cool off before we make a deal.';
    const minimum = this.minimum(mob,quantity);
    const payment = action.payment ?? (intent === 'drop' && minimum ?
      { id:common.find(id => this.spare({id,count:minimum})) ?? 'stick', count:minimum } : null);
    if (payment && (!ITEMS.has(payment.id) || !Number.isSafeInteger(payment.count) || payment.count < 1)) {
      return 'What would you like to offer in exchange?';
    }
    const offer = s.offer = { intent,id,quantity,payment };
    s.revision++;
    if (intent === 'drop' && !payment) return this.accept(mob,offer,true);
    return this.quote(mob,offer);
  }
  finishExchange(mob, offer) {
    const s = this.state(mob), c = this.controller;
    if (offer.intent === 'trade' && !offer.payment) return this.quote(mob,offer);
    const paid = offer.payment ? takePayment(c.inventory,offer.payment,true) : [];
    if (!paid) return `I don’t see ${paymentText(offer.payment)} in your inventory anymore. Try another offer.`;
    s.offer = null;
    s.gifts.push(...paid);
    if (paid.length) s.trust++;
    else s.freeUsed = true;
    s.revision++;
    const location = { x:mob.x,y:mob.y+.25,z:mob.z };
    const onGround = offer.intent === 'drop' ? offer.quantity : Number(c.inventory.insert(offer.id,offer.quantity));
    if (onGround) this.world.emitDrop({ id:offer.id,count:onGround },location);
    if (offer.intent === 'drop') return `Here you go. I dropped ${workText(offer)} right here.`;
    return `Thanks for the ${paymentText(offer.payment)}. Here’s ${workText(offer)}.`
      + (onGround ? ` I put ${onGround} on the ground because your inventory is full.` : '');
  }
  counter(mob, action) {
    const s = this.state(mob), offer = s.offer;
    if (!offer) return 'Which offer are we changing?';
    if (isExchange(offer)) {
      const quantity = action.half ? Math.max(1,Math.floor(offer.quantity/2)) : action.quantity ?? offer.quantity;
      return this.proposeExchange(mob,{ intent:offer.intent,itemId:offer.id,quantity,payment:action.payment ?? offer.payment });
    }
    if (offer.tasks && action.quantity !== null && action.quantity !== undefined) {
      return `Which amount should change? The offer is for ${requestedWork(offer)}. You can restate the quantities you want.`;
    }
    const tasks = offer.tasks && action.half
      ? offer.tasks.map(task => ({...task,quantity:Math.max(1,Math.floor(task.quantity/2))})) : offer.tasks;
    const quantity = tasks ? tasks.reduce((total,task) => total+task.quantity,0)
      : action.half ? Math.max(1,Math.floor(offer.quantity/2)) : action.quantity ?? offer.quantity;
    if (!Number.isSafeInteger(quantity) || quantity < 1) return 'How many should I work on?';
    const minimum = this.minimum(mob,quantity);
    let payment = action.payment ?? offer.payment;
    if (!action.payment && !action.half && quantity !== offer.quantity) {
      const id = [offer.payment?.id,...common].find(id => id && this.spare({id,count:minimum}));
      payment = minimum ? { id,count:minimum } : null;
    }
    if (minimum && !payment?.id) return `I need ${minimum} bread, carrots, or sticks, with one left for you.`;
    if (payment && !common.includes(payment.id)) return 'I take bread, carrots, or sticks.';
    if ((payment?.count ?? 0) < minimum) return `For ${quantity}, I need at least ${minimum} bread, carrots, or sticks.`;
    if (payment && !this.spare(payment)) return 'You’ll need enough for the payment and one left over.';
    if (quantity === offer.quantity && !action.payment && !action.half) return this.quote(mob,offer);
    s.offer = { ...offer,quantity,payment,tasks };
    s.revision++;
    return this.quote(mob,s.offer,mob.definition.id === 'jenny' ? 'That works for me.' : 'That covers the work.');
  }
  accept(mob, offer, immediate = false) {
    const s = this.state(mob), c = this.controller;
    if (!offer || s.offer !== offer || c.vitals.dead) return s.job ? this.describe(mob,true) : 'Which offer are you accepting?';
    if (isExchange(offer)) return this.anger(mob) >= ANGER_LIMIT ? 'I need time to cool off.' : this.finishExchange(mob,offer);
    if (s.job) return this.describe(mob,true);
    if (offer.mode === 'creative' && offer.intent === 'break' && c.gameMode !== 'creative') return 'Switch back to Creative or ask for a new quote.';
    if (this.anger(mob) >= ANGER_LIMIT) return 'I need time to cool off.';
    const block = offer.candidates?.find(b => sameBreakingTarget(b,this.world.blockAt(b.x,b.y,b.z)));
    if (offer.intent !== 'pickup' && !block) return 'Those blocks are gone. Ask for a new quote.';
    if (offer.intent === 'pickup' && !pickupOptions(c,offer.origin,offer.id).length) return 'Those drops are gone. Ask for a new quote.';
    const chosen = offer.tool && this.findTool(offer,block,offer.tool.id);
    if (offer.tool && !chosen) return 'I can’t find the tool we agreed on in your inventory.';
    if (offer.payment && !this.spare(offer.payment)) return 'You no longer have the agreed payment to spare.';
    const payment = takePayment(c.inventory,offer.payment);
    if (offer.payment && !payment) return 'You no longer have the agreed payment to spare.';
    const job = s.job = { ...offer,payment,cargo:[],done:0,goal:'work',target:null,
      index:0,deadline:this.world.mobs.tickCount+WORK_LIMIT,progress:0 };
    if (offer.tasks) {
      job.tasks = offer.tasks.map(task => ({ ...task,done:0 }));
      job.taskIndex = 0;
      job.quantity = job.tasks[0].quantity;
    }
    if (chosen) this.takeTool(job,chosen,offer.tool.gift);
    if (offer.quantity <= 4) s.freeUsed = true;
    s.offer = null;
    s.revision++;
    const start = immediate ? mob.definition.id === 'jenny' ? 'Sure, I’ll get started on' : 'I’ll get'
      : 'Deal. I’ll get started on';
    const work = job.intent === 'break' ? 'breaking ' : job.intent === 'pickup' ? 'picking up ' : '';
    return `${start} ${work}${requestedWork(offer)}. ${this.toolTerms(mob,offer,block)}`.trim();
  }
  takeTool(job, chosen, gift) {
    const inv = this.controller.inventory;
    job.loan = chosen.stack;
    job.keepLoan = gift;
    job.needsTool = job.askedForTool = job.byHand = job.waitForPlan = false;
    job.progress = 0;
    job.deadline = this.world.mobs.tickCount+WORK_LIMIT;
    inv.slots[chosen.slot] = null;
    inv.changed();
  }
  lend(mob, action) {
    const s = this.state(mob), job = s.job ?? s.offer;
    if (!job && action.toolTerms === 'gift' && action.toolId) {
      const inv = this.controller.inventory;
      const slot = [inv.selected,OFFHAND,...STORAGE].find(i => inv.slots[i]?.id === action.toolId);
      if (slot === undefined) return 'I don’t see that tool in your inventory.';
      const stack = inv.slots[slot];
      inv.slots[slot] = null; inv.changed();
      s.gifts.push(stack); s.trust++; s.revision++;
      return `Thanks for the ${name(stack.id)}. I’ll put it to work.`;
    }
    if (!job || job.goal && job.goal !== 'work' || job.intent === 'pickup' || isExchange(job)) return 'Which mining job is that tool for?';
    const block = job.target ?? job.candidates?.[job.index ?? 0];
    if (job.loan && (!block || this.usefulTool(job,block,ITEMS.get(job.loan.id)))) {
      return `I’m already using your ${name(job.loan.id)}. It’s ${job.keepLoan ? 'a gift' : 'still a loan'}.`;
    }
    const chosen = this.findTool(job,block,action.toolId);
    if (!chosen) return 'I don’t see that tool in your inventory, or it isn’t useful for this block.';
    const gift = action.toolTerms === 'gift';
    if (s.job) {
      if (job.loan) {
        if (job.keepLoan) s.gifts.push(job.loan);
        else this.addCargo(job,job.loan);
      }
      this.takeTool(job,chosen,gift);
      s.revision++;
      return gift ? `Thank you for the ${name(chosen.stack.id)}. I’ll use it on the job.` :
        `I’ll use your ${name(chosen.stack.id)} and return it with its wear if it survives.`;
    }
    s.offer = { ...job,byHand:false,tool:{id:chosen.stack.id,gift} };
    s.revision++;
    return this.quote(mob,s.offer);
  }
  toolOwnership(mob, gift) {
    const s = this.state(mob), job = s.job;
    if (job?.loan) {
      job.keepLoan = gift;
      s.revision++;
      return gift ? `Thanks. I’ll keep the ${name(job.loan.id)} when the job is settled.` :
        `Of course. The ${name(job.loan.id)} is a loan, and I’ll give it back.`;
    }
    if (s.offer?.tool) {
      s.offer = { ...s.offer,tool:{...s.offer.tool,gift} };
      s.revision++;
      return this.quote(mob,s.offer);
    }
    return 'I’m not carrying a loaned tool. Which tool do you mean?';
  }
  byHand(mob) {
    const s = this.state(mob), job = s.job ?? s.offer;
    const block = job?.target ?? job?.candidates?.[job.index ?? 0];
    if (!block || job.goal && job.goal !== 'work') return 'Which mining job should I do by hand?';
    if (!canWork(job,block)) return this.toolTerms(mob,job,block);
    if (s.job) {
      job.byHand = true; job.needsTool = job.askedForTool = job.waitForPlan = false; job.progress = 0;
      job.deadline = this.world.mobs.tickCount+WORK_LIMIT;
      s.revision++;
      return 'I’ll work by hand. Any loaned tool stays with me until collection.';
    }
    s.offer = { ...job,byHand:true,tool:null };
    s.revision++;
    return this.quote(mob,s.offer);
  }
  describe(mob, jobOnly = false) {
    const s = this.state(mob), job = s.job;
    if (s.offer && !jobOnly) return 'Pending offer · ' + requestedWork(s.offer);
    if (!job) return s.recovery.length ? 'I’m holding items for you. Ask to collect them.' : s.status;
    const progress = progressText(job);
    if (job.goal === 'ready') return job.result + ' Ask me to hand over what I have.';
    if (job.goal === 'return') return `I finished ${progress} and I’m heading back to our meeting spot.`;
    if (job.waitForPlan) return `I’ve finished ${progress}. Lend me a replacement or tell me to work by hand.`;
    if (job.needsTool) return `I’ve finished ${progress}. ${this.toolTerms(mob,job,job.target)}`;
    return job.tasks ? `I’m working on ${name(job.id)} now. So far I have ${progress}.`
      : mob.definition.id === 'jenny' ? `I’m still on it. I have ${progress} so far.` : `${progress} so far. Still working.`;
  }
  respond(mob, action, aimed) {
    if (!this.available(mob) || this.controller.vitals.dead) return '';
    const s = this.state(mob);
    switch (action.intent) {
      case 'gather': case 'break': case 'pickup':
        if (action.aimed && !aimed) return 'Which block do you mean? Name it, or look at it when you open the conversation.';
        return this.propose(mob,action.intent,action.itemId,action.quantity,{ aimed:action.aimed ? aimed : null,items:action.items });
      case 'trade': case 'drop': return this.proposeExchange(mob,action);
      case 'counter': return this.counter(mob,action);
      case 'accept': return this.accept(mob,s.offer);
      case 'decline':
        if (!s.offer) return 'There’s no pending offer. Do you want me to cancel the job?';
        s.offer = null; s.revision++;
        return 'All right. I’ll drop the offer.';
      case 'lend': return this.lend(mob,action);
      case 'gift': {
        if (!action.payment || !common.includes(action.payment.id)) return 'What would you like to give me?';
        const gift = takePayment(this.controller.inventory,action.payment);
        if (!gift) return 'You’ll need enough to give that and still keep one.';
        s.gifts.push(gift); s.trust++; s.revision++;
        return `Thanks for the ${paymentText(gift)}.`;
      }
      case 'toolOwnership': return this.toolOwnership(mob,action.toolTerms === 'gift');
      case 'byHand': return this.byHand(mob);
      case 'status': return s.job ? this.describe(mob,true) : s.offer ? this.quote(mob,s.offer) : this.describe(mob) || 'I don’t have a job right now.';
      case 'collect': return this.collect(mob,action.itemId);
      case 'cancel':
        if (!s.job) {
          if (s.offer) { s.offer = null; s.revision++; return 'Offer canceled.'; }
          return 'I don’t have a job to cancel.';
        }
        if (s.job.goal === 'work') this.beginReturn(mob,s.job,'I stopped as requested.');
        return this.describe(mob);
      case 'follow': case 'stay':
        if (s.job) return 'I need to finish or settle the current job first.';
        s.offer = null; s.behavior = action.intent; s.revision++;
        mob.companionRoute = null; mob.path.length = 0;
        return action.intent === 'follow' ? 'I’ll follow you.' : 'I’ll stay here.';
      default: return action.reply;
    }
  }
  context(mob) {
    const s = this.state(mob), j = s.job, o = s.offer;
    return {
      offer:o && { intent:o.intent,id:o.id,quantity:o.quantity,payment:o.payment,
        items:o.tasks?.map(({id,quantity}) => ({id,quantity})),
        tool:o.tool ?? null, toolNeeded:this.toolTerms(mob,o,o.candidates?.[0]) },
      job:j && { intent:j.intent,id:j.id,quantity:j.quantity,done:j.done,phase:j.goal,
        items:progressRows(j)?.map(({id,quantity,done}) => ({id,quantity,done})),
        toolNeeded:j.needsTool ? this.toolTerms(mob,j,j.target) : null, loan:j.loan?.id ?? null, keepLoan:!!j.keepLoan },
      recovery:s.recovery.length > 0,
    };
  }
  addCargo(job, stack) {
    const existing = job.cargo.find(item => sameStack(item,stack));
    if (existing) existing.count += stack.count;
    else job.cargo.push({ ...stack });
  }
  death(mob) {
    if (!isCompanion(mob)) return;
    const s = this.state(mob), j = s.job;
    const cargo = [...s.gifts,...s.recovery,...(j?.cargo ?? []),j?.loan,j?.payment];
    s.gifts = []; s.recovery = []; s.job = s.offer = null; s.revision++;
    mob.companionSwing = 0;
    for (const stack of cargo.filter(Boolean)) this.world.emitDrop(stack,{ x:mob.x,y:mob.y+.2,z:mob.z });
  }
  snapshot(mob) {
    if (!isCompanion(mob)) return undefined;
    const s = this.state(mob), j = s.job;
    const job=j ? Object.fromEntries(savedJobFields.filter(key=>Object.hasOwn(j,key)).map(key=>[key,j[key]])) : null;
    if(job){
      job.aimed=savedAim(j.aimed);
      if(j.tasks)job.tasks=j.tasks.map(({id,intent,quantity,done,aimed})=>({id,intent,quantity,done,aimed:savedAim(aimed)}));
    }
    return structuredClone({gifts:s.gifts,recovery:s.recovery,job,behavior:s.behavior,
      trust:s.trust,anger:s.anger,calmAt:s.calmAt,freeUsed:s.freeUsed});
  }
  restore(mob, data) {
    if (!isCompanion(mob) || !data) return;
    const valid = stacks => Array.isArray(stacks) ? stacks.filter(s => ITEMS.has(s?.id) && Number.isSafeInteger(s.count) && s.count > 0).map(stack=>({...stack})) : [];
    const s=this.state(mob), j=data.job;
    Object.assign(s,{gifts:valid(data.gifts),recovery:valid(data.recovery),
      behavior:['wander','stay','follow'].includes(data.behavior)?data.behavior:'wander',
      trust:Number.isFinite(data.trust)?data.trust:0, anger:Number.isFinite(data.anger)?data.anger:0,
      calmAt:Number.isFinite(data.calmAt)?data.calmAt:0, freeUsed:data.freeUsed===true});
    if (!j) return;
    const tasksValid=j.tasks===undefined || Array.isArray(j.tasks) && j.tasks.every(workIsValid)
      && Number.isSafeInteger(j.taskIndex) && j.taskIndex>=0 && j.taskIndex<j.tasks.length;
    if (!workIsValid(j) || !tasksValid || !['work','return','ready'].includes(j.goal)
      || !savedPosition(j.origin) || !savedPosition(j.meeting)) {
      s.recovery.push(...valid(j.cargo),...valid([j.loan,j.payment]));
      return;
    }
    const job=Object.fromEntries(savedJobFields.filter(key=>Object.hasOwn(j,key)).map(key=>[key,j[key]]));
    Object.assign(job,{cargo:valid(j.cargo),loan:valid([j.loan])[0]??null,payment:valid([j.payment])[0]??null,
      aimed:savedPosition(j.aimed)?j.aimed:null,target:null,index:0,progress:0,wait:0,
      deadline:Number.isSafeInteger(j.deadline)?j.deadline:this.world.mobs.tickCount+WORK_LIMIT});
    if(j.tasks)job.tasks=j.tasks.map(({id,intent,quantity,done,aimed})=>({id,intent,quantity,done,aimed}));
    s.job=job;
  }
  collect(mob, itemId = null) {
    const s = this.state(mob), j = s.job, c = this.controller;
    const matches = id => itemId === null || itemId === id || matchingDrops({ id:itemId },id);
    if (j && j.goal !== 'ready') {
      const requested = j.tasks ?? [j];
      if (itemId && !requested.some(task => matches(task.id) || task.id === 'wood' && logId(itemId)) && !matches(j.loan?.id ?? '')) {
        return `I haven’t been gathering ${name(itemId)}. ${this.describe(mob,true)}`;
      }
      return this.describe(mob,true);
    }
    if (!j && !s.recovery.length) {
      return itemId ? `I don’t have any ${name(itemId)} waiting for you. Want me to gather some?` : 'I have nothing waiting for you.';
    }
    if (itemId && ![...s.recovery,...(j?.cargo ?? []),j?.loan].some(stack => stack && matches(stack.id))) {
      return `I don’t have any ${name(itemId)} to hand over. ${j?.result ?? 'You can ask for everything I’m holding.'}`;
    }
    if (distance(mob,c.player) > 4) return 'Come a little closer so I can hand everything over.';
    if (j?.loan && j.keepLoan) { s.gifts.push(j.loan); j.loan = null; }
    let blocked = false;
    const delivered = new Map();
    const deliver = (stacks, filter = matches) => stacks.filter(stack => {
      if (!filter(stack.id)) return true;
      const rest = Number(c.inventory.insert(stack.id,stack.count,undefined,stack));
      const moved = stack.count - rest;
      if (moved) delivered.set(stack.id,(delivered.get(stack.id) ?? 0) + moved);
      stack.count = rest;
      blocked ||= rest > 0;
      return rest > 0;
    });
    s.recovery = deliver(s.recovery);
    if (j) {
      j.cargo = deliver(j.cargo);
      if (j.loan && !deliver([j.loan],j.cargo.length ? matches : () => true).length) j.loan = null;
      if (!j.cargo.length && !j.loan) s.job = null;
    }
    s.revision++;
    const list = [...delivered].map(([id,quantity]) => workText({ id,quantity })).join(' and ');
    const handover = list ? `Here you go. I handed you ${list}.` : '';
    if (blocked) return (handover + ' I’ll hold what didn’t fit until you have room.').trim();
    return handover + (s.job || s.recovery.length ? ' I still have the rest here for you.' : '');
  }
  finishTask(mob, j, reason = '') {
    if (j.tasks) {
      j.tasks[j.taskIndex].done = j.done;
      if (j.taskIndex < j.tasks.length - 1) {
        const next = j.tasks[++j.taskIndex];
        Object.assign(j,{ id:next.id,quantity:next.quantity,aimed:next.aimed,candidates:next.candidates,provider:null,byHand:false,done:0,index:0,
          progress:0,wait:0,waitForPlan:false,needsTool:false,askedForTool:false,target:null,deadline:this.world.mobs.tickCount+WORK_LIMIT });
        mob.path.length = 0;
        mob.companionRoute = null;
        this.state(mob).revision++;
        return;
      }
    }
    this.beginReturn(mob,j,reason);
  }
  beginReturn(mob, j, reason = '') {
    j.goal = 'return'; j.reason = reason; j.needsTool = false;
    j.deadline = this.world.mobs.tickCount+500;
    mob.path.length = 0;
    this.state(mob).revision++;
  }
  ready(mob, s, j, atMeeting) {
    j.goal = 'ready';
    const complete = j.tasks ? progressRows(j).every(task => task.done >= task.quantity) : j.done >= j.quantity;
    j.result = complete ? `I finished ${requestedWork(j)}.` : `I finished ${progressText(j)}.`;
    if (j.reason) j.result += ' ' + j.reason;
    if (j.payment) {
      if (complete) { s.gifts.push(j.payment); s.trust++; }
      else this.addCargo(j,j.payment);
      j.payment = null;
    } else if (complete) s.trust++;
    s.revision++;
    mob.path.length = 0; mob.companionSwing = 0;
    this.report(mob,j.result + ' ' + (atMeeting ? 'I’m waiting at our meeting spot.' :
      `I couldn’t get back. Meet me at ${coordinateText(mob)}.`) + ' Ask me to hand over the results.');
  }
  chooseTarget(mob, j) {
    if (j.intent === 'pickup') {
      const piles = this.controller.drops.piles.filter(p => p.item === j.id && !j.skipped?.has(p.id) && distance(j.origin,p) <= RANGE);
      j.target = piles.sort((a,b) => Number(b.id === j.pileId)-Number(a.id === j.pileId) || distance(mob,a)-distance(mob,b))[0] ?? null;
    } else {
      let next;
      if (!j.candidates) {
        if (j.aimed) {
          const block=this.world.blockAt(j.aimed.x,j.aimed.y,j.aimed.z);
          j.candidates=sameBreakingTarget(j.aimed,block)?nearbyTargets(this.world,{...j,aimed:block},mob):[];
        } else j.candidates=nearbyTargets(this.world,j,mob);
      }
      j.provider ??= providerCheck(j);
      while ((next = j.candidates[j.index++])) {
        const current = this.world.blockAt(next.x,next.y,next.z);
        if (current?.id === next.id && j.provider(current)) { next = current; break; }
      }
      j.target = next ?? null;
    }
    j.progress = j.wait = 0;
    j.needsTool = j.askedForTool = false;
    mob.companionRoute = null;
    mob.path.length = 0;
  }
  tick(mob, system) {
    const s = this.state(mob), c = this.controller, j = s.job, { world,tickCount:tick } = system;
    mob.companionSwing = Math.max(0,(mob.companionSwing ?? 0)-1);
    if (!c || !j && s.behavior === 'wander' && !s.conversing && !s.recovery.length) { tickGroundMob(mob,system); return; }
    const player = c.player;
    if (!j) {
      if (s.behavior === 'follow' && distance(mob,player) > 3 && !s.conversing && !c.vitals.dead) {
        walk(mob,system,player,{ score:p => -Math.max(2.5,distance(p,player)) },'follow');
      } else { mob.path.length = 0; mob.companionPlanAt = 0; lookAt(mob,{ ...at(player),y:player.y+player.eyeOffset }); pauseMotion(mob,world); }
      return;
    }
    if (j.goal === 'ready') { pauseMotion(mob,world); return; }
    if (j.goal === 'return') {
      if (distance(mob,j.meeting) <= .65 || tick >= j.deadline) {
        this.ready(mob,s,j,distance(mob,j.meeting) <= .65);
        pauseMotion(mob,world);
      } else walk(mob,system,j.meeting,{ score:p => -distance(p,j.meeting) },'return');
      return;
    }
    if (j.done >= j.quantity) { this.finishTask(mob,j); return; }
    if (j.intent === 'break' && j.mode === 'creative' && c.gameMode !== 'creative') {
      this.beginReturn(mob,j,'Creative mode ended.'); return;
    }
    if (tick >= j.deadline && !j.needsTool && !j.waitForPlan) { this.finishTask(mob,j,'I couldn’t reach more targets.'); return; }
    const target = j.target;
    if (target && (j.intent === 'pickup' ? !c.drops.piles.includes(target) || distance(target,j.origin)>RANGE
      : !sameBreakingTarget(target,world.blockAt(target.x,target.y,target.z)))) {
      j.needsTool = false; j.target = null;
      if (s.conversing) s.revision++;
    }
    if (!j.target) this.chooseTarget(mob,j);
    if (!j.target) { this.finishTask(mob,j,'I ran out of reachable targets.'); return; }
    if (j.waitForPlan) { pauseMotion(mob,world); return; }
    const current = j.target;
    if (j.intent === 'pickup') {
      if (distance(mob,current) <= 1 && line(world,eye(mob),{ ...at(current),y:current.y+.1 },REACH)) {
        const stack = c.drops.take(current,j.quantity-j.done);
        if (stack) {
          this.addCargo(j,stack); j.done += stack.count; j.wait = 0; j.deadline = tick+WORK_LIMIT;
        } else j.wait++;
        pauseMotion(mob,world);
      } else this.approach(mob,system,j,current,'pickup:'+current.id);
    } else this.mine(mob,system,j,current);
    if (j.wait > WAIT_LIMIT) {
      if (j.intent === 'pickup') { j.skipped ??= new Set(); j.skipped.add(current.id); }
      j.target = null;
    }
  }
  approach(mob, system, j, where, routeKey, block = null) {
    const before = at(mob);
    const goal = { score:p => -distance(p,where) + (block && visibleBlock(system.world,{ ...p,height:mob.height },block) ? 5 : 0) };
    walk(mob,system,where,goal,routeKey);
    j.wait = distance(before,mob) > .02 ? 0 : j.wait+1;
  }
  mine(mob, system, j, block) {
    const { world,tickCount } = system, s = this.state(mob);
    const stack = !j.byHand && (this.ownedTool(mob,j,block)
      ?? (j.loan && this.usefulTool(j,block,ITEMS.get(j.loan.id)) ? j.loan : null));
    const item = ITEMS.get(stack?.id);
    j.needsTool = !canWork(j,block,item);
    if (j.needsTool) {
      if (!j.askedForTool) {
        j.askedForTool = true; s.revision++;
        this.report(mob,`I’ve finished ${j.done} of ${workText(j)}. ${this.toolTerms(mob,j,block)}`);
      }
      pauseMotion(mob,world);
      return;
    }
    const hit = visibleBlock(world,mob,block);
    if (!hit) { j.progress = 0; this.approach(mob,system,j,center(block),key(block),block); return; }
    pauseMotion(mob,world);
    if (!visibleBlock(world,mob,block)) { j.progress = 0; return; }
    lookAt(mob,hit);
    j.wait = 0;
    if (!mob.companionSwing) mob.companionSwing = 6;
    const gameMode = j.intent === 'break' ? j.mode : 'survival';
    j.progress += gameMode === 'creative' ? 1 :
      miningProgress(block.definition,item,{ grounded:mob.grounded, underwater:world.fluids.submerged(eye(mob)) });
    if (j.progress < 1 - 1e-8) return;
    const broken = world.destroyBlock(block.x,block.y,block.z,{ gameMode,tool:stack,toolDefinition:item, collectDrops:drop => {
      const carry = j.intent === 'gather' && matchingDrops(j,drop.id) ? Math.min(drop.count,j.quantity-j.done) : 0;
      if (carry) { this.addCargo(j,{ ...drop,count:carry }); j.done += carry; }
      if (carry < drop.count) world.emitDrop({ ...drop,count:drop.count-carry },center(block));
    } });
    j.target = null; j.progress = 0;
    if (!broken) return;
    if (j.intent === 'break') j.done++;
    j.deadline = tickCount+WORK_LIMIT;
    this.controller.particles?.breakBlock(block);
    const wear = miningWearCost(block,item);
    if (gameMode !== 'creative' && stack && wear && item.durability) {
      stack.damage = (stack.damage ?? 0) + wear;
      if (remainingDurability(item,stack)) return;
      if (stack === j.loan) { j.loan = null; j.keepLoan = false; }
      else s.gifts.splice(s.gifts.indexOf(stack),1);
      s.revision++;
      this.report(mob,`The ${name(stack.id)} broke after ${j.done} of ${workText(j)}. `
        + (j.done >= j.quantity ? 'The work is finished.' :
          `Lend me a replacement or tell me how to proceed. ${canWork(j,block) ? 'I can finish by hand.' : ''}`.trim()));
      if (j.done < j.quantity && canWork(j,block) && j.candidates[j.index]) j.waitForPlan = true;
    }
  }
}

