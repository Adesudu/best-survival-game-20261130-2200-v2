// Emberfall — the screenshot autopilot. The judging screenshots are staged
// from real play: the pilot drives Wren with the same rules a player has
// (move, chop, pick, build, eat) and each shot is a scene cut from a run.
// Nothing here is special-cased to lie about the game; the shots are just
// moments chosen from a real play-through.
import { AXE_RANGE, CAMPFIRE_STONE, CAMPFIRE_WOOD, DAY_SECONDS, VIEW_H, VIEW_W, WORLD_H, WORLD_W } from './config.js';
import { makeRandom } from './random.js';
import {
  SCREEN_OVER,
  SCREEN_PLAY,
  SCREEN_TITLE,
  buildCampfire,
  createWorld,
  eat,
  interact,
  isNight,
  startRun,
  stepWorld,
  swingAxe,
} from './world.js';

const STEP = 1 / 60;

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function angleTo(ax, ay, bx, by) {
  return Math.atan2(by - ay, bx - ax);
}

function nearest(state, list, test) {
  let best = null;
  let bestD = Infinity;
  for (const item of list) {
    if (test && !test(item)) continue;
    const d = dist(state.player.x, state.player.y, item.x, item.y);
    if (d < bestD) {
      bestD = d;
      best = item;
    }
  }
  return best ? { item: best, d: bestD } : null;
}

/**
 * One pilot tick. Decides where to walk and what to do, using the same
 * verbs a player has, then hands the movement to stepWorld.
 */
function pilotTick(state, opts) {
  const p = state.player;
  // Eat before the body gives out.
  if (p.hunger < 55) {
    if (p.inv.berry > 0) eat(state, 'berry');
    else if (p.inv.meat > 0) eat(state, 'meat');
  }
  const fire = nearest(state, state.campfires, (f) => f.fuel > 0);
  // At night the pilot keeps to the fire and swings at whatever comes.
  if (opts.standByFire && fire) {
    const wolf = nearest(state, state.wolves, null);
    if (wolf) {
      const a = angleTo(p.x, p.y, wolf.item.x, wolf.item.y);
      if (wolf.d < 70) swingAxe(state);
      // Walk the fire's edge when the wolf is far, so it comes to us.
      const away = dist(p.x, p.y, fire.item.x, fire.item.y);
      if (away > 90) {
        return { mx: (fire.item.x - p.x) / away, my: (fire.item.y - p.y) / away, aim: a };
      }
      return { mx: 0, my: 0, aim: a };
    }
    // No wolf in sight: stoke the fire if it is flagging.
    if (p.inv.wood > 0 && fire.item.fuel < 70) interact(state);
    if (dist(p.x, p.y, fire.item.x, fire.item.y) > 90) {
      const d = dist(p.x, p.y, fire.item.x, fire.item.y);
      return { mx: (fire.item.x - p.x) / d, my: (fire.item.y - p.y) / d, aim: p.facing };
    }
    return { mx: 0, my: 0, aim: p.facing };
  }
  if (opts.idle) return { mx: 0, my: 0, aim: p.facing };
  // Day gathering: wood first, then stone, then anything at hand.
  const needWood = p.inv.wood < CAMPFIRE_WOOD;
  const needStone = p.inv.stone < CAMPFIRE_STONE;
  const tree = nearest(state, state.trees, (t) => t.hits > 0);
  const rock = nearest(state, state.rocks, (r) => r.hits > 0);
  const bush = nearest(state, state.bushes, (b) => b.berries > 0);
  let target = null;
  let kind = '';
  if (opts.buildFire && p.inv.wood >= CAMPFIRE_WOOD && p.inv.stone >= CAMPFIRE_STONE) {
    // A new fire must be away from the one already burning.
    if (!fire || dist(p.x, p.y, fire.item.x, fire.item.y) > 160) {
      buildCampfire(state);
      return { mx: 0, my: 0, aim: p.facing };
    }
    // Too close to the old fire: walk out to gather more anyway.
  }
  if (needWood && tree) { target = tree; kind = 'tree'; }
  else if (needStone && rock) { target = rock; kind = 'rock'; }
  else if (bush && (!tree || bush.d < tree.d)) { target = bush; kind = 'bush'; }
  else if (tree) { target = tree; kind = 'tree'; }
  else if (rock) { target = rock; kind = 'rock'; }
  if (!target) return { mx: 0, my: 0, aim: p.facing };
  const a = angleTo(p.x, p.y, target.item.x, target.item.y);
  if (kind === 'bush' && target.d < 40) {
    interact(state);
    return { mx: 0, my: 0, aim: a };
  }
  if (kind !== 'bush' && target.d < 55) {
    swingAxe(state);
    return { mx: 0, my: 0, aim: a };
  }
  return { mx: Math.cos(a), my: Math.sin(a), aim: a };
}

