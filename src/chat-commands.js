import { MOB_TYPES } from './mob-system.js';
import { TIME_PRESETS, WORLD_RULE_DEFAULTS, validRandomTickSpeed } from './world-clock.js';
import { DEFAULT_SETTINGS } from './player-settings.js';

import { ITEMS } from './inventory.js';
// One registry drives parsing, help, and Tab completions.
export const COMMANDS = Object.freeze([
  { name: '/help', description: 'Show commands' },
  { name: '/speed', setting: 'speed', label: 'Walking speed', unit: 'blocks/s', min: 0, max: 255, description: 'walking speed at size 1' },
  { name: '/reach', setting: 'reach', label: 'Reach', unit: 'blocks', min: 0, max: 255, description: 'eye-to-hit interaction distance at size 1' },
  { name: '/jump', setting: 'jump', label: 'Jump apex', unit: 'blocks', min: 0, max: 255, description: 'jump apex above takeoff at size 1' },
  { name: '/size', setting: 'size', label: 'Size', unit: 'multiplier', min: 0.1, max: 4, description: 'player size multiplier' },
  { name: '/falldamage', setting: 'falldamage', label: 'Fall damage', unit: 'multiplier', min: 0, max: 255, description: 'Fall damage multiplier' },
  { name: '/default', action: 'defaults', description: 'Reset all player settings' },
  { name: '/tp', action: 'teleport', usage: '/tp <x> <y> <z>', description: 'Teleport feet (~ for relative)' },
  { name: '/summon', action: 'summon', usage: '/summon <mob> [x y z]', description: 'Summon a mob' },
  { name: '/time', action: 'time', usage: '/time [set <ticks|preset> | query daytime]', description: 'Show the current tick or set the time' },
  { name: '/gamerule', action: 'gamerule', usage: '/gamerule <rule> [value]', description: 'Set world rules' },
  { name: '/give', action: 'give', usage: '/give <item> [quantity]', description: 'Give items' },
  { name: '/gamemode', action: 'gamemode', usage: '/gamemode <mode>', description: 'Survival / Creative' },
  { name: '/devmode', action: 'developer', description: 'Enable developer mode' },
].map(Object.freeze));
export const numberText = value => String(Number(value.toPrecision(8)));
export function commandHelp() {
  const labels = { speed: 'Walking speed', reach: 'Interaction distance', jump: 'Jump height', size: 'Player size', falldamage:'Fall damage multiplier' };
  return 'Commands\n' + COMMANDS.map(command => command.setting
    ? `${command.name} <value> — ${labels[command.setting]}`
    : `${command.usage ?? command.name} — ${command.description}`).join('\n')
    + '\nUse default in place of a value to reset that setting.';
}
export function commandCompletions(text) {
  const match = /^\/(\S*)(\s+)?(.*)$/.exec(text);
  if (!match) return [];
  const [, prefix, separator, argument] = match;
  if (!separator) return COMMANDS.filter(command => command.name.startsWith(`/${prefix.toLowerCase()}`)).map(command => `${command.name} `);
  const command = COMMANDS.find(item => item.name === `/${prefix.toLowerCase()}`);
  if (command?.action === 'gamemode') return ['survival', 'creative'].filter(mode => mode.startsWith(argument.toLowerCase())).map(mode => `/gamemode ${mode}`);
  if (command?.action === 'teleport') return '~ ~ ~'.startsWith(argument) ? [`/tp ~ ~ ~`] : [];
  if (command?.action === 'summon') {
    const [type, coordinates] = argument.toLowerCase().split(/\s+(.+)?/);
    if (MOB_TYPES.includes(type) && /\s/.test(argument)) {
      return '~ ~ ~'.startsWith(coordinates ?? '') ? ['/summon ' + type + ' ~ ~ ~'] : [];
    }
    return MOB_TYPES.filter(id => id.startsWith(type)).map(id => '/summon ' + id + ' ');
  }
  if (command?.action === 'time') {
    const options = ['set ', 'query ', 'query daytime', ...Object.keys(TIME_PRESETS).map(name => 'set ' + name)];
    return options.filter(option => option.startsWith(argument.toLowerCase())).map(option => '/time ' + option);
  }
  if (command?.action === 'gamerule') {
    return Object.keys(WORLD_RULE_DEFAULTS).flatMap(rule => typeof WORLD_RULE_DEFAULTS[rule] === 'boolean'
      ? [`${rule} `, `${rule} true`, `${rule} false`] : [`${rule} `])
      .filter(option => option.toLowerCase().startsWith(argument.toLowerCase())).map(option => '/gamerule ' + option);
  }
  if (command?.action === 'give') return /\s/.test(argument) ? [] : [...ITEMS.keys()]
    .filter(id => ITEMS.get(id).creativeVisible !== false)
    .filter(id => id.startsWith(argument.toLowerCase()) || argument.toLowerCase() === 'bed' && ITEMS.get(id).tags?.includes('beds'))
    .map(id => `/give ${id} `);
  if (!command?.setting || /\s/.test(argument)) return [];
  return 'default'.startsWith(argument.toLowerCase()) ? [`${command.name} default`] : [];
}
export function parseCoordinates(values, origin) {
  const number = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?';
  const coordinate = `(?:${number}|~(?:${number})?)`;
  const whitespace = new RegExp(`^(${coordinate})\\s+(${coordinate})\\s+(${coordinate})$`, 'i');
  const commas = new RegExp(`^(${coordinate})\\s*,\\s*(${coordinate})\\s*,\\s*(${coordinate})$`, 'i');
  const match = whitespace.exec(values) ?? commas.exec(values);
  return match?.slice(1).map((value, index) => value.startsWith('~')
    ? origin[['x', 'y', 'z'][index]] + Number(value.slice(1) || 0) : Number(value));
}

