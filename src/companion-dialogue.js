import { ITEMS } from './inventory.js';
import { BLOCK_TYPES } from './block-types.js';
import { RECIPES, ingredientMatches } from './recipes.js';
import { SMELTING } from './smelting.js';

export const COMPANION_INTENTS = ['talk','clarify','follow','stay','pickup','gather','break','counter','accept',
  'decline','lend','gift','toolOwnership','byHand','status','collect','cancel','trade','drop'];
export const COMPANION_PERSONAS = {
  jenny:'You are Jenny, a warm, conversational Templecraft companion. Give concrete answers. You may tease playfully or flirt lightly when it fits. Be firm when upset.',
  verity:'You are Verity, a direct, concise Templecraft companion. Lead with the answer, then add a short explanation if it helps.',
};
const normalize = text => ' ' + text.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim() + ' ';
const label = id => ITEMS.get(id)?.name ?? id;

export function carriedSummary(inventory) {
  const totals = new Map();
  for (const stack of [...inventory.slots.slice(0,41),inventory.cursor]) {
    if (stack && ITEMS.has(stack.id)) totals.set(stack.id,(totals.get(stack.id) ?? 0)+stack.count);
  }
  return [...totals].map(([id,count]) => ({ id,count }));
}

export function mentionedItems(text, registry = ITEMS) {
  const words = normalize(text), matches = [];
  for (const item of registry.values()) {
    for (const phrase of new Set([normalize(item.name),normalize(item.id)])) {
      const base = phrase.trimEnd(), plural = base.replace(/([^aeiou])y$/,'$1ie')
        + (/(?:sh|ch|ss|x|z)$/.test(base) ? 'es' : 's');
      for (const form of [phrase,plural+' ']) if (words.includes(form)) matches.push({ id:item.id,phrase:form });
    }
  }
  return [...new Set(matches.filter(match => !matches.some(other => other.id !== match.id
    && other.phrase.length > match.phrase.length && other.phrase.includes(match.phrase))).map(match => match.id))];
}

export function recipeFacts(ids, inventory = []) {
  const owns = new Set(inventory.map(s => s.id));
  const relevant = id => ids.includes(id);
  const facts = RECIPES.forGrid(3).filter(r => relevant(r.output.id)).slice(0,12).map(r => {
    const station = r.grids.includes(2) ? 'player grid or crafting table' : 'crafting table';
    const ingredient = input => {
      if (!input) return 'empty';
      const example = input.item ?? [...owns].find(id => ingredientMatches(id,input,ITEMS)) ?? input.group ?? input.tag;
      return input.count + ' ' + label(example);
    };
    const inputs = r.cells.map(ingredient);
    const directions = r.width
      ? Array.from({ length:r.height }, (_,y) => inputs.slice(y*r.width,(y+1)*r.width).join(' | ')).join(' / ')
      : inputs.join(' + ');
    return `${r.output.count} ${label(r.output.id)} (${r.output.id}) on ${station} with ${directions}.`;
  });
  for (const recipe of SMELTING.values()) if (relevant(recipe.output)) {
    facts.push(`Smelt ${label(recipe.input)} to make ${recipe.count ?? 1} ${label(recipe.output)} (${recipe.output}) in a furnace.`);
  }
  return facts.slice(0,14);
}

export function explicitlyGiftsTool(text) {
  const words = normalize(text).trim();
  return !/\b(?:no|not|never|don t|borrow|loan|give it back|need it back|want it back)\b/.test(words)
    && /^(?:(?:yes|yeah|sure|please) )?(?:you can (?:keep|have)|keep (?:it|the|my|this|that)|it s yours|i want you to keep|i m giving you)\b/.test(words);
}

export function validReply(result) {
  const whole = n => Number.isSafeInteger(n) && n >= 1;
  return Boolean(result && typeof result.reply === 'string' && result.reply.length <= 650
    && (result.intent !== 'talk' && result.intent !== 'clarify' || result.reply.trim())
    && COMPANION_INTENTS.includes(result.intent)
    && (result.itemId === null || (result.intent === 'break' ? BLOCK_TYPES.has(result.itemId) : result.itemId === 'wood' || ITEMS.has(result.itemId)))
    && (result.quantity === null || whole(result.quantity))
    && (result.payment === null || ITEMS.has(result.payment?.id) && whole(result.payment.count))
    && (result.toolId === null || ITEMS.get(result.toolId)?.tool)
    && [null,'loan','gift'].includes(result.toolTerms)
    && typeof result.half === 'boolean' && typeof result.aimed === 'boolean'
    && (result.items == null || result.intent === 'gather' && result.itemId === null && result.quantity === null
      && Array.isArray(result.items) && result.items.length >= 2 && result.items.length <= 4
      && new Set(result.items.map(item => item?.id)).size === result.items.length
      && result.items.every(item => (item?.id === 'wood' || ITEMS.has(item?.id)) && whole(item?.quantity))));
}
