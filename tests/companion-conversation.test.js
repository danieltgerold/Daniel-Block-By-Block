import assert from 'node:assert/strict';
import test from 'node:test';
import { handleCompanion } from '../server/companion-api.js';
import { CompanionPanel } from '../src/companion-ui.js';
import { createLocalWorld } from '../src/local-worlds.js';

const endpoint = 'https://templecraft.net/api/companion';
const post = body => new Request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const action = (intent, values = {}) => ({
  intent,reply:'',itemId:null,quantity:null,payment:null,toolId:null,toolTerms:null,
  half:false,aimed:false,items:null,...values,
});
const completion = content => Response.json({choices:[{message:{content:JSON.stringify(content)}}]});

test('Jenny and Verity use distinct model roles with live offers, history and confirmed results', async t => {
  const {world,controller} = createLocalWorld({type:'superflat'});
  controller.teleport({x:.5,y:4,z:.5});
  controller.inventory.slots[0] = {id:'bread',count:6};
  for (let x = 3; x < 15; x++) world.setBlock(x,4,3,'oak.log');
  const jobs = world.mobs.companions;
  const jenny = world.mobs.spawn('jenny',{x:2.5,y:4,z:2.5},{force:true});
  const verity = world.mobs.spawn('verity',{x:1.5,y:4,z:3.5},{force:true});
  const panel = mob => Object.assign(Object.create(CompanionPanel.prototype),{
    chat:{controller},mob,history:[],field:{value:''},
    addRow(){},finishLine(){},update(){},say(text){this.remember('assistant',text);},
  });
  const jennyPanel = panel(jenny), verityPanel = panel(verity);
  const sent = [];
  const replies = [
    action('gather',{itemId:'oak.log',quantity:12}),
    {reply:'I can make that twelve oak logs for two bread. Sound good?'},
    action('counter',{quantity:6,payment:{id:'bread',count:1}}),
    {reply:'Six oak logs for one bread works for me!'},
    action('accept'),
    {reply:'I took one bread. I’m getting started on those six logs.'},
    action('talk',{reply:'Bring a shield. Block the first arrow, then close the distance.'}),
  ];
  t.mock.method(globalThis,'fetch',async (url,init) => {
    assert.equal(url,'/api/companion');
    return handleCompanion(new Request(endpoint,init),{GROQ_API_KEY:'test-key'},async (upstream, options) => {
      assert.equal(upstream,'https://api.groq.com/openai/v1/chat/completions');
      assert.equal(options.headers.Authorization,'Bearer test-key');
      sent.push(JSON.parse(options.body));
      return completion(replies.shift());
    });
  });
  const say = async (speaker, text) => { speaker.field.value = text; await speaker.submit(); };
  await say(jennyPanel,'Get me 12 oak logs');
  assert.equal(jobs.context(jenny).offer.quantity,12);
  assert.equal(jobs.context(jenny).offer.payment.count,2);
  assert.equal(controller.inventory.slots[0].count,6);
  assert.match(sent[0].messages[0].content,/You are Jenny/);
  assert.match(sent[1].messages.at(-1).content,/"payment":\{"id":"bread","count":2\}/);
  assert.match(jennyPanel.history.at(-1).content,/Sound good/);

  await say(jennyPanel,'What if we do six, and call it one bread?');
  assert.equal(jobs.context(jenny).offer.quantity,6);
  assert.equal(jobs.context(jenny).offer.payment.count,1);
  assert.ok(sent[2].messages.some(row => row.role === 'assistant' && row.content.includes('twelve oak logs')));
  assert.match(sent[2].messages[1].content,/"payment":\{"id":"bread","count":2\}/);
  assert.match(sent[3].messages.at(-1).content,/"payment":\{"id":"bread","count":1\}/);

  await say(jennyPanel,'You’ve got yourself a bargain.');
  assert.equal(controller.inventory.slots[0].count,5);
  assert.equal(jobs.context(jenny).offer,null);
  assert.equal(jobs.context(jenny).job.quantity,6);
  assert.match(sent[5].messages.at(-1).content,/"inventoryAfter":\[\{"id":"bread","count":5\}\]/);
  assert.match(sent[5].messages.at(-1).content,/"phase":"work"/);

  await say(verityPanel,'How should I fight a skeleton?');
  assert.match(sent[6].messages[0].content,/You are Verity/);
  assert.equal(sent[6].messages.filter(row => row.role === 'assistant').length,0);
  assert.equal(jobs.context(verity).job,null);
  assert.match(verityPanel.history.at(-1).content,/Block the first arrow/);
});

test('the public handler gives explicit errors and never returns upstream diagnostics', async () => {
  const env = {GROQ_API_KEY:'test-key'};
  const valid = () => post({npc:'verity',message:'Hello'});
  assert.equal((await handleCompanion(new Request(endpoint),env)).status,405);
  assert.equal((await handleCompanion(post({npc:'unknown',message:'Hello'}),env)).status,400);
  assert.equal((await handleCompanion(valid(),{})).status,503);
  const reply = await handleCompanion(valid(),env,async () => new Response('test-key',{status:401}));
  assert.equal(reply.status,503);
  assert.equal(reply.headers.get('cache-control'),'no-store');
  const body = await reply.json();
  assert.equal(body.code,'groq-auth');
  assert.ok(!JSON.stringify(body).includes('test-key'));
  assert.equal((await handleCompanion(valid(),env,async () => completion(action('gather',{itemId:'made.up'})))).status,502);
});

test('Workers AI keeps chat live without a Groq secret and cannot issue game actions', async () => {
  let allowed = true, requests = 0;
  const env = {
    DIRECTORY:{getByName:() => ({reserveCompanionReply:async () => allowed})},
    COMPANION_AI:{run:async (_model,options) => {
      requests++;
      assert.match(options.messages[0].content,/You are Jenny/);
      assert.equal(options.messages[1].content,'My pet is named Saffron.');
      assert.equal(options.messages.at(-1).content,'What did I name my pet?');
      return {response:'You named your pet Saffron.'};
    }},
  };
  const request = () => post({npc:'jenny',message:'What did I name my pet?',
    history:[{role:'user',content:'My pet is named Saffron.'}]});
  const reply = await handleCompanion(request(),env);
  assert.equal(reply.status,200);
  assert.deepEqual(await reply.json(),action('talk',{reply:'You named your pet Saffron.'}));
  allowed = false;
  assert.equal((await handleCompanion(request(),env)).status,429);
  assert.equal(requests,1);
});

test('a narration failure leaves the executed action in history and never applies it twice', async t => {
  const {world,controller} = createLocalWorld({type:'superflat'});
  const mob = world.mobs.spawn('verity',{x:1.5,y:4,z:2.5},{force:true});
  const panel = Object.assign(Object.create(CompanionPanel.prototype),{
    chat:{controller},mob,history:[],field:{value:'Follow me, please.'},
    addRow(){},finishLine(){},update(){},
  });
  const jobs = world.mobs.companions;
  const respond = t.mock.method(jobs,'respond');
  t.mock.method(globalThis,'fetch',async (_url, {body}) => {
    if (JSON.parse(body).phase === 'narrate') return Response.json({error:'Groq is temporarily offline.'},{status:502});
    return Response.json(action('follow'));
  });
  await panel.submit();
  assert.equal(respond.mock.callCount(),1);
  assert.equal(jobs.state(mob).behavior,'follow');
  assert.equal(panel.history.at(-2).role,'game');
  assert.deepEqual(panel.history.at(-1),{role:'error',content:'Groq is temporarily offline.'});
});