export function applyCommand(service, text) {
  const [name, ...args] = text.split(/\s+/);
  const command = COMMANDS.find(item => item.name === name.toLowerCase());
  if (!command) { service.reply('Unknown command. Type /help for available commands.'); return; }
  if (command.action === 'developer') {
    if (args.length) { service.reply('Usage: /devmode'); return; }
    service.reply(service.controller.enableDeveloperMode() ? 'You have entered developer mode.' : 'Developer mode is already enabled.'); return;
  }
  if (command.action === 'gamemode') {
    if (args.length !== 1 || !service.controller.setGameMode(args[0].toLowerCase())) {
      service.reply('Use /gamemode survival or /gamemode creative.'); return;
    }
    service.reply(`Game mode set to ${service.controller.gameMode === 'creative' ? 'Creative' : 'Survival'}.`); return;
  }
  if (command.action === 'summon') {
    const type = args[0]?.toLowerCase();
    const values = text.slice(name.length).trim().slice(type?.length ?? 0).trim();
    const coords = values ? parseCoordinates(values, service.controller.player) : null;
    if (!MOB_TYPES.includes(type) || values && !coords?.every(Number.isFinite)) {
      service.reply('Usage: /summon <' + MOB_TYPES.join('|') + '> [x y z]');
      return;
    }
    const at = coords ? { x: coords[0], y: coords[1], z: coords[2] } : undefined;
    const mob = service.controller.world?.mobs.summon(type, service.controller, at);
    service.reply(mob ? (mob.definition.name ? 'Summoned ' + mob.definition.name : 'Summoned a ' + type) + '.' : 'Those coordinates are outside the supported world range.');
    return;
  }
  if (command.action === 'time') {
    const clock = service.controller.world?.clock;
    const [verb, value] = args.map(arg => arg.toLowerCase());
    if (clock && args.length === 0) { service.reply(String(clock.phase)); return; }
    if (clock && args.length === 2) {
      if (verb === 'query' && value === 'daytime') { service.reply(`Daytime is ${clock.phase}.`); return; }
      if (verb === 'set' && clock.set(value)) { service.reply(`Set time to ${clock.dayTime} (daytime ${clock.phase}).`); return; }
    }
    service.reply('Use /time, /time set <ticks|preset>, or /time query daytime.');
    return;
  }
  if (command.action === 'gamerule') {
    const world = service.controller.world;
    const [name, value] = args.map(arg => arg.toLowerCase());
    const rule = Object.keys(WORLD_RULE_DEFAULTS).find(candidate => candidate.toLowerCase() === name);
    if (!world || !rule || args.length > 2) {
      service.reply(`Use /gamerule <rule> [value]. Rules: ${Object.keys(WORLD_RULE_DEFAULTS).join(', ')}.`);
      return;
    }
    if (value !== undefined) {
      if (rule === 'randomTickSpeed') {
        if (!/^\d+$/.test(value) || !validRandomTickSpeed(Number(value))) {
          service.reply('Use /gamerule randomTickSpeed <integer from 0 to 12>.'); return;
        }
        world[rule] = Number(value);
      } else {
        if (value !== 'true' && value !== 'false') { service.reply(`Use /gamerule ${rule} [true|false].`); return; }
        world[rule] = value === 'true';
      }
    }
    service.reply(`${rule} is ${world[rule]}.`);
    return;
  }
  if (command.action === 'give') {
    if (!ITEMS.has(args[0]) || ITEMS.get(args[0]).creativeVisible === false) { service.reply('Unknown item ID. Use /give <item> [quantity]; Tab lists matching IDs.'); return; }
    if (args.length > 2 || (args[1] !== undefined && !/^\+?\d+$/.test(args[1])) || BigInt(args[1] ?? '1') <= 0n) {
      service.reply('Quantity must be a positive whole number. Use /give <item> [quantity].'); return;
    }
    const amount = BigInt(args[1] ?? '1');
    service.controller.giveItem(args[0], amount);
    service.reply(`Gave ${amount} ${ITEMS.get(args[0]).name}.`); return;
  }
  if (command.action === 'teleport') {
    const coords = parseCoordinates(text.slice(name.length).trim(), service.controller.player);
    if (!coords?.every(Number.isFinite)) { service.reply(`Usage: ${command.usage}`); return; }
    service.controller.teleport({ x: coords[0], y: coords[1], z: coords[2] });
    service.reply(`Teleported to ${coords.join(', ')}.`);
    return;
  }
  if (!command.setting) {
    if (args.length) service.reply(`Usage: ${command.name}. See /help for commands.`);
    else if (command.action === 'defaults') {
      const result = service.controller.resetAllSettings();
      service.reply(result.ok ? 'Speed, reach, jump height, size, and fall damage reset to default.' : result.error);
    } else service.reply(commandHelp());
    return;
  }
  const reset = args.length === 1 && args[0].toLowerCase() === 'default';
  const value = reset ? (command.setting === 'reach' ? service.controller.defaultReach : DEFAULT_SETTINGS[command.setting]) : Number(args[0]);
  const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const developer = service.controller.developerMode;
  const inRange = developer ? (command.setting === 'size' ? value > 0 : value >= 0) : value >= command.min && value <= command.max;
  if (args.length !== 1 || (!reset && !numeric.test(args[0])) || !Number.isFinite(value) || !inRange) {
    service.reply(developer
      ? `${command.name} must be a finite ${command.setting === 'size' ? 'positive' : 'nonnegative'} number. See /help.`
      : `${command.name} must be between ${command.min} and ${command.max}. See /help.`);
    return;
  }
  const result = service.controller.configure(command.setting, value, reset);
  if (!result.ok) { service.reply(result.error); return; }
  let reply = `${command.label} ${reset ? 'reset to default' : 'set to'} ${numberText(value)} ${command.unit}.`;
  if (command.setting === 'size') {
    reply += ` Effective speed ${numberText(result.effective.speed)} blocks/s, reach ${numberText(result.effective.reach)} blocks, jump ${numberText(result.effective.jump)} blocks.`;
  } else if (command.setting !== 'falldamage' && service.controller.size !== 1) {
    reply += ` Effective ${numberText(result.effective[command.setting])} ${command.unit} at size ${numberText(service.controller.size)}.`;
  }
  service.reply(reply);
}
