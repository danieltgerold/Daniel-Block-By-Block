import { ARMOR_ITEMS } from './armor-data.js';
import { STONE_SHAPES, MINERALS, TOOL_MATERIALS, TOOL_TYPES } from './mining-content.js';
import { NETHER_BRICK_FAMILIES } from './nether-content.js';
import { WOOD_FAMILIES } from './wood-families.js';
import { DYE_COLORS, FLOWER_DYES } from './flower-dye-art.js';
import { bedIdForColor, mixDyeColors, validDyeColor, woolIdForColor } from './dye-colors.js';
// Recipe data/matching has no DOM or inventory mutations. A server can use it too.
export const INGREDIENT_GROUPS = new Map([['planks', { tag: 'wood.planks' }],
  ...['wool', 'beds', 'carpets', 'dyes'].map(tag => [tag, { tag }])]);
export const registerIngredientGroup = (id, selector) => INGREDIENT_GROUPS.set(id, selector);
const ingredient = value => typeof value === 'string' ? { item: value, count: 1 } : { count: 1, ...value };
export function ingredientMatches(id, value, items) {
  const input = ingredient(value), group = input.group ? INGREDIENT_GROUPS.get(input.group) : input;
  return input.item ? id === input.item : Array.isArray(group) ? group.includes(id)
    : Boolean(group?.tag && items.get(id)?.tags?.includes(group.tag));
}
export class RecipeRegistry {
  constructor() {
    this.recipes = new Map(); this.grids = new Map([[2, []], [3, []]]); this.byCount = new Map();
    this.leatherDyeRecipes = new Map();
  }
  register(definition) {
    if (!definition.id || this.recipes.has(definition.id)) throw new Error('Recipe IDs must be unique');
    let cells, width, height;
    if (definition.type === 'shaped') {
      const rows = definition.pattern;
      if (!rows?.length || rows.some(row => row.length !== rows[0].length)) throw new Error('Invalid recipe pattern');
      const occupied = rows.flatMap((row, y) => [...row].flatMap((symbol, x) => symbol === ' ' ? [] : [{ x, y }]));
      if (!occupied.length) throw new Error('Empty recipe');
      const x0 = Math.min(...occupied.map(p => p.x)), y0 = Math.min(...occupied.map(p => p.y));
      width = Math.max(...occupied.map(p => p.x)) - x0 + 1; height = Math.max(...occupied.map(p => p.y)) - y0 + 1;
      cells = Array.from({ length: width * height }, (_, i) => {
        const symbol = rows[y0 + Math.floor(i / width)][x0 + i % width];
        if (symbol === ' ') return null;
        if (!definition.key?.[symbol]) throw new Error(`Missing recipe key: ${symbol}`);
        return ingredient(definition.key[symbol]);
      });
    } else if (definition.type === 'shapeless') {
      cells = definition.ingredients.map(ingredient); width = height = null;
    } else throw new Error('Unknown recipe type');
    if (!cells.some(Boolean) || cells.some(c => c && (!Number.isSafeInteger(c.count) || c.count < 1))) throw new Error('Invalid ingredients');
    if (!definition.output?.id || !Number.isSafeInteger(definition.output.count) || definition.output.count < 1) throw new Error('Invalid output');
    const count = cells.filter(Boolean).length;
    const grids = (definition.grids ?? [2, 3]).filter(size => [2, 3].includes(size)
      && (width ? width <= size && height <= size : count <= size * size));
    const recipe = Object.freeze({ mirror: true, category: 'building', ...definition, cells, width, height, grids,
      output: Object.freeze({ ...definition.output }) });
    this.recipes.set(recipe.id, recipe);
    if (definition.dyeArmor) this.leatherDyeRecipes.set(recipe.output.id, recipe);
    for (const size of grids) {
      if (!recipe.hidden) this.grids.get(size).push(recipe);
      if (definition.dyeArmor) continue;
      const key = `${size}:${count}`; if (!this.byCount.has(key)) this.byCount.set(key, []);
      this.byCount.get(key).push(recipe);
    }
    return recipe;
  }
  forGrid(size) { return this.grids.get(size) ?? []; }
  match(grid, size, items) {
    const count = grid.filter(Boolean).length;
    if (count >= 2 && this.leatherDyeRecipes.size) {
      const armorIndex = grid.findIndex(stack => this.leatherDyeRecipes.has(stack?.id));
      if (armorIndex >= 0) {
        const armor = grid[armorIndex], colors = [], consume = [];
        for (const [index, stack] of grid.entries()) {
          if (!stack) continue;
          if (index !== armorIndex) {
            const color = DYE_COLORS[items.get(stack.id)?.dyeColor];
            if (!color) return null;
            colors.push(color);
          }
          consume.push({ index, count: 1 });
        }
        if (validDyeColor(armor.color)) colors.push(armor.color);
        const recipe = this.leatherDyeRecipes.get(armor.id);
        return { recipe: { ...recipe, output: { ...armor, count: 1, color: mixDyeColors(colors) } }, consume };
      }
    }
    for (const recipe of this.byCount.get(`${size}:${count}`) ?? []) {
      const accepts = (stack, input) => input ? stack && stack.count >= input.count && ingredientMatches(stack.id, input, items) : !stack;
      if (recipe.type === 'shaped') {
        for (let y = 0; y <= size - recipe.height; y++) for (let x = 0; x <= size - recipe.width; x++) {
          for (const mirrored of recipe.mirror && recipe.width > 1 ? [false, true] : [false]) {
            const consume = []; let matches = true;
            for (let i = 0; i < size * size; i++) {
              const cx = i % size - x, cy = Math.floor(i / size) - y;
              const input = cx >= 0 && cx < recipe.width && cy >= 0 && cy < recipe.height
                ? recipe.cells[cy * recipe.width + (mirrored ? recipe.width - cx - 1 : cx)] : null;
              if (!accepts(grid[i], input)) { matches = false; break; }
              if (input) consume.push({ index: i, count: input.count });
            }
            if (matches) return { recipe, consume };
          }
        }
      } else {
        // Bipartite assignment handles overlapping exact/group ingredients.
        const slots = grid.flatMap((stack, index) => stack ? [{ stack, index }] : []), owners = new Map();
        const assign = (inputIndex, seen) => {
          for (let s = 0; s < slots.length; s++) if (!seen.has(s) && accepts(slots[s].stack, recipe.cells[inputIndex])) {
            seen.add(s);
            if (!owners.has(s) || assign(owners.get(s), seen)) { owners.set(s, inputIndex); return true; }
          }
          return false;
        };
        if (recipe.cells.every((_, i) => assign(i, new Set()))) return { recipe,
          consume: [...owners].map(([s, input]) => ({ index: slots[s].index, count: recipe.cells[input].count })) };
      }
    }
    return null;
  }
}
export function recipeLayout(recipe, size) {
  const layout = Array(size * size).fill(null);
  recipe.cells.forEach((input, i) => { if (input) layout[recipe.width ? Math.floor(i / recipe.width) * size + i % recipe.width : i] = input; });
  return layout;
}
export const RECIPES = new RecipeRegistry();
const anyPlanks = { group: 'planks' };
// Register once both ingredients exist; the iron content unlocks this recipe.
export const BUCKET_RECIPE = Object.freeze({ id: 'bucket', type: 'shaped', pattern: ['I I', ' I '],
  key: { I: 'iron.ingot' }, output: { id: 'bucket', count: 1 }, name: 'Bucket', category: 'materials', grids: [3] });
