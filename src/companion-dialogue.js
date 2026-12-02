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

const answer = (reply, intent = 'talk', fields = {}) => ({
  reply,intent,itemId:null,quantity:null,payment:null,toolId:null,toolTerms:null,half:false,aimed:false,items:null,...fields,
});
const smallNumbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const scales = { hundred:100, thousand:1000, million:1_000_000, billion:1_000_000_000 };
const numberWords = [...smallNumbers,...tens,...Object.keys(scales)].join('|');
const numberPhrase = new RegExp(`\\b(?:minus )?(?:${numberWords})(?:[ -](?:and )?(?:${numberWords}))*\\b`);

function requestedQuantity(text) {
  const digits = text.match(/(?<![a-z\d.])[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?![a-z\d])/i);
  if (digits) return Number(digits[0].replaceAll(',',''));
  const phrase = text.match(numberPhrase)?.[0];
  if (phrase) {
    if (phrase.startsWith('minus ')) return -1;
    let total = 0, group = 0;
    for (const word of phrase.split(/[ -]/)) {
      if (word === 'hundred') group = (group || 1)*100;
      else if (Object.hasOwn(scales,word)) { total += (group || 1)*scales[word]; group = 0; }
      else if (tens.includes(word)) group += (tens.indexOf(word)+2)*10;
      else if (word !== 'and') group += smallNumbers.indexOf(word);
    }
    return total+group;
  }
  if (/\b(?:a|one) couple\b/.test(text)) return 2;
  if (/\bhalf (?:a|one) dozen\b/.test(text)) return 6;
  if (/\b(?:a|one) dozen\b/.test(text)) return 12;
  if (/\b(?:a|an|one)(?: single)?\s+[a-z]/.test(text)) return 1;
  return null;
}

export function explicitlyGiftsTool(text) {
  const words = normalize(text).trim();
  return !/\b(?:no|not|never|don t|borrow|loan|give it back|need it back|want it back)\b/.test(words)
    && /^(?:(?:yes|yeah|sure|please) )?(?:you can (?:keep|have)|keep (?:it|the|my|this|that)|it s yours|i want you to keep|i m giving you)\b/.test(words);
}

function targetIds(text, intent) {
  const ids = mentionedItems(text,intent === 'break' ? BLOCK_TYPES : ITEMS);
  if (ids.length || !/\b(?:wood|logs?)\b/i.test(text)) return ids;
  if (intent === 'gather') return ['wood'];
  return intent === 'drop' || intent === 'trade' ? ['oak.log'] : [];
}

function gatherItems(text) {
  const items = new Map();
  const pieces = text.split(/[.!?;]\s+|,\s+|\band\b/i);
  let quantityPrefix = '';
  for (const piece of pieces) {
    const phrase = quantityPrefix ? quantityPrefix + ' and ' + piece : piece;
    const ids = targetIds(phrase,'gather');
    if (!ids.length) {
      quantityPrefix = /\b(?:hundred|thousand)\s*$/i.test(phrase) ? phrase : '';
      continue;
    }
    quantityPrefix = '';
    const quantity = requestedQuantity(phrase);
    if (ids.length !== 1) return null;
    if (quantity !== null || !items.has(ids[0])) items.set(ids[0],quantity);
  }
  return [...items].map(([id,quantity]) => ({ id,quantity:quantity ?? 4 }));
}

