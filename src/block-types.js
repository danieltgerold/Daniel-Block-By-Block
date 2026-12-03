import { CROPS, cropDrops, cropTexture } from './crop-data.js';
import { lavaBehavior, sturdyFace, torchBehavior } from './fire-system.js';
import { groundPlantBehavior, leafBehavior, leafDrops, saplingBehavior } from './tree-growth.js';
import { carrotBehavior, grassBehavior } from './block-behaviors.js';
import { breakingProperties } from './breaking-properties.js';
import { canHarvest } from './breaking-properties.js';
import { TOOL_DEFINITIONS } from './mining-content.js';
import { registerStoneContent } from './stone-content.js';
import { registerNetherBlocks } from './nether-content.js';
import { WOOD_FAMILIES } from './wood-families.js';
import { registerWildlandsBlocks, stemBehavior } from './wildlands-blocks.js';
import { woodenSign } from './wood-signs.js';
import { cocoaBehavior, grassSeedDrops, ladderBehavior, shortGrassBehavior, tallGrassBehavior } from './plant-and-ladder.js';
import { DYE_COLORS, FLOWER_DYES } from './flower-dye-art.js';
import { bedIdForColor, colorName, woolIdForColor } from './dye-colors.js';
// Resolve behavior callbacks on use, including when the behavior modules import block shapes.
const lazyBehavior = resolve => new Proxy({}, { get: (_, key) => resolve()[key] });
const woodFuel = id => {
  if (id === 'wool' || id.endsWith('.leaves')) return { spread: 30, burn: 60 };
  if (id === 'oak.log' || id === 'pine.log') return { spread: 5, burn: 5 };
  if (/^(oak|pine)\.(planks|slab|stairs|door|fence)$/.test(id)) return { spread: 5, burn: 20 };
  return null;
};
const blastResistances = {
  bedrock: Infinity, obsidian: 1200, water: 100, lava: 100, tnt: 0,
  'grass.block': .6, farmland: .6, dirt: .5, sand: .5, gravel: .6,
  glass: .3, glowstone: .3, netherrack: .4, furnace: 6, 'crafting.table': 2.5,
  chest: 2.5,
};
function blastResistance({ id, solid, collisionShape, unbreakable }) {
  if (unbreakable) return Infinity;
  if (Object.hasOwn(blastResistances, id)) return blastResistances[id];
  if (id.endsWith('.leaves') || collisionShape === 'bed') return .2;
  if (id === 'wool' || id.endsWith('.wool')) return .8;
  if (id.endsWith('.log')) return 2;
  if (/^(oak|pine)\./.test(id) && solid !== false) return 3;
  return solid === false ? 0 : 6;
}
// Definitions describe identity; world storage, inventory and cubes share them.
export const BLOCK_TYPES = new Map();
const listeners = new Set();
export const onBlockTypeRegistered = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export function registerBlockType(definition) {
  if (!definition.id) throw new Error('A block needs a unique ID');
  const block = Object.freeze({ name: definition.id, maxStack: 64, solid: true, opaque: true,
    collisionShape: 'cube', breakTime: 0, behavior: null, tags: [],
    renderMode: 'opaque', cullSameType: false, defaultState: {}, drops: 'self',
    faces: { all: definition.id }, particleTexture: definition.id,
    flammability: woodFuel(definition.id), blastResistance: blastResistance(definition),
    particles: true, particleTint: [1, 1, 1], ...breakingProperties(definition.id), ...definition,
    defaultState: Object.freeze({ ...definition.defaultState }) });
  if (BLOCK_TYPES.has(block.id)) throw new Error(`Duplicate block ID: ${block.id}`);
  BLOCK_TYPES.set(block.id, block);
  for (const listener of listeners) listener(block);
  return block;
}
registerBlockType({id:'temple.altar',name:'Temple Altar',color:'#ffff55',inventoryItem:false,
  unbreakable:true,lightEmission:15,interaction:'temple',drops:[],
  faces:{top:'glowstone',side:'gold.block',bottom:'gold.block'},particleTexture:'gold.block'});
