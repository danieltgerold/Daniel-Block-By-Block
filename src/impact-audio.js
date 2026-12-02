import { BLOCK_TYPES } from './block-types.js';
import { actionCues, actionSamples, mobSamples, mobStep, noise, tone } from './sound-cues.js';

const foley = {
  grass: ['footstep_grass_000','footstep_grass_001','footstep_grass_002'],
  wood: ['footstep_wood_000','footstep_wood_001','footstep_wood_002'],
  stone: ['footstep_concrete_000','footstep_concrete_001','footstep_concrete_002'],
  snow: ['footstep_snow_000','footstep_snow_001'],
  glass: ['impactGlass_heavy_000','impactGlass_heavy_001'],
  metal: ['impactMetal_light_000','impactMetal_light_001'],
};
const steps = {
  grass: [...foley.grass,'footstep_grass_003','footstep_grass_004','leaves01','leaves02'],
  wood: [...foley.wood,'footstep_wood_003','footstep_wood_004','wood01','wood02','wood03'],
  stone: [...foley.stone,'footstep_concrete_003','footstep_concrete_004','stone01'],
  snow: [...foley.snow,'footstep_snow_002','footstep_snow_003','footstep_snow_004'],
  soil: ['mud02','gravel','footstep_grass_002','footstep_grass_004'],
  granular: ['gravel','mud02','footstep_snow_002','footstep_snow_004'],
  fabric: ['footstep_carpet_000','footstep_carpet_001','footstep_carpet_003'],
  glass: foley.glass,
  metal: foley.metal,
};
const punches = {
  normal: ['punch_medium_1','punch_medium_2','punch_medium_3','punch_medium_4','punch_medium_5'],
  critical: ['punch_heavy_1','punch_heavy_2','punch_heavy_3','punch_heavy_4','punch_heavy_5'],
};
const farmCalls = {
  cow: ['cow_moo_1','cow_moo_2','cow_moo_3','cow_moo_4'],
  pig: ['pig_oink_1','pig_oink_2','pig_oink_3','pig_oink_4','pig_oink_5','pig_oink_6'],
  sheep: ['sheep_bleat_1','sheep_bleat_2','sheep_bleat_3','sheep_bleat_4'],
  chicken: ['chicken_cluck_1','chicken_cluck_2','chicken_cluck_3'],
};
const pigHurt = ['pig_hurt_1','pig_hurt_2','pig_hurt_3'];
const click = 'click_001';
const commonClips=[click,...foley.grass.slice(0,2),foley.wood[0],foley.stone[0],foley.snow[0],'mud02'];

