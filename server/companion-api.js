import { ITEMS } from '../src/inventory.js';
import { BLOCK_TYPES } from '../src/block-types.js';
import { COMPANION_INTENTS, COMPANION_PERSONAS, mentionedItems, recipeFacts, validReply } from '../src/companion-dialogue.js';
import { referenceFacts, validSituation } from '../src/companion-reference.js';

export const COMPANION_ENDPOINT = '/api/companion';
const GROQ = 'https://api.groq.com/openai/v1/chat/completions';
const CHAT_MODEL = '@cf/meta/llama-3.2-3b-instruct';
const actionSchema = { type:'object', additionalProperties:false,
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
    anger:Number.isInteger(value?.anger) ? Math.max(0,Math.min(3,value.anger)) : 0,
  };
}

const narrationSchema = { type:'object',additionalProperties:false,required:['reply'],properties:{ reply:{type:'string'} } };
const json = (status, body, headers = {}) => Response.json(body,{
  status, headers:{'Cache-Control':'no-store',...headers},
});
const fail = (status, code, error, headers) => json(status,{code,error},headers);
const validNarration = value => typeof value?.reply === 'string' && value.reply.trim() && value.reply.length <= 650;

async function readJson(stream, limit) {
  const reader = stream?.getReader();
  if (!reader) throw new Error('Missing body');
  const decoder = new TextDecoder();
  let bytes = 0, text = '';
  try {
    for (;;) {
      const { done,value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new Error('Body too large');
      }
      text += decoder.decode(value,{stream:true});
    }
  } finally {
    reader.releaseLock();
  }
}

function narration(body, message, history, inventory) {
  const facts = JSON.stringify({
    result:body.outcome,
    inventoryAfter:inventory,
    contextAfter:dialogueContext(body.context),
  });
  return {
    name:'templecraft_narration', schema:narrationSchema, valid:validNarration,
    messages:[
      {role:'system',content:COMPANION_PERSONAS[body.npc]
        + ' Reply in character to the player after the game has processed their request. Only describe effects or terms confirmed by the game result. Preserve quantities, payment, caveats and next steps. Clearly distinguish an offer, work that has started, and items actually delivered. Use natural wording. Do not propose a second action or silently change the terms.'},
      ...history,{role:'user',content:message},
      {role:'system',content:'Confirmed Templecraft result and current state: '+facts},
    ],
  };
}

function plan(body, message, history, inventory) {
  const currentItems = mentionedItems(message);
  const ids = [...new Set([...currentItems,...history.flatMap(row => mentionedItems(row.content))])];
  const mentionedBlocks = mentionedItems(message,BLOCK_TYPES);
  const negotiation = dialogueContext(body.context);
  const situation = validSituation(body.situation);
  const reference = referenceFacts(message,currentItems,inventory,situation,[]);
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
    ' Use counter for a changed quantity, different payment, or half the work. Include only revised terms. An acceptance with any condition or different terms is a counter, not accept. Recognize natural unambiguous acceptances and refusals only when there is a current offer. Clarify when unsure.',
    ' Use lend to authorize taking a tool for the job. Use toolOwnership for whether an existing loan should be returned or kept. A tool is a loan unless the player explicitly offers it as a gift. A refusal to let you keep it means loan. Use gift only for explicitly gifted bread, carrots or sticks, with the stack in payment. Use byHand to request working without a tool.',
    ' Use status to ask about progress, collect to request handover, cancel to stop a job, follow to follow the player, or stay to wait. “Can I have the wood?” is collect, linked to the current job. Never respond to a job question with mining or recipe facts.',
    ' For multiple items in one gather request put each registered item and its own quantity in items. Leave itemId and quantity null for that case. Use wood for generic logs. For drop, set the item ID and count for the item to put on the ground. For trade, set itemId and quantity to what the player wants and payment to what they offer. Never confuse trade payment with the requested item.',
    ' For unused fields use null or false. For actionable intents keep reply empty. Only talk or clarify should include reply text. Never claim an action succeeded or agree on terms in your own text. The game validates actions and will give you the result for a separate reply.',
  ].join('');
  const gameData = JSON.stringify({ inventory, situation, reference, recipes, negotiation,
    mentionedBlocks:mentionedBlocks.map(id => ({id,name:BLOCK_TYPES.get(id).name})),
    mentionedItems:ids.map(id => ({id,name:ITEMS.get(id).name})) });
  return {
    name:'templecraft_dialogue', schema:actionSchema, valid:validReply,
    messages:[{role:'system',content:instructions},{role:'system',content:'Templecraft game data: '+gameData},
      ...history,{role:'user',content:message}],
  };
}