export function blockFaceTexture(id, axis, sign, state = BLOCK_TYPES.get(id)?.defaultState ?? {}) {
  const definition = BLOCK_TYPES.get(id);
  if (CROPS[id]) return state.attached ? `${id}.attached` : cropTexture(id, state.age ?? 0);
  if (id === 'cocoa.pod') return `cocoa.pod.${state.age ?? 0}`;
  if (id === 'tall.grass') return `tall.grass.${state.half ?? 'lower'}`;
  if (definition?.facingTexture && axis !== 1) {
    const side = axis === 0 ? sign > 0 ? 'east' : 'west' : sign > 0 ? 'south' : 'north';
    if (side === state.facing) return definition.facingTexture;
  }
  if(id==='farmland' && axis===1 && sign>0)return state.moisture>0?'farmland.wet':'farmland.dry';
  if (definition?.tags.includes('wood.logs')) return axis === 'xyz'.indexOf(state.axis ?? 'y')
    ? definition.faces.top ?? `${id.split('.')[0]}.end` : definition.faces.side ?? `${id.split('.')[0]}.bark`;
  if (definition?.collisionShape === 'door') {
    const turns = ['north', 'east', 'south', 'west']; let facing = state.facing ?? 'north';
    if (state.open) facing = turns[(turns.indexOf(facing) + (state.hinge === 'right' ? 3 : 1)) % 4];
    const frontAxis = facing === 'east' || facing === 'west' ? 0 : 2;
    return axis === frontAxis ? `${id}.${state.half ?? 'lower'}` : definition.faces.edge ?? `${id.split('.')[0]}.planks`;
  }
  if (definition?.collisionShape === 'trapdoor') {
    const panelAxis = !state.open ? 1 : state.facing === 'east' || state.facing === 'west' ? 0 : 2;
    return axis === panelAxis ? id : definition.faces.edge;
  }
  if (definition?.collisionShape === 'bed') return axis === 1 && sign < 0 ? 'oak.planks' : definition.blanketTexture;
  if (id === 'furnace') {
    if (axis === 1) return 'furnace.top';
    const face = axis === 0 ? sign > 0 ? 'east' : 'west' : sign > 0 ? 'south' : 'north';
    return face === (state.facing ?? 'north') ? state.lit ? 'furnace.lit' : 'furnace.front' : 'furnace.side';
  }
  if (id === 'chest') {
    if (axis===1) return sign>0?'chest.top':'chest.bottom';
    const face = axis===0 ? sign>0?'east':'west' : sign>0?'south':'north';
    const facing = state.facing ?? 'north';
    if (face===facing) return 'chest.front';
    if (['north','south'].includes(face) === ['north','south'].includes(facing)) return 'chest.back';
    return 'chest.side';
  }
  const faces = BLOCK_TYPES.get(id)?.faces ?? { all: 'dirt' };
  if (typeof faces === 'string') return faces;
  return faces[`${sign > 0 ? 'p' : 'n'}${'xyz'[axis]}`]
    ?? faces[axis === 1 ? (sign > 0 ? 'top' : 'bottom') : 'side'] ?? faces.all ?? id;
}
export function blockFaceVisible(id, neighborId) {
  if (!id) return false;
  const block = BLOCK_TYPES.get(id), neighbor = BLOCK_TYPES.get(neighborId);
  if (neighbor?.solid && neighbor.opaque) return false;
  return !(block?.cullSameType && id === neighborId);
}
// Tool/enchantment-sensitive rules can later be functions of this context.
// Collision and render opacity have no bearing on what an item drops.
export function blockDrops(block, context = {}) {
  if (context.gameMode === 'creative') return [];
  const item=context.toolDefinition??TOOL_DEFINITIONS.get(context.tool?.id)??context.tool;
  if(!context.explosion && !canHarvest(block.definition,item))return [];
  if(block.definition.tags.includes('leaves')&&item?.tool?.type==='shears')return [{id:block.id,count:1}];
  const rule = block.definition.drops;
  const drops = typeof rule === 'function' ? rule({ ...context, toolDefinition:item, block })
    : rule === 'self' ? [{ id: block.definition.id, count: 1 }] : rule ?? [];
  return drops.map(stack => ({ ...stack }));
}
// Future recipe ingredients can name an exact ID or a shared tag.
export const blockMatches = (id, ingredient) => typeof ingredient === 'string' ? id === ingredient
  : Boolean(ingredient?.tag && BLOCK_TYPES.get(id)?.tags.includes(ingredient.tag));
