import { ITEMS } from '../src/inventory.js';
import { BLOCK_TYPES } from '../src/block-types.js';
import { COMPANION_INTENTS, COMPANION_PERSONAS, mentionedItems, recipeFacts, validReply } from '../src/companion-dialogue.js';
import { referenceFacts, validSituation } from '../src/companion-reference.js';

const ENDPOINT = '/api/companion';
const GROQ = 'https://api.groq.com/openai/v1/chat/completions';
const schema = { type:'object', additionalProperties:false,
  required:['reply','intent','itemId','quantity','payment','toolId','toolTerms','half','aimed','items'],
  properties:{ reply:{type:'string'}, intent:{type:'string',enum:COMPANION_INTENTS},
    itemId:{type:['string','null']}, quantity:{type:['integer','null']},
    payment:{ anyOf:[{type:'null'},{type:'object',additionalProperties:false,required:['id','count'],
      properties:{ id:{type:'string'},count:{type:'integer'} }}] },
    toolId:{type:['string','null']}, toolTerms:{type:['string','null'],enum:['loan','gift',null]},
    half:{type:'boolean'}, aimed:{type:'boolean'},
    items:{ anyOf:[{type:'null'},{type:'array',items:{type:'object',additionalProperties:false,required:['id','quantity'],
      properties:{id:{type:'string'},quantity:{type:'integer'}}}}] } } };

function dialogueContext(value) {
  const goodId = id => ITEMS.has(id) || BLOCK_TYPES.has(id) || id === 'wood';
  const positive = n => Number.isSafeInteger(n) && n > 0;
  const { offer,job,aimed,recovery } = value ?? {};
  const request = data => data && ['break','pickup','gather','drop','trade'].includes(data.intent) && goodId(data.id) && positive(data.quantity)
    ? { intent:data.intent,id:data.id,quantity:data.quantity } : null;
  const items = data => Array.isArray(data?.items) ? data.items.slice(0,4).filter(item => goodId(item?.id) && positive(item.quantity))
    .map(item => ({id:item.id,quantity:item.quantity,done:Number.isSafeInteger(item.done) ? Math.max(0,Math.min(item.done,item.quantity)) : 0})) : null;
  const short = text => typeof text === 'string' ? text.slice(0,200) : null;
  const validOffer = request(offer), validJob = request(job);
  return {
    aimed:BLOCK_TYPES.has(aimed) ? aimed : null,
    offer:validOffer && { ...validOffer, items:items(offer), payment:ITEMS.has(offer.payment?.id) && positive(offer.payment.count) ?
      { id:offer.payment.id,count:offer.payment.count } : null,
      tool:ITEMS.get(offer.tool?.id)?.tool ? { id:offer.tool.id,gift:offer.tool.gift === true } : null,
      toolNeeded:short(offer.toolNeeded) },
    job:validJob && { ...validJob, items:items(job), done:positive(job.done) ? Math.min(job.done,job.quantity) : 0,
      phase:['work','return','ready'].includes(job.phase) ? job.phase : null,
      loan:ITEMS.get(job.loan)?.tool ? job.loan : null, keepLoan:job.keepLoan === true, toolNeeded:short(job.toolNeeded) },
    recovery:recovery === true,
  };
}

const json = (res, status, value) => {
  res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' });
  res.end(JSON.stringify(value));
};

function readBody(req, signal) {
  return new Promise((resolve,reject) => {
    let size = 0, chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size <= 16_384) chunks.push(chunk);
      else { chunks = []; reject(new Error('Request too large')); }
    });
    req.on('end', () => {
      if (size <= 16_384) {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(new Error('Invalid JSON')); }
      }
    });
    req.on('error', reject);
    req.on('aborted', () => reject(new Error('Request canceled')));
    signal.addEventListener('abort', () => reject(new Error('Request timed out')), { once:true });
  });
}

