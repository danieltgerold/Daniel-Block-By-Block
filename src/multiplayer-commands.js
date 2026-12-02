import { COMMANDS, applyCommand, commandCompletions, parseCoordinates } from './chat-commands.js';

export const MULTIPLAYER_PROTOCOL = 2;
export const MULTIPLAYER_SOCKET_PROTOCOL = 'templecraft-v2';
export const PLAYER_LIMIT = 4;
export const WORLD_KEY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export function normalizeWorldKey(value = '') {
  const key = String(value).toUpperCase().replace(/[\s-]/g,'');
  return key.length===8 && [...key].every(letter=>WORLD_KEY_ALPHABET.includes(letter)) ? key.slice(0,4)+'-'+key.slice(4) : null;
}
export function createWorldKey() {
  const bytes=crypto.getRandomValues(new Uint8Array(8));
  return normalizeWorldKey([...bytes].map(byte=>WORLD_KEY_ALPHABET[byte%32]).join(''));
}
export const isOperator = role => role==='operator' || role==='owner';
const lower = value => value.toLowerCase();
const moderation = ['op','deop','kick','ban','unban'];
const ownerOnly = ['op','deop','unban'];
const commands = [
  ...COMMANDS.filter(command=>command.action!=='developer').map(command=>({ ...command,
    target:Boolean(command.setting || ['default','tp','give','gamemode'].includes(command.name.slice(1))) })),
  ...moderation.map(action=>({name:'/'+action,action,target:true,description:
    {op:'Promote a player',deop:'Revoke operator access',kick:'Disconnect a player',ban:'Ban a player from this world',unban:'Remove a world ban'}[action]})),
];
const byName = new Map(commands.map(command=>[command.name,command]));
export const targetToken = name => '@'+(/\s/.test(name) ? '"'+name+'"' : name);

export function assignedPlayerName(base, names) {
  const taken=new Set(names.map(lower));
  let name=base;
  for(let suffix=2;taken.has(lower(name));suffix++) name=base+' ('+suffix+')';
  return name;
}

function canRun(role, command) {
  return Boolean(command && isOperator(role) && (!ownerOnly.includes(command.action) || role==='owner'));
}
function eligible(command, own, players, bans) {
  if(command.action==='unban') return bans;
  if(command.action==='op') return players.filter(p=>p.role==='guest');
  if(command.action==='deop') return players.filter(p=>p.role==='operator');
  if(['kick','ban'].includes(command.action)) return players.filter(p=>p.id!==own.id && p.role!=='owner'
    && (own.role==='owner' || p.role==='guest'));
  return players;
}

const commandParts = /^([^\s]+)(\s*)(.*)$/;
const targetParts = /^@(?:"([^"]+)"|([^\s"]+))(?:\s+(.*)|$)/;
const splitTarget = text => {
  const match=targetParts.exec(text);
  return match && {name:match[1]??match[2],rest:match[3]??'',token:match[0].slice(0,match[0].length-(match[3]?.length??0)).trimEnd()};
};
const usage = command => {
  if (command.setting) return command.name+' @name <value|default>';
  if (command.target) return command.name+' @name'+({'/tp':' <x> <y> <z>','/give':' <item> [quantity]','/gamemode':' <mode>',
    '/kick':' [reason]','/ban':' [reason]'}[command.name]??'');
  return command.usage??command.name;
};

export function multiplayerCompletions(text, own, players = [], bans = []) {
  const match=commandParts.exec(text);
  if(!match || !text.startsWith('/')) return [];
  const [,word,space,args]=match;
  const name=lower(word), command=byName.get(name);
  if(!space) return commands.filter(c=>canRun(own.role,c)&&c.name.startsWith(name)).map(c=>c.name+' ');
  if(!canRun(own.role,command)) return [];
  if(!command.target) return commandCompletions(name+' '+args);
  const targets=eligible(command,own,players,bans);
  const target=splitTarget(args);
  const person=target && targets.find(p=>lower(p.name)===lower(target.name));
  if(person && args.length>target.token.length) {
    return commandCompletions(name+' '+target.rest).map(value=>name+' '+targetToken(person.name)+' '+value.slice(name.length+1));
  }
  const prefix=lower(args.replace(/^@"?/, ''));
  return targets.filter(p=>lower(p.name).startsWith(prefix)).map(p=>name+' '+targetToken(p.name)+' ');
}

export function executeMultiplayerCommand(room, own, text, reply) {
  const match=commandParts.exec(text.trim());
  const command=byName.get(lower(match?.[1]??''));
  if(!canRun(own.role,command)) { reply(command ? 'You do not have permission to use that command.' : 'Unknown command. Type /help.'); return; }
  const args=match[3];
  if(command.name==='/help') { reply(commands.filter(c=>canRun(own.role,c)).map(c=>usage(c)+' — '+c.description).join('\n')); return; }
  if(!command.target) {
    if(command.action==='summon' && args.includes(' ')) {
      const coords=parseCoordinates(args.slice(args.indexOf(' ')).trim(),own.controller.player);
      if(!coords?.every(v=>Number.isFinite(v)&&Math.abs(v)<=1_000_000)) { reply('Summon coordinates must be within the online world range.'); return; }
    }
    applyCommand({ controller:own.controller,reply },command.name+(args?' '+args:''));
    return;
  }
  if(!args.startsWith('@')) {
    const old=/^([A-Za-z0-9_]+)(?:\s+(.*))?$/.exec(args);
    reply('Use '+(old ? command.name+' @'+old[1]+(old[2]?' '+old[2]:'') : usage(command)));
    return;
  }
  const parsed=splitTarget(args);
  const player=parsed && eligible(command,own,room.players,room.bans).find(p=>lower(p.name)===lower(parsed.name));
  if(!player) { reply('No eligible player matches that name. Use '+usage(command)+'.'); return; }
  const { rest }=parsed;
  if(moderation.includes(command.action)) {
    if(rest && !['kick','ban'].includes(command.action)) { reply('Use '+usage(command)+'.'); return; }
    return room.moderate(command.action,player,rest,reply);
  }
  if(command.action==='teleport') {
    const coords=parseCoordinates(rest,player.controller.player);
    if(!coords?.every(v=>Number.isFinite(v)&&Math.abs(v)<=1_000_000)) { reply('Use '+usage(command)+' with online coordinates within ±1000000.'); return; }
  }
  if(command.action==='give') {
    const quantity=rest.split(/\s+/)[1];
    if(quantity!==undefined && (!/^\+?\d{1,4}$/.test(quantity) || Number(quantity)>1024)) {
      reply('Online /give accepts up to 1024 items at a time.'); return;
    }
  }
  const c=player.controller;
  if(command.setting==='speed' && /^\+?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(rest) && Number(rest)>255 && Number(rest)<=500) {
    const result=c.configure('speed',Number(rest));
    reply(result.ok ? player.name+' now walks at '+Number(rest)+' blocks/s at size 1.' : result.error);
    return;
  }
  if(command.setting==='speed' && Number(rest)>500) { reply('Online walking speed must be from 0 to 500.'); return; }
  applyCommand({controller:c,reply:message=>reply(player.name+' — '+message)},command.name+(rest?' '+rest:''));
}