for (const [id, name, color, extra = {}] of [
  ['bedrock', 'Bedrock', '#41474b'],
  ['stone', 'Stone', '#929da4', {drops:[{id:'cobblestone',count:1}]}], ['cobblestone', 'Cobblestone', '#879198'],
  ['dirt', 'Dirt', '#a47145'],
  ['grass.block', 'Grass Block', '#74ba42', { faces: { top: 'grass.top', bottom: 'dirt', side: 'grass.side' }, particleTexture: 'grass.side', behavior: grassBehavior, drops: [{ id: 'dirt', count: 1 }] }],
  ['sand', 'Sand', '#edda98', { falling: true }], ['gravel', 'Gravel', '#a0a09a', { falling: true,
    drops: ({ random = Math.random }) => [{ id: random() < .1 ? 'flint' : 'gravel', count: 1 }] }],
  ['oak.log', 'Oak Log', '#997044', { defaultState: { axis: 'y' }, faces: { top: 'oak.end', bottom: 'oak.end', side: 'oak.bark' }, particleTexture: 'oak.bark', tags: ['wood.logs', 'wood.oak'] }],
  ['oak.planks', 'Oak Planks', '#c79456', { tags: ['wood.planks', 'wood.oak'] }],
  ['glass', 'Glass', '#dceff4', { opaque: false, renderMode: 'glass', cullSameType: true, drops: [] }],
  ['oak.leaves', 'Oak Leaves', '#55a141', { opaque: false, renderMode: 'cutout',
    defaultState: { persistent: true, distance: 7 }, behavior: lazyBehavior(() => leafBehavior), drops: ({ random }) => leafDrops('oak', random), tags: ['leaves', 'wood.oak'] }],
  ['pine.log', 'Pine Log', '#635044', { defaultState: { axis: 'y' }, faces: { top: 'pine.end', bottom: 'pine.end', side: 'pine.bark' }, particleTexture: 'pine.bark', tags: ['wood.logs', 'wood.pine'] }],
  ['pine.planks', 'Pine Planks', '#80634c', { tags: ['wood.planks', 'wood.pine'] }],
  ['pine.leaves', 'Pine Leaves', '#326b47', { opaque: false, renderMode: 'cutout', defaultState: { persistent: true, distance: 7 }, behavior: lazyBehavior(() => leafBehavior), drops: ({ random }) => leafDrops('pine', random), tags: ['leaves', 'wood.pine'] }],
  ['crafting.table', 'Crafting Table', '#b08450', { faces: { top: 'crafting.top', bottom: 'oak.planks', side: 'crafting.side' }, particleTexture: 'crafting.side', interaction: 'crafting.table' }],
  ['tnt', 'TNT', '#c64c35', { faces: { top: 'tnt.top', bottom: 'tnt.bottom', side: 'tnt.side' }, particleTexture: 'tnt.side',
    hardness: 0, breakTicks: 0, breakTime: 0, flammability: { spread: 15, burn: 100 } }],
]) registerBlockType({ id, name, color, ...extra });
const woodenBuilding = { preferredTool: 'axe', flammability: { spread: 5, burn: 20 }, blastResistance: 3 };
for (const [wood, name, plankColor] of WOOD_FAMILIES) {
  const planks = `${wood}.planks`, leaves = `${wood}.leaves`, id = `${wood}.trapdoor`;
  if (!BLOCK_TYPES.has(planks)) registerBlockType({ ...woodenBuilding, id: planks,
    name: `${name} Planks`, color: plankColor, tags: ['wood.planks', `wood.${wood}`],
    hardness: 2, breakTicks: 60, breakTime: 3, creativeKind: 'planks', creativeMaterial: wood });
  const common = {...woodenBuilding,color:BLOCK_TYPES.get(planks).color,hardness:2,breakTicks:60,breakTime:3,creativeMaterial:wood};
  for (const [part, barkOnly, stripped] of [['log',false,false],['wood',true,false],
    ['stripped.log',false,true],['stripped.wood',true,true]]) {
    const logId = `${wood}.${part}`;
    if (BLOCK_TYPES.has(logId)) continue;
    const prefix = stripped ? `${wood}.stripped` : wood, bark = `${prefix}.bark`;
    const cap = barkOnly ? bark : `${prefix}.end`;
    registerBlockType({...common,id:logId,name:`${stripped ? 'Stripped ' : ''}${name} ${barkOnly ? 'Wood' : 'Log'}`,
      creativeKind:part,blastResistance:2,defaultState:{axis:'y'},tags:['wood.logs',`wood.${wood}`],
      faces:{top:cap,side:bark,bottom:cap},particleTexture:bark,
      creativeVisible: !stripped });
  }
  if (!BLOCK_TYPES.has(leaves)) {
    registerBlockType({id:leaves,name:`${name} Leaves`,color:'#54883b',hardness:.2,breakTicks:6,breakTime:.3,
      opaque:false,renderMode:'cutout',tags:['leaves'],defaultState:{persistent:true,distance:7},preferredTool:'shears',
      behavior:lazyBehavior(()=>leafBehavior),drops:({random})=>leafDrops(wood,random),creativeKind:'leaves',creativeMaterial:wood});
  }
  for (const [part, title, state] of [['slab','Slab',{type:'bottom'}],['stairs','Stairs',{facing:'north',half:'bottom',shape:'straight'}],
    ['fence','Fence',{}],['fence.gate','Fence Gate',{facing:'north',open:false}]]) {
    const gate = part === 'fence.gate', texture = gate ? `${wood}.fence.gate` : planks;
    registerBlockType({...common,id:`${wood}.${part}`,name:`${name} ${title}`,faces:{all:texture,top:planks,bottom:planks},particleTexture:texture,opaque:false,
      collisionShape:part,defaultState:state,creativeKind:part,
      ...(gate ? {interaction:'fence.gate'} : {}),
      ...(part==='slab' ? {drops:({block})=>[{id:block.id,count:block.state?.type==='double'?2:1}]} : {})});
  }
  registerBlockType({...common,id:`${wood}.door`,name:`${name} Door`,faces:{all:`${wood}.door.lower`,edge:planks},particleTexture:`${wood}.door.lower`,
    collisionShape:'door',interaction:'door',opaque:false,renderMode:'cutout',hardness:3,breakTicks:90,breakTime:4.5,creativeKind:'door',
    itemModel:'generated',itemTexture:`${wood}.door.item`,itemSpriteDepth:0,defaultState:{facing:'north',hinge:'left',open:false,half:'lower'}});
  for (const [part,title,state] of [['sign','Sign',{facing:'north',mount:'standing'}],['hanging.sign','Hanging Sign',{facing:'north',mount:'ceiling'}]]) {
    const board = `${wood}.sign.board`;
    registerBlockType({...common,id:`${wood}.${part}`,name:`${name} ${title}`,faces:{all:board},particleTexture:board,opaque:false,
      solid:false,selectable:true,collisionShape:part,defaultState:state,creativeKind:part,behavior:lazyBehavior(()=>woodenSign),interaction:'sign',
      itemModel:'generated',itemTexture:`${wood}.${part}.item`});
  }
  registerBlockType({ ...woodenBuilding, id, name: `${name} Trapdoor`, color: BLOCK_TYPES.get(planks).color,
    collisionShape: 'trapdoor', interaction: 'trapdoor', opaque: false, renderMode: wood === 'pine' ? 'opaque' : 'cutout',
    faces: { all: id, edge: planks }, defaultState: { facing: 'north', half: 'bottom', open: false },
    hardness: 3, breakTicks: 90, breakTime: 4.5, creativeKind: 'trapdoor', creativeMaterial: wood });
}
registerBlockType({ id:'chest', name:'Chest', collisionShape:'chest', interaction:'chest', opaque:false, creativeCategory:'functional', creativeKind:'storage',
  particleTexture:'chest.side', tags:['wood.container'], hardness:2.5, preferredTool:'axe', breakTime:75,
  faces:{top:'chest.top',side:'chest.side'}, defaultState:{facing:'north'} });
