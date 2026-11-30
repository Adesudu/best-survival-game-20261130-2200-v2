// Emberfall world: one island, five nights. This file owns the whole game
// state and the rules that move it forward: the day/night clock, gathering,
// campfires, wolves, hunger and health, and winning or losing.
import {
  AXE_RANGE, AXE_SWING_SECONDS, BUSH_BERRIES, BUSH_REGROW_SECONDS,
  CAMPFIRE_FUEL_DRAIN, CAMPFIRE_FUEL_MAX, CAMPFIRE_HEAL_RADIUS,
  CAMPFIRE_LIGHT_RADIUS, CAMPFIRE_STOKE_FUEL, CAMPFIRE_STOKE_WOOD,
  CAMPFIRE_STONE, CAMPFIRE_WOOD, DAY_LENGTH, DAY_SECONDS, FIRE_HEAL,
  FLOWER_COUNT, GRASS_COUNT, HUNGER_DRAIN, MEAT_FOOD, BERRY_FOOD,
  NIGHTS_TO_WIN, PLAYER_RADIUS, PLAYER_SPEED, ROCK_COUNT, ROCK_HITS,
  BUSH_COUNT, STARVE_DAMAGE, START_HP, START_HUNGER, TREE_COUNT,
  TREE_HITS, WOLF_BITE_COOLDOWN, WOLF_BITE_DAMAGE, WOLF_HP, WOLF_MEAT_DROP,
  WOLF_SPEED, WORLD_H, WORLD_W,
} from './config.js';
import { makeRandom } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSE = 'pause';
export const SCREEN_OVER = 'over';
export const SCREEN_WIN = 'win';

export const EVENT_NONE = 0;
export const EVENT_OVER = 1;
export const EVENT_WIN = 2;

const TAU = Math.PI * 2;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** A fresh world for `seed`: the island, its trees, rocks and bushes, and Wren at its heart. */
export function createWorld(seed) {
  const rng = makeRandom(seed);
  const margin = 90;
  const pond = { x: WORLD_W * 0.72, y: WORLD_H * 0.3, rx: 210, ry: 130 };
  const clearOfPond = (x, y, pad) => {
    const dx = (x - pond.x) / (pond.rx + pad);
    const dy = (y - pond.y) / (pond.ry + pad);
    return dx * dx + dy * dy > 1;
  };
  const scatter = (count, minGap) => {
    const spots = [];
    let guard = 0;
    while (spots.length < count && guard < count * 40) {
      guard += 1;
      const x = rng.range(margin, WORLD_W - margin);
      const y = rng.range(margin, WORLD_H - margin);
      if (!clearOfPond(x, y, 40)) continue;
      if (distance(x, y, WORLD_W / 2, WORLD_H / 2) < 130) continue;
      if (spots.some((s) => distance(s.x, s.y, x, y) < minGap)) continue;
      spots.push({ x, y });
    }
    return spots;
  };
  const trees = scatter(TREE_COUNT, 62).map((s) => ({
    ...s, hits: TREE_HITS, kind: 'tree', sway: rng.range(0, TAU), size: rng.range(0.85, 1.25),
  }));
  const rocks = scatter(ROCK_COUNT, 70).map((s) => ({
    ...s, hits: ROCK_HITS, kind: 'rock', size: rng.range(0.8, 1.3), rot: rng.range(0, TAU),
  }));
  const bushes = scatter(BUSH_COUNT, 80).map((s) => ({
    ...s, berries: BUSH_BERRIES, kind: 'bush', regrow: 0, size: rng.range(0.9, 1.2),
  }));
  const flowers = scatter(FLOWER_COUNT, 26).map((s) => ({
    ...s, color: rng.pick(['#e8a0b4', '#f2d06b', '#b7a6f2', '#f2f2f2']),
  }));
  const grass = scatter(GRASS_COUNT, 18).map((s) => ({ ...s, lean: rng.range(-0.4, 0.4) }));
  const state = {
    seed,
    time: 0,
    clock: 0,
    night: 1,
    screen: SCREEN_TITLE,
    player: {
      x: WORLD_W / 2, y: WORLD_H / 2 + 40, hp: START_HP, hunger: START_HUNGER,
      facing: -Math.PI / 2, swing: 0, swingAngle: 0, moving: false,
      inv: { wood: 0, stone: 0, berry: 2, meat: 0 },
    },
    trees, rocks, bushes, flowers, grass, pond,
    campfires: [{ x: WORLD_W / 2, y: WORLD_H / 2 + 110, fuel: CAMPFIRE_FUEL_MAX, born: 0 }],
    wolves: [],
    pickups: [],
    particles: [],
    toasts: [],
    stats: { wood: 0, stone: 0, berries: 0, fires: 1, wolvesSlain: 0, nights: 0 },
    wolvesSpawnedTonight: 0,
    overReason: '',
    muted: false,
  };
  return state;
}

