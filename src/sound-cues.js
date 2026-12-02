export const noise = (start, end, duration, volume, filter = 'bandpass') => ({ start,end,duration,volume,filter });
export const tone = (start, end, duration, volume, wave = 'triangle') => ({ start,end,duration,volume,wave });

export const mobSamples = {
  zombie: {
    idle:['zombie_moan_1','zombie_moan_2','zombie_moan_3'],
    attack:['zombie_lunge_1','zombie_lunge_2'],
    hurt:['zombie_hurt_1','zombie_hurt_2','zombie_hurt_3'],
    death:['zombie_death_1','zombie_death_2'],
    step:['zombie_drag_1','zombie_drag_2'],
  },
  skeleton: {
    idle:['skeleton_rattle_1','skeleton_rattle_2','skeleton_rattle_3'],
    hurt:['skeleton_hurt_1','skeleton_hurt_2'],
    death:['skeleton_collapse'],
    step:['skeleton_step_1','skeleton_step_2','skeleton_step_3'],
  },
  spider: {
    idle:['spider_hiss_1','spider_hiss_2'],
    attack:['spider_snap_1','spider_snap_2'],
    hurt:['spider_hurt_1','spider_hurt_2'],
    death:['spider_death'],
  },
  enderman: {
    idle:['enderman_murmur_1','enderman_murmur_2','enderman_murmur_3'],
    hurt:['enderman_hurt_1','enderman_hurt_2'],
    death:['enderman_death'],
  },
};

export const actionSamples = {
  'water.splash': ['water-splash-entry-1.wav','water-splash-entry-2.wav','water-splash-entry-3.wav'],
  'water.splash.heavy': ['water-splash-heavy-1.wav','water-splash-heavy-2.wav'],
  'enderman.stare':['enderman_stare'],
  'enderman.scream':['enderman_scream_1','enderman_scream_2'],
  'armor.leather':['armor_leather'],
  'armor.chainmail':['armor_chain_1','armor_chain_2'],
  'armor.iron':['armor_iron'],
  'armor.gold':['armor_gold'],
  'armor.diamond':['armor_diamond'],
  'weapon.swish':['weapon_swish_1','weapon_swish_2','weapon_swish_3'],
  'food.finish':['food_burp'],
  'door.open':['door_hinge'],
  'door.close':['door_latch'],
  'water.flow':['water_flow_1','water_flow_2'],
};

