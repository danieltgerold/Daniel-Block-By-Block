export const stackKey = stack => stack ? `${stack.id}:${stack.damage??0}:${stack.color??''}` : '';
export const sameStack = (a,b) => Boolean(a&&b&&stackKey(a)===stackKey(b));

export function usableDurability(item) {
  return item?.durability ? item.durability + (item.durabilityOffset ?? 1) : 0;
}
export function remainingDurability(item, stack) {
  return Math.max(0, usableDurability(item) - (stack.damage ?? 0));
}