/** Is it night right now? Day runs first, then the dark. */
export function isNight(state) {
  return state.clock >= DAY_SECONDS;
}

/** 0..1 through the current day (day and night together). */
export function dayProgress(state) {
  return state.clock / DAY_LENGTH;
}

export function nearestCampfire(state, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const fire of state.campfires) {
    if (fire.fuel <= 0) continue;
    const d = distance(x, y, fire.x, fire.y);
    if (d < bestD) { bestD = d; best = fire; }
  }
  return best === null ? null : { fire: best, dist: bestD };
}

export function inFirelight(state, x, y) {
  const found = nearestCampfire(state, x, y);
  return found !== null && found.dist < CAMPFIRE_LIGHT_RADIUS;
}

function toast(state, text, color) {
  state.toasts.push({ text, color: color || '#f2e6c8', life: 2.2 });
  if (state.toasts.length > 5) state.toasts.shift();
}

function burst(state, x, y, color, count, speed) {
  for (let i = 0; i < count; i += 1) {
    const a = Math.random() * TAU;
    const v = (speed || 60) * (0.4 + Math.random() * 0.8);
    state.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: 0.5 + Math.random() * 0.4, max: 0.9, color, size: 2 + Math.random() * 2.5,
    });
  }
}

function spawnWolves(state) {
  const count = state.night + 1;
  const p = state.player;
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * TAU + state.night;
    const dist = 620 + Math.random() * 160;
    state.wolves.push({
      x: clamp(p.x + Math.cos(angle) * dist, 40, WORLD_W - 40),
      y: clamp(p.y + Math.sin(angle) * dist, 40, WORLD_H - 40),
      hp: WOLF_HP, speed: WOLF_SPEED + state.night * 4,
      bite: 0, phase: Math.random() * TAU, howl: 0,
    });
  }
  state.wolvesSpawnedTonight = count;
  toast(state, `Night ${state.night} — the emberwolves are out`, '#e8a0a0');
}

/** Swing the axe at whatever the blade meets: tree, rock, or wolf. */
export function swingAxe(state) {
  const p = state.player;
  if (p.swing > 0 || state.screen !== SCREEN_PLAY) return false;
  p.swing = AXE_SWING_SECONDS;
  p.swingAngle = p.facing;
  const reachX = p.x + Math.cos(p.facing) * AXE_RANGE * 0.7;
  const reachY = p.y + Math.sin(p.facing) * AXE_RANGE * 0.7;
  let hitSomething = false;
  for (const tree of state.trees) {
    if (tree.hits > 0 && distance(reachX, reachY, tree.x, tree.y - 14) < 34) {
      tree.hits -= 1;
      p.inv.wood += 1;
      state.stats.wood += 1;
      burst(state, tree.x, tree.y - 10, '#7fae5a', 6, 70);
      toast(state, '+1 Wood', '#b8d98a');
      hitSomething = true;
      if (tree.hits <= 0) toast(state, 'Tree felled', '#b8d98a');
      break;
    }
  }
  if (!hitSomething) {
    for (const rock of state.rocks) {
      if (rock.hits > 0 && distance(reachX, reachY, rock.x, rock.y) < 34) {
        rock.hits -= 1;
        p.inv.stone += 1;
        state.stats.stone += 1;
        burst(state, rock.x, rock.y - 6, '#b9b9b9', 6, 70);
        toast(state, '+1 Stone', '#cfcfcf');
        hitSomething = true;
        if (rock.hits <= 0) toast(state, 'Rock broken', '#cfcfcf');
        break;
      }
    }
  }
  if (!hitSomething) {
    for (const wolf of state.wolves) {
      if (distance(reachX, reachY, wolf.x, wolf.y) < 36) {
        wolf.hp -= 1;
        burst(state, wolf.x, wolf.y, '#e85a4a', 8, 90);
        hitSomething = true;
        if (wolf.hp <= 0) {
          state.stats.wolvesSlain += 1;
          state.pickups.push({ x: wolf.x, y: wolf.y, kind: 'meat', amount: WOLF_MEAT_DROP });
          toast(state, `Wolf slain — +${WOLF_MEAT_DROP} Meat dropped`, '#f2b06b');
        }
        break;
      }
    }
  }
  return hitSomething;
}