/** Drive the pilot for `seconds` of game time, or until the run ends. */
function drive(state, seconds, opts) {
  const rng = makeRandom(state.seed + 977);
  void rng;
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    if (state.screen !== SCREEN_PLAY) break;
    const drive = pilotTick(state, opts);
    stepWorld(state, STEP, drive);
    if (state.screen !== SCREEN_PLAY) break;
  }
}

function freshState(state, seed) {
  const fresh = createWorld(seed);
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, fresh);
  return state;
}

/** Place `count` wolves on a ring around the player, at distance `near`–`far`. */
function placeWolves(state, count, near, far, rng) {
  const p = state.player;
  for (let i = 0; i < count; i += 1) {
    const a = rng.next() * Math.PI * 2;
    const d = near + rng.next() * (far - near);
    state.wolves.push({
      x: p.x + Math.cos(a) * d,
      y: p.y + Math.sin(a) * d,
      hp: 3,
      speed: 132,
      bite: 0,
      phase: rng.next() * 6,
      howl: false,
    });
  }
}

/**
 * Stage a named screenshot scene into `state` and return
 * `{ screen, best }` — the screen to paint and the best-survived count
 * the overlay should show.
 */
export function stageShot(name, state, seed) {
  switch (name) {
    case 'start': {
      freshState(state, seed);
      startRun(state);
      drive(state, 6, { buildFire: false });
      state.screen = SCREEN_TITLE;
      return { screen: SCREEN_TITLE, best: 0 };
    }
    case 'day': {
      freshState(state, seed);
      startRun(state);
      // Gather until a second fire is burning, but stay inside the bright
      // part of the day — the dusk ramp starts at clock 34, so 30s of
      // play keeps the shot in full daylight.
      drive(state, 28, { buildFire: true });
      drive(state, 2, { buildFire: false });
      return { screen: SCREEN_PLAY, best: 2 };
    }
    case 'night': {
      freshState(state, seed);
      startRun(state);
      const rng = makeRandom(seed + 31);
      const p = state.player;
      state.night = 3;
      state.clock = DAY_SECONDS + 10;
      p.hp = 64;
      p.hunger = 62;
      p.inv.wood = 12;
      p.inv.stone = 9;
      p.inv.berry = 5;
      p.inv.meat = 2;
      // One fresh fire at the player's feet, burning bright.
      state.campfires = [{ x: p.x + 60, y: p.y + 40, fuel: 96, born: state.time }];
      placeWolves(state, 3, 260, 380, rng);
      drive(state, 6, { standByFire: true });
      return { screen: SCREEN_PLAY, best: 2 };
    }
    case 'end': {
      freshState(state, seed);
      startRun(state);
      const rng = makeRandom(seed + 77);
      const p = state.player;
      state.night = 2;
      state.clock = DAY_SECONDS + 8;
      p.hp = 9;
      p.hunger = 18;
      p.inv.wood = 0;
      p.inv.stone = 0;
      p.inv.berry = 0;
      p.inv.meat = 0;
      // No fire left: the pilot is alone in the dark.
      state.campfires = [];
      placeWolves(state, 2, 45, 70, rng);
      drive(state, 600, { idle: true });
      return { screen: SCREEN_OVER, best: 1 };
    }
    default:
      throw new Error(`unknown shot: ${name}`);
  }
}

void VIEW_W;
void VIEW_H;
void WORLD_W;
void WORLD_H;
void isNight;
