// Emberfall — the renderer. One canvas, one camera that follows Wren
// across the island. Draw order: ground, pond, decoration, then everything
// standing on the ground sorted by its y (so nearer things overlap), then
// particles, then the night (darkness with warm holes of firelight), then
// the HUD and the screen overlays (title, pause, game over, victory).
import {
  AXE_SWING_SECONDS,
  CAMPFIRE_FUEL_MAX,
  CAMPFIRE_LIGHT_RADIUS,
  DAY_LENGTH,
  DAY_SECONDS,
  NIGHTS_TO_WIN,
  PLAYER_RADIUS,
  START_HP,
  START_HUNGER,
  VIEW_H,
  VIEW_W,
  WORLD_H,
  WORLD_W,
} from './config.js';
import {
  SCREEN_OVER,
  SCREEN_PAUSE,
  SCREEN_PLAY,
  SCREEN_TITLE,
  SCREEN_WIN,
  dayProgress,
  isNight,
} from './world.js';

// The island's own colours: moss greens, warm fire, cold night blue.
const PALETTE = {
  grass: '#4a7a3a',
  grassDark: '#3e6a32',
  grassLight: '#568844',
  waterDeep: '#1d4e5e',
  water: '#2a6b7d',
  treeTrunk: '#6b4a2f',
  treeLeaf: '#2f6b2a',
  treeLeafLight: '#3f8a35',
  rock: '#8a8f96',
  rockDark: '#6a6f76',
  bushLeaf: '#2a7a30',
  berry: '#d84a6a',
  fireOuter: '#e85a1a',
  fireMid: '#f2a54a',
  fireCore: '#ffd23c',
  wolf: '#5a5f6e',
  wolfDark: '#3a3f4e',
  wolfEye: '#ffb13c',
  cloak: '#7a4a8a',
  hood: '#5e3670',
  skin: '#e8b98a',
  hudPanel: 'rgba(12, 18, 10, 0.72)',
  hudText: '#f2e6c8',
  hudMuted: '#a8b898',
  barBack: 'rgba(0, 0, 0, 0.5)',
  barHealth: '#d84a3a',
  barHunger: '#e8a13c',
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** 0 at full day, 1 at full night, ramping through dusk and dawn. */
export function nightFactor(state) {
  if (isNight(state)) return 1;
  if (state.clock >= DAY_SECONDS - 8) return (state.clock - (DAY_SECONDS - 8)) / 8;
  if (state.stats.nights > 0 && state.clock < 8) return 1 - state.clock / 8;
  return 0;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  // The camera's top-left corner in world space; refreshed every draw.
  const cam = { x: 0, y: 0 };

  function cameraFor(state) {
    const p = state.player;
    cam.x = clamp(p.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
    cam.y = clamp(p.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);
  }

  /** Canvas pixels (0..960, 0..600) -> world coordinates, through the camera. */
  function toField(mouse) {
    if (!mouse) return null;
    return { x: mouse.x + cam.x, y: mouse.y + cam.y };
  }

  function circle(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function ellipse(x, y, rx, ry, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawGround(state) {
    ctx.fillStyle = PALETTE.grass;
    ctx.fillRect(cam.x, cam.y, VIEW_W, VIEW_H);
    // Two tones of grass patches, placed by a fixed hash so the island
    // looks the same every frame.
    for (let i = 0; i < 30; i += 1) {
      const x = ((i * 397 + 53) % WORLD_W);
      const y = ((i * 211 + 91) % WORLD_H);
      ellipse(x, y, 90 + (i % 5) * 22, 46 + (i % 3) * 14, PALETTE.grassDark);
    }
    for (let i = 0; i < 16; i += 1) {
      const x = ((i * 521 + 137) % WORLD_W);
      const y = ((i * 173 + 71) % WORLD_H);
      ellipse(x, y, 60 + (i % 4) * 18, 34 + (i % 3) * 10, PALETTE.grassLight);
    }
    // The pond, top right of the island.
    const pond = state.pond;
    ellipse(pond.x, pond.y, pond.rx, pond.ry, PALETTE.waterDeep);
    ellipse(pond.x, pond.y, pond.rx - 10, pond.ry - 8, PALETTE.water);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(pond.x - 20, pond.y - 6, pond.rx - 34, 8, -0.2, 0, Math.PI * 2);
    ctx.stroke();
    // Flowers and grass tufts.
    for (const f of state.flowers) {
      circle(f.x, f.y, 3, f.color);
      circle(f.x + 4, f.y + 2, 2.4, f.color);
    }
    ctx.strokeStyle = 'rgba(30, 70, 25, 0.7)';
    ctx.lineWidth = 1.5;
    for (const t of state.grass) {
      ctx.beginPath();
      ctx.moveTo(t.x - 4, t.y);
      ctx.lineTo(t.x - 5 + t.lean * 10, t.y - 9);
      ctx.moveTo(t.x, t.y);
      ctx.lineTo(t.x + t.lean * 10, t.y - 11);
      ctx.moveTo(t.x + 4, t.y);
      ctx.lineTo(t.x + 5 + t.lean * 10, t.y - 8);
      ctx.stroke();
    }
  }

  function drawTree(tree, now) {
    if (tree.hits <= 0) {
      // A stump where the tree stood.
      ellipse(tree.x, tree.y + 4, 14 * tree.size, 6, 'rgba(0,0,0,0.25)');
      circle(tree.x, tree.y, 11 * tree.size, PALETTE.treeTrunk);
      circle(tree.x, tree.y, 7 * tree.size, '#8a6a4a');
      return;
    }
    ellipse(tree.x, tree.y + 6, 20 * tree.size, 7, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = PALETTE.treeTrunk;
    ctx.fillRect(tree.x - 5 * tree.size, tree.y - 26 * tree.size, 10 * tree.size, 30 * tree.size);
    const lean = Math.sin(now / 900 + tree.sway) * 3;
    circle(tree.x + lean, tree.y - 44 * tree.size, 26 * tree.size, PALETTE.treeLeaf);
    circle(tree.x - 14 * tree.size + lean, tree.y - 30 * tree.size, 19 * tree.size, PALETTE.treeLeafLight);
    circle(tree.x + 15 * tree.size + lean, tree.y - 30 * tree.size, 18 * tree.size, PALETTE.treeLeaf);
    // Chop marks show how close the tree is to falling.
    ctx.strokeStyle = '#e8e0c8';
    ctx.lineWidth = 2;
    for (let i = 0; i < tree.hits; i += 1) {
      ctx.beginPath();
      ctx.moveTo(tree.x - 5 * tree.size + i * 4, tree.y - 12 * tree.size);
      ctx.lineTo(tree.x + 2 * tree.size + i * 4, tree.y - 4 * tree.size);
      ctx.stroke();
    }
  }

  function drawRock(rock) {
    if (rock.hits <= 0) return;
    ellipse(rock.x, rock.y + 4, 22 * rock.size, 8, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = PALETTE.rock;
    ctx.beginPath();
    ctx.moveTo(rock.x - 22 * rock.size, rock.y + 6);
    ctx.lineTo(rock.x - 14 * rock.size, rock.y - 16 * rock.size);
    ctx.lineTo(rock.x + 6 * rock.size, rock.y - 20 * rock.size);
    ctx.lineTo(rock.x + 22 * rock.size, rock.y + 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.rockDark;
    ctx.beginPath();
    ctx.moveTo(rock.x + 2 * rock.size, rock.y - 18 * rock.size);
    ctx.lineTo(rock.x + 22 * rock.size, rock.y + 4);
    ctx.lineTo(rock.x - 2 * rock.size, rock.y + 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f2ead8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rock.x - 8, rock.y - 8);
    ctx.lineTo(rock.x + 4, rock.y - 2);
    ctx.stroke();
  }

  function drawBush(bush) {
    ellipse(bush.x, bush.y + 4, 20 * bush.size, 7, 'rgba(0,0,0,0.22)');
    circle(bush.x - 10 * bush.size, bush.y - 6, 13 * bush.size, PALETTE.bushLeaf);
    circle(bush.x + 10 * bush.size, bush.y - 6, 13 * bush.size, PALETTE.bushLeaf);
    circle(bush.x, bush.y - 14 * bush.size, 15 * bush.size, '#35823a');
    if (bush.berries > 0) {
      for (let i = 0; i < bush.berries; i += 1) {
        const a = (i / 3) * Math.PI * 2;
        circle(bush.x + Math.cos(a) * 11 * bush.size, bush.y - 10 * bush.size + Math.sin(a) * 6, 4, PALETTE.berry);
      }
    }
  }

  function drawFire(fire, now) {
    // Stone ring and crossed logs, always; the flame only while fuel lasts.
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2;
      circle(fire.x + Math.cos(a) * 22, fire.y + Math.sin(a) * 10, 5, PALETTE.rockDark);
    }
    ctx.strokeStyle = PALETTE.treeTrunk;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(fire.x - 12, fire.y + 4);
    ctx.lineTo(fire.x + 12, fire.y - 2);
    ctx.moveTo(fire.x + 12, fire.y + 4);
    ctx.lineTo(fire.x - 12, fire.y - 2);
    ctx.stroke();
    if (fire.fuel <= 0) return;
    const flick = Math.sin(now / 130 + fire.x) * 0.5 + Math.sin(now / 57 + fire.y) * 0.3;
    const r = (20 + (fire.fuel / CAMPFIRE_FUEL_MAX) * 10) + flick * 4;
    const glow = ctx.createRadialGradient(fire.x, fire.y, 4, fire.x, fire.y, CAMPFIRE_LIGHT_RADIUS * 0.55);
    glow.addColorStop(0, 'rgba(255, 170, 60, 0.30)');
    glow.addColorStop(1, 'rgba(255, 170, 60, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(fire.x - 140, fire.y - 140, 280, 280);
    ctx.fillStyle = PALETTE.fireOuter;
    ctx.beginPath();
    ctx.moveTo(fire.x - 13, fire.y + 2);
    ctx.quadraticCurveTo(fire.x - 8, fire.y - r - 6, fire.x, fire.y - r - 12 - flick * 4);
    ctx.quadraticCurveTo(fire.x + 8, fire.y - r - 6, fire.x + 13, fire.y + 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.fireMid;
    ctx.beginPath();
    ctx.moveTo(fire.x - 8, fire.y + 2);
    ctx.quadraticCurveTo(fire.x - 4, fire.y - r * 0.6, fire.x, fire.y - r * 0.8 - flick * 3);
    ctx.quadraticCurveTo(fire.x + 4, fire.y - r * 0.6, fire.x + 8, fire.y + 2);
    ctx.closePath();
    ctx.fill();
    circle(fire.x, fire.y - 2, 5 + flick, PALETTE.fireCore);
  }

  function drawWolf(wolf, player, now) {
    const bob = Math.sin(now / 160 + wolf.phase) * 2;
    ellipse(wolf.x, wolf.y + 10, 20, 6, 'rgba(0,0,0,0.3)');
    const facing = Math.atan2(player.y - wolf.y, player.x - wolf.x);
    ctx.save();
    ctx.translate(wolf.x, wolf.y + bob * 0.4);
    ctx.rotate(facing);
    // Tail, body, head, ears — all in the wolf's facing frame.
    ctx.fillStyle = PALETTE.wolfDark;
    ctx.beginPath();
    ctx.moveTo(-18, 0);
    ctx.lineTo(-30, -6);
    ctx.lineTo(-28, 6);
    ctx.closePath();
    ctx.fill();
    ellipse(0, 0, 20, 11, PALETTE.wolf);
    circle(20, 0, 10, PALETTE.wolf);
    ctx.beginPath();
    ctx.moveTo(16, -8);
    ctx.lineTo(20, -16);
    ctx.lineTo(24, -7);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(24, -6);
    ctx.lineTo(28, -14);
    ctx.lineTo(31, -5);
    ctx.closePath();
    ctx.fill();
    // Snout and glowing eyes.
    ellipse(29, 0, 6, 4.5, PALETTE.wolfDark);
    circle(22, -4, 2.2, PALETTE.wolfEye);
    circle(22, 4, 2.2, PALETTE.wolfEye);
    // Legs, trotting.
    ctx.strokeStyle = PALETTE.wolfDark;
    ctx.lineWidth = 3;
    const leg = Math.sin(now / 160 + wolf.phase) * 4;
    ctx.beginPath();
    ctx.moveTo(-10, 6);
    ctx.lineTo(-10 + leg, 13);
    ctx.moveTo(8, 6);
    ctx.lineTo(8 - leg, 13);
    ctx.moveTo(-10, -6);
    ctx.lineTo(-10 - leg, -13);
    ctx.moveTo(8, -6);
    ctx.lineTo(8 + leg, -13);
    ctx.stroke();
    // Health pips: a hurt wolf shows what it has left.
    if (wolf.hp < 3) {
      ctx.fillStyle = '#d84a3a';
      ctx.fillRect(12, -22, 16 * wolf.hp, 3);
    }
    ctx.restore();
  }

  function drawPlayer(p, now) {
    const bob = p.moving ? Math.sin(now / 140) * 2.5 : Math.sin(now / 500);
    ellipse(p.x, p.y + 14, 16, 6, 'rgba(0,0,0,0.3)');
    ctx.save();
    ctx.translate(p.x, p.y + bob * 0.4);
    // The axe, swung in an arc while the swing timer runs.
    const swingT = p.swing > 0 ? 1 - p.swing / AXE_SWING_SECONDS : 0;
    const axeAngle = p.swing > 0
      ? p.swingAngle - 1.2 + swingT * 2.4
      : p.facing + 0.5;
    const ax = Math.cos(axeAngle) * 26;
    const ay = Math.sin(axeAngle) * 26;
    ctx.strokeStyle = '#7a5230';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(ax, ay);
    ctx.stroke();
    ctx.fillStyle = '#c8ccd4';
    ctx.beginPath();
    ctx.arc(ax, ay, 9, axeAngle - 1.1, axeAngle + 1.1);
    ctx.lineTo(ax, ay);
    ctx.fill();
    // Cloak, hood and face.
    circle(0, 0, PLAYER_RADIUS, PALETTE.cloak);
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.beginPath();
    ctx.arc(0, 0, PLAYER_RADIUS, 0.3, Math.PI - 0.3);
    ctx.fill();
    const fx = Math.cos(p.facing) * 6;
    const fy = Math.sin(p.facing) * 6;
    circle(fx, fy - 2, 9, PALETTE.hood);
    circle(fx + Math.cos(p.facing) * 4, fy - 2 + Math.sin(p.facing) * 4, 5.5, PALETTE.skin);
    // Eyes look where the player faces.
    circle(fx + Math.cos(p.facing + 0.5) * 3, fy - 3 + Math.sin(p.facing + 0.5) * 3, 1.2, '#1c1c22');
    circle(fx + Math.cos(p.facing - 0.5) * 3, fy - 3 + Math.sin(p.facing - 0.5) * 3, 1.2, '#1c1c22');
    ctx.restore();
  }

  function drawPickup(pickup) {
    // Dropped meat: a haunch, brown with a bone.
    ellipse(pickup.x, pickup.y + 4, 10, 4, 'rgba(0,0,0,0.25)');
    circle(pickup.x, pickup.y, 8, '#a85a3a');
    circle(pickup.x + 6, pickup.y - 4, 3, '#e8dcc8');
    circle(pickup.x + 9, pickup.y - 7, 2.4, '#e8dcc8');
  }

  function drawParticles(state) {
    for (const pt of state.particles) {
      ctx.globalAlpha = clamp(pt.life / pt.max, 0, 1);
      circle(pt.x, pt.y, pt.size, pt.color);
    }
    ctx.globalAlpha = 1;
  }

  /** Darkness after dusk, with warm holes of light around every lit fire. */
  function drawNight(state, factor) {
    if (factor <= 0) return;
    ctx.fillStyle = `rgba(8, 12, 42, ${0.62 * factor})`;
    ctx.fillRect(cam.x, cam.y, VIEW_W, VIEW_H);
    ctx.globalCompositeOperation = 'lighter';
    const p = state.player;
    const lights = [{ x: p.x, y: p.y, r: 90, a: 0.16 * factor }];
    for (const fire of state.campfires) {
      if (fire.fuel > 0) lights.push({ x: fire.x, y: fire.y, r: CAMPFIRE_LIGHT_RADIUS, a: 0.5 * factor });
    }
    for (const light of lights) {
      const g = ctx.createRadialGradient(light.x, light.y, 4, light.x, light.y, light.r);
      g.addColorStop(0, `rgba(255, 190, 90, ${light.a})`);
      g.addColorStop(1, 'rgba(255, 190, 90, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(light.x - light.r, light.y - light.r, light.r * 2, light.r * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function bar(x, y, w, h, frac, color, label) {
    ctx.fillStyle = PALETTE.barBack;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 5);
    ctx.fill();
    ctx.fillStyle = color;
    if (frac > 0.01) {
      ctx.beginPath();
      ctx.roundRect(x + 1, y + 1, (w - 2) * clamp(frac, 0, 1), h - 2, 4);
      ctx.fill();
    }
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 8, y + h / 2 + 0.5);
  }

  function chip(x, y, icon, text, highlight) {
    ctx.font = '600 15px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 34;
    ctx.fillStyle = highlight ? 'rgba(232, 161, 60, 0.35)' : PALETTE.hudPanel;
    ctx.beginPath();
    ctx.roundRect(x, y, w, 30, 8);
    ctx.fill();
    ctx.fillStyle = PALETTE.hudText;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${icon} ${text}`, x + 9, y + 16);
    return w;
  }

  function drawHud(state, factor) {
    const p = state.player;
    const inv = p.inv;
    const night = isNight(state);
    // Top-left: health and hunger.
    ctx.fillStyle = PALETTE.hudPanel;
    ctx.beginPath();
    ctx.roundRect(14, 12, 250, 62, 10);
    ctx.fill();
    bar(24, 21, 230, 18, p.hp / START_HP, PALETTE.barHealth, `♥ ${Math.ceil(p.hp)}`);
    bar(24, 45, 230, 18, p.hunger / START_HUNGER, PALETTE.barHunger, `🍖 ${Math.ceil(p.hunger)}`);
    // Top-centre: the day and a progress bar for it, the sun or moon
    // sliding along as the hours pass.
    ctx.fillStyle = PALETTE.hudPanel;
    ctx.beginPath();
    ctx.roundRect(VIEW_W / 2 - 130, 12, 260, 80, 10);
    ctx.fill();
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const dayLabel = state.screen === SCREEN_WIN
      ? 'YOU SURVIVED!'
      : night ? `NIGHT ${state.night}` : `DAY ${state.night}`;
    ctx.fillText(dayLabel, VIEW_W / 2, 29);
    const barX = VIEW_W / 2 - 90;
    const barY = 50;
    const barW = 180;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, 8, 4);
    ctx.fill();
    ctx.fillStyle = night ? '#8fa3d4' : '#ffd23c';
    ctx.beginPath();
    ctx.roundRect(barX + 1, barY + 1, (barW - 2) * clamp(dayProgress(state), 0, 1), 6, 3);
    ctx.fill();
    circle(barX + 6 + (barW - 12) * clamp(dayProgress(state), 0, 1), barY + 4, 6, night ? '#dfe6f2' : '#ffd23c');
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.fillText(night ? 'wolves are out — stay near fire' : 'gather before dark', VIEW_W / 2, 76);
    // Top-right: the inventory.
    const canFire = inv.wood >= 5 && inv.stone >= 3;
    const chips = [
      { icon: '🪵', text: String(inv.wood), hi: false },
      { icon: '🪨', text: String(inv.stone), hi: false },
      { icon: '🫐', text: String(inv.berry), hi: false },
      { icon: '🍖', text: String(inv.meat), hi: false },
      { icon: '🔥', text: String(state.campfires.length), hi: canFire },
    ];
    const widths = chips.map((c) => {
      ctx.font = '600 15px system-ui, sans-serif';
      return ctx.measureText(c.text).width + 34;
    });
    const total = widths.reduce((s, w) => s + w + 8, -8);
    let ix = VIEW_W - 14 - total;
    chips.forEach((c) => {
      ix += chip(ix, 12, c.icon, c.text, c.hi) + 8;
    });
    // Bottom: the controls, and the goal line above them.
    ctx.fillStyle = PALETTE.hudPanel;
    ctx.beginPath();
    ctx.roundRect(14, VIEW_H - 40, 760, 28, 8);
    ctx.fill();
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.font = '13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('WASD move · Click / Space chop & fight · E pick berries · B campfire (5🪵 3🪨) · 1 eat berry · 2 eat meat · P pause', 24, VIEW_H - 25);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`Survive ${NIGHTS_TO_WIN} nights — night ${state.night} of ${NIGHTS_TO_WIN}`, VIEW_W - 16, VIEW_H - 25);
    // Toasts, newest last, above the controls bar.
    ctx.textAlign = 'left';
    ctx.font = '600 14px system-ui, sans-serif';
    state.toasts.forEach((t, i) => {
      const y = VIEW_H - 52 - (state.toasts.length - 1 - i) * 24;
      ctx.globalAlpha = clamp(t.life / 0.8, 0, 1);
      ctx.fillStyle = PALETTE.hudPanel;
      const w = ctx.measureText(t.text).width + 20;
      ctx.beginPath();
      ctx.roundRect(14, y - 11, w, 22, 6);
      ctx.fill();
      ctx.fillStyle = PALETTE.hudText;
      ctx.fillText(t.text, 24, y + 0.5);
    });
    ctx.globalAlpha = 1;
    // Low-health heartbeat: a red vignette when hurt.
    if (p.hp < 30 && state.screen !== SCREEN_OVER) {
      const pulse = 0.12 + 0.06 * Math.sin(Date.now() / 240);
      const g = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, 260, VIEW_W / 2, VIEW_H / 2, 720);
      g.addColorStop(0, 'rgba(216, 74, 58, 0)');
      g.addColorStop(1, `rgba(216, 74, 58, ${pulse})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    void factor;
  }

  function overlay(title, lines, accent) {
    ctx.fillStyle = 'rgba(10, 14, 24, 0.62)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = accent;
    ctx.font = '800 64px system-ui, sans-serif';
    ctx.fillText(title, VIEW_W / 2, 250);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = '18px system-ui, sans-serif';
    lines.forEach((line, i) => {
      ctx.fillText(line, VIEW_W / 2, 320 + i * 30);
    });
  }

  function drawTitle(state, best) {
    overlay('EMBERFALL', [
      'A survival game — chop, gather, build, and hold the night.',
      'Survive 5 nights on the island. Wolves hunt after dark;',
      'a campfire keeps them back and mends your wounds.',
      '',
      'WASD move · Click / Space chop & fight · E pick berries',
      'B build a campfire · 1 eat a berry · 2 eat meat',
      '',
      'Press SPACE or click to begin',
    ], '#ffb13c');
    if (best > 0) {
      ctx.fillStyle = PALETTE.hudMuted;
      ctx.font = '15px system-ui, sans-serif';
      ctx.fillText(`Best so far: survived ${best} ${best === 1 ? 'night' : 'nights'}`, VIEW_W / 2, 560);
    }
    void state;
  }

  function drawPaused() {
    overlay('PAUSED', ['Press P or ESC to keep playing.'], PALETTE.hudText);
  }

  function drawOver(state, best) {
    overlay('THE WILD TOOK YOU', [
      state.overReason || `You fell on night ${state.night}.`,
      `Chopped ${state.stats.wood} wood · mined ${state.stats.stone} stone · gathered ${state.stats.berries} berries · slew ${state.stats.wolvesSlain} ${state.stats.wolvesSlain === 1 ? 'wolf' : 'wolves'}`,
      best > 0 ? `Best so far: survived ${best} ${best === 1 ? 'night' : 'nights'}` : '',
      '',
      'Press ENTER to try again',
    ].filter(Boolean), '#d84a3a');
  }

  function drawWin(state) {
    overlay('YOU SURVIVED!', [
      'Five nights, and dawn breaks on a survivor.',
      `Chopped ${state.stats.wood} wood · mined ${state.stats.stone} stone · gathered ${state.stats.berries} berries · slew ${state.stats.wolvesSlain} ${state.stats.wolvesSlain === 1 ? 'wolf' : 'wolves'} · built ${state.stats.fires} ${state.stats.fires === 1 ? 'campfire' : 'campfires'}`,
      '',
      'Press ENTER to play again',
    ], '#ffd23c');
  }

  /** Paint one frame. `screen` is one of the SCREEN_* constants. */
  function draw(state, screen, best, now) {
    cameraFor(state);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#10141c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(1, 0, 0, 1, -cam.x, -cam.y);
    drawGround(state);
    // Sort what stands on the ground by its y, so nearer things overlap.
    const drawables = [];
    for (const tree of state.trees) drawables.push({ y: tree.y, draw: () => drawTree(tree, now) });
    for (const rock of state.rocks) drawables.push({ y: rock.y, draw: () => drawRock(rock) });
    for (const bush of state.bushes) drawables.push({ y: bush.y, draw: () => drawBush(bush) });
    for (const fire of state.campfires) drawables.push({ y: fire.y, draw: () => drawFire(fire, now) });
    for (const pickup of state.pickups) drawables.push({ y: pickup.y, draw: () => drawPickup(pickup) });
    for (const wolf of state.wolves) drawables.push({ y: wolf.y, draw: () => drawWolf(wolf, state.player, now) });
    drawables.push({ y: state.player.y, draw: () => drawPlayer(state.player, now) });
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.draw();
    drawParticles(state);
    // A dawn/dusk wash of warm light over the whole view.
    const progress = dayProgress(state);
    const dusk = (progress > 0.5 && progress < 0.62) || (progress > 0.97 || progress < 0.03) ? 0.08 : 0;
    if (dusk > 0) {
      ctx.fillStyle = `rgba(255, 140, 60, ${dusk})`;
      ctx.fillRect(cam.x, cam.y, VIEW_W, VIEW_H);
    }
    const factor = nightFactor(state);
    drawNight(state, factor);
    // Back to screen space for the HUD and the overlays.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (factor > 0.4) {
      ctx.fillStyle = `rgba(240, 240, 255, ${0.35 * factor})`;
      for (let i = 0; i < 40; i += 1) {
        const x = ((i * 331) % 920) + 20;
        const y = ((i * 167) % 280) + 20;
        ctx.fillRect(x, y, 2, 2);
      }
    }
    if (screen === SCREEN_PLAY || screen === SCREEN_PAUSE) drawHud(state, factor);
    if (screen === SCREEN_TITLE) {
      drawTitle(state, best);
    } else if (screen === SCREEN_PAUSE) {
      drawPaused();
    } else if (screen === SCREEN_OVER) {
      drawHud(state, factor);
      drawOver(state, best);
    } else if (screen === SCREEN_WIN) {
      drawHud(state, factor);
      drawWin(state);
    }
    void DAY_LENGTH;
  }

  return { draw, toField };
}