export function companionApi(apiKey, fetchUpstream = fetch) {
  let pending = 0;
  const handler = async (req,res,next) => {
    if (req.url?.split('?')[0] !== ENDPOINT) return next();
    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json')) return json(res,405,{ error:'Use a JSON POST.' });
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) return json(res,403,{ error:'Use the game’s origin.' });
    if (!apiKey) return json(res,503,{ error:'Dialogue is offline.' });
    if (pending >= 2) return json(res,429,{ error:'Dialogue is busy.' });
    pending++;
    const abort = new AbortController();
    res.once('close', () => abort.abort());
    const timer = setTimeout(() => abort.abort(),9000);
    try {
      let body;
      try { body = await readBody(req,abort.signal); } catch {
        if (!res.destroyed) return json(res,400,{ error:'Invalid dialogue request.' });
        return;
      }
      if (!Object.hasOwn(COMPANION_PERSONAS,body?.npc) || typeof body.message !== 'string' || !body.message.trim() || body.message.length > 500) {
        return json(res,400,{ error:'Invalid dialogue request.' });
      }
      const inventory = (Array.isArray(body.inventory) ? body.inventory : []).slice(0,42)
        .filter(s => ITEMS.has(s?.id) && Number.isSafeInteger(s.count) && s.count > 0 && s.count <= 4096)
        .map(({id,count}) => ({id,count}));
      const history = (Array.isArray(body.history) ? body.history : []).slice(-6)
        .filter(row => ['assistant','user'].includes(row?.role) && typeof row.content === 'string')
        .map(row => ({ role:row.role,content:row.content.slice(0,500) }));
      const message = body.message.trim();
      const ids = [...new Set([message,...history.map(row => row.content)].flatMap(text => mentionedItems(text)))];
      const mentionedBlocks = mentionedItems(message,BLOCK_TYPES);
      const negotiation = dialogueContext(body.context);
      const situation = validSituation(body.situation);
      const reference = referenceFacts(message,mentionedItems(message),inventory,situation,[]);
      const combat = /\b(fight|gear|weapons?|skeleton|zombie|spider|boomer|enderman|armor|upgrade)\b/i.test(message)
        || reference.some(fact => fact.startsWith('Your strongest carried melee hit'));
      const basics = combat ? ['stone.sword','iron.sword','bow','arrow','iron.chestplate'] : [];
      const recipeIds = [...new Set([...ids,...basics,'crafting.table','furnace'])];
      const recipes = recipeFacts(recipeIds,inventory);
      const instructions = COMPANION_PERSONAS[body.npc] + [
        ' Answer ordinary conversation, jokes, and follow-up questions naturally. Be concise, but give enough detail for a player to act.',
        ' For questions about the game, use the provided Templecraft facts and conversation context. If a mechanic is unknown, say so. Avoid assuming features from other games.',
        ' Where relevant, mention what the player can do with their current inventory, equipped items, health, and surroundings, and give a realistic upgrade using the recipe facts.',
        ' Classify the latest message against the current offer and job. Use talk for advice, questions about how to mine, jokes, or ordinary chat. Use clarify for an ambiguous target or agreement.',
        ' Use break for explicit block removal (quantity counts blocks), gather to mine a specific item, and pickup for existing drops. Some means four, a dozen means twelve, and aimed means the specific block the player refers to as “that” or “it”. Use registered IDs supplied in context.',
        ' Use counter for a quantity correction, a payment offer, or a request for half the work. Return only the proposed changes. Use accept or decline only for a decision on the current job offer.',
        ' Use lend to authorize taking a tool for the job. Use toolOwnership for whether an existing loan should be returned or kept. A tool is a loan unless the player explicitly offers it as a gift. A refusal to let you keep it means loan. Use gift only for explicitly gifted bread, carrots or sticks, with the stack in payment. Use byHand to request working without a tool.',
        ' Use status to ask about progress, collect to request handover, cancel to stop a job, follow to follow the player, or stay to wait. “Can I have the wood?” is collect, linked to the current job. Never respond to a job question with mining or recipe facts.',
        ' For multiple items in one gather request put each registered item and its own quantity in items. Leave itemId and quantity null for that case. Use wood for generic logs. For drop, set the item ID and count for the item to put on the ground. For trade, set itemId and quantity to what the player wants and payment to what they offer. Never confuse trade payment with the requested item.',
        ' For unused fields use null or false. For actionable intents keep reply empty. Only talk or clarify should include reply text. Never claim an action succeeded or agree on terms in your own text. The game creates the reply from the confirmed result.',
      ].join('');
      const context = JSON.stringify({ inventory, situation, reference, recipes, negotiation,
        mentionedBlocks:mentionedBlocks.map(id => ({id,name:BLOCK_TYPES.get(id).name})),
        mentionedItems:ids.map(id => ({id,name:ITEMS.get(id).name})) });
      const upstream = await fetchUpstream(GROQ,{ method:'POST',signal:abort.signal,
        headers:{ Authorization:'Bearer ' + apiKey,'Content-Type':'application/json' },
        body:JSON.stringify({ model:'openai/gpt-oss-20b',max_completion_tokens:768,reasoning_effort:'low',
          messages:[{role:'system',content:instructions},{role:'system',content:'Templecraft game data: '+context},...history,{role:'user',content:message}],
          response_format:{ type:'json_schema',json_schema:{ name:'templecraft_dialogue',strict:true,schema } } }),
      });
      if (!upstream.ok) throw new Error('Groq request failed');
      const result = JSON.parse((await upstream.json()).choices?.[0]?.message?.content ?? 'null');
      if (!validReply(result)) throw new Error('Invalid companion response');
      return json(res,200,result);
    } catch {
      if (!res.destroyed) return json(res,503,{ error:'Dialogue is offline.' });
    } finally {
      clearTimeout(timer);
      pending--;
    }
  };
  return {
    name:'templecraft-companion-api',
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}