export function registerBucketRecipe(items) {
  if (items.has('iron.ingot') && items.has('bucket') && !RECIPES.recipes.has('bucket')) RECIPES.register(BUCKET_RECIPE);
}
for (const wood of ['oak', 'pine']) RECIPES.register({ id: `${wood}.planks`, type: 'shapeless',
  ingredients: [`${wood}.log`], output: { id: `${wood}.planks`, count: 4 }, name: `${wood === 'oak' ? 'Oak' : 'Pine'} Planks`, category: 'building', grids: [2, 3] });
RECIPES.register({ id: 'sticks', type: 'shaped', pattern: ['P', 'P'], key: { P: anyPlanks },
  output: { id: 'stick', count: 4 }, name: 'Sticks', category: 'materials', grids: [2, 3] });
RECIPES.register({ id: 'crafting.table', type: 'shaped', pattern: ['PP', 'PP'], key: { P: anyPlanks },
  output: { id: 'crafting.table', count: 1 }, name: 'Crafting Table', category: 'building', grids: [2, 3] });
for (const wood of ['oak', 'pine']) for (const [part, pattern, count] of [['slab', ['PPP'], 6], ['fence', ['PSP', 'PSP'], 3], ['door', ['PP', 'PP', 'PP'], 3]]) {
  RECIPES.register({ id: `${wood}.${part}`, type: 'shaped', pattern, key: { P: `${wood}.planks`, S: 'stick' },
    output: { id: `${wood}.${part}`, count }, name: `${wood === 'oak' ? 'Oak' : 'Pine'} ${part[0].toUpperCase() + part.slice(1)}`, category: 'building', grids: [3] });
}
RECIPES.register({ id: 'furnace', type: 'shaped', pattern: ['CCC', 'C C', 'CCC'], key: { C: 'cobblestone' }, output: { id: 'furnace', count: 1 }, name: 'Furnace', category: 'building', grids: [3] });
RECIPES.register({ id:'chest', type:'shaped', pattern:['PPP','P P','PPP'], key:{P:anyPlanks},
  output:{id:'chest',count:1}, name:'Chest', category:'building', grids:[3] });
