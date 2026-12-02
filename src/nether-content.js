const NETHER_BRICKS = 'nether.bricks';
const RED_NETHER_BRICKS = 'red.nether.bricks';

export const NETHER_BRICK_FAMILIES = [
  { id: NETHER_BRICKS, name: 'Nether Bricks', variantName: 'Nether Brick', color: '#50313e', shapes: ['slab', 'stairs', 'fence', 'wall'] },
  { id: RED_NETHER_BRICKS, name: 'Red Nether Bricks', variantName: 'Red Nether Brick', color: '#853237', shapes: ['slab', 'stairs', 'wall'] },
];

export const NETHER_INGREDIENTS = [
  { id: 'nether.brick', name: 'Nether Brick', color: '#6c4049' },
  { id: 'nether.wart', name: 'Nether Wart', color: '#ae3e48' },
  { id: 'glowstone.dust', name: 'Glowstone Dust', color: '#edbb57' },
];

const SHAPE_NAMES = { slab: 'Slab', stairs: 'Stairs', fence: 'Fence', wall: 'Wall' };
const SHAPE_STATES = {
  slab: { type: 'bottom' },
  stairs: { facing: 'north', half: 'bottom', shape: 'straight' },
};

function pickaxeMining(hardness) {
  const breakTicks = Math.ceil(hardness * 100);
  return { hardness, preferredTool: 'pickaxe', requiresTool: true, harvestLevel: 0, breakTicks, breakTime: breakTicks / 20 };
}

export function registerNetherBlocks(register) {
  const brickMining = pickaxeMining(2);
  register({ id: 'netherrack', name: 'Netherrack', color: '#91474a', creativeKind: 'stone', creativeCategory: 'nature', ...pickaxeMining(.4) });

  for (const { id, name, variantName, color, shapes } of NETHER_BRICK_FAMILIES) {
    register({ id, name, color, creativeKind: 'bricks', creativeMaterial: id, ...brickMining });
    for (const shape of shapes) {
      register({
        id: `${id}.${shape}`, name: `${variantName} ${SHAPE_NAMES[shape]}`, color, ...brickMining,
        faces: { all: id }, particleTexture: id, collisionShape: shape, opaque: false,
        creativeKind: shape, creativeMaterial: id, defaultState: SHAPE_STATES[shape],
        ...(shape === 'fence' ? { fenceGroup: 'nether' } : {}),
        ...(shape === 'slab' ? { drops: ({ block }) => [{ id: block.id, count: block.state?.type === 'double' ? 2 : 1 }] } : {}),
      });
    }
  }

  register({ id: 'cracked.nether.bricks', name: 'Cracked Nether Bricks', color: '#50313e', creativeKind: 'bricks', creativeMaterial: NETHER_BRICKS, ...brickMining });
  register({ id: 'chiseled.nether.bricks', name: 'Chiseled Nether Bricks', color: '#50313e', creativeKind: 'bricks', creativeMaterial: NETHER_BRICKS, ...brickMining });
  register({
    id: 'glowstone', name: 'Glowstone', color: '#f1c76c', lightEmission: 15,
    hardness: .3, breakTicks: 9, breakTime: .45, preferredTool: null,
    drops: ({ random = Math.random }) => [{ id: 'glowstone.dust', count: 2 + Math.floor(random() * 3) }],
  });
}