const sounds = {
  'ui.click': [noise(2800,1300,.024,.20),tone(580,245,.028,.13)],
  'animal.feed': [noise(1800,590,.14,.17),tone(260,140,.075,.09)],
  'animal.shear': [noise(5300,1900,.09,.2),tone(305,160,.065,.095)],
  'chicken.egg': [tone(740,290,.095,.13),noise(2000,600,.085,.14)],
  'bed.use': [noise(1100,360,.17,.11)],
  'item.pickup': [tone(770,1160,.064,.17),noise(4200,1800,.031,.09)],
  'item.drop': [noise(1300,350,.08,.10)],
  'tool.break': [noise(3300,1000,.15,.27),tone(190,65,.13,.14)],
  'bow.shoot': [tone(330,103,.10,.16),noise(3800,1050,.12,.16)],
  'arrow.hit': [noise(2250,850,.06,.19),tone(200,76,.07,.11)],
  'door.open': [tone(305,175,.12,.105),noise(990,1550,.13,.19)],
  'door.close': [tone(190,79,.095,.15),noise(2500,760,.085,.21)],
  'water.splash': [noise(1700,730,.30,.24),tone(220,83,.21,.083,'sine')],
  'water.splash.heavy': [noise(2000,520,.37,.32),tone(185,62,.28,.13,'sine')],
  'water.swim': [noise(1200,440,.20,.125),tone(190,100,.15,.06,'sine')],
  'boat.row': [noise(880,360,.19,.135),tone(154,81,.14,.06,'sine')],
  'boat.land': [noise(570,170,.15,.18),tone(125,65,.12,.10)],
  'fire.ignite': [noise(4300,640,.21,.23)],
  'fire.crackle': [noise(2300,3300,.10,.095,'highpass'),noise(870,250,.07,.07)],
  'liquid.fizz': [noise(4750,900,.39,.20,'highpass')],
  'farm.till': [noise(1100,440,.16,.22),tone(157,80,.08,.08)],
  'farm.plant': [noise(2580,1150,.13,.14)],
  'farm.grow': [tone(425,715,.13,.09,'sine'),noise(2400,1300,.11,.10)],
  'food.bite': [noise(2200,640,.12,.15),tone(170,81,.066,.071)],
  'food.gulp': [tone(240,72,.22,.14,'sine'),noise(770,320,.13,.08)],
  'food.finish': [tone(355,165,.15,.12),noise(890,410,.14,.079)],
  'melee.hit': [noise(1400,490,.085,.19),tone(165,69,.10,.15)],
  'melee.critical': [noise(2600,660,.13,.23),tone(385,105,.11,.18)],
  'player.hurt': [tone(182,94,.14,.18),noise(1400,410,.12,.11)],
  'player.death': [tone(205,48,.41,.19),noise(900,140,.29,.12)],
  'explosion.fuse': [noise(3750,1250,.51,.17,'highpass')],
  'explosion.blast': [noise(1400,70,.55,.48,'lowpass'),tone(80,37,.52,.21,'sine')],
};
const variations = {
  'ambient.cave': [
    [tone(84,47,2.3,.13,'sine'),tone(125,59,1.6,.065,'sine'),noise(420,130,.94,.14,'lowpass')],
    [tone(172,97,1.8,.085,'sine'),tone(258,73,2.55,.065,'sine'),noise(980,260,.88,.14)],
    [noise(1100,170,.98,.20),tone(57,41,2.0,.11,'sine'),tone(217,185,1.25,.048,'sine')],
    [tone(109,74,2.8,.11,'sine'),tone(160,106,1.95,.065,'sine'),noise(510,86,.97,.13)],
  ],
  'melee.weak': [[noise(850,300,.065,.16)],[noise(1250,490,.085,.135),tone(128,79,.06,.07)],
    [noise(975,380,.074,.15),tone(190,106,.055,.075)]],
  'item.pickup': [sounds['item.pickup'],[tone(890,1300,.062,.16),noise(3300,2100,.028,.08)],
    [tone(690,1040,.073,.17),noise(3650,1560,.032,.08)]],
  'food.bite': [sounds['food.bite'],[noise(1660,730,.10,.16),tone(210,95,.058,.071)],
    [noise(3000,1200,.074,.12),noise(925,360,.113,.095)]],
  'water.swim': [sounds['water.swim'],[noise(1570,490,.16,.12),tone(220,100,.16,.052,'sine')],
    [noise(940,410,.23,.125),tone(175,85,.14,.055,'sine')]],
  'boat.row': [sounds['boat.row'],[noise(1170,490,.19,.13),tone(185,88,.12,.052,'sine')],
    [noise(700,310,.22,.12),tone(140,74,.13,.06,'sine')]],
};
const mobCalls = {
  pig: [tone(220,112,.19,.19),noise(630,280,.15,.09)],
  cow: [tone(118,79,.56,.24),noise(490,290,.43,.08)],
  sheep: [tone(330,215,.35,.18),noise(930,710,.28,.13)],
  chicken: [tone(830,385,.14,.15),noise(2900,1100,.093,.11)],
  zombie: [tone(111,66,.32,.13,'sawtooth'),noise(560,280,.29,.17)],
  skeleton: [noise(2800,950,.17,.17),tone(340,166,.16,.10)],
  spider: [noise(3500,720,.21,.20,'highpass')],
  boomer: [noise(3800,1970,.25,.16,'highpass')],
  enderman: [tone(315,116,.35,.16,'sine'),tone(579,159,.28,.08)],
};

export function soundMaterial(id = '') {
  if (id === 'water' || id === 'lava') return id;
  if (/glass|(^|\.)ice($|\.)|^glowstone$/.test(id)) return 'glass';
  if (/^(iron|gold|diamond|emerald|lapis|redstone)\.block|^chain$/.test(id)) return 'metal';
  if (/^snow/.test(id)) return 'snow';
  if (/wool|carpet|\.bed$/.test(id)) return 'fabric';
  if (/^(dirt|farmland|podzol|mud)($|\.)/.test(id)) return 'soil';
  if (/grass|leaves|sapling|crop|\.stem$|^cactus$|^sugar\.cane$|^vine$|^tnt$/.test(id)
    || BLOCK_TYPES.get(id)?.tags.includes('small.flowers')) return 'grass';
  if (id === 'gravel') return 'gravel';
  if (id === 'sand') return 'sand';
  if (/^(oak|pine|birch|jungle|acacia|dark\.oak)\.|^crafting\.table$|pumpkin|^melon|^jack\.o\.lantern$|^torch$/.test(id)) return 'wood';
  return 'stone';
}

function stepSurface(material) {
  if (material === 'sand' || material === 'gravel') return 'granular';
  return material;
}

