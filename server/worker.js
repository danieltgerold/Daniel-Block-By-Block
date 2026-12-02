import { DurableObject } from 'cloudflare:workers';
import { HostedSimulation, SessionTermination } from './hosted-simulation.js';
import { MULTIPLAYER_PROTOCOL, MULTIPLAYER_SOCKET_PROTOCOL as protocol, createWorldKey, normalizeWorldKey } from '../src/multiplayer-commands.js';
import { validateName } from '../src/chat.js';
import { parseWorldExport } from '../src/world-save.js';
import { COMPANION_ENDPOINT, handleCompanion } from './companion-api.js';

const maxSave = 6 * 1024 * 1024;
const reply = (data, status = 200) => Response.json(data, { status });
const fail = (error, status = 400, code) => reply({ error,code }, status);
const incompatible='This game client is outdated. Refresh Templecraft and try again.';
const packetLimit=96*1024;
const ownerGraceMs=15_000;
const ownerAbsent='The owner needs to be in this world before you can join';
const room = (env, name) => env.HOSTED_WORLD.getByName(name);
const directory = (env, name) => env.DIRECTORY.getByName(name);
const tokenPattern = /^[a-f0-9]{64}$/;
const localIdPattern = /^[a-zA-Z0-9-]{12,80}$/;
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
const hash = async value => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));

async function readBody(request, limit) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Missing request data.');
  const decoder = new TextDecoder();
  let bytes = 0, raw = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) { await reader.cancel(); throw new Error('The world save is too large to host.'); }
    raw += decoder.decode(value, { stream: true });
  }
  return JSON.parse(raw + decoder.decode());
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), path = url.pathname.replace('/api/multiplayer/', '');
    if (url.pathname === COMPANION_ENDPOINT) return handleCompanion(request, env);
    if (!url.pathname.startsWith('/api/multiplayer/')) return env.ASSETS.fetch(request);
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return fail('Open multiplayer from the Templecraft site.', 403);
    try {
      if (path === 'profile' && request.method === 'POST') {
        const token = hex(crypto.getRandomValues(new Uint8Array(32)));
        const digest = await hash(token);
        await directory(env, 'profiles-' + digest.slice(0, 2)).register(digest);
        return reply({ token });
      }
      const upgrade = request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
      const protocols = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map(value => value.trim());
      if(upgrade && protocols?.[0]!==protocol)return fail(incompatible,426,'outdated');
      const token = upgrade && protocols?.[0] === protocol ? protocols[1] : request.headers.get('Authorization')?.split(' ')[1];
      if (!tokenPattern.test(token ?? '')) return fail('Connect with a Templecraft profile first.', 401,'credential');
      const digest = await hash(token);
      const id = await directory(env, 'profiles-' + digest.slice(0, 2)).identify(digest);
      if (!id) return fail('This profile credential is no longer valid.', 401,'credential');
      if (path === 'host' && request.method === 'POST') {
        const data = await readBody(request, maxSave);
        const name = validateName(data.name);
        if (!name.ok || !localIdPattern.test(data.worldId ?? '') || !Number.isSafeInteger(data.revision) || data.revision < 0) return fail('Invalid world or player profile.');
        const hosted = room(env, id + ':' + data.worldId);
        const existing = await hosted.find(id, data.revision);
        if (existing) return reply(existing);
        const snapshot = parseWorldExport(JSON.stringify(data.snapshot));
        for (let attempt = 0; attempt < 8; attempt++) {
          const key = createWorldKey();
          if (!await directory(env, 'keys-' + key.slice(0, 2)).reserve(key, id + ':' + data.worldId)) continue;
          let result;
          try { result=await hosted.host({ id, name: name.name, key, revision: data.revision, snapshot }); }
          catch(error) { await directory(env,'keys-'+key.slice(0,2)).release(key);throw error; }
          if (result.key !== key) await directory(env, 'keys-' + key.slice(0, 2)).release(key);
          return reply(result);
        }
        return fail('Could not create a world key. Try again.', 503);
      }
      if (path === 'end' && request.method === 'POST') {
        const { worldId, key } = await readBody(request, 1024);
        if (!localIdPattern.test(worldId ?? '') || !normalizeWorldKey(key)) return fail('Invalid hosted world.');
        return reply(await room(env, id + ':' + worldId).end(id, normalizeWorldKey(key)));
      }
      if (path === 'recover' && request.method === 'POST') {
        const {worldId,revision,endActive=false}=await readBody(request,1024);
        if (!localIdPattern.test(worldId??'') || !Number.isSafeInteger(revision) || revision<0 || typeof endActive!=='boolean') return fail('Invalid hosted world.');
        return reply(await room(env,id+':'+worldId).recover(id,revision,endActive));
      }
      if (path === 'delete' && request.method === 'POST') {
        const { worldId } = await readBody(request, 1024);
        if (!localIdPattern.test(worldId ?? '')) return fail('Invalid hosted world.');
        return reply(await room(env, id + ':' + worldId).remove(id, worldId));
      }
      if ((path === 'join' && request.method === 'POST') || (path === 'socket' && upgrade)) {
        const data = upgrade ? { key: url.searchParams.get('key'), name: url.searchParams.get('name'),rename:url.searchParams.get('rename')==='1' } : await readBody(request, 1024);
        if(!upgrade && data.version!==MULTIPLAYER_PROTOCOL)return fail(incompatible,426,'outdated');
        const key = normalizeWorldKey(data.key), name = validateName(data.name);
        if (!key || !name.ok) return fail('Enter a valid world key and player name.');
        const worldName = await directory(env, 'keys-' + key.slice(0, 2)).identify(key);
        if(worldName?.ended)return fail('The owner saved and ended this session.',410,'ended');
        if(!worldName)return fail('This world key is invalid.',404,'invalid-key');
        const hosted = room(env, worldName);
        if (!upgrade) {
          const result=await hosted.joinable(id,key);
          if(result.error)return fail(result.error,result.code==='banned'?403:result.code==='ended'?410:409,result.code);
          return reply(result);
        }
        const internal = new URL('https://hosted-world/socket');
        internal.search=new URLSearchParams({id,key,name:name.name,version:MULTIPLAYER_PROTOCOL,rename:data.rename?'1':'0'});
        return hosted.fetch(new Request(internal, { headers: { Upgrade: 'websocket' } }));
      }
      return fail('Unknown multiplayer route.', 404);
    } catch (error) {
      if (error.name === 'SyntaxError') return fail('Invalid multiplayer request.');
      if (error instanceof Error && error.message && !error.message.includes('internal error')) return fail(error.message);
      return fail('The multiplayer service is unavailable. Try again.', 503);
    }
  },
};

