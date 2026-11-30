// Emberfall — the game itself: boot, the frame loop, and the controls.
// Wren is a lone woods-keeper on a small island. Chop, gather, build a
// campfire, eat, and hold the fire through five nights of wolves.
import { DEFAULT_SEED, VIEW_H, VIEW_W } from './config.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer } from './render.js';
import {
  EVENT_OVER,
  EVENT_WIN,
  SCREEN_OVER,
  SCREEN_PAUSE,
  SCREEN_PLAY,
  SCREEN_TITLE,
  SCREEN_WIN,
  buildCampfire,
  createWorld,
  eat,
  interact,
  startRun,
  stepWorld,
  swingAxe,
} from './world.js';
import { stageShot } from './shots.js';

const BEST_KEY = 'emberfall-best-v1';
const STEP = 1 / 60;
const MAX_FRAME = 0.25;

function loadBest() {
  try {
    return Number(window.localStorage.getItem(BEST_KEY) || 0) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // A private window may refuse storage; the run still counts.
  }
}

function readSeed() {
  const raw = new URLSearchParams(window.location.search).get('seed');
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) ? Math.floor(n) : DEFAULT_SEED;
}

/**
 * Screenshot mode: stage one named scene, paint it twice (once for the
 * world to settle, once for the camera), then tell the shot runner the
 * frame is ready. No loop, no input — the scene is a moment of real play.
 */
function runShot(name, state, renderer) {
  const scene = stageShot(name, state, readSeed());
  const now = window.performance.now();
  renderer.draw(state, scene.screen, scene.best, now);
  window.requestAnimationFrame(() => {
    renderer.draw(state, scene.screen, scene.best, window.performance.now());
    window.__shotReady = true;
  });
}

function runGame(state, renderer) {
  const input = createInput(document.getElementById('game'));
  const audio = createAudio();
  let best = loadBest();
  let last = window.performance.now();
  let acc = 0;

  function rememberBest() {
    best = Math.max(best, state.stats.nights);
    saveBest(best);
  }

  function start() {
    audio.unlock();
    audio.click();
    startRun(state);
    rememberBest();
  }

  /** Snapshot the numbers a frame can change, to play sounds from them. */
  function snapshot() {
    return {
      wood: state.player.inv.wood,
      stone: state.player.inv.stone,
      berry: state.player.inv.berry,
      meat: state.player.inv.meat,
      fires: state.campfires.length,
      wolves: state.stats.wolvesSlain,
      hp: state.player.hp,
    };
  }

  function soundsFor(before, swung, acted) {
    const p = state.player;
    if (before.wood < p.inv.wood) audio.chop();
    else if (before.stone < p.inv.stone) audio.rock();
    else if (swung) audio.chop();
    if (before.berry < p.inv.berry || before.meat < p.inv.meat) audio.pickup();
    if (before.fires < state.campfires.length) audio.build();
    if (acted && before.wood > p.inv.wood && state.campfires.length > 0) audio.stoke();
    if (before.wolves < state.stats.wolvesSlain) audio.pickup();
    if (before.hp > p.hp) audio.hurt();
  }

  function step(now) {
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    if (state.screen === SCREEN_PLAY) {
      acc += dt;
      while (acc >= STEP) {
        acc -= STEP;
        // Pause, mute and eating are handled once per press, not per frame.
        if (input.takePressed('p') || input.takePressed('Escape')) {
          state.screen = SCREEN_PAUSE;
          audio.click();
          break;
        }
        if (input.takePressed('m')) {
          audio.setMuted(!audio.isMuted());
          state.muted = audio.isMuted();
        }
        if (input.takePressed('1')) eat(state, 'berry');
        if (input.takePressed('2')) eat(state, 'meat');
        if (input.takePressed('b')) buildCampfire(state);
        if (input.takePressed('e')) interact(state);
        const field = renderer.toField(input.mouse);
        let aim = state.player.facing;
        if (field) {
          const d = Math.hypot(field.x - state.player.x, field.y - state.player.y);
          if (d > 8) aim = Math.atan2(field.y - state.player.y, field.x - state.player.x);
        }
        const before = snapshot();
        const swung = input.takeClick() || input.takePressed(' ');
        if (swung) swingAxe(state);
        const move = input.moveVector;
        const event = stepWorld(state, STEP, { mx: move.x, my: move.y, aim });
        soundsFor(before, swung, input.takePressed('e'));
        if (event === EVENT_WIN) {
          audio.win();
          rememberBest();
        } else if (event === EVENT_OVER) {
          audio.lose();
          rememberBest();
        }
        if (state.screen !== SCREEN_PLAY) break;
      }
    } else if (state.screen === SCREEN_PAUSE) {
      if (input.takePressed('p') || input.takePressed('Escape') || input.takePressed(' ') || input.takeClick()) {
        state.screen = SCREEN_PLAY;
        audio.click();
      }
    } else if (
      input.takePressed(' ') ||
      input.takePressed('Enter') ||
      input.takeClick()
    ) {
      if (state.screen === SCREEN_TITLE || state.screen === SCREEN_OVER || state.screen === SCREEN_WIN) {
        start();
      }
    }
    renderer.draw(state, state.screen, best, now);
    window.requestAnimationFrame(step);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.screen === SCREEN_PLAY) {
      state.screen = SCREEN_PAUSE;
    }
  });

  window.requestAnimationFrame(step);
}

function boot() {
  const canvas = document.getElementById('game');
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;
  const renderer = createRenderer(canvas);
  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  const state = createWorld(readSeed());
  if (shot) {
    runShot(shot, state, renderer);
  } else {
    runGame(state, renderer);
  }
}

boot();
