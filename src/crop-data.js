export const CROPS = Object.freeze({
  'carrot.crop': { seed: 'carrot', product: 'carrot', name: 'Carrot' },
  'potato.crop': { seed: 'potato', product: 'potato', name: 'Potato' },
  'wheat.crop': { seed: 'wheat.seeds', product: 'wheat', name: 'Wheat', grain: true },
  'pumpkin.stem': {seed:'pumpkin.seeds',product:'pumpkin',name:'Pumpkin',stem:true},
  'melon.stem': {seed:'melon.seeds',product:'melon',name:'Melon',stem:true},
});
export const cropStage = (id, age) => CROPS[id]?.grain ? age : age === 7 ? 3 : Math.min(2, Math.floor(age / 2));
export const cropTexture = (id, age) => CROPS[id]?.stem ? `${id}.${age}` : id.split('.')[0] + '.stage.' + cropStage(id, age);
export const cropHeight = (id, age) => (CROPS[id]?.grain ? 3 + age * 1.5 : 4 + cropStage(id, age) * 2) / 16;
export function cropDrops({ block, random = Math.random }) {
  const crop = CROPS[block.id];
  if (crop.stem) return [{id:crop.seed,count:1}];
  if (block.state.age < 7) return [{ id: crop.seed, count: 1 }];
  let extra = 0;
  for (let roll = 0; roll < 3; roll++) if (random() < 4 / 7) extra++;
  return crop.grain ? [{ id: crop.product, count: 1 }, { id: crop.seed, count: 1 + extra }]
    : [{ id: crop.product, count: 2 + extra }];
}