registerBlockType({ id: 'furnace', name: 'Furnace', particleTexture: 'furnace.side', interaction: 'furnace',
  defaultState: { facing: 'north', lit: false }, itemState: { facing: 'south', lit: false } });
registerBlockType({ id: 'water', name: 'Water', solid: false, opaque: false, collisionShape: 'fluid', renderMode: 'fluid', inventoryItem: false,
  particles: false, drops: [], defaultState: { level: 0, falling: false } });
const plant = { solid: false, opaque: false, selectable: true, washable: true, renderMode: 'cutout', particles: false };
for (const [id, crop] of Object.entries(CROPS)) registerBlockType({
  ...plant, id, name: crop.name + ' Crop', collisionShape: 'crop', inventoryItem: false,
  defaultState: { age: 0, ...(crop.stem ? {attached:null} : {}) }, tags: ['plants'],
  behavior: crop.stem ? lazyBehavior(() => stemBehavior) : carrotBehavior, drops: cropDrops,
});
for (const [species, name] of WOOD_FAMILIES) registerBlockType({
  ...plant, id: species + '.sapling', name: name + ' Sapling', collisionShape: 'plant', itemTexture: species + '.sapling',
  defaultState: { stage: 0 }, tags: ['plants'], creativeCategory: 'nature', behavior: lazyBehavior(() => saplingBehavior),
});
registerBlockType({ ...plant, id: 'short.grass', name: 'Short Grass', collisionShape: 'plant', itemTexture: 'short.grass',
  tags: ['plants'], behavior: shortGrassBehavior, creativeCategory: 'nature', drops: grassSeedDrops });
