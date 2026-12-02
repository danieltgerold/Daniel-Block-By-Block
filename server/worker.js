import { DurableObject } from 'cloudflare:workers';
import { HostedSimulation } from './hosted-simulation.js';
import { MULTIPLAYER_PROTOCOL, createWorldKey, normalizeWorldKey } from '../src/multiplayer-commands.js';
import { validateName } from '../src/chat.js';
import { parseWorldExport } from '../src/world-save.js';

const protocol = 'templecraft-v1';
const maxSave = 6 * 1024 * 1024;
const reply = (data, status = 200) => Response.json(data, { status });
const fail = (error, status = 400) => reply({ error }, status);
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
      if(upgrade && protocols?.[0]!==protocol)return fail('This game client is outdated. Refresh Templecraft and try again.',426);
      const token = upgrade && protocols?.[0] === protocol ? protocols[1] : request.headers.get('Authorization')?.split(' ')[1];
      if (!tokenPattern.test(token ?? '')) return fail('Connect with a Templecraft profile first.', 401);
      const digest = await hash(token);
      const id = await directory(env, 'profiles-' + digest.slice(0, 2)).identify(digest);
      if (!id) return fail('This profile credential is no longer valid.', 401);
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
      if ((path === 'join' && request.method === 'POST') || (path === 'socket' && upgrade)) {
        const data = upgrade ? { key: url.searchParams.get('key'), name: url.searchParams.get('name') } : await readBody(request, 1024);
        if(!upgrade && data.version!==MULTIPLAYER_PROTOCOL)return fail('This game client is outdated. Refresh Templecraft and try again.',426);
        const key = normalizeWorldKey(data.key), name = validateName(data.name);
        if (!key || !name.ok) return fail('Enter a valid world key and player name.');
        const worldName = await directory(env, 'keys-' + key.slice(0, 2)).identify(key);
        if (!worldName) return fail('This world key is invalid or its session has ended.', 404);
        const hosted = room(env, worldName);
        if (!upgrade) return reply(await hosted.joinable(id, key));
        const internal = new URL('https://hosted-world/socket');
        internal.searchParams.set('id', id); internal.searchParams.set('key', key); internal.searchParams.set('name', name.name);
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
  async reserve(key, value) {
    return this.ctx.storage.transaction(async storage => {
      if (await storage.get(key)) return false;
      await storage.put(key, value);
      return true;
    });
  }
  release(key) { return this.ctx.storage.delete(key); }
}

export class HostedWorld extends DurableObject {
  sockets = new Map();
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.state = await this.readCheckpoint();
      if (!this.state?.active) return;
      for (const socket of ctx.getWebSockets()) {
        const profile = socket.deserializeAttachment();
        try { if(profile)this.attach(socket,profile); }
        catch { socket.close(1008,'Session changed'); }
      }
    });
  }
  async readCheckpoint() {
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
    this.simulation = simulation;
    this.simulation.onModeration = () => this.ctx.waitUntil(this.checkpoint().catch(console.error));
    return { key };
  }
  joinable(id, key) {
    if (!this.state?.active || key !== this.state.key) throw new Error('This world key is invalid or its session has ended.');
    if (Object.hasOwn(this.state.bans, id)) throw new Error('You are banned from this world.');
    this.simulation ??= new HostedSimulation(this.state);
    return { title: this.state.snapshot.name, role: this.state.profiles[id]?.role ?? (id === this.state.owner ? 'owner' : 'guest') };
  }
  fetch(request) {
    const profile = Object.fromEntries(new URL(request.url).searchParams);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(profile);
    try {
      this.joinable(profile.id, profile.key);
      this.attach(server, profile);
    } catch (error) {
      server.send(JSON.stringify({ type: 'error', error: error.message }));
      server.close(1008, 'Could not join');
    }
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': protocol } });
  }
  attach(socket, profile) {
    this.joinable(profile.id, profile.key);
    const send = message => { if (socket.readyState === 1) socket.send(JSON.stringify(message)); };
    const close = message => { send({ type: 'error', error: message }); socket.close(1000, 'Disconnected'); };
    const member = this.simulation.connect(profile.id, profile.name, send, close);
    this.sockets.set(socket, { member, send, window: 0, packets: 0 });
    this.simulation.onModeration = () => this.ctx.waitUntil(this.checkpoint().catch(console.error));
    this.emptyUntil = null;
    if (!this.timer) {
      this.nextTick = Date.now() + 50;
      this.timer = setInterval(() => this.tick(), 50);
    }
  }
  webSocketMessage(socket, message) {
    const session = this.sockets.get(socket);
    if (!session || session.member.send !== session.send || this.ending) return;
    const now = Date.now();
    if (now - session.window >= 1000) { session.window = now; session.packets = 0; }
    if (typeof message !== 'string' || message.length > 8192 || ++session.packets > 100) return;
    try { this.simulation.receive(session.member, JSON.parse(message)); }
    catch (error) { console.warn('World input failed', error.message); }
  }
  webSocketClose(socket) {
    const session = this.sockets.get(socket);
    this.sockets.delete(socket);
    if (!session || this.ending || session.member.send !== session.send) return;
    this.simulation.disconnect(session.member);
    if (!this.simulation.players.length) this.emptyUntil = Date.now() + 30000;
    this.ctx.waitUntil(this.checkpoint().catch(console.error));
  }
  webSocketError(socket) { this.webSocketClose(socket); }
  tick() {
    if (this.ending) return;
    const now = Date.now();
    if (this.emptyUntil && this.emptyUntil <= now) {
      clearInterval(this.timer);
      this.timer = null;
      this.ctx.waitUntil(this.checkpoint().catch(console.error));
      return;
    }
    for (let steps = 0; this.nextTick <= now && steps < 4; steps++, this.nextTick += 50) {
      try { this.simulation.tick(); }
      catch(error) { console.error('World tick failed',error.message); }
      if (this.simulation.tickId % 400 === 0) this.ctx.waitUntil(this.checkpoint().catch(console.error));
    }
    if (this.nextTick < now - 200) this.nextTick = now + 50;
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
  async end(id, key) {
    if (!this.state || this.state.owner !== id || this.state.key !== key) throw new Error('Only the owner can end the hosted session.');
    if (!this.state.active) return { snapshot: this.state.snapshot, revision: this.state.revision };
    if (this.ending) throw new Error('The world is already saving. Try again shortly.');
    this.ending = true;
    try {
      this.simulation ??= new HostedSimulation(this.state);
      const ended = await this.checkpoint({ active: false });
      this.state = ended;
      for (const socket of this.sockets.keys()) {
        try { socket.send(JSON.stringify({ type: 'ended' })); socket.close(1000, 'World saved'); } catch { /* Already disconnected. */ }
      }
      this.sockets.clear();
      clearInterval(this.timer); this.timer = null; this.simulation = null;
      this.ctx.waitUntil(directory(this.env, 'keys-' + key.slice(0, 2)).release(key).catch(console.error));
      return { snapshot: ended.snapshot, revision: ended.revision };
    } finally { this.ending = false; }
  }
}