export function companionRequest(npc, text, context = {}) {
  const addressed = text.toLowerCase().trim().replace(/^(?:hey[ ,]+)?(?:jenny|verity)[ ,:]+/,'');
  const request = addressed
    .replace(/^please[ ,]+/,'').replace(/^(?:(?:can|could|would|will) you|i (?:need|want) you to|would you mind)[ ,]+/,'')
    .replace(/^(?:please[ ,]+)?help (?:me|us)(?: (?:to|with))?[ ,]+/,'').replace(/^please[ ,]+/,'');
  const words = normalize(request).trim(), verity = npc === 'verity';
  const yes = /^(?:yes|yeah|yep|sure|okay|yes please)$/.test(words);
  const no = /^(?:no|no thanks)$/.test(words);
  const lastReply = context.lastReply ?? '';
  if ((yes || no) && lastReply.trim().endsWith('?')) {
    if (context.job?.loan || context.offer?.tool) {
      if (/\b(?:can|could|may) i keep\b[^?]*\?$/i.test(lastReply)) {
        return answer('','toolOwnership',{toolTerms:yes ? 'gift' : 'loan'});
      }
      if (yes && /\bshould i return\b[^?]*\?$/i.test(lastReply)) return answer('','toolOwnership',{toolTerms:'loan'});
    }
    return answer('What are you deciding on? Say “deal” to take the current offer.','clarify');
  }
  if (/^(?:yes|deal|okay deal|ok deal|i accept|agreed|sounds good|go ahead|do it|yes please)(?: please)?$/.test(words)) return answer('','accept');
  if (/^(?:no|no thanks|pass|i decline|decline|no deal|never mind|forget it)$/.test(words)) return answer('','decline');
  if (/\b(?:need|want|give|bring|return)\b.*\b(?:it|pickaxe|pick|tool|axe|shovel|shears|sword|hoe)\s+back\b/.test(words)
      && !/\b(?:borrow|lend)\b/.test(words)) return answer('','toolOwnership',{toolTerms:'loan'});
  if (/\b(?:borrow|lend|loan)\b/.test(words) && !/^(?:how|why|what|when)\b/.test(words)
      && !/\b(?:don t|cannot|can t|may i|can i)\b/.test(words)) {
    const toolWords = request.replace(/\bpick\b(?!\s+up)/g,'pickaxe');
    const ids = mentionedItems(toolWords).filter(id => ITEMS.get(id)?.tool);
    if (ids.length > 1) return answer('Which tool should I borrow?','clarify');
    return answer('','lend',{toolId:ids[0] ?? null,toolTerms:'loan'});
  }
  if (explicitlyGiftsTool(request) && (context.job?.loan || context.offer?.tool)) return answer('','toolOwnership',{toolTerms:'gift'});
  if (explicitlyGiftsTool(request) && /^(?:you can have|you can keep|have|keep|take)\b/.test(words)) {
    const ids = mentionedItems(request.replace(/\bpick\b/g,'pickaxe')).filter(id => ITEMS.get(id)?.tool);
    if (ids.length === 1) return answer('','lend',{toolId:ids[0],toolTerms:'gift'});
  }
  if (/^(?:here s|here is|i m giving you|i want to give you|you can have)\b.*\bas a gift\b/.test(words)) {
    const id = mentionedItems(request).find(id => ['bread','carrot','stick'].includes(id));
    const count = requestedQuantity(request) ?? 1;
    if (id && Number.isSafeInteger(count) && count > 0) return answer('','gift',{payment:{id,count}});
  }
  if (/^(?:(?:just )?(?:do|mine|break|gather|work)(?: it)? by hand|by hand)\b/.test(words)) return answer('','byHand');
  if (/^(?:are you (?:done|finished)|any progress|progress|job status|how (?:s it going|much (?:did|have) you)|did you finish|what tool do you need|what (?:did|have) you (?:get|gather|find))\b/.test(normalize(addressed).trim())) return answer('','status');
  const exchange = request.match(/^(?:i(?:'|’)ll (?:give|trade|pay)(?: you)?|i can (?:give|pay)(?: you)?|trade(?: you)?)\s+(.+?)\s+for\s+(.+)$/i);
  if (exchange) {
    const [paid, wanted] = exchange.slice(1).map(part => targetIds(part,'trade'));
    const price = requestedQuantity(exchange[1]) ?? 1, amount = requestedQuantity(exchange[2]) ?? 1;
    if (paid.length !== 1 || wanted.length !== 1) return answer('Which item are you offering, and what would you like in return?','clarify');
    if (![price,amount].every(n => Number.isSafeInteger(n) && n > 0)) return answer('How many of each? Give me whole numbers.','clarify');
    return answer('','trade',{itemId:wanted[0],quantity:amount,payment:{id:paid[0],count:price}});
  }
  const barter = request.match(/^(?:(?:can|could|may) i )?(?:trade|barter)(?: with you)?\s+for\s+(.+)$/i);
  if (barter) {
    const ids = targetIds(barter[1],'trade'), quantity = requestedQuantity(barter[1]) ?? 1;
    if (ids.length !== 1) return answer('What would you like to trade for?','clarify');
    if (!Number.isSafeInteger(quantity) || quantity < 1) return answer('How many would you like?','clarify');
    return answer('','trade',{itemId:ids[0],quantity});
  }
  const drop = request.match(/^(?:drop|toss)(?: me)?\s+(.+)$/i);
  if (drop) {
    const ids = targetIds(drop[1],'drop'), quantity = requestedQuantity(drop[1]) ?? 1;
    if (ids.length !== 1) return answer('What item should I drop for you?','clarify');
    if (!Number.isSafeInteger(quantity) || quantity < 1) return answer('How many should I drop?','clarify');
    return answer('','drop',{itemId:ids[0],quantity});
  }
  const handover = words.match(/^(?:(?:can|could|may) i (?:have|get|take|collect|pick up)|(?:hand|give) me|bring me the)\s+(.+)$/);
  if (handover && !/\b(?:how|where|why)\b/.test(words)) {
    const ids = targetIds(handover[1],'gather');
    if (ids.length > 1) return answer('Which one would you like me to hand over first?','clarify');
    if (ids.length || context.job || context.recovery || /^(?:what|whatever|the results|the items|my tool|my pick|everything)\b/.test(handover[1])) {
      return answer('','collect',{itemId:ids[0] ?? null});
    }
  }
  if (/^(?:collect(?: my| the) (?:results|items)|collect)$/.test(words)) return answer('','collect');
  if (/^(?:actually\b.*\b(?:make|change)|(?:make|change) (?:that|it|the order)|do half|how about|what about|can you do it for|i ll (?:give|pay)|i can (?:give|pay))\b/.test(normalize(addressed).trim())) {
    const ids = mentionedItems(request);
    const paymentId = context.offer?.intent === 'trade' ? ids[0] : ids.find(id => ['bread','carrot','stick'].includes(id));
    const amount = requestedQuantity(request);
    const half = /\bhalf\b/.test(words);
    if (context.offer && (paymentId || half || amount !== null && /\b(?:actually|make|change)\b/.test(words))) {
      if (amount !== null && (!Number.isSafeInteger(amount) || amount < 1)) return answer('How many? Give me a positive whole number.','clarify');
      return answer('','counter',{quantity:paymentId || half ? null : amount,
        payment:paymentId ? {id:paymentId,count:amount ?? 1} : null,half});
    }
  }
  if (request === addressed && /^(?:picking|fetching|gathering|getting|bringing|mining|chopping|collecting)\b/.test(words)) return null;
  if (/^(?:cancel(?: the| this| your)? job|cancel|stop the job)(?: please)?$/.test(words)) return answer('I can stop the job.','cancel');
  if (/^(?:stay(?: here)?|wait here)(?: please)?$/.test(words)) return answer('I can wait here.','stay');
  if (/^(?:follow me|come with me)(?: please)?$/.test(words)) return answer(verity ? 'I can follow.' : 'I can keep a few blocks behind you.','follow');
  const intent = /^(?:pick up|pickup|picking up|fetch|fetching|collect the drop|pick (?:it|that|these) up)\b/.test(words) ? 'pickup'
    : /^(?:break|remove|clear away|tear down)\b/.test(words) || /^mine\b.*\bblocks?\b/.test(words) ? 'break'
    : /^(?:gather|gathering|(?:get|bring|grab)(?: me)?|getting|bringing|mine|mining|chop|chopping|collect|collecting)\b/.test(words) ? 'gather' : null;
  if (!intent || /^(?:mine (?:is|was)|mining (?:is|was))\b/.test(words)
      || /\b(?:recipe|instructions|how to|advice|tips?)\b/.test(words)) return null;
  if (intent === 'gather' && !/\bor\b/.test(words)) {
    const items = gatherItems(request.split(/\s+(?:with|using)\s+(?:my|your|an?|the)\b/i)[0]);
    if (items?.length > 1) {
      if (items.length > 4) return answer('Pick up to four items for this trip.','clarify');
      if (items.some(item => !Number.isSafeInteger(item.quantity) || item.quantity < 1)) {
        return answer('Give me a positive whole number for each item.','clarify');
      }
      return answer('','gather',{items});
    }
    if (items?.length === 1) {
      const [{id,quantity}] = items;
      if (!Number.isSafeInteger(quantity) || quantity < 1) return answer('How many should I gather?','clarify');
      return answer('','gather',{itemId:id,quantity});
    }
  }
  const ids = targetIds(request,intent);
  if (ids.length > 1) return answer(`Which one do you mean, ${ids.map(label).join(' or ')}?`,'clarify');
  const id = ids[0] ?? null;
  const aimed = intent === 'break' && /^(?:break|remove|clear away|tear down|mine) (?:that|this|it)\b/.test(words);
  const dropped = intent === 'pickup' && /\b(drop|drops|that|nearby|these|it)\b/.test(words);
  if (!id && !dropped && !aimed) return answer('Which block or item should I look for?','clarify');
  const quantity = requestedQuantity(request) ?? (aimed ? 1 : /\bsome\b/.test(words) || intent !== 'pickup' ? 4 : null);
  if (quantity !== null && (!Number.isSafeInteger(quantity) || quantity < 1)) return answer('Tell me a positive whole number of items.','clarify');
  return answer(verity ? 'Here’s the offer.' : 'I had a look. Here’s what I can offer.',intent,{itemId:id,quantity,aimed});
}

export function offlineReply(npc, text, inventory, extraFacts = [], context = {}) {
  const request = companionRequest(npc,text,context);
  if (request) return request;
  const words = normalize(text), ids = mentionedItems(text);
  const verity = npc === 'verity';
  if (/\b(joke|pun)\b/.test(words)) return answer(verity
    ? 'Why did the gravel quit? It couldn’t handle the pressure.'
    : 'My pickaxe and I are on a break. It said I was taking it for granite.');
  const facts = recipeFacts(ids,inventory);
  if (/\b(craft|crafting|recipe|make|smelt)\b/.test(words) && facts.length) return answer(facts.slice(0,2).join(' '));
  if (/^(?:hi|hello|hey|hey there|good morning|good evening|what s up)$/.test(words.trim())) {
    return answer(verity ? 'Hey. What are you working on?' : 'Hey! What are you building today?');
  }
  if (/\b(?:thanks|thank you|appreciate it)\b/.test(words)) return answer(verity ? 'Anytime.' : 'You’re welcome! Glad I could help.');
  if (/^(?:how|what|which|where|when|why|does|do|is|are|tell me|show me)\b/.test(words.trim()) && extraFacts.length) {
    return answer(extraFacts.slice(0,2).join(' '));
  }
  if (context.job) return answer(verity ? 'Do you want a progress update or something handed over?'
    : 'I’m not sure I caught that. Are you asking how the job is going, or do you want me to hand something over?');
  return answer(verity ? 'What would you like me to do?' : 'I’m not sure what you mean. What would you like a hand with?');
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