/** Gather berries, stoke a campfire, or pick up dropped meat — whatever is closest. */
export function interact(state) {
  const p = state.player;
  if (state.screen !== SCREEN_PLAY) return false;
  for (const pickup of state.pickups) {
    if (distance(p.x, p.y, pickup.x, pickup.y) < 34) {
      p.inv.meat += pickup.amount;
      state.pickups.splice(state.pickups.indexOf(pickup), 1);
      toast(state, `+${pickup.amount} Meat`, '#f2b06b');
      return true;
    }
  }
  for (const bush of state.bushes) {
    if (bush.berries > 0 && distance(p.x, p.y, bush.x, bush.y) < 40) {
      p.inv.berry += bush.berries;
      state.stats.berries += bush.berries;
      toast(state, `+${bush.berries} Berries`, '#e88aa8');
      bush.berries = 0;
      bush.regrow = BUSH_REGROW_SECONDS;
      burst(state, bush.x, bush.y - 8, '#e88aa8', 8, 60);
      return true;
    }
  }
  const near = nearestCampfire(state, p.x, p.y);
  if (near !== null && near.dist < 70) {
    if (p.inv.wood >= CAMPFIRE_STOKE_WOOD && near.fire.fuel < CAMPFIRE_FUEL_MAX) {
      p.inv.wood -= CAMPFIRE_STOKE_WOOD;
      near.fire.fuel = Math.min(CAMPFIRE_FUEL_MAX, near.fire.fuel + CAMPFIRE_STOKE_FUEL);
      toast(state, 'Fire stoked — the light burns brighter', '#f2c96b');
      burst(state, near.fire.x, near.fire.y - 10, '#f2a54a', 10, 80);
      return true;
    }
    if (near.fire.fuel >= CAMPFIRE_FUEL_MAX) toast(state, 'The fire already burns bright', '#f2c96b');
    else toast(state, 'Need 1 Wood to stoke the fire', '#f2c96b');
    return true;
  }
  return false;
}

/** Raise a new campfire where Wren stands, if the wood and stone are there. */
export function buildCampfire(state) {
  const p = state.player;
  if (state.screen !== SCREEN_PLAY) return false;
  if (p.inv.wood < CAMPFIRE_WOOD || p.inv.stone < CAMPFIRE_STONE) {
    toast(state, `Campfire needs ${CAMPFIRE_WOOD} Wood + ${CAMPFIRE_STONE} Stone`, '#f2c96b');
    return false;
  }
  const near = nearestCampfire(state, p.x, p.y);
  if (near !== null && near.dist < CAMPFIRE_LIGHT_RADIUS * 0.8) {
    toast(state, 'Too close to another fire — spread the light', '#f2c96b');
    return false;
  }
  p.inv.wood -= CAMPFIRE_WOOD;
  p.inv.stone -= CAMPFIRE_STONE;
  state.campfires.push({ x: p.x, y: p.y + 26, fuel: CAMPFIRE_FUEL_MAX, born: state.time });
  state.stats.fires += 1;
  burst(state, p.x, p.y + 16, '#f2a54a', 16, 90);
  toast(state, 'Campfire built — its light holds the dark back', '#f2c96b');
  return true;
}

/** Eat from the pack: a berry steadies hunger, meat fills it. */
export function eat(state, kind) {
  const p = state.player;
  if (state.screen !== SCREEN_PLAY) return false;
  if (kind === 'berry') {
    if (p.inv.berry <= 0) { toast(state, 'No berries — pick some from a bush (E)', '#e88aa8'); return false; }
    p.inv.berry -= 1;
    p.hunger = Math.min(100, p.hunger + BERRY_FOOD);
    toast(state, 'Ate a berry (+18 Hunger)', '#e88aa8');
    return true;
  }
  if (p.inv.meat <= 0) { toast(state, 'No meat — slay a wolf for some', '#f2b06b'); return false; }
  p.inv.meat -= 1;
  p.hunger = Math.min(100, p.hunger + MEAT_FOOD);
  toast(state, 'Ate roasted meat (+45 Hunger)', '#f2b06b');
  return true;
}

/**
 * Move the world one step. `input` is {mx, my, aim} — a unit move vector and
 * the aim angle in world space. Returns EVENT_OVER, EVENT_WIN, or EVENT_NONE.
 */