registerBlockType({ ...plant, id:'tall.grass', name:'Tall Grass', collisionShape:'plant', itemTexture:'tall.grass.item',
  tags:['plants'], creativeCategory:'nature', behavior:tallGrassBehavior, defaultState:{half:'lower'},
  drops: context => context.toolDefinition?.tool?.type === 'shears' ? [{id:'short.grass',count:2}] : grassSeedDrops(context) });
registerBlockType({ ...plant, id:'cocoa.pod', name:'Cocoa Pod', collisionShape:'cocoa', renderMode:'opaque', inventoryItem:false,
  tags:['plants'], hardness:.2, preferredTool:'axe', defaultState:{facing:'north',age:0}, behavior:cocoaBehavior,
  drops: ({block}) => [{id:'cocoa.beans',count:block.state.age === 2 ? 3 : 1}] });
registerBlockType({ ...plant, id:'ladder', name:'Ladder', collisionShape:'ladder', itemModel:'generated', itemTexture:'ladder.item',
  faces:{all:'ladder.wood'}, color:'#ba9257', renderMode:'opaque', washable:false, climbable:true, particles:true,
  hardness:.4, preferredTool:'axe', particleTexture:'ladder.wood', defaultState:{facing:'north'},
  behavior:ladderBehavior, creativeCategory:'functional' });
registerBlockType({ ...plant, id: 'torch', name: 'Torch', collisionShape: 'torch', itemTexture: 'torch.item',
  faces: { all: 'torch.placed' }, lightEmission: 14, forcesWallPost:true, defaultState: { face: 2 }, behavior: lazyBehavior(() => torchBehavior), creativeCategory: 'functional' });
registerBlockType({ ...plant, id: 'fire', name: 'Fire', collisionShape: 'plant', lightEmission: 15, inventoryItem: false,
  defaultState: { age: 0 }, drops: [] });
registerBlockType({ id: 'lava', name: 'Lava', solid: false, opaque: false, collisionShape: 'fluid', renderMode: 'fluid',
  inventoryItem: false, particles: false, lightEmission: 15, behavior: lazyBehavior(() => lavaBehavior), defaultState: { level: 0, falling: false }, drops: [] });
registerBlockType({ id: 'obsidian', name: 'Obsidian', color: '#39304a', hardness: 50, breakTicks: 5000, breakTime: 250,
  preferredTool: 'pickaxe', requiresTool: true, harvestLevel: 3 });
for (const { id, name } of FLOWER_DYES) registerBlockType({
  ...plant, id, name, collisionShape: 'plant', itemTexture: id,
  tags: ['plants', 'small.flowers'], behavior: lazyBehavior(() => groundPlantBehavior), creativeCategory: 'nature',
});
const carpetBehavior = {
  neighborChanged(world, block) {
    if (!world.loading && !sturdyFace(world, block.x, block.y - 1, block.z, 0, 1, 0)) world.destroyBlock(block.x, block.y, block.z);
  },
};
for (const [shade, color] of Object.entries(DYE_COLORS)) {
  const name = colorName(shade), woolTexture = shade + '.wool';
  const wool = { color, hardness: .8, breakTicks: 24, breakTime: 1.2, preferredTool: 'shears', creativeMaterial: shade,
    flammability: { spread: 30, burn: 60 }, faces: { all: woolTexture }, particleTexture: woolTexture };
  registerBlockType({ ...wool, id: woolIdForColor(shade), name: name + ' Wool', tags: ['wool'], creativeKind: 'wool' });
  registerBlockType({ ...wool, id: shade + '.carpet', name: name + ' Carpet', tags: ['carpets'], creativeKind: 'carpet',
    collisionShape: 'carpet', opaque: false, hardness: .1, breakTicks: 3, breakTime: .15, behavior: carpetBehavior });
  registerBlockType({ id: bedIdForColor(shade), name: name + ' Bed', color, collisionShape: 'bed', opaque: false,
    interaction: 'bed', itemModel: 'generated', itemTexture: shade + '.bed.item', blanketTexture: shade + '.bed.blanket',
    defaultState: { part: 'foot', facing: 'north' }, hardness: .2, breakTicks: 6, breakTime: .3, maxStack: 1,
    tags: ['beds'], creativeCategory:'functional', creativeKind: 'bed', creativeMaterial: shade });
  registerBlockType({ id: shade + '.stained.glass', name: name + ' Stained Glass', color, opaque: false,
    renderMode: 'blend', cullSameType: true, hardness: .3, breakTicks: 9, breakTime: .45, blastResistance: .3,
    drops: [], creativeKind: 'stained.glass', creativeMaterial: shade });
}
registerStoneContent(registerBlockType);
registerNetherBlocks(registerBlockType);
registerWildlandsBlocks(registerBlockType);