for (const wood of ['oak', 'pine']) RECIPES.register({ id: `${wood}.stairs`, type: 'shaped', pattern: ['P  ', 'PP ', 'PPP'], key: { P: `${wood}.planks` },
  output: { id: `${wood}.stairs`, count: 4 }, name: `${wood === 'oak' ? 'Oak' : 'Pine'} Stairs`, category: 'building', grids: [3] });
const shaped=(id,pattern,key,output,count=1,category='building')=>RECIPES.register({id,type:'shaped',pattern,key,output:{id:output,count},category});
for (const [wood] of WOOD_FAMILIES) shaped(wood + '.boat', ['P P', 'PPP'], { P:wood + '.planks' }, wood + '.boat', 1, 'tools');
for (const [wood] of WOOD_FAMILIES) shaped(`${wood}.trapdoor`, ['PPP', 'PPP'], { P: `${wood}.planks` }, `${wood}.trapdoor`, 2);
for (const [wood] of WOOD_FAMILIES) {
  for (const part of ['log','wood','stripped.log','stripped.wood']) {
    if (part === 'log' && RECIPES.recipes.has(`${wood}.planks`)) continue;
    RECIPES.register({id:`${wood}.planks.from.${part}`,type:'shapeless',ingredients:[`${wood}.${part}`],output:{id:`${wood}.planks`,count:4},hidden:part.startsWith('stripped.')});
  }
  const P = `${wood}.planks`, S = 'stick';
  shaped(`${wood}.wood`,['LL','LL'],{L:`${wood}.log`},`${wood}.wood`,3);
  for (const [part,pattern,count] of [['slab',['PPP'],6],['stairs',['P  ','PP ','PPP'],4],['door',['PP','PP','PP'],3],
    ['fence',['PSP','PSP'],3],['fence.gate',['SPS','SPS'],1],
    ['sign',['PPP','PPP',' S '],3]]) {
    const id = `${wood}.${part}`;
    if (!RECIPES.recipes.has(id)) shaped(id,pattern,{P,S},id,count);
  }
  shaped(`${wood}.hanging.sign`,['C C','LLL','LLL'],{C:'chain',L:`${wood}.log`},`${wood}.hanging.sign`,6);
}
shaped('tnt',['GSG','SGS','GSG'],{G:'gunpowder',S:'sand'},'tnt');
shaped('paper',['CCC'],{C:'sugar.cane'},'paper',3,'materials');
shaped('snow.block',['SS','SS'],{S:'snowball'},'snow.block');
shaped('snow',['BBB'],{B:'snow.block'},'snow',6);
shaped('packed.ice',['III','III','III'],{I:'ice'},'packed.ice');
shaped('blue.ice',['III','III','III'],{I:'packed.ice'},'blue.ice');
shaped('jack.o.lantern',['P','T'],{P:'carved.pumpkin',T:'torch'},'jack.o.lantern');
shaped('melon',['MMM','MMM','MMM'],{M:'melon.slice'},'melon');
shaped('glistering.melon.slice',['NNN','NMN','NNN'],{N:'gold.nugget',M:'melon.slice'},'glistering.melon.slice',1,'materials');
shaped('chain',['N','I','N'],{N:'iron.nugget',I:'iron.ingot'},'chain',1,'materials');
for (const material of ['gold','iron']) shaped(`${material}.ingot.from.nuggets`,['NNN','NNN','NNN'],{N:`${material}.nugget`},`${material}.ingot`,1,'materials');
for (const [id,inputs,count] of [['sugar',['sugar.cane'],1],['pumpkin.seeds',['pumpkin'],4],['melon.seeds',['melon.slice'],1],
  ['pumpkin.pie',['egg','sugar','pumpkin'],1],['iron.nugget',['iron.ingot'],9],['gold.nugget',['gold.ingot'],9]]) {
  RECIPES.register({id,type:'shapeless',ingredients:inputs,output:{id,count},category:'materials'});
}
for (const item of ARMOR_ITEMS) if (item.ingredient) shaped(item.id, item.pattern, { X: item.ingredient }, item.id, 1, 'tools');
shaped('bow',[' ST','S T',' ST'],{S:'stick',T:'string'},'bow',1,'tools');
shaped('arrow',['F','S','E'],{F:'flint',S:'stick',E:'feather'},'arrow',4,'tools');
shaped('torch',['C','S'],{C:'coal',S:'stick'},'torch',4);
shaped('ladder',['S S','SSS','S S'],{S:'stick'},'ladder',3,'building');
const dyeRecipe = (id, ingredients, output, count = 1, category = 'materials') =>
  RECIPES.register({ id, type: 'shapeless', ingredients, output: { id: output, count }, category });