export const actionCues = {
  'player.hurt.fall':[noise(510,110,.14,.24),tone(170,58,.16,.16)],
  'player.hurt.burn':[noise(3460,490,.18,.19,'highpass'),tone(245,120,.13,.12)],
  'player.hurt.drown':[noise(490,170,.23,.18,'lowpass'),tone(280,96,.18,.16,'sine')],
  'player.hurt.thorns':[noise(4760,1420,.09,.23),tone(430,162,.085,.09)],
  'player.hurt.poison':[tone(270,180,.24,.13,'sine'),noise(1090,390,.14,.14)],
  'player.hurt.starve':[tone(180,120,.29,.16,'sine'),tone(140,73,.19,.09)],
  'melee.boat':[noise(733,164,.16,.25),tone(221,68,.15,.19)],
  'weapon.swish':[noise(2720,1040,.12,.16)],
  'attack.miss':[noise(1350,560,.10,.11)],
  'enderman.stare':[tone(944,215,.40,.16,'sawtooth'),noise(2080,980,.43,.16)],
  'enderman.scream':[tone(820,145,.87,.15,'sawtooth'),noise(2900,890,.80,.15)],
  'enderman.teleport':[tone(310,1100,.24,.16,'sine'),tone(930,180,.25,.10,'triangle'),noise(1900,550,.24,.14)],
  'projectile.ender.pearl.throw':[tone(515,187,.14,.14,'sine'),noise(1930,760,.13,.13)],
  'projectile.ender.pearl.hit':[tone(286,780,.19,.15,'sine'),tone(715,145,.28,.11,'triangle'),noise(2450,800,.20,.12)],
  'projectile.egg.throw':[noise(2580,1350,.095,.095),tone(310,196,.052,.07)],
  'projectile.egg.hit':[noise(4340,1520,.075,.19),tone(568,180,.059,.10)],
  'projectile.snowball.throw':[noise(900,226,.114,.15)],
  'projectile.snowball.hit':[noise(1870,675,.091,.16),noise(465,132,.12,.12,'lowpass')],
  'arrow.entity':[noise(1450,340,.105,.18),tone(189,77,.095,.12)],
  'boomer.prime':[noise(5500,1700,1.36,.27,'highpass'),noise(2580,1150,.72,.16)],
  'boomer.hurt':[noise(6120,2140,.14,.24,'highpass'),noise(2750,1860,.17,.11)],
  'boomer.death':[noise(2910,640,.43,.25),noise(1090,260,.28,.12,'lowpass')],
  'jenny.hurt':[tone(320,157,.13,.12),noise(1675,635,.14,.13)],
  'jenny.death':[tone(300,91,.39,.14,'sine'),noise(1230,510,.32,.12)],
  'verity.hurt':[tone(750,326,.12,.12,'sine'),tone(422,260,.09,.08)],
  'verity.death':[tone(620,121,.42,.12,'sine'),tone(382,101,.36,.08,'sine')],
  'boomer.blast':[noise(1750,225,.38,.40,'lowpass'),tone(99,48,.36,.22,'sine')],
  'trapdoor.open':[noise(1800,620,.09,.17),tone(257,132,.082,.12)],
  'trapdoor.close':[noise(1100,410,.125,.21),tone(173,70,.13,.16)],
  'gate.open':[noise(1980,790,.16,.16),tone(380,216,.14,.13)],
  'gate.close':[tone(310,115,.1,.15),noise(2050,1160,.15,.21)],
  'boat.splash':[noise(1430,280,.30,.19),tone(155,61,.22,.10,'sine')],
  'boat.place':[noise(1100,450,.13,.21),tone(203,81,.105,.10)],
  'bucket.water.fill':[noise(1720,480,.20,.23),tone(250,450,.14,.10,'sine')],
  'bucket.water.empty':[noise(1450,780,.28,.21),tone(335,89,.19,.10,'sine')],
  'bucket.lava.fill':[noise(740,220,.24,.23),tone(156,90,.19,.14,'sine')],
  'bucket.lava.empty':[noise(940,250,.39,.23),tone(225,76,.24,.17,'sine')],
  'cow.milk':[noise(3290,1900,.09,.13),tone(795,345,.12,.13,'sine')],
  'water.flow':[noise(1330,815,.46,.14),tone(227,268,.22,.07,'sine')],
  'water.extinguish':[noise(6750,1750,.20,.20,'highpass')],
  'lava.pop':[tone(122,63,.22,.15,'sine'),noise(925,302,.12,.17)],
  'furnace.crackle':[noise(2400,1210,.11,.11),noise(3640,1550,.19,.10,'highpass')],
  'log.strip':[noise(2650,880,.18,.25),tone(283,96,.095,.09)],
  'pumpkin.carve':[noise(1200,510,.19,.22),noise(3730,2300,.084,.12)],
  'armor.leather':[noise(940,380,.15,.19)],
  'armor.chainmail':[noise(5210,1770,.21,.19),tone(715,435,.16,.11,'sine')],
  'armor.iron':[noise(3000,1100,.15,.2),tone(602,430,.14,.11,'sine')],
  'armor.gold':[tone(970,627,.14,.14,'sine'),noise(3140,1800,.09,.14)],
  'armor.diamond':[tone(1217,745,.16,.095,'sine'),tone(810,392,.14,.12,'sine')],
};

const farmSteps = {
  pig:[noise(585,258,.08,.17),tone(171,90,.07,.11)],
  cow:[noise(500,177,.11,.19),tone(121,63,.11,.14)],
  sheep:[noise(1420,525,.075,.15),tone(282,130,.061,.08)],
  chicken:[noise(3100,1050,.055,.16),tone(576,242,.051,.055)],
};

export function mobStep(name) {
  return farmSteps[name] ?? hostileSteps[name];
}

const hostileSteps = {
  zombie:[noise(790,350,.17,.20),tone(152,81,.10,.11)],
  skeleton:[noise(3600,1150,.095,.19),tone(780,355,.065,.10)],
  spider:[noise(4500,1440,.065,.14),noise(2600,1120,.13,.10)],
  boomer:[noise(1780,837,.10,.15),noise(570,245,.07,.11)],
  enderman:[noise(1160,460,.10,.11),tone(260,84,.12,.10,'sine')],
};