export class Directory extends DurableObject {
  register(digest) { return this.ctx.storage.put(digest, crypto.randomUUID()); }
  identify(key) { return this.ctx.storage.get(key); }
  reserveCompanionReply() {
    const day = Math.floor(Date.now() / 86_400_000);
    return this.ctx.storage.transaction(async storage => {
      const usage = await storage.get('companionAiUsage');
      const count = usage?.day === day ? usage.count : 0;
      if (count >= 200) return false;
      await storage.put('companionAiUsage',{day,count:count+1});
      return true;
    });
  }
  async reserve(key, value) {
    return this.ctx.storage.transaction(async storage => {
      const previous=await storage.get(key);
      if(previous && !(previous.ended && Date.now()-previous.ended>7*86400000)) return false;
      await storage.put(key, value);
      return true;
    });
  }
  release(key) { return this.ctx.storage.delete(key); }
  end(key) { return this.ctx.storage.put(key,{ended:Date.now()}); }
  revoke(key, ownerWorld) {
    return this.ctx.storage.transaction(async storage => {
      if (await storage.get(key) === ownerWorld) await storage.put(key, { ended:Date.now() });
    });
  }
}

export class HostedWorld extends DurableObject {
  sockets = new Map();
  tickStats = { count:0, late:0, worst:0, queued:0, out:0, in:0 };
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.state = await this.readCheckpoint();
      this.ownerDeadline=await ctx.storage.get('ownerDeadline');
      this.abandonedThrough=await ctx.storage.get('abandonedThrough')??-1;
      if (!this.state?.active) return;
      for (const socket of ctx.getWebSockets()) {
        const profile = socket.deserializeAttachment();
        if(Number(profile?.version)!==MULTIPLAYER_PROTOCOL) {
          this.terminal(socket,'outdated',incompatible);
          continue;
        }
        try { this.attach(socket,profile,true); }
        catch(error) { this.terminal(socket,error.code??'ended',error.message); }
      }
    });
  }
  async readCheckpoint() {
    this.deleted = await this.ctx.storage.get('deleted');
    if (this.deleted) return null;
    const parts=await this.ctx.storage.get('parts');
    if(!parts)return this.ctx.storage.get('world');
    const keys=Array.from({length:parts},(_,i)=>'world:'+i);
    const values=await this.ctx.storage.get(keys);
    return JSON.parse(keys.map(key=>values.get(key)).join(''));
  }
  async writeCheckpoint(state) {
    const data=JSON.stringify(state);
    const size=450000, count=Math.ceil(data.length/size);
    await this.ctx.storage.transaction(async tx=>{
      const previous=await tx.get('parts')??0;
      const entries={parts:count};
      for(let i=0;i<count;i++)entries['world:'+i]=data.slice(i*size,(i+1)*size);
      await tx.put(entries);
      if(previous>count)await tx.delete(Array.from({length:previous-count},(_,i)=>'world:'+(count+i)));
      if(previous===0)await tx.delete('world');
    });
  }
  find(id, revision) {
    if (this.deleted || this.deletion) throw new Error('This hosted world was deleted.');
    if (this.ending || revision<=this.abandonedThrough) throw new Error('This hosting attempt has already ended.');
    if (!this.state) return null;
    if (id !== this.state.owner) throw new Error('Only the owner can host this world.');
    if (this.state.active) {
      if (revision !== this.state.sourceRevision) throw new Error('A different revision of this world is already hosted.');
      return { key: this.state.key };
    }
    if (revision < this.state.sourceRevision) throw new Error('This world copy is older than the hosted copy.');
    if (revision === this.state.sourceRevision) return { key: this.state.key, snapshot: this.state.snapshot, revision: this.state.revision };
    return null;
  }
  host(data) {
    return this.ctx.blockConcurrencyWhile(()=>this.start(data));
  }
  async start({ id, name, key, revision, snapshot }) {
    const existing = this.find(id, revision);
    if (existing) return existing;
    const next = { active: true, owner: id, ownerName: name, key, sourceRevision: revision, revision: this.state?.revision ?? 0,
      snapshot, profiles: this.state?.profiles ?? {}, bans: this.state?.bans ?? {} };
    const simulation = new HostedSimulation(next);
    await this.writeCheckpoint(next);
    this.state = next;
    this.setOwnerDeadline(null);
    this.simulation = simulation;
    this.simulation.onModeration = () => this.scheduleCheckpoint();
    return { key };
  }
  ownerInWorld() {
    return this.ownerSocket?.readyState===1 && this.sockets.get(this.ownerSocket)?.entered===true;
  }
  joinable(id, key, restoring=false) {
    const result=(code,error)=>({code,error});
    if(this.ending||!this.state?.active||key!==this.state.key||this.ownerDeadline&&Date.now()>=this.ownerDeadline)
      return result('ended','This hosted session has ended.');
    if(Object.hasOwn(this.state.bans,id))return result('banned','You are banned from this world.');
    if(id!==this.state.owner && !restoring && !this.ownerInWorld())return result('owner-absent',ownerAbsent);
    return {title:this.state.snapshot.name,role:this.state.profiles[id]?.role??(id===this.state.owner?'owner':'guest')};
  }
  terminal(socket,code,message) {
    if(socket.readyState!==1)return;
    socket.send(JSON.stringify({type:'terminal',code,error:message}));
    socket.close(({banned:4403,kicked:4404,ended:4410,outdated:4406,replaced:4409,full:4429,'owner-absent':4411})[code]??4400,code);
  }
  fetch(request) {
    const profile=Object.fromEntries(new URL(request.url).searchParams);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    try { this.attach(server,profile); }
    catch(error){
      if(error instanceof SessionTermination)this.terminal(server,error.code,error.message);
      else {console.error('World connection failed',error.message);server.close(1011,'Retry connection');}
    }
    return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':protocol}});
  }
  attach(socket,profile,restoring=false) {
    const result=this.joinable(profile.id,profile.key,restoring);
    if(result.error)throw new SessionTermination(result.code,result.error);
    this.simulation??=new HostedSimulation(this.state);
    const send=message=>{
      if(socket.readyState!==1)return;
      if((socket.bufferedAmount??0)>packetLimit) {
        socket.close(1013,'Retry connection');
        return;
      }
      const data=JSON.stringify(message);
      this.tickStats.out+=data.length;
      socket.send(data);
    };
    const close=(code,message)=>this.terminal(socket,code,message);
    const owner=profile.id===this.state.owner, wasPresent=this.ownerInWorld();
    const entered=restoring && profile.entered===true;
    const member=this.simulation.connect(profile.id,profile.name,send,close,{rename:profile.rename==='1',waitingToEnter:!entered});
    socket.serializeAttachment({...profile,rename:'0',entered});
    this.sockets.set(socket,{member,send,window:0,packets:0,entered});
    if(owner){
      this.ownerSocket=socket;
      if(entered)this.setOwnerDeadline(null);
      else if(wasPresent)this.setOwnerDeadline(Date.now()+ownerGraceMs);
    }
    this.simulation.onModeration=()=>this.scheduleCheckpoint();
    this.emptyUntil=null;
    if(entered || !owner)this.startTimer();
  }
  startTimer() {
    if (!this.timer) {
      this.nextTick=Date.now()+50;
      this.timer=setInterval(()=>this.tick(),25);
    }
  }
  webSocketMessage(socket, message) {
    const session = this.sockets.get(socket);
    if (!session || session.member.send !== session.send || this.ending) return;
    const now = Date.now();
    if (now - session.window >= 1000) { session.window = now; session.packets = 0; }
    if (typeof message !== 'string' || message.length > 8192 || ++session.packets > 100) return;
    this.tickStats.in+=message.length;
    try {
      const packet=JSON.parse(message);
      const owner=socket===this.ownerSocket;
      if(!session.entered && (packet.type==='entered' || packet.type==='mode'&&packet.mode==='playing')){
        if (owner && this.ownerDeadline && Date.now()>=this.ownerDeadline) {
          this.terminal(socket,'ended','The reconnect window expired.');
          return;
        }
        session.entered=true;session.member.waitingToEnter=false;
        socket.serializeAttachment({...socket.deserializeAttachment(),entered:true});
        if(owner){
          this.setOwnerDeadline(null);
          this.startTimer();
        }
      }
      if(session.entered && packet.type!=='entered')this.simulation.receive(session.member,packet);
    }
    catch (error) { console.warn('World input failed', error.message); }
  }
  webSocketClose(socket) {
    const session = this.sockets.get(socket);
    this.sockets.delete(socket);
    if (!session || this.ending || session.member.send !== session.send) return;
    if(socket===this.ownerSocket){
      this.ownerSocket=null;
      if (!this.ownerDeadline) this.setOwnerDeadline(Date.now()+ownerGraceMs);
    }
    this.simulation.disconnect(session.member);
    if (!this.simulation.players.length) this.emptyUntil = Date.now() + 30000;
    this.scheduleCheckpoint();
  }
  webSocketError(socket) { this.webSocketClose(socket); }
  setOwnerDeadline(deadline) {
    this.ownerDeadline=deadline;
    const write=(this.presenceWrite??Promise.resolve()).catch(()=>{}).then(async()=>{
      if (deadline!==this.ownerDeadline) return;
      if (deadline===null) {
        await this.ctx.storage.delete('ownerDeadline');
        await this.ctx.storage.deleteAlarm();
      } else {
        await this.ctx.storage.put('ownerDeadline',deadline);
        await this.ctx.storage.setAlarm(deadline);
      }
    });
    this.presenceWrite=write;
    this.ctx.waitUntil(write.catch(console.error));
  }
  async alarm() {
    if (!this.state?.active || !this.ownerDeadline || this.ownerInWorld() || this.ending) return;
    if (this.ownerDeadline>Date.now()) { await this.ctx.storage.setAlarm(this.ownerDeadline); return; }
    await this.end(this.state.owner,this.state.key,'The owner disconnected. The world was saved and the session ended.');
  }
  tick() {
    if (this.ending) return;
    const now = Date.now();
    if (this.emptyUntil && this.emptyUntil <= now) {
      clearInterval(this.timer);
      this.timer = null;
      this.scheduleCheckpoint();
      return;
    }
    for (let steps = 0; this.nextTick <= now && steps < 3; steps++, this.nextTick += 50) {
      this.tickStats.count++;
      const lateness=now-this.nextTick;
      this.tickStats.late+=lateness;
      this.tickStats.worst=Math.max(this.tickStats.worst,lateness);
      try { this.simulation.tick({publish:false}); }
      catch(error) { console.error('World tick failed',error.message); }
      for(const member of this.simulation.players)this.tickStats.queued=Math.max(this.tickStats.queued,member.queue.length);
      if(this.simulation.tickId % 400===0){
        const {count,late,worst,queued,out,in:incoming}=this.tickStats;
        console.log('Hosted simulation cadence',{ticks:count,averageLateMs:late/count,peakLateMs:worst,maxInputQueue:queued,
          bytesOut:out,bytesIn:incoming,players:this.simulation.players.length});
        this.tickStats={count:0,late:0,worst:0,queued:0,out:0,in:0};
        this.scheduleCheckpoint();
      }
    }
    try {this.simulation.flushSnapshots();}
    catch(error) {console.error('World replication failed',error.message);}
    if (this.nextTick < now - 200) this.nextTick = now + 50;
  }
  scheduleCheckpoint() {
    if(this.checkpointScheduled)return;
    this.checkpointScheduled=true;
    const write=(async()=>{
      await scheduler.wait(0);
      if(!this.ending&&this.simulation)await this.checkpoint();
    })().catch(console.error).finally(()=>{this.checkpointScheduled=false;});
    this.ctx.waitUntil(write);
  }
  checkpoint({ active = true } = {}) {
    const snapshot = this.simulation.checkpoint();
    snapshot.active = active;
    snapshot.revision = (this.state.revision ?? 0) + 1;
    this.state.revision = snapshot.revision;
    const write = (this.pending ?? Promise.resolve()).catch(() => {}).then(() => this.writeCheckpoint(snapshot));
    this.pending = write;
    return write.then(() => snapshot);
  }
  async recover(id,revision,endActive) {
    if (this.ending) throw new Error('The hosted world is saving. Try again shortly.');
    if (this.deleted) return {status:'missing'};
    if (!this.state || !this.state.active && this.state.sourceRevision<revision) {
      if (revision>this.abandonedThrough) {
        this.abandonedThrough=revision;
        await this.ctx.storage.put('abandonedThrough',revision);
      }
      return {status:'missing'};
    }
    if (this.state.owner!==id || this.state.sourceRevision!==revision) throw new Error('A different revision of this world is hosted. Reopen the world list.');
    if (this.state.active && this.ownerInWorld() && !endActive) return {status:'active'};
    return {status:'saved',...await this.end(id,this.state.key)};
  }
  remove(id, worldId) {
    if (this.deletion) return this.deletion;
    if (this.state && this.state.owner !== id || this.deleted && this.deleted.owner !== id) {
      throw new Error('Only the owner can delete this hosted world.');
    }
    if (this.ending) throw new Error('The world is already saving. Try again shortly.');
    this.ending = true;
    this.deletion = this.deleteCheckpoint(id, worldId).finally(() => {
      this.ending = false;
      this.deletion = null;
    });
    return this.deletion;
  }
  async deleteCheckpoint(owner, worldId) {
    const removed = this.deleted ?? { owner, key:this.state?.key ?? null };
    if (!this.deleted) {
      // Freeze new checkpoints and drain the previously queued write first.
      await this.pending?.catch(() => {});
      await this.ctx.storage.transaction(async storage => {
        const parts = await storage.get('parts') ?? 0;
        await storage.put('deleted', removed);
        await storage.delete(['parts','world',...Array.from({length:parts},(_,i)=>'world:'+i)]);
      });
      this.deleted = removed;
      this.state = null;
      this.setOwnerDeadline(null);
      clearInterval(this.timer); this.timer = null;
      for (const socket of this.sockets.keys()) {
        try { this.terminal(socket,'ended','The owner deleted this world.'); } catch { /* Already disconnected. */ }
      }
      this.sockets.clear(); this.simulation = null;
    }
    if (removed.key) await directory(this.env,'keys-'+removed.key.slice(0,2)).revoke(removed.key,owner+':'+worldId);
    return removed.key ? { deleted:true } : { deleted:false, missing:true };
  }
  async end(id, key, reason='The owner saved and ended this session.') {
    if (!this.state || this.state.owner !== id || this.state.key !== key) throw new Error('Only the owner can end the hosted session.');
    if (!this.state.active) return { snapshot: this.state.snapshot, revision: this.state.revision };
    if (this.ending) throw new Error('The world is already saving. Try again shortly.');
    this.ending = true;
    try {
      this.simulation ??= new HostedSimulation(this.state);
      const ended = await this.checkpoint({ active: false });
      this.state = ended;
      this.setOwnerDeadline(null);
      for (const socket of this.sockets.keys()) {
        try { this.terminal(socket,'ended',reason); } catch { /* Already disconnected. */ }
      }
      this.sockets.clear();
      clearInterval(this.timer); this.timer = null; this.simulation = null;
      this.ctx.waitUntil(directory(this.env, 'keys-' + key.slice(0, 2)).end(key).catch(console.error));
      return { snapshot: ended.snapshot, revision: ended.revision };
    } finally { this.ending = false; }
  }
}