for (const flower of FLOWER_DYES) dyeRecipe(flower.dye + '.from.' + flower.id, [flower.id], flower.dye);
dyeRecipe('brown.dye.from.cocoa',['cocoa.beans'],'brown.dye');
for (const [one, two, output] of [['blue','green','cyan'], ['green','white','lime'], ['black','white','gray'], ['gray','white','light.gray']]) {
  dyeRecipe(output + '.dye.mix', [one + '.dye', two + '.dye'], output + '.dye', 2);
}
for (const color of Object.keys(DYE_COLORS)) {
  const wool = woolIdForColor(color), bed = bedIdForColor(color), dye = color + '.dye', carpet = color + '.carpet';
  shaped('bed.' + wool, ['WWW', 'PPP'], { W: wool, P: anyPlanks }, bed);
  shaped(carpet, ['WW'], { W: wool }, carpet, 3);
  shaped(color + '.stained.glass', ['GGG', 'GDG', 'GGG'], { G: 'glass', D: dye }, color + '.stained.glass', 8);
  for (const [group, output] of [['wool', wool], ['beds', bed], ['carpets', carpet]]) {
    dyeRecipe(output + '.recolor', [{ group }, dye], output, 1, 'building');
  }
}
for (const armor of ARMOR_ITEMS.filter(item => item.armor.material === 'leather')) {
  RECIPES.register({ id: armor.id + '.dye', type: 'shapeless', ingredients: [armor.id, { group: 'dyes' }],
    output: { id: armor.id, count: 1 }, category: 'tools', dyeArmor: true });
}
shaped('bread',['WWW'],{W:'wheat'},'bread',1,'materials');
shaped('cookie',['WCW'],{W:'wheat',C:'cocoa.beans'},'cookie',8,'materials');
RECIPES.register({ id:'flint.and.steel', type:'shapeless', ingredients:['flint','iron.ingot'],
  output:{id:'flint.and.steel',count:1}, category:'tools' });
shaped('stone.bricks',['MM','MM'],{M:'stone'},'stone.bricks',4);
RECIPES.register({ id: 'bone.meal', type: 'shapeless', ingredients: ['bone'],
  output: { id: 'bone.meal', count: 3 }, category: 'materials' });
const masonryPatterns = [
  ['slab', ['MMM'], 6], ['stairs', ['M  ', 'MM ', 'MMM'], 4], ['wall', ['MMM', 'MMM'], 6],
];
for (const base of [...STONE_SHAPES.map(([id]) => id), ...NETHER_BRICK_FAMILIES.map(({ id }) => id)]) {
  for (const [shape, pattern, count] of masonryPatterns) shaped(`${base}.${shape}`, pattern, { M: base }, `${base}.${shape}`, count);
}
shaped('nether.bricks', ['BB', 'BB'], { B: 'nether.brick' }, 'nether.bricks');
shaped('nether.bricks.fence', ['MBM', 'MBM'], { M: 'nether.bricks', B: 'nether.brick' }, 'nether.bricks.fence', 6);
shaped('chiseled.nether.bricks', ['S', 'S'], { S: 'nether.bricks.slab' }, 'chiseled.nether.bricks');
shaped('red.nether.bricks', ['BW', 'WB'], { B: 'nether.brick', W: 'nether.wart' }, 'red.nether.bricks');
shaped('glowstone', ['DD', 'DD'], { D: 'glowstone.dust' }, 'glowstone');
shaped('chiseled.stone.bricks',['M','M'],{M:'stone.bricks.slab'},'chiseled.stone.bricks');
for(const stone of ['granite','diorite','andesite'])shaped(`polished.${stone}`,['MM','MM'],{M:stone},`polished.${stone}`,4);
for(const [mineral,,,,hardness,item] of MINERALS)if(hardness){
  shaped(`${mineral}.block`,['MMM','MMM','MMM'],{M:item},`${mineral}.block`);
  RECIPES.register({id:`${mineral}.unpack`,type:'shapeless',ingredients:[`${mineral}.block`],output:{id:item,count:9},category:'materials'});
}
const patterns={pickaxe:['MMM',' S ',' S '],axe:['MM','MS',' S'],shovel:['M','S','S'],hoe:['MM',' S',' S'],sword:['M','M','S']};
for(const [material] of TOOL_MATERIALS)for(const type of TOOL_TYPES) {
  const M=material==='wood'?anyPlanks:material==='stone'?'cobblestone':material==='diamond'?'diamond':`${material}.ingot`;
  shaped(`${material}.${type}`,patterns[type],{M,S:'stick'},`${material}.${type}`,1,'tools');
}
shaped('shears',[' I','I '],{I:'iron.ingot'},'shears',1,'tools');