const blockTone = {
  grass: noise(1750,630,.12,.16), wood: tone(270,105,.10,.18), stone: noise(2450,710,.082,.19),
  glass: noise(5500,1650,.18,.19), metal: tone(1030,550,.15,.14,'sine'),
  snow: noise(1380,710,.14,.16), sand: noise(2900,870,.16,.22),
  soil: noise(810,290,.14,.21), gravel: noise(2290,620,.175,.247), fabric: noise(850,335,.095,.135),
};
const materialLevel = { step:.63, land:1.12, hit:.49, place:.92, break:1.25 };

export class ImpactAudio {
  constructor() {
    this.volume = 0;
    this.voices = 0;
    this.clips = new Map();
    this.variants = new Map();
    this.requested=new Set();this.waiting=[];this.loading=0;
  }
  unlock() {
    if (this.context?.state === 'running') return;
    const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Context) return;
    try {
      if (!this.context) {
        const context = this.context = new Context();
        this.mix = context.createGain();
        this.mix.gain.value = this.volume;
        this.mix.connect(context.destination);
        this.noise = context.createBuffer(1,context.sampleRate,context.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i=0;i<data.length;i++) data[i] = Math.random() * 2 - 1;
        this.requestClips(commonClips);
      }
      if (this.context.state === 'suspended') this.context.resume().catch(() => {});
    } catch { /* Keep play available when the device has no audio output. */ }
  }
  requestClips(files) {
    if(!files||!this.context?.decodeAudioData)return;
    for(const file of files)if(!this.clips.has(file)&&!this.requested.has(file)){
      this.requested.add(file);
      this.waiting.push(file);
    }
    this.loadClips();
  }

  loadClips() {
    while(this.loading<3&&this.waiting.length){
      const file=this.waiting.shift(),context=this.context;
      const url=file.endsWith('.wav')
        ?new URL(`./assets/audio/foley/${file.slice(0,-4)}.wav`,import.meta.url)
        :new URL(`./assets/audio/foley/${file}.ogg`,import.meta.url);
      this.loading++;
      fetch(url)
        .then(response=>{if(!response.ok)throw new Error('Sound unavailable');return response.arrayBuffer();})
        .then(bytes=>context.decodeAudioData(bytes))
        .then(buffer=>this.clips.set(file,buffer))
        .catch(()=>{})
        .finally(()=>{this.loading--;this.loadClips();});
    }
  }
  setVolume(value) {
    this.volume = value;
    if (this.mix) this.mix.gain.setTargetAtTime(value,this.context.currentTime,.025);
  }
  play(event, at, detail) {
    if (!this.mix || this.volume <= 0 || this.voices >= 24 || globalThis.document?.hidden) return;
    const mobEvent = event.startsWith('mob.') ? event.slice(4) : null;
    const farm = mobEvent && farmCalls[detail], monster = mobEvent && mobSamples[detail];
    let gain = 1, pan = 0;
    if (at && this.listener) {
      const dx = at.x - this.listener.x, dy = at.y - this.listener.y, dz = at.z - this.listener.z;
      const distance = Math.hypot(dx,dy,dz);
      const range = mobEvent === 'step' ? 14 : farm ? 32 : monster ? 26
        : event === 'explosion.blast' || event === 'boomer.blast' || event === 'enderman.stare' ? 48 : 19;
      if (!Number.isFinite(distance) || distance >= range) return;
      gain = farm || monster ? (1 - Math.max(0,distance - 2) / (range - 2)) ** 1.35 : (1 - distance / range) ** 1.6;
      pan = (dx * Math.cos(this.listener.yaw) - dz * Math.sin(this.listener.yaw)) / Math.max(1,Math.hypot(dx,dz));
    }
    if (event.startsWith('block.')) {
      const action = event.slice(6), material = soundMaterial(detail);
      if (action === 'step' && this.sample(steps[stepSurface(material)],gain,pan,.37,1,.085)) return;
      this.block(action,material,gain,pan);
      return;
    }
    if (event === 'ui.click' && this.clips.has(click)) {
      const buffer = this.clips.get(click);
      this.voice({ buffer, duration:buffer.duration, volume:.42 },gain,pan,1,false);
      return;
    }
    if (event === 'melee.hit' || event === 'melee.critical') {
      const critical = event === 'melee.critical';
      if (detail !== 'boat' && this.sample(critical ? punches.critical : punches.normal,gain,pan,critical ? .57 : .46,
        detail === 'weapon' ? 1.11 : 1,.075)) return;
    }
    if (this.sample(actionSamples[event],gain,pan,event === 'water.flow' ? .26 : .54,1,.055)) return;
    if (monster && this.sample(monster[mobEvent],gain,pan,mobEvent === 'step' ? .32 : mobEvent === 'idle' ? .64 : .69,1,.065)) return;
    if (farm && mobEvent !== 'step') {
      const idle = mobEvent === 'idle';
      const pool = detail === 'pig' && !idle ? pigHurt : farm;
      const pitch = (at?.baby ? 1.14 : 1) * (event === 'mob.hurt' ? 1.09 : event === 'mob.death' ? .88 : 1);
      if (this.sample(pool,gain,pan,idle ? .66 : .72,pitch,.04)) return;
    }
    const calls = mobEvent === 'step' ? mobStep(detail)
      : mobEvent ? actionCues[detail + '.' + mobEvent] ?? mobCalls[detail] ?? sounds['player.hurt']
      : variations[event] ? this.nextVariant(variations[event]) : actionCues[event] ?? sounds[event];
    if (!calls) return;
    const pitch = event === 'mob.death' ? .7 : event === 'mob.hurt' ? 1.23 : 1;
    const volume = mobEvent === 'step' ? .68 : mobEvent === 'idle' ? .55 : 1;
    for (const note of calls) this.voice(note,gain*volume,pan,pitch,event !== 'ui.click');
  }
  nextVariant(pool, samples = false) {
    let state = this.variants.get(pool);
    if (!state) {
      state = { remaining:[], last:undefined };
      this.variants.set(pool,state);
    }
    const order = state.remaining;
    if (!order.length) {
      for (const variant of pool) if (!samples || this.clips.has(variant)) order.push(variant);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i],order[j]] = [order[j],order[i]];
      }
      // The next draw comes from the end. Prevent repeats across shuffles.
      const end = order.length - 1;
      if (end > 0 && order[end] === state.last) [order[end],order[0]] = [order[0],order[end]];
    }
    if (!order.length) return undefined;
    state.last = order.pop();
    return state.last;
  }
  sample(pool, gain, pan, level, pitch, spread) {
    if (!pool) return false;
    this.requestClips(pool);
    const name = this.nextVariant(pool,true);
    const buffer = this.clips.get(name);
    if (!buffer) return false;
    const rate = pitch * (1 + (Math.random() * 2 - 1) * spread);
    const volume = level * (.88 + .16 * Math.random());
    this.voice({ buffer, duration:buffer.duration/rate, volume },gain,pan,rate,false);
    return true;
  }
  block(action, material, gain, pan) {
    if (material === 'water' || material === 'lava') {
      for (const sound of sounds[material === 'water' ? 'water.splash' : 'liquid.fizz']) this.voice(sound,gain*.8,pan);
      return;
    }
    const level = materialLevel[action] ?? 1;
    const files = foley[material];
    if(action==='step'||action==='land'||action==='break')this.requestClips(files);
    const clip = files && this.clips.get(files[Math.floor(Math.random()*files.length)]);
    const playClip = clip && (action === 'step' || action === 'land' || action === 'break');
    if (playClip) this.voice({ buffer:clip, duration:clip.duration, volume:.32 },gain*level,pan,action === 'break' ? .89 : 1);
    if (!playClip || action !== 'step') this.voice(blockTone[material],gain*level,pan,action === 'hit' ? 1.19 : 1);
  }
  voice(note, volume, pan, rate = 1, varyPitch = true) {
    if (this.voices >= 24) return;
    const context = this.context, time = context.currentTime;
    const pitch = varyPitch ? rate * (.92 + Math.random()*.16) : rate;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(Math.max(.001,note.volume*volume),time);
    if (note.buffer) envelope.gain.setTargetAtTime(.001,time + note.duration * .85,.014);
    else envelope.gain.exponentialRampToValueAtTime(.001,time + note.duration);
    const output = context.createStereoPanner?.();
    if (output) { output.pan.value = pan; envelope.connect(output).connect(this.mix); }
    else envelope.connect(this.mix);
    let source;
    if (note.wave) {
      source = context.createOscillator();
      source.type = note.wave;
      source.frequency.setValueAtTime(note.start*pitch,time);
      source.frequency.exponentialRampToValueAtTime(note.end*pitch,time+note.duration);
      source.connect(envelope);
    } else {
      source = context.createBufferSource();
      source.buffer = note.buffer ?? this.noise;
      source.playbackRate.value = pitch;
      if (note.filter) {
        const filter = context.createBiquadFilter();
        filter.type = note.filter;
        filter.Q.value = .7;
        filter.frequency.setValueAtTime(note.start*pitch,time);
        filter.frequency.exponentialRampToValueAtTime(note.end*pitch,time+note.duration);
        source.connect(filter).connect(envelope);
      } else source.connect(envelope);
    }
    this.voices++;
    source.onended = () => { this.voices--; source.disconnect(); envelope.disconnect(); output?.disconnect(); };
    source.start(time);
    source.stop(time+note.duration);
  }
}
