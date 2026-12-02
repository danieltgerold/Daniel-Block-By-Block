import { ITEMS } from './inventory.js';
import { remainingDurability } from './stack-data.js';
export function damageMainTool(controller,amount=1) {
  return damageSlot(controller, controller.inventory.selected, amount);
}
export function damageSlot(controller, slot, amount=1) {
  const inv=controller.inventory,stack=inv.slots[slot],item=ITEMS.get(stack?.id);
  if(controller.gameMode==='creative'||!item?.durability||amount<=0)return false;
  stack.damage=(stack.damage??0)+amount;
  if (!remainingDurability(item, stack)) {
    inv.slots[slot] = null;
    controller.world?.onSound?.('tool.break');
  }
  inv.changed();return true;
}
export function miningWearCost(block, item) {
  if (!(block.definition.hardness > 0)) return 0;
  const type = item?.tool?.type;
  return type === 'sword' ? 2 : ['pickaxe','axe','shovel'].includes(type)
    || ['shears','hoe'].includes(type) && block.definition.tags.includes('leaves') ? 1 : 0;
}
export function miningToolWear(controller,block) {
  damageMainTool(controller,miningWearCost(block, ITEMS.get(controller.inventory.mainHand?.id)));
}
export function useHoe(controller,world,hit,{ hand, slot }) {
  if(!hit||hit.normal.y<0||!['dirt','grass.block'].includes(world.blockIdAt(hit.x,hit.y,hit.z))||world.hasBlock(hit.x,hit.y+1,hit.z))return false;
  const success=world.setBlock(hit.x,hit.y,hit.z,'farmland');
  if(success){damageSlot(controller,slot,1);controller.requestSwing(hand);}
  return success;
}