async function talkWithWorkersAI(env, body, message, history, inventory) {
  try {
    const quota = env.DIRECTORY.getByName('companion-ai-quota');
    if (!await quota.reserveCompanionReply()) {
      return fail(429,'daily-limit','Companion chat reached its daily limit. Try again after midnight UTC.');
    }
    const items = mentionedItems(message);
    const situation = validSituation(body.situation);
    const facts = JSON.stringify({
      context:dialogueContext(body.context),inventory,situation,
      reference:referenceFacts(message,items,inventory,situation,[]).slice(0,6),
      recipes:recipeFacts(items,inventory).slice(0,4),
    });
    const narrate = body.phase === 'narrate';
    const instructions = COMPANION_PERSONAS[body.npc] + (narrate
      ? ' Use the confirmed game result below. Preserve its quantities, terms, and next steps. Reply in character.'
      : ' Have a natural conversation as the character. Answer in plain text and keep it brief. Use the game data for game questions. You can talk and give advice, but this chat cannot start jobs, transfer items, or change the world. Never claim to have done so.');
    const system = {role:'system',content:instructions + (narrate
      ? '\nConfirmed game result: ' + body.outcome
      : '\nTemplecraft game data: ' + facts.slice(0,3000))};
    const messages = [system,...history,{role:'user',content:message}];
    const encoder = new TextEncoder();
    // Together with the daily request cap, bound the text sent to the free allocation.
    const bytes = () => encoder.encode(JSON.stringify(messages)).byteLength;
    while (messages.length > 2 && bytes() > 7000) messages.splice(1,1);
    while (bytes() > 7000) system.content = system.content.slice(0,-200);
    const result = await env.COMPANION_AI.run(CHAT_MODEL,{messages,max_tokens:192});
    const reply = typeof result?.response === 'string' ? result.response.trim().slice(0,650) : '';
    if (!reply) return fail(502,'invalid-reply','The AI sent an empty companion reply. Try again.');
    return json(200,narrate ? {reply} : {
      reply,intent:'talk',itemId:null,quantity:null,payment:null,toolId:null,toolTerms:null,
      half:false,aimed:false,items:null,
    });
  } catch {
    return fail(502,'connection','Could not connect to the AI for companion chat. Try again shortly.');
  }
}

export async function handleCompanion(request, env, fetchUpstream = fetch) {
  if (request.method !== 'POST') return fail(405,'method','Use a JSON POST for companion dialogue.',{Allow:'POST'});
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return fail(415,'content-type','Send a JSON companion request.');
  }
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) {
    return fail(403,'origin','Open companion dialogue from the Templecraft site.');
  }
  let body;
  try {
    body = await readJson(request.body,16_384);
  } catch {
    return fail(400,'request','Invalid companion request.');
  }
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  const narrate = body?.phase === 'narrate';
  if (typeof body?.npc !== 'string' || !Object.hasOwn(COMPANION_PERSONAS,body.npc) || !message || message.length > 500
      || (body.phase !== undefined && body.phase !== 'plan' && !narrate)
      || narrate && (typeof body.outcome !== 'string' || !body.outcome.trim() || body.outcome.length > 2000)) {
    return fail(400,'request','Invalid companion request.');
  }
  const apiKey = env.GROQ_API_KEY?.trim();
  if (!apiKey && !env.COMPANION_AI) {
    return fail(503,'unconfigured','Companion chat is offline. The server has no AI provider configured.');
  }
  const ip = request.headers.get('CF-Connecting-IP');
  if (env.COMPANION_RATE_LIMIT && ip && !(await env.COMPANION_RATE_LIMIT.limit({key:ip})).success) {
    return fail(429,'busy','Companion chat is busy. Try again in a minute.');
  }
  const inventory = (Array.isArray(body.inventory) ? body.inventory : []).slice(0,42)
    .filter(s => ITEMS.has(s?.id) && Number.isSafeInteger(s.count) && s.count > 0 && s.count <= 4096)
    .map(({id,count}) => ({id,count}));
  const history = (Array.isArray(body.history) ? body.history : []).slice(-8)
    .filter(row => ['assistant','user'].includes(row?.role) && typeof row.content === 'string')
    .map(row => ({role:row.role,content:row.content.slice(0,650)}));
  if (!apiKey) return talkWithWorkersAI(env,body,message,history,inventory);
  const prompt = (narrate ? narration : plan)(body,message,history,inventory);
  const timeout = AbortSignal.timeout(9000);
  try {
    const upstream = await fetchUpstream(GROQ,{
      method:'POST',signal:AbortSignal.any([timeout,request.signal]),
      headers:{ Authorization:'Bearer '+apiKey,'Content-Type':'application/json' },
      body:JSON.stringify({ model:'openai/gpt-oss-20b',max_completion_tokens:768,reasoning_effort:'low',
        messages:prompt.messages,
        response_format:{type:'json_schema',json_schema:{name:prompt.name,strict:true,schema:prompt.schema}},
      }),
    });
    if (!upstream.ok) {
      await upstream.body?.cancel();
      if (upstream.status === 429) return fail(429,'groq-limit','Groq is rate limiting companion chat. Try again shortly.');
      if (upstream.status === 401 || upstream.status === 403) {
        return fail(503,'groq-auth','Groq rejected the server credential. Companion chat is offline.');
      }
      return fail(502,'groq-response','Groq could not complete the companion reply. Try again shortly.');
    }
    const completion = await readJson(upstream.body,32_768);
    const result = JSON.parse(completion.choices?.[0]?.message?.content ?? 'null');
    if (prompt.valid(result)) return json(200,result);
  } catch (error) {
    if (timeout.aborted) return fail(504,'timeout','Groq timed out. Try again shortly.');
    if (!(error instanceof SyntaxError)) return fail(502,'connection','Could not connect to Groq for companion chat.');
  }
  return fail(502,'invalid-reply','Groq sent an invalid companion reply. Try again.');
}