export function stepWorld(state, dt, input) {
  const p = state.player;
  if (state.screen !== SCREEN_PLAY) return EVENT_NONE;
  state.time += dt;
  state.clock += dt;
  if (state.clock >= DAY_LENGTH) {
    state.clock -= DAY_LENGTH;
    if (isNight(state)) {
      // Night just ended: dawn breaks, one more night survived.
    }
  }
  // Track the night boundary: when the clock crosses into night, wolves come.
  const wasNight = state.clock - dt >= DAY_SECONDS;
  if (isNight(state) && !wasNight && state.wolvesSpawnedTonight === 0) {
    spawnWolves(state);
  }
  if (!isNight(state) && state.wolvesSpawnedTonight > 0) {
    // Dawn: the night is survived.
    state.stats.nights += 1;
    if (state.night >= NIGHTS_TO_WIN) {
      state.screen = SCREEN_WIN;
      return EVENT_WIN;
    }
    state.night += 1;
    state.wolvesSpawnedTonight = 0;
    state.wolves = [];
    toast(state, `Dawn of day ${state.night} — you survived the night`, '#f2e6a0');
  }

  // Hunger always falls; an empty belly starts eating health.
  p.hunger = Math.max(0, p.hunger - HUNGER_DRAIN * dt);
  if (p.hunger <= 0) {
    p.hp -= STARVE_DAMAGE * dt;
  }

  // Movement.
  const moving = input.mx !== 0 || input.my !== 0;
  p.moving = moving;
  if (moving) {
    const len = Math.hypot(input.mx, input.my);
    p.x = clamp(p.x + (input.mx / len) * PLAYER_SPEED * dt, PLAYER_RADIUS, WORLD_W - PLAYER_RADIUS);
    p.y = clamp(p.y + (input.my / len) * PLAYER_SPEED * dt, PLAYER_RADIUS, WORLD_H - PLAYER_RADIUS);
    p.facing = input.aim;
  } else {
    p.facing = input.aim;
  }
  if (p.swing > 0) p.swing -= dt;

  // Bushes regrow their berries over time.
  for (const bush of state.bushes) {
    if (bush.berries === 0) {
      bush.regrow -= dt;
      if (bush.regrow <= 0) bush.berries = BUSH_BERRIES;
    }
  }

  // Campfires burn down; a fire's warmth mends Wren when she rests in it.
  for (const fire of state.campfires) {
    if (fire.fuel > 0) fire.fuel = Math.max(0, fire.fuel - CAMPFIRE_FUEL_DRAIN * dt);
  }
  if (inFirelight(state, p.x, p.y) && p.hp < START_HP) {
    p.hp = Math.min(START_HP, p.hp + FIRE_HEAL * dt);
  }

  // Wolves: circle the firelight, close in on Wren when she steps out of it.
  for (let i = state.wolves.length - 1; i >= 0; i -= 1) {
    const wolf = state.wolves[i];
    if (wolf.hp <= 0) { state.wolves.splice(i, 1); continue; }
    if (wolf.bite > 0) wolf.bite -= dt;
    const d = distance(wolf.x, wolf.y, p.x, p.y);
    const fire = nearestCampfire(state, wolf.x, wolf.y);
    const wolfInLight = fire !== null && fire.dist < CAMPFIRE_LIGHT_RADIUS;
    let tx;
    let ty;
    if (wolfInLight) {
      // Skirt the edge of the light, looking for a gap.
      const ang = Math.atan2(wolf.y - fire.fire.y, wolf.x - fire.fire.x) + 0.6 * dt;
      tx = fire.fire.x + Math.cos(ang) * (CAMPFIRE_LIGHT_RADIUS + 12);
      ty = fire.fire.y + Math.sin(ang) * (CAMPFIRE_LIGHT_RADIUS + 12);
    } else {
      tx = p.x;
      ty = p.y;
    }
    const td = distance(wolf.x, wolf.y, tx, ty);
    if (td > 4) {
      const sp = wolfInLight ? wolf.speed * 0.55 : wolf.speed;
      wolf.x += ((tx - wolf.x) / td) * sp * dt;
      wolf.y += ((ty - wolf.y) / td) * sp * dt;
    }
    if (d < PLAYER_RADIUS + 20 && wolf.bite <= 0) {
      wolf.bite = WOLF_BITE_COOLDOWN;
      p.hp -= WOLF_BITE_DAMAGE;
      burst(state, p.x, p.y, '#e85a4a', 8, 80);
      toast(state, 'Bitten! Get back to the firelight', '#e85a4a');
    }
  }

  // Pickups drift nowhere; they just wait to be gathered.
  // Particles and toasts fade.
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const pt = state.particles[i];
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    if (pt.life <= 0) state.particles.splice(i, 1);
  }
  for (let i = state.toasts.length - 1; i >= 0; i -= 1) {
    state.toasts[i].life -= dt;
    if (state.toasts[i].life <= 0) state.toasts.splice(i, 1);
  }

  if (p.hp <= 0) {
    p.hp = 0;
    state.screen = SCREEN_OVER;
    state.overReason = state.night >= NIGHTS_TO_WIN
      ? 'Wren fell on the final night, so close to dawn.'
      : `Wren fell on night ${state.night} of ${NIGHTS_TO_WIN}.`;
    return EVENT_OVER;
  }
  return EVENT_NONE;
}

/** Start a fresh run from the title screen. */
export function startRun(state) {
  const fresh = createWorld(state.seed);
  fresh.screen = SCREEN_PLAY;
  fresh.muted = state.muted;
  Object.keys(state).forEach((k) => { delete state[k]; });
  Object.assign(state, fresh);
  toast(state, 'Gather wood and stone by day — build fires before dark', '#f2e6c8');
}
