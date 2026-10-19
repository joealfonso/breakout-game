"use strict";

// ============================================================
// CONFIG / CONSTANTS
// ============================================================
const CFG = {
  CANVAS_W: 800, CANVAS_H: 600,

  PADDLE_BASE_W: 100, PADDLE_H: 14, PADDLE_Y: 560,
  PADDLE_KEY_SPEED: 640,
  PADDLE_VEL_NUDGE_DIVISOR: 1400,

  BALL_RADIUS: 7,
  BALL_BASE_SPEED: 380,
  BALL_MIN_SPEED: 200,
  BALL_MAX_SPEED: 850,
  MAX_BOUNCE_ANGLE: 60 * Math.PI / 180,
  MAX_VELOCITY_NUDGE_ANGLE: 15 * Math.PI / 180,
  MAX_TOTAL_BOUNCE_ANGLE: 75 * Math.PI / 180,

  DT_MAX: 1 / 30,

  BRICK_ROWS: 8, BRICK_COLS: 10,
  BRICK_H: 22, BRICK_GAP: 6,
  BRICK_SIDE_MARGIN: 30, BRICK_TOP_OFFSET: 74,

  POWERUP_DROP_CHANCE: 0.18,
  POWERUP_FALL_SPEED: 180,
  POWERUP_SIZE: 26,

  LASER_SPEED: 520, LASER_W: 4, LASER_H: 16, LASER_COOLDOWN: 0.28,

  COMBO_STEP: 0.1, COMBO_MAX_MULT: 3.0,

  MAX_LIVES: 5, STARTING_LIVES: 3,

  PARTICLE_MAX: 300,

  // Brick variety
  BRICK_TOUGH_ROWS: 2,             // top N rows are always 2-hit
  BRICK_RANDOM_TOUGH_CHANCE: 0.08, // chance any other single-hit brick is reinforced to 2-hit
  BRICK_EXPLOSIVE_CHANCE: 0.05,    // chance a single-hit, non-reinforced brick is explosive

  // Feel & juice
  RALLY_SPEED_RATE: 0.02,  // ball speed +2%/sec of uninterrupted rally
  RALLY_SPEED_MAX: 0.35,   // capped at +35%

  // Skill expression
  EDGE_CATCH_THRESHOLD: 0.75, // outer 25% of paddle counts as an edge catch
  EDGE_CATCH_BASE: 5,

  // 2-player versus mode — decided by lives, not score. Score still climbs
  // (bricks + passes) as a stat, but only running out of lives ends a match.
  VERSUS_TOP_PADDLE_Y: 26,
  VERSUS_BRICK_TOP_OFFSET: 191, // centers the brick grid between the two paddles
  VERSUS_STARTING_LIVES: 3,
  VERSUS_SERVE_DELAY: 0.8,
  VERSUS_PASS_POINTS: 100,
  DEFAULT_BEST_OF: 3, // a "round" is one lives-based mini-match; a match is best-of-3 or best-of-5 rounds

  // vs CPU — P2 tracks the incoming ball with a committed aim error and a
  // slightly-below-human speed cap, so it's competent but beatable.
  AI_MAX_SPEED: 560,
  AI_AIM_ERROR: 36,
  AI_DEADZONE: 6,
};

const COMBO_MILESTONES = { 5: 'NICE', 10: 'GREAT', 15: 'AMAZING', 20: 'INSANE' };

const ROW_POINTS = [50, 50, 30, 30, 20, 20, 10, 10];
const ROW_COLORS = ['#ff5c8a', '#ff5c8a', '#ff9d4d', '#ff9d4d', '#ffe14d', '#ffe14d', '#4dffb0', '#4dffb0'];

const COLOR_ACCENT = '#33e0ff';
const COLOR_DANGER = '#ff4d6d';
const COLOR_INK = '#08131a';

// id -> { label, symbol, weight, kind: 'instant'|'timed', duration, negative }
const POWERUPS = [
  { id: 'multi',    label: 'Multi-Ball',    symbol: 'x3', weight: 12, kind: 'instant', negative: false },
  { id: 'grow',     label: 'Paddle Grow',   symbol: 'GR', weight: 14, kind: 'timed', duration: 12, negative: false },
  { id: 'slow',     label: 'Slow Ball',     symbol: 'SL', weight: 12, kind: 'timed', duration: 10, negative: false },
  { id: 'fast',     label: 'Fast Ball',     symbol: 'FA', weight: 6,  kind: 'timed', duration: 10, negative: false },
  { id: 'sticky',   label: 'Sticky Paddle', symbol: 'ST', weight: 10, kind: 'timed', duration: 14, negative: false },
  { id: 'laser',    label: 'Laser Paddle',  symbol: 'LZ', weight: 8,  kind: 'timed', duration: 10, negative: false },
  { id: 'life',     label: 'Extra Life',    symbol: '+1', weight: 6,  kind: 'instant', negative: false },
  { id: 'fireball', label: 'Fireball',      symbol: 'FB', weight: 8,  kind: 'timed', duration: 6,  negative: false },
  { id: 'scoreX2',  label: 'Score x2',      symbol: 'x2', weight: 10, kind: 'timed', duration: 15, negative: false },
  { id: 'shrink',   label: 'Paddle Shrink', symbol: 'SH', weight: 14, kind: 'timed', duration: 10, negative: true  },
];
const POWERUP_WEIGHT_TOTAL = POWERUPS.reduce((s, p) => s + p.weight, 0);
const POWERUP_BY_ID = Object.fromEntries(POWERUPS.map(p => [p.id, p]));

// ============================================================
// GAME STATE
// ============================================================
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// A paddle owns its own score/multiplier/powerup state, so solo mode is
// just "one paddle" and versus mode is "two paddles" with no special-casing
// needed elsewhere — every ball just remembers which paddle currently owns it.
function createPaddle(y, isTop) {
  return {
    x: 0, y, w: CFG.PADDLE_BASE_W, h: CFG.PADDLE_H, vx: 0, prevX: 0, laserCooldown: 0,
    isTop: !!isTop,
    score: 0, comboStreak: 0,
    lives: CFG.VERSUS_STARTING_LIVES, // versus mode only — solo tracks lives on state.lives instead
    widthSource: null,   // 'grow' | 'shrink' | null
    speedSource: null,   // 'slow' | 'fast' | null
    speedMult: 1,
    effects: {
      grow:     { active: false, timer: 0 },
      shrink:   { active: false, timer: 0 },
      slow:     { active: false, timer: 0 },
      fast:     { active: false, timer: 0 },
      sticky:   { active: false, timer: 0 },
      laser:    { active: false, timer: 0 },
      fireball: { active: false, timer: 0 },
      scoreX2:  { active: false, timer: 0 },
    },
  };
}

const state = {
  screen: 'start', // start | playing | paused | gameover | win | roundOver | versusOver
  mode: 'solo',     // 'solo' | 'versus'
  aiControlled: false, // versus mode only — true when P2 is the CPU
  bestOf: CFG.DEFAULT_BEST_OF, // versus mode only — 3 or 5, chosen on the start screen
  roundWins: { p1: 0, p2: 0 }, // versus mode only — rounds won so far this match
  roundWinner: null,           // 1 or 2 — who just won the round that ended
  versusWinner: null,          // 1 or 2 — who won the whole match

  highScore: Number(localStorage.getItem('breakoutHighScore') || 0),
  lives: CFG.STARTING_LIVES,
  muted: localStorage.getItem('breakoutMuted') === '1',

  paddle: createPaddle(CFG.PADDLE_Y, false),  // P1 / bottom — used in both modes
  paddle2: null,                              // P2 / top — versus mode only

  bricks: [],
  bricksRemaining: 0,
  balls: [],
  lasers: [],
  fallingPowerups: [],
  particles: [],
  popups: [],

  time: 0,
  rallyTime: 0,
  serveTimer: 0,

  keys: { left: false, right: false, p2Left: false, p2Right: false },
  pointer: { dragging: false, type: null },
};

// ============================================================
// INPUT HANDLING
// ============================================================
function toCanvasCoords(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = CFG.CANVAS_W / rect.width;
  const scaleY = CFG.CANVAS_H / rect.height;
  return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY };
}

function movePaddleTo(clientX) {
  const { x } = toCanvasCoords(clientX, 0);
  state.paddle.x = clamp(x - state.paddle.w / 2, 0, CFG.CANVAS_W - state.paddle.w);
}

// Mouse/touch always drives P1. It's disabled in 2-player versus (split
// keyboard: P1 arrows, P2 A/D) to avoid conflicts, but re-enabled for vs
// CPU — there's no second human keyboard player to collide with there.
function mouseBlocked() {
  return state.screen !== 'playing' || (state.mode === 'versus' && !state.aiControlled);
}
canvas.addEventListener('pointerdown', (e) => {
  ensureAudio();
  if (mouseBlocked()) return;
  state.pointer.dragging = true;
  state.pointer.type = e.pointerType;
  movePaddleTo(e.clientX);
  triggerAction(state.paddle);
});
canvas.addEventListener('pointermove', (e) => {
  if (mouseBlocked()) return;
  if (e.pointerType === 'mouse' || state.pointer.dragging) movePaddleTo(e.clientX);
});
window.addEventListener('pointerup', () => { state.pointer.dragging = false; });

window.addEventListener('keydown', (e) => {
  ensureAudio();
  if (e.code === 'ArrowLeft') { state.keys.left = true; e.preventDefault(); }
  else if (e.code === 'ArrowRight') { state.keys.right = true; e.preventDefault(); }
  else if (e.code === 'KeyA') { state.keys.p2Left = true; }
  else if (e.code === 'KeyD') { state.keys.p2Right = true; }
  else if (e.code === 'Space') {
    e.preventDefault();
    if (state.screen === 'playing') triggerAction(state.paddle);
    else primaryAction();
  } else if (e.code === 'KeyW') {
    if (state.screen === 'playing' && state.mode === 'versus') triggerAction(state.paddle2);
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    if (state.screen === 'playing') pauseGame();
    else if (state.screen === 'paused') resumeGame();
  } else if (e.code === 'KeyM') {
    toggleMute();
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft') state.keys.left = false;
  else if (e.code === 'ArrowRight') state.keys.right = false;
  else if (e.code === 'KeyA') state.keys.p2Left = false;
  else if (e.code === 'KeyD') state.keys.p2Right = false;
});

document.getElementById('actionBtn').addEventListener('click', () => { ensureAudio(); primaryAction(); });
document.getElementById('aiBtn').addEventListener('click', () => { ensureAudio(); startGame('versus', true, state.bestOf); });
document.getElementById('action2Btn').addEventListener('click', () => { ensureAudio(); startGame('versus', false, state.bestOf); });
document.getElementById('restartBtn').addEventListener('click', () => { ensureAudio(); startGame(state.mode, state.aiControlled, state.bestOf); });
document.getElementById('menuBtn').addEventListener('click', () => { ensureAudio(); goToMenu(); });

document.querySelectorAll('.bestOfBtn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.bestOf = Number(btn.dataset.bestof);
    updateBestOfButtons();
  });
});
function updateBestOfButtons() {
  document.querySelectorAll('.bestOfBtn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.bestof) === state.bestOf);
  });
}
document.getElementById('pauseBtn').addEventListener('click', () => {
  if (state.screen === 'playing') pauseGame();
  else if (state.screen === 'paused') resumeGame();
});
document.getElementById('muteBtn').addEventListener('click', toggleMute);

function primaryAction() {
  if (state.screen === 'start') startGame('solo');
  else if (state.screen === 'roundOver') startNextRound();
  else if (state.screen === 'gameover' || state.screen === 'win' || state.screen === 'versusOver') goToMenu();
  else if (state.screen === 'paused') resumeGame();
}

// Escape (or the pause menu's "Change Players" button) drops back to the
// mode-select screen without starting a new match — the frozen game state
// stays underneath until the player actually picks 1P or 2P again.
function goToMenu() {
  state.screen = 'start';
  updateOverlay();
}

// Sticky-release / laser-fire, scoped to whichever paddle triggered it.
// Solo mode also uses this to launch the ball waiting on the paddle.
function triggerAction(paddle) {
  if (state.mode === 'solo') {
    const waiting = state.balls.filter(b => !b.launched);
    if (waiting.length) { waiting.forEach(launchBall); return; }
  }
  const stuck = state.balls.filter(b => b.stuck && b.owner === paddle);
  if (stuck.length) { stuck.forEach(releaseStuckBall); return; }
  if (paddle.effects.laser.active) fireLaser(paddle);
}

function toggleMute() {
  state.muted = !state.muted;
  localStorage.setItem('breakoutMuted', state.muted ? '1' : '0');
  document.getElementById('muteBtn').textContent = state.muted ? '🔇' : '🔊';
}

// ============================================================
// LEVEL SETUP
// ============================================================
function buildBricks(mode) {
  const bricks = [];
  const totalGap = (CFG.BRICK_COLS - 1) * CFG.BRICK_GAP;
  const brickW = (CFG.CANVAS_W - 2 * CFG.BRICK_SIDE_MARGIN - totalGap) / CFG.BRICK_COLS;
  const topOffset = mode === 'versus' ? CFG.VERSUS_BRICK_TOP_OFFSET : CFG.BRICK_TOP_OFFSET;
  for (let r = 0; r < CFG.BRICK_ROWS; r++) {
    for (let c = 0; c < CFG.BRICK_COLS; c++) {
      const tough = r < CFG.BRICK_TOUGH_ROWS || Math.random() < CFG.BRICK_RANDOM_TOUGH_CHANCE;
      const maxHp = tough ? 2 : 1;
      const explosive = !tough && Math.random() < CFG.BRICK_EXPLOSIVE_CHANCE;
      bricks.push({
        x: CFG.BRICK_SIDE_MARGIN + c * (brickW + CFG.BRICK_GAP),
        y: topOffset + r * (CFG.BRICK_H + CFG.BRICK_GAP),
        w: brickW, h: CFG.BRICK_H,
        active: true,
        points: ROW_POINTS[r],
        color: ROW_COLORS[r],
        rowIndex: r, colIndex: c,
        hp: maxHp, maxHp,
        explosive,
      });
    }
  }
  return bricks;
}

function regenerateBricks() {
  state.bricks = buildBricks(state.mode);
  state.bricksRemaining = state.bricks.length;
}

// ============================================================
// PHYSICS / COLLISION
// ============================================================
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function rotateVec(vx, vy, deg) {
  const rad = deg * Math.PI / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return { vx: vx * cos - vy * sin, vy: vx * sin + vy * cos };
}

function normalizeBallSpeed(ball) {
  const mag = Math.hypot(ball.vx, ball.vy);
  if (mag <= 0) return;
  const owner = ball.owner || state.paddle;
  const rallyBonus = Math.min(state.rallyTime * CFG.RALLY_SPEED_RATE, CFG.RALLY_SPEED_MAX);
  const target = clamp(CFG.BALL_BASE_SPEED * owner.speedMult * (1 + rallyBonus), CFG.BALL_MIN_SPEED, CFG.BALL_MAX_SPEED);
  const scale = target / mag;
  ball.vx *= scale; ball.vy *= scale;
}

function launchBall(ball) {
  ball.launched = true;
  const spread = (Math.random() * 40 - 20) * Math.PI / 180;
  const speed = CFG.BALL_BASE_SPEED;
  ball.vx = speed * Math.sin(spread);
  ball.vy = -speed * Math.cos(spread);
}

function releaseStuckBall(ball) {
  ball.stuck = false;
  const paddle = ball.owner;
  const half = paddle.w / 2;
  const hitPos = clamp(ball.stuckOffsetX / half, -1, 1);
  const angle = clamp(hitPos * CFG.MAX_BOUNCE_ANGLE, -CFG.MAX_TOTAL_BOUNCE_ANGLE, CFG.MAX_TOTAL_BOUNCE_ANGLE);
  const speed = CFG.BALL_BASE_SPEED;
  const dir = paddle.isTop ? 1 : -1;
  ball.vx = speed * Math.sin(angle);
  ball.vy = dir * speed * Math.cos(angle);
}

function handleBallSideWalls(ball) {
  if (ball.x - ball.r < 0) { ball.x = ball.r; ball.vx = Math.abs(ball.vx); }
  else if (ball.x + ball.r > CFG.CANVAS_W) { ball.x = CFG.CANVAS_W - ball.r; ball.vx = -Math.abs(ball.vx); }
}

// Solo mode only — versus mode has no top wall, just P2's goal line.
function handleBallTopWall(ball) {
  if (ball.y - ball.r < 0) { ball.y = ball.r; ball.vy = Math.abs(ball.vy); }
}

// Generalized for either a bottom paddle (isTop:false, ball approaches
// moving down) or a top paddle (isTop:true, ball approaches moving up).
function handleBallPaddle(ball, paddle) {
  const approaching = paddle.isTop ? ball.vy < 0 : ball.vy > 0;
  if (!approaching) return;
  const withinX = ball.x + ball.r >= paddle.x && ball.x - ball.r <= paddle.x + paddle.w;
  const withinY = paddle.isTop
    ? (ball.y - ball.r <= paddle.y + paddle.h && ball.y + ball.r >= paddle.y)
    : (ball.y + ball.r >= paddle.y && ball.y - ball.r <= paddle.y + paddle.h);
  if (!(withinX && withinY)) return;

  ball.owner = paddle;
  state.rallyTime = 0;

  if (paddle.effects.sticky.active && !ball.stuck) {
    ball.stuck = true;
    const half = paddle.w / 2;
    ball.stuckOffsetX = clamp(ball.x - (paddle.x + half), -half + ball.r, half - ball.r);
    ball.vx = 0; ball.vy = 0;
    playSound('paddleHit');
    return;
  }

  const half = paddle.w / 2;
  const hitPos = clamp((ball.x - (paddle.x + half)) / half, -1, 1);
  if (Math.abs(hitPos) >= CFG.EDGE_CATCH_THRESHOLD) {
    const bonus = Math.round(CFG.EDGE_CATCH_BASE * comboMultiplier(paddle));
    paddle.score += bonus;
    spawnPopup(ball.x, ball.y + (paddle.isTop ? 20 : -12), '+' + bonus, COLOR_ACCENT);
  }
  const baseAngle = hitPos * CFG.MAX_BOUNCE_ANGLE;
  const nudge = clamp(paddle.vx / CFG.PADDLE_VEL_NUDGE_DIVISOR, -1, 1) * CFG.MAX_VELOCITY_NUDGE_ANGLE;
  const angle = clamp(baseAngle + nudge, -CFG.MAX_TOTAL_BOUNCE_ANGLE, CFG.MAX_TOTAL_BOUNCE_ANGLE);
  const speed = Math.max(Math.hypot(ball.vx, ball.vy), CFG.BALL_BASE_SPEED);
  const dir = paddle.isTop ? 1 : -1;
  ball.vx = speed * Math.sin(angle);
  ball.vy = dir * speed * Math.cos(angle);
  ball.y = paddle.isTop ? paddle.y + paddle.h + ball.r + 0.5 : paddle.y - ball.r - 0.5;
  playSound('paddleHit');
}

// Overlap-depth side resolution: the smaller penetration axis is the one
// that actually got hit — a plain x/y-overlap comparison flips the wrong
// axis right at brick corners, which is the classic Breakout collision bug.
function handleBallBrickCollisions(ball) {
  const owner = ball.owner || state.paddle;
  const fireball = owner.effects.fireball.active;
  for (const brick of state.bricks) {
    if (!brick.active) continue;

    const closestX = clamp(ball.x, brick.x, brick.x + brick.w);
    const closestY = clamp(ball.y, brick.y, brick.y + brick.h);
    const dx = ball.x - closestX, dy = ball.y - closestY;
    if (dx * dx + dy * dy > ball.r * ball.r) continue;

    if (!fireball) {
      const overlapLeft = (ball.x + ball.r) - brick.x;
      const overlapRight = (brick.x + brick.w) - (ball.x - ball.r);
      const overlapTop = (ball.y + ball.r) - brick.y;
      const overlapBottom = (brick.y + brick.h) - (ball.y - ball.r);
      const overlapX = Math.min(overlapLeft, overlapRight);
      const overlapY = Math.min(overlapTop, overlapBottom);
      if (overlapX < overlapY) {
        ball.vx *= -1;
        ball.x += overlapLeft < overlapRight ? -overlapX : overlapX;
      } else {
        ball.vy *= -1;
        ball.y += overlapTop < overlapBottom ? -overlapY : overlapY;
      }
    }

    if (fireball) destroyBrick(brick, owner); else hitBrick(brick, owner);
    if (!fireball) break; // one resolved bounce per ball per frame
  }
}

function updateBall(ball, dt) {
  if (!ball.launched) {
    const p = ball.owner || state.paddle;
    ball.x = p.x + p.w / 2; ball.y = p.y - ball.r - 1;
    return 'alive';
  }
  if (ball.stuck) {
    const p = ball.owner;
    ball.x = p.x + p.w / 2 + ball.stuckOffsetX;
    ball.y = p.isTop ? p.y + p.h + ball.r + 1 : p.y - ball.r - 1;
    return 'alive';
  }

  ball.x += ball.vx * dt; ball.y += ball.vy * dt;
  handleBallSideWalls(ball);

  if (state.mode === 'versus') {
    handleBallPaddle(ball, state.paddle);
    handleBallPaddle(ball, state.paddle2);
  } else {
    handleBallTopWall(ball);
    handleBallPaddle(ball, state.paddle);
  }
  handleBallBrickCollisions(ball);

  const owner = ball.owner || state.paddle;
  const trailActive = owner.effects.fireball.active || owner.speedSource === 'fast';
  if (trailActive) {
    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 8) ball.trail.shift();
  } else if (ball.trail.length) {
    ball.trail.length = 0;
  }

  if (ball.y - ball.r > CFG.CANVAS_H) return state.mode === 'versus' ? 'passedBottom' : 'lost';
  if (state.mode === 'versus' && ball.y + ball.r < 0) return 'passedTop';
  return 'alive';
}

// ============================================================
// POWERUP LOGIC
// ============================================================
function pickWeightedPowerup() {
  let r = Math.random() * POWERUP_WEIGHT_TOTAL;
  for (const p of POWERUPS) {
    r -= p.weight;
    if (r <= 0) return p;
  }
  return POWERUPS[POWERUPS.length - 1];
}

function maybeDropPowerup(x, y, owner) {
  if (Math.random() > CFG.POWERUP_DROP_CHANCE) return;
  const type = pickWeightedPowerup();
  // In versus mode a powerup falls toward whoever's ball/laser destroyed the
  // brick — you earned it, you get first crack at catching it. Always falls
  // straight down in solo mode since there's only one paddle.
  const vy = state.mode === 'versus'
    ? (owner && owner.isTop ? -CFG.POWERUP_FALL_SPEED : CFG.POWERUP_FALL_SPEED)
    : CFG.POWERUP_FALL_SPEED;
  state.fallingPowerups.push({ x, y, type, vy });
}

function applyPowerup(type, paddle) {
  playSound('powerup');
  const e = paddle.effects;
  switch (type.id) {
    case 'multi': splitBalls(); break;
    case 'grow': e.grow.active = true; e.grow.timer = type.duration; paddle.widthSource = 'grow'; break;
    case 'shrink': e.shrink.active = true; e.shrink.timer = type.duration; paddle.widthSource = 'shrink'; break;
    case 'slow': e.slow.active = true; e.slow.timer = type.duration; paddle.speedSource = 'slow'; break;
    case 'fast': e.fast.active = true; e.fast.timer = type.duration; paddle.speedSource = 'fast'; break;
    case 'sticky': e.sticky.active = true; e.sticky.timer = type.duration; break;
    case 'laser': e.laser.active = true; e.laser.timer = type.duration; break;
    case 'fireball': e.fireball.active = true; e.fireball.timer = type.duration; break;
    case 'scoreX2': e.scoreX2.active = true; e.scoreX2.timer = type.duration; break;
    case 'life':
      if (state.mode === 'versus') {
        paddle.lives = Math.min(paddle.lives + 1, CFG.MAX_LIVES);
        spawnPopup(paddle.x + paddle.w / 2, paddle.y + (paddle.isTop ? paddle.h + 16 : -16), '+1 LIFE', COLOR_ACCENT);
      } else {
        state.lives = Math.min(state.lives + 1, CFG.MAX_LIVES);
      }
      break;
  }
}

function splitBalls() {
  const clones = [];
  for (const ball of state.balls) {
    if (!ball.launched || ball.stuck) continue;
    for (const deg of [-18, 18]) {
      const r = rotateVec(ball.vx, ball.vy, deg);
      clones.push({
        x: ball.x, y: ball.y,
        vx: r.vx, vy: r.vy,
        r: CFG.BALL_RADIUS, launched: true, stuck: false, stuckOffsetX: 0, trail: [],
        owner: ball.owner,
      });
    }
  }
  state.balls.push(...clones);
}

function fireLaser(paddle) {
  if (paddle.laserCooldown > 0) return;
  paddle.laserCooldown = CFG.LASER_COOLDOWN;
  const dir = paddle.isTop ? 1 : -1;
  const y = paddle.isTop ? paddle.y + paddle.h + 4 : paddle.y - 4;
  state.lasers.push({ x: paddle.x + paddle.w * 0.2, y, vy: dir * CFG.LASER_SPEED, owner: paddle });
  state.lasers.push({ x: paddle.x + paddle.w * 0.8, y, vy: dir * CFG.LASER_SPEED, owner: paddle });
  playSound('laserFire');
}

// Grow/shrink (and slow/fast) are opposing values on one property, not the
// same timed effect — they don't refresh each other. Whichever was caught
// most recently drives the value; if it expires first, the other (if still
// running) takes back over rather than snapping straight to baseline.
function tickEffects(paddle, dt) {
  const e = paddle.effects;
  for (const key in e) {
    if (e[key].timer > 0) {
      e[key].timer = Math.max(0, e[key].timer - dt);
      if (e[key].timer === 0) e[key].active = false;
    }
  }

  if (paddle.widthSource === 'grow' && !e.grow.active) paddle.widthSource = null;
  if (paddle.widthSource === 'shrink' && !e.shrink.active) paddle.widthSource = null;
  if (!paddle.widthSource) {
    if (e.grow.active) paddle.widthSource = 'grow';
    else if (e.shrink.active) paddle.widthSource = 'shrink';
  }
  const targetW = paddle.widthSource === 'grow' ? CFG.PADDLE_BASE_W * 1.5
    : paddle.widthSource === 'shrink' ? CFG.PADDLE_BASE_W * 0.6
    : CFG.PADDLE_BASE_W;
  if (paddle.w !== targetW) {
    const centerX = paddle.x + paddle.w / 2;
    paddle.w = targetW;
    paddle.x = clamp(centerX - targetW / 2, 0, CFG.CANVAS_W - targetW);
  }

  if (paddle.speedSource === 'slow' && !e.slow.active) paddle.speedSource = null;
  if (paddle.speedSource === 'fast' && !e.fast.active) paddle.speedSource = null;
  if (!paddle.speedSource) {
    if (e.slow.active) paddle.speedSource = 'slow';
    else if (e.fast.active) paddle.speedSource = 'fast';
  }
  paddle.speedMult = paddle.speedSource === 'slow' ? 0.7 : paddle.speedSource === 'fast' ? 1.4 : 1;

  if (!e.sticky.active) {
    for (const ball of state.balls) if (ball.stuck && ball.owner === paddle) releaseStuckBall(ball);
  }

  paddle.laserCooldown = Math.max(0, paddle.laserCooldown - dt);
}

function resetEffectsToBase(paddle) {
  for (const key in paddle.effects) { paddle.effects[key].active = false; paddle.effects[key].timer = 0; }
  paddle.widthSource = null; paddle.speedSource = null; paddle.speedMult = 1;
  const centerX = paddle.x + paddle.w / 2;
  paddle.w = CFG.PADDLE_BASE_W;
  paddle.x = clamp(centerX - paddle.w / 2, 0, CFG.CANVAS_W - paddle.w);
}

// ============================================================
// PARTICLES & POPUPS
// ============================================================
function spawnParticles(x, y, color, count) {
  const n = count || 10;
  const batch = [];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = 60 + Math.random() * 160;
    batch.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40,
      life: 0.4 + Math.random() * 0.3, age: 0,
      size: 2 + Math.random() * 2.5, color,
    });
  }
  state.particles.push(...batch);
  if (state.particles.length > CFG.PARTICLE_MAX) {
    state.particles.splice(0, state.particles.length - CFG.PARTICLE_MAX);
  }
}

function updateParticles(dt) {
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.age += dt;
    if (p.age >= p.life) { state.particles.splice(i, 1); continue; }
    p.vy += 260 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
}

function spawnPopup(x, y, text, color) {
  state.popups.push({ x, y, text, color, age: 0, life: 0.9 });
  if (state.popups.length > 20) state.popups.shift();
}

function updatePopups(dt) {
  for (let i = state.popups.length - 1; i >= 0; i--) {
    const p = state.popups[i];
    p.age += dt;
    p.y -= 45 * dt;
    if (p.age >= p.life) state.popups.splice(i, 1);
  }
}

// ============================================================
// SOUND (Web Audio synth — no external files)
// ============================================================
let audioCtx = null;
function ensureAudio() {
  if (audioCtx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC) audioCtx = new AC();
}

function beep(freq, duration, type, gain, delay) {
  if (state.muted || !audioCtx) return;
  const t0 = audioCtx.currentTime + (delay || 0);
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain || 0.15, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(g); g.connect(audioCtx.destination);
  osc.start(t0); osc.stop(t0 + duration + 0.02);
}

function playSound(name, arg) {
  if (!audioCtx) return;
  switch (name) {
    case 'paddleHit': beep(220, 0.07, 'triangle', 0.14); break;
    case 'brickBreak': beep(500 - (arg || 0) * 22, 0.09, 'square', 0.11); break;
    case 'brickHit': beep(720 - (arg || 0) * 16, 0.05, 'square', 0.06); break;
    case 'explosion': beep(150, 0.16, 'sawtooth', 0.18); beep(90, 0.22, 'sawtooth', 0.16, 0.05); break;
    case 'powerup': beep(660, 0.08, 'sine', 0.14); beep(880, 0.09, 'sine', 0.12, 0.06); break;
    case 'laserFire': beep(900, 0.05, 'sawtooth', 0.08); break;
    case 'lifeLost': beep(180, 0.25, 'sawtooth', 0.16); beep(120, 0.3, 'sawtooth', 0.14, 0.12); break;
    case 'gameOver': beep(300, 0.18, 'triangle', 0.16); beep(220, 0.2, 'triangle', 0.15, 0.16); beep(140, 0.35, 'triangle', 0.15, 0.32); break;
    case 'win': beep(520, 0.14, 'sine', 0.15); beep(660, 0.14, 'sine', 0.15, 0.12); beep(880, 0.28, 'sine', 0.16, 0.24); break;
  }
}

// ============================================================
// RENDERING
// ============================================================
function roundRectPath(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function shade(hex, percent) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) + percent, g = ((n >> 8) & 0xff) + percent, b = (n & 0xff) + percent;
  r = clamp(r, 0, 255); g = clamp(g, 0, 255); b = clamp(b, 0, 255);
  return `rgb(${r},${g},${b})`;
}

function drawBackground() {
  const grad = ctx.createLinearGradient(0, 0, 0, CFG.CANVAS_H);
  grad.addColorStop(0, '#0d1220');
  grad.addColorStop(1, '#080a12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CFG.CANVAS_W, CFG.CANVAS_H);
}

function drawBricks() {
  for (const b of state.bricks) {
    if (!b.active) continue;
    const grad = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
    grad.addColorStop(0, shade(b.color, 25));
    grad.addColorStop(1, b.color);
    ctx.fillStyle = grad;
    roundRectPath(b.x, b.y, b.w, b.h, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.25)';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (b.maxHp > 1 && b.hp < b.maxHp) {
      ctx.strokeStyle = 'rgba(8,19,26,.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(b.x + b.w * 0.3, b.y + 2);
      ctx.lineTo(b.x + b.w * 0.45, b.y + b.h * 0.55);
      ctx.lineTo(b.x + b.w * 0.35, b.y + b.h - 2);
      ctx.moveTo(b.x + b.w * 0.62, b.y + 3);
      ctx.lineTo(b.x + b.w * 0.7, b.y + b.h * 0.6);
      ctx.stroke();
    }

    if (b.explosive) {
      const pulse = 0.5 + 0.5 * Math.sin(state.time * 6 + (b.x + b.y) * 0.05);
      ctx.save();
      ctx.shadowColor = '#ff9d4d';
      ctx.shadowBlur = 8 + pulse * 6;
      ctx.fillStyle = '#fff3e6';
      ctx.beginPath();
      ctx.arc(b.x + b.w / 2, b.y + b.h / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawPaddle(paddle) {
  ctx.save();
  if (paddle.effects.laser.active || paddle.effects.sticky.active) {
    ctx.shadowColor = COLOR_ACCENT;
    ctx.shadowBlur = 14;
  }
  const grad = ctx.createLinearGradient(paddle.x, paddle.y, paddle.x, paddle.y + paddle.h);
  grad.addColorStop(0, '#e8ecf4');
  grad.addColorStop(1, '#9aa5bd');
  ctx.fillStyle = grad;
  roundRectPath(paddle.x, paddle.y, paddle.w, paddle.h, 6);
  ctx.fill();
  ctx.restore();

  if (paddle.effects.laser.active) {
    ctx.fillStyle = COLOR_ACCENT;
    const nubY = paddle.isTop ? paddle.y + paddle.h - 1 : paddle.y - 5;
    ctx.fillRect(paddle.x + paddle.w * 0.2 - 2, nubY, 4, 6);
    ctx.fillRect(paddle.x + paddle.w * 0.8 - 2, nubY, 4, 6);
  }
  if (paddle.effects.sticky.active) {
    ctx.strokeStyle = COLOR_ACCENT;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    roundRectPath(paddle.x - 2, paddle.y - 2, paddle.w + 4, paddle.h + 4, 7);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawBalls() {
  for (const ball of state.balls) {
    const owner = ball.owner || state.paddle;
    const fireball = owner.effects.fireball.active && ball.launched && !ball.stuck;

    if (ball.trail && ball.trail.length) {
      const trailColor = fireball ? '#ff9d4d' : COLOR_ACCENT;
      for (let i = 0; i < ball.trail.length; i++) {
        const t = ball.trail[i];
        const frac = (i + 1) / ball.trail.length;
        ctx.globalAlpha = frac * 0.35;
        ctx.fillStyle = trailColor;
        ctx.beginPath();
        ctx.arc(t.x, t.y, ball.r * frac * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.save();
    ctx.shadowColor = fireball ? '#ff9d4d' : COLOR_ACCENT;
    ctx.shadowBlur = fireball ? 16 : 8;
    ctx.fillStyle = fireball ? '#ffb066' : '#f4f8ff';
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawLasers() {
  ctx.fillStyle = COLOR_ACCENT;
  ctx.shadowColor = COLOR_ACCENT;
  ctx.shadowBlur = 6;
  for (const l of state.lasers) {
    const h = l.vy < 0 ? -CFG.LASER_H : CFG.LASER_H;
    ctx.fillRect(l.x - CFG.LASER_W / 2, l.y, CFG.LASER_W, h);
  }
  ctx.shadowBlur = 0;
}

function drawFallingPowerups() {
  const s = CFG.POWERUP_SIZE;
  for (const pu of state.fallingPowerups) {
    const color = pu.type.negative ? COLOR_DANGER : COLOR_ACCENT;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.fillStyle = color;
    roundRectPath(pu.x - s / 2, pu.y - s / 2, s, s, 6);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = COLOR_INK;
    ctx.font = 'bold 11px Consolas, "SF Mono", monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(pu.type.symbol, pu.x, pu.y + 1);
  }
}

function drawParticles() {
  for (const p of state.particles) {
    const alpha = 1 - p.age / p.life;
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function drawPopups() {
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 13px Consolas, "SF Mono", monospace';
  for (const p of state.popups) {
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
}

function formatTime(t) { return t >= 10 ? Math.ceil(t) + 's' : t.toFixed(1) + 's'; }

function drawEffectBadges(paddle, startX, y) {
  const active = POWERUPS.filter(p => paddle.effects[p.id] && paddle.effects[p.id].active);
  let bx = startX;
  const w = 46, h = 20;
  for (const type of active) {
    const eff = paddle.effects[type.id];
    ctx.fillStyle = 'rgba(19,24,38,.85)';
    roundRectPath(bx, y, w, h, 5);
    ctx.fill();
    ctx.strokeStyle = type.negative ? COLOR_DANGER : COLOR_ACCENT;
    ctx.lineWidth = 1;
    roundRectPath(bx, y, w, h, 5);
    ctx.stroke();
    ctx.fillStyle = type.negative ? COLOR_DANGER : COLOR_ACCENT;
    ctx.font = 'bold 10px Consolas, "SF Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(type.symbol, bx + 5, y + 13);
    ctx.font = '9px Consolas, monospace';
    ctx.fillText(formatTime(eff.timer), bx + 22, y + 13);
    const pct = clamp(eff.timer / type.duration, 0, 1);
    ctx.fillStyle = type.negative ? 'rgba(255,77,109,.5)' : 'rgba(51,224,255,.5)';
    ctx.fillRect(bx + 2, y + h - 3, (w - 4) * pct, 2);
    bx += w + 6;
  }
}

function drawSoloHUD() {
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  ctx.font = 'bold 20px Consolas, "SF Mono", monospace';
  ctx.fillStyle = '#e8ecf4';
  ctx.fillText(String(state.paddle.score).padStart(6, '0'), 14, 30);

  ctx.font = '11px -apple-system, "Segoe UI", sans-serif';
  ctx.fillStyle = '#7b8496';
  ctx.fillText('SCORE', 14, 44);
  ctx.fillText('BEST ' + Math.max(state.paddle.score, state.highScore), 150, 44);

  const combo = comboMultiplier(state.paddle);
  if (combo > 1.001) {
    ctx.fillStyle = COLOR_ACCENT;
    ctx.font = 'bold 13px Consolas, "SF Mono", monospace';
    ctx.fillText('x' + combo.toFixed(1) + ' combo', 150, 30);
  }

  ctx.textAlign = 'right';
  ctx.font = '16px -apple-system, "Segoe UI", sans-serif';
  ctx.fillStyle = COLOR_DANGER;
  ctx.fillText('♥'.repeat(Math.max(0, state.lives)), CFG.CANVAS_W - 96, 32);

  drawEffectBadges(state.paddle, 14, 54);
}

// Score/combo/badges laid out with measured text widths so a 6-digit
// score and a full row of active powerups never collide in the tight
// top/bottom margins versus mode has to work with.
function drawPlayerBar(paddle, y) {
  let x = 14;
  ctx.textAlign = 'left';
  ctx.font = 'bold 15px Consolas, "SF Mono", monospace';
  ctx.fillStyle = '#e8ecf4';
  const label = (paddle.isTop ? (state.aiControlled ? 'CPU ' : 'P2  ') : 'P1  ') + paddle.score;
  ctx.fillText(label, x, y + 13);
  x += ctx.measureText(label).width + 10;

  ctx.font = '13px -apple-system, "Segoe UI", sans-serif';
  ctx.fillStyle = COLOR_DANGER;
  const hearts = '♥'.repeat(Math.max(0, paddle.lives));
  ctx.fillText(hearts, x, y + 13);
  x += ctx.measureText(hearts).width + 10;

  const combo = comboMultiplier(paddle);
  if (combo > 1.001) {
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.fillStyle = COLOR_ACCENT;
    const comboText = 'x' + combo.toFixed(1);
    ctx.fillText(comboText, x, y + 12);
    x += ctx.measureText(comboText).width + 10;
  }

  const active = POWERUPS.filter(p => paddle.effects[p.id] && paddle.effects[p.id].active);
  const bw = 40, bh = 15;
  for (const type of active) {
    const eff = paddle.effects[type.id];
    ctx.fillStyle = 'rgba(19,24,38,.85)';
    roundRectPath(x, y, bw, bh, 4);
    ctx.fill();
    ctx.strokeStyle = type.negative ? COLOR_DANGER : COLOR_ACCENT;
    ctx.lineWidth = 1;
    roundRectPath(x, y, bw, bh, 4);
    ctx.stroke();
    ctx.fillStyle = type.negative ? COLOR_DANGER : COLOR_ACCENT;
    ctx.font = 'bold 8px Consolas, monospace';
    ctx.fillText(type.symbol, x + 3, y + bh - 4);
    ctx.font = '7px Consolas, monospace';
    ctx.fillText(formatTime(eff.timer), x + 17, y + bh - 4);
    const pct = clamp(eff.timer / type.duration, 0, 1);
    ctx.fillStyle = type.negative ? 'rgba(255,77,109,.5)' : 'rgba(51,224,255,.5)';
    ctx.fillRect(x + 1, y + bh - 2, (bw - 2) * pct, 1.5);
    x += bw + 4;
  }
}

function drawVersusHUD() {
  ctx.textBaseline = 'alphabetic';
  drawPlayerBar(state.paddle2, 2);
  drawPlayerBar(state.paddle, CFG.CANVAS_H - 20);

  if (state.serveTimer > 0) {
    ctx.textAlign = 'center';
    ctx.font = 'bold 16px Consolas, "SF Mono", monospace';
    ctx.fillStyle = COLOR_ACCENT;
    ctx.fillText('SERVING…', CFG.CANVAS_W / 2, CFG.CANVAS_H / 2 - 30);
  }
}

function drawHUD() {
  if (state.mode === 'versus') drawVersusHUD(); else drawSoloHUD();
}

function drawPauseDim() {
  ctx.fillStyle = 'rgba(4,6,10,.45)';
  ctx.fillRect(0, 0, CFG.CANVAS_W, CFG.CANVAS_H);
}

function render() {
  drawBackground();
  drawBricks();
  drawParticles();
  drawFallingPowerups();
  drawLasers();
  drawPaddle(state.paddle);
  if (state.mode === 'versus' && state.paddle2) drawPaddle(state.paddle2);
  drawBalls();
  drawPopups();
  drawHUD();
  if (state.screen === 'paused') drawPauseDim();
}

// ============================================================
// SCORING / LIFE / BRICK-DESTROY HELPERS
// ============================================================
function comboMultiplier(paddle) {
  return Math.min(1 + paddle.comboStreak * CFG.COMBO_STEP, CFG.COMBO_MAX_MULT);
}

// The multiplier only resets on "death" — a lost life in solo, a conceded
// point in versus — never on a routine paddle touch, so it keeps climbing
// through an entire life/rally as long as you don't miss.
function resetCombo(paddle) {
  if (paddle.comboStreak >= 5) {
    spawnPopup(paddle.x + paddle.w / 2, paddle.y + (paddle.isTop ? paddle.h + 22 : -22), 'STREAK LOST', 'rgba(255,77,109,0.85)');
  }
  paddle.comboStreak = 0;
}

// A hit on a multi-hit brick that doesn't yet destroy it — chips it (no
// score, no drop, no combo) and shows a crack once it's below full hp.
function hitBrick(brick, owner) {
  if (!brick.active) return;
  brick.hp -= 1;
  if (brick.hp <= 0) {
    destroyBrick(brick, owner);
  } else {
    playSound('brickHit', brick.rowIndex);
    spawnParticles(brick.x + brick.w / 2, brick.y + brick.h / 2, brick.color, 4);
  }
}

// Single choke point for brick destruction so fireball + laser can never
// double-count the same brick within one frame (brick goes inactive first).
// `owner` is whichever paddle's ball (or laser) did the destroying — in
// versus mode that's who banks the points.
function destroyBrick(brick, owner) {
  if (!brick.active) return false;
  brick.active = false;
  state.bricksRemaining--;
  const mult = comboMultiplier(owner) * (owner.effects.scoreX2.active ? 2 : 1);
  owner.score += Math.round(brick.points * mult);
  owner.comboStreak++;
  const milestone = COMBO_MILESTONES[owner.comboStreak];
  if (milestone) spawnPopup(brick.x + brick.w / 2, brick.y, milestone + '!', COLOR_ACCENT);
  spawnParticles(brick.x + brick.w / 2, brick.y + brick.h / 2, brick.color);
  playSound('brickBreak', brick.rowIndex);
  maybeDropPowerup(brick.x + brick.w / 2, brick.y + brick.h / 2, owner);
  if (brick.explosive) triggerExplosion(brick, owner);
  if (state.bricksRemaining <= 0) {
    if (state.mode === 'versus') regenerateBricks(); else winGame();
  }
  return true;
}

// Explosive bricks chain-destroy their 8 grid neighbors, bypassing hp —
// destroyBrick's active-flag guard keeps this safe even if two explosive
// bricks are adjacent (each brick can only ever be destroyed once).
function triggerExplosion(brick, owner) {
  const cx = brick.x + brick.w / 2, cy = brick.y + brick.h / 2;
  spawnParticles(cx, cy, '#ff9d4d', 22);
  playSound('explosion');
  for (const other of state.bricks) {
    if (other === brick || !other.active) continue;
    if (Math.abs(other.rowIndex - brick.rowIndex) <= 1 && Math.abs(other.colIndex - brick.colIndex) <= 1) {
      other.hp = 0;
      destroyBrick(other, owner);
    }
  }
}

function loseLife() {
  state.lives--;
  resetCombo(state.paddle);
  state.rallyTime = 0;
  resetEffectsToBase(state.paddle);
  state.lasers.length = 0;
  state.fallingPowerups.length = 0;
  playSound('lifeLost');
  if (state.lives <= 0) { gameOver(); return; }
  spawnWaitingBall();
}

// A "round" is one lives-based mini-match; a match is best-of-3 or
// best-of-5 rounds. Running out of lives ends the round (not necessarily
// the match) — whoever just won it either takes the round (and play
// continues) or, once they've won enough rounds, takes the whole match.
function roundsToWin() {
  return Math.ceil(state.bestOf / 2);
}

// Whoever's boundary the ball passed loses a life regardless of whose ball
// it was; score keeps climbing as a stat but never ends anything on its
// own. Guarded on state.screen so nothing already-resolved can re-trigger
// roundOver()/versusOver().
function loseVersusLife(paddle) {
  paddle.lives--;
  if (paddle.lives > 0) return false;
  if (state.screen === 'roundOver' || state.screen === 'versusOver') return true;

  const winner = paddle === state.paddle ? state.paddle2 : state.paddle;
  const key = winner.isTop ? 'p2' : 'p1';
  state.roundWins[key]++;
  if (state.roundWins[key] >= roundsToWin()) {
    versusOver(winner);
  } else {
    roundOver(winner);
  }
  return true;
}

// Versus-mode equivalent of loseLife(): the missed player's multiplier and
// active powerups reset, the scorer banks points, and a fresh ball serves
// after a short delay once the match isn't already over.
function concedePoint(missedPaddle, scoringPaddle) {
  scoringPaddle.score += CFG.VERSUS_PASS_POINTS;
  resetCombo(missedPaddle);
  resetEffectsToBase(missedPaddle);
  state.rallyTime = 0;
  state.balls = [];
  spawnPopup(CFG.CANVAS_W / 2, CFG.CANVAS_H / 2, (scoringPaddle.isTop ? (state.aiControlled ? 'CPU' : 'P2') : 'P1') + ' SCORES!', COLOR_ACCENT);
  playSound('lifeLost');
  if (!loseVersusLife(missedPaddle)) {
    state.serveTimer = CFG.VERSUS_SERVE_DELAY;
  }
}

// A ball can come back around and pass its own owner's line untouched by the
// opponent — most commonly a brick bounce reversing its direction right back
// toward whoever hit it. That's an own goal: the owner is penalized instead
// of the opponent being credited, and nobody else's score changes.
function ownGoal(paddle) {
  const penalty = Math.min(CFG.VERSUS_PASS_POINTS, paddle.score);
  paddle.score -= penalty;
  resetCombo(paddle);
  resetEffectsToBase(paddle);
  state.rallyTime = 0;
  state.balls = [];
  const label = paddle.isTop ? (state.aiControlled ? 'CPU' : 'P2') : 'P1';
  spawnPopup(CFG.CANVAS_W / 2, CFG.CANVAS_H / 2, label + ' OWN GOAL -' + penalty, COLOR_DANGER);
  playSound('lifeLost');
  if (!loseVersusLife(paddle)) {
    state.serveTimer = CFG.VERSUS_SERVE_DELAY;
  }
}

function spawnWaitingBall() {
  const p = state.paddle;
  state.balls = [{
    x: p.x + p.w / 2, y: p.y - CFG.BALL_RADIUS - 1,
    vx: 0, vy: 0, r: CFG.BALL_RADIUS,
    launched: false, stuck: false, stuckOffsetX: 0, trail: [],
    owner: p,
  }];
}

// Each player serves their own ball at the same time — center-of-canvas
// would drop them inside the brick grid itself (it's centered there too),
// so each starts from the middle of its owner's open lane and heads
// toward the opponent, traveling through the field like a real serve.
function spawnServeBalls() {
  const speed = CFG.BALL_BASE_SPEED;
  const bricksBottom = CFG.VERSUS_BRICK_TOP_OFFSET + CFG.BRICK_ROWS * CFG.BRICK_H + (CFG.BRICK_ROWS - 1) * CFG.BRICK_GAP;
  const topLaneY = (CFG.VERSUS_TOP_PADDLE_Y + CFG.PADDLE_H + CFG.VERSUS_BRICK_TOP_OFFSET) / 2;
  const bottomLaneY = (bricksBottom + CFG.PADDLE_Y) / 2;

  const spread1 = (Math.random() * 50 - 25) * Math.PI / 180;
  const spread2 = (Math.random() * 50 - 25) * Math.PI / 180;

  state.balls = [
    { // P1's ball, served from the bottom lane, heads up toward P2
      x: CFG.CANVAS_W / 2, y: bottomLaneY,
      vx: speed * Math.sin(spread1), vy: -speed * Math.cos(spread1),
      r: CFG.BALL_RADIUS, launched: true, stuck: false, stuckOffsetX: 0, trail: [],
      owner: state.paddle,
    },
    { // P2's ball, served from the top lane, heads down toward P1
      x: CFG.CANVAS_W / 2, y: topLaneY,
      vx: speed * Math.sin(spread2), vy: speed * Math.cos(spread2),
      r: CFG.BALL_RADIUS, launched: true, stuck: false, stuckOffsetX: 0, trail: [],
      owner: state.paddle2,
    },
  ];
}

function updateHighScore() {
  if (state.paddle.score > state.highScore) {
    state.highScore = state.paddle.score;
    localStorage.setItem('breakoutHighScore', String(state.highScore));
  }
}

// ============================================================
// GAME LOOP
// ============================================================
function overlapsPaddle(pu, s, paddle) {
  const withinX = pu.x + s / 2 >= paddle.x && pu.x - s / 2 <= paddle.x + paddle.w;
  const withinY = pu.y + s / 2 >= paddle.y && pu.y - s / 2 <= paddle.y + paddle.h;
  return withinX && withinY;
}

// vs CPU: tracks the nearest incoming ball with a straight-line projection
// (no wall-bounce awareness — a banked shot can beat it) plus a fixed aim
// error committed once per ball, and moves at a below-human speed cap. Also
// drives its own sticky-release/laser-fire since there's no human at a key
// for those.
function updateAIPaddle(dt) {
  const p2 = state.paddle2;
  let target = null;
  for (const ball of state.balls) {
    if (!ball.launched || ball.stuck || ball.vy >= 0) continue;
    if (!target || ball.y < target.y) target = ball;
  }

  let targetX;
  if (target) {
    if (target.aiAimError === undefined) target.aiAimError = (Math.random() * 2 - 1) * CFG.AI_AIM_ERROR;
    const catchY = p2.y + p2.h;
    const timeToReach = (catchY - target.y) / target.vy;
    targetX = target.x + target.vx * Math.max(0, timeToReach) + target.aiAimError;
  } else {
    targetX = CFG.CANVAS_W / 2;
  }

  const paddleCenter = p2.x + p2.w / 2;
  const diff = clamp(targetX, 0, CFG.CANVAS_W) - paddleCenter;
  if (Math.abs(diff) > CFG.AI_DEADZONE) {
    p2.x += Math.sign(diff) * Math.min(Math.abs(diff), CFG.AI_MAX_SPEED * dt);
  }
  p2.x = clamp(p2.x, 0, CFG.CANVAS_W - p2.w);

  if (p2.effects.laser.active) fireLaser(p2);
  const stuckOwn = state.balls.filter((b) => b.stuck && b.owner === p2);
  if (stuckOwn.length) stuckOwn.forEach(releaseStuckBall);
}

function updateGame(dt) {
  state.time += dt;
  state.rallyTime += dt;

  const p = state.paddle;
  if (state.keys.left) p.x -= CFG.PADDLE_KEY_SPEED * dt;
  if (state.keys.right) p.x += CFG.PADDLE_KEY_SPEED * dt;
  p.x = clamp(p.x, 0, CFG.CANVAS_W - p.w);
  p.vx = dt > 0 ? (p.x - p.prevX) / dt : 0;
  p.prevX = p.x;
  tickEffects(p, dt);

  if (state.mode === 'versus') {
    const p2 = state.paddle2;
    if (state.aiControlled) {
      updateAIPaddle(dt);
    } else {
      if (state.keys.p2Left) p2.x -= CFG.PADDLE_KEY_SPEED * dt;
      if (state.keys.p2Right) p2.x += CFG.PADDLE_KEY_SPEED * dt;
      p2.x = clamp(p2.x, 0, CFG.CANVAS_W - p2.w);
    }
    p2.vx = dt > 0 ? (p2.x - p2.prevX) / dt : 0;
    p2.prevX = p2.x;
    tickEffects(p2, dt);

    if (state.serveTimer > 0) {
      state.serveTimer -= dt;
      if (state.serveTimer <= 0) spawnServeBalls();
    }
  }

  for (const ball of state.balls) {
    if (ball.launched && !ball.stuck) normalizeBallSpeed(ball);
  }
  // concedePoint() below clears state.balls (a fresh serve replaces the whole
  // rally) — with multiple balls in flight that would yank the array out from
  // under a plain index-based loop mid-iteration. Iterate a stable snapshot
  // instead and only write survivors back if no point was conceded this frame.
  const ballsSnapshot = state.balls;
  const survivors = [];
  let pointConceded = false;
  for (const ball of ballsSnapshot) {
    if (pointConceded) break;
    const result = updateBall(ball, dt);
    if (result === 'passedBottom') {
      if (ball.owner === state.paddle) ownGoal(state.paddle);
      else concedePoint(state.paddle, state.paddle2);
      pointConceded = true;
    } else if (result === 'passedTop') {
      if (ball.owner === state.paddle2) ownGoal(state.paddle2);
      else concedePoint(state.paddle2, state.paddle);
      pointConceded = true;
    } else if (result !== 'lost') {
      survivors.push(ball);
    }
  }
  if (!pointConceded) state.balls = survivors;
  if (state.mode === 'solo' && state.balls.length === 0 && state.screen === 'playing') loseLife();

  for (let i = state.lasers.length - 1; i >= 0; i--) {
    const l = state.lasers[i];
    l.y += l.vy * dt;
    if (l.y < -CFG.LASER_H || l.y > CFG.CANVAS_H + CFG.LASER_H) { state.lasers.splice(i, 1); continue; }
    let hit = false;
    for (const brick of state.bricks) {
      if (!brick.active) continue;
      if (l.x >= brick.x && l.x <= brick.x + brick.w && l.y >= brick.y && l.y <= brick.y + brick.h) {
        hitBrick(brick, l.owner);
        hit = true;
        break;
      }
    }
    if (hit) state.lasers.splice(i, 1);
  }

  const s = CFG.POWERUP_SIZE;
  for (let i = state.fallingPowerups.length - 1; i >= 0; i--) {
    const pu = state.fallingPowerups[i];
    pu.y += pu.vy * dt;
    let caught = false;
    if (overlapsPaddle(pu, s, state.paddle)) { applyPowerup(pu.type, state.paddle); caught = true; }
    else if (state.mode === 'versus' && overlapsPaddle(pu, s, state.paddle2)) { applyPowerup(pu.type, state.paddle2); caught = true; }
    if (caught) { state.fallingPowerups.splice(i, 1); continue; }
    if (pu.y - s / 2 > CFG.CANVAS_H) { state.fallingPowerups.splice(i, 1); continue; }
    if (state.mode === 'versus' && pu.y + s / 2 < 0) state.fallingPowerups.splice(i, 1);
  }

  updateParticles(dt);
  updatePopups(dt);
}

let lastTime = null;
function frame(ts) {
  if (lastTime == null) lastTime = ts;
  let dt = (ts - lastTime) / 1000;
  lastTime = ts;
  dt = Math.min(dt, CFG.DT_MAX);

  if (state.screen === 'playing') updateGame(dt);
  render();
  requestAnimationFrame(frame);
}

// ============================================================
// UI WIRING / STATE TRANSITIONS
// ============================================================
const overlayEl = document.getElementById('overlay');
const overlayTitleEl = document.getElementById('overlayTitle');
const overlaySubtitleEl = document.getElementById('overlaySubtitle');
const actionBtnEl = document.getElementById('actionBtn');
const aiBtnEl = document.getElementById('aiBtn');
const action2BtnEl = document.getElementById('action2Btn');
const restartBtnEl = document.getElementById('restartBtn');
const menuBtnEl = document.getElementById('menuBtn');
const pauseBtnEl = document.getElementById('pauseBtn');
const bestOfRowEl = document.getElementById('bestOfRow');

function updateOverlay() {
  const s = state.screen;
  if (s === 'playing') {
    overlayEl.classList.add('hidden');
    pauseBtnEl.classList.remove('disabled');
    pauseBtnEl.textContent = '⏸';
    return;
  }
  overlayEl.classList.remove('hidden');
  aiBtnEl.classList.toggle('hidden', s !== 'start');
  action2BtnEl.classList.toggle('hidden', s !== 'start');
  bestOfRowEl.classList.toggle('hidden', s !== 'start');
  restartBtnEl.classList.toggle('hidden', s !== 'paused');
  menuBtnEl.classList.toggle('hidden', s !== 'paused');

  if (s === 'start') {
    overlayTitleEl.textContent = 'BREAKOUT';
    overlaySubtitleEl.textContent = '1 Player / vs CPU: mouse, arrow keys, or drag · Space to launch/fire  —  2 Player: P1 ←/→ + Space, P2 A/D + W · Pause: P or Esc';
    actionBtnEl.textContent = '1 Player';
    pauseBtnEl.classList.add('disabled');
    updateBestOfButtons();
  } else if (s === 'paused') {
    overlayTitleEl.textContent = 'Paused';
    overlaySubtitleEl.textContent = 'Press P or Esc to resume, or pick an option below.';
    actionBtnEl.textContent = 'Resume';
    pauseBtnEl.classList.remove('disabled');
    pauseBtnEl.textContent = '▶';
  } else if (s === 'gameover') {
    overlayTitleEl.textContent = 'Game Over';
    overlaySubtitleEl.textContent = `Score: ${state.paddle.score} · High Score: ${state.highScore}`;
    actionBtnEl.textContent = 'Main Menu';
    pauseBtnEl.classList.add('disabled');
  } else if (s === 'win') {
    overlayTitleEl.textContent = 'You Win!';
    overlaySubtitleEl.textContent = `Score: ${state.paddle.score} · High Score: ${state.highScore}`;
    actionBtnEl.textContent = 'Main Menu';
    pauseBtnEl.classList.add('disabled');
  } else if (s === 'roundOver') {
    const p2Label = state.aiControlled ? 'CPU' : 'P2';
    const winnerLabel = state.roundWinner === 2 ? p2Label : 'P1';
    overlayTitleEl.textContent = winnerLabel + ' wins the round!';
    overlaySubtitleEl.textContent = `Rounds — P1: ${state.roundWins.p1}  ·  ${p2Label}: ${state.roundWins.p2}  ·  first to ${roundsToWin()} wins the match`;
    actionBtnEl.textContent = 'Next Round';
    pauseBtnEl.classList.add('disabled');
  } else if (s === 'versusOver') {
    const p2Label = state.aiControlled ? 'CPU' : 'P2';
    overlayTitleEl.textContent = (state.versusWinner === 2 ? p2Label : 'P1') + ' Wins the Match!';
    overlaySubtitleEl.textContent = `Rounds: P1 ${state.roundWins.p1} – ${state.roundWins.p2} ${p2Label}`;
    actionBtnEl.textContent = 'Main Menu';
    pauseBtnEl.classList.add('disabled');
  }
}

// Resets everything scoped to a single round (lives, bricks, balls, paddle
// position/effects) without touching match-level bookkeeping (mode, ai,
// bestOf, roundWins) — shared by starting a fresh match's first round and
// by starting the next round of an already-underway match.
function setupRound() {
  state.lives = CFG.STARTING_LIVES;
  state.bricks = buildBricks(state.mode);
  state.bricksRemaining = state.bricks.length;
  state.lasers = [];
  state.fallingPowerups = [];
  state.particles = [];
  state.popups = [];
  state.time = 0;
  state.rallyTime = 0;
  state.serveTimer = 0;
  state.keys.left = false; state.keys.right = false;
  state.keys.p2Left = false; state.keys.p2Right = false;

  state.paddle = createPaddle(CFG.PADDLE_Y, false);
  state.paddle.x = (CFG.CANVAS_W - state.paddle.w) / 2;
  state.paddle.prevX = state.paddle.x;

  if (state.mode === 'versus') {
    state.paddle2 = createPaddle(CFG.VERSUS_TOP_PADDLE_Y, true);
    state.paddle2.x = (CFG.CANVAS_W - state.paddle2.w) / 2;
    state.paddle2.prevX = state.paddle2.x;
    state.balls = [];
    state.serveTimer = CFG.VERSUS_SERVE_DELAY;
  } else {
    state.paddle2 = null;
    spawnWaitingBall();
  }
}

function startGame(mode, ai, bestOf) {
  state.mode = mode || 'solo';
  state.aiControlled = !!ai;
  state.bestOf = bestOf || state.bestOf || CFG.DEFAULT_BEST_OF;
  state.roundWins = { p1: 0, p2: 0 };
  state.roundWinner = null;
  state.versusWinner = null;
  setupRound();
  state.screen = 'playing';
  updateOverlay();
}

function startNextRound() {
  setupRound();
  state.screen = 'playing';
  updateOverlay();
}

function pauseGame() { if (state.screen !== 'playing') return; state.screen = 'paused'; updateOverlay(); }
function resumeGame() { if (state.screen !== 'paused') return; state.screen = 'playing'; updateOverlay(); }

function gameOver() { state.screen = 'gameover'; updateHighScore(); playSound('gameOver'); updateOverlay(); }
function winGame() { state.screen = 'win'; updateHighScore(); playSound('win'); updateOverlay(); }
function roundOver(winner) {
  state.roundWinner = winner.isTop ? 2 : 1;
  state.screen = 'roundOver';
  playSound('win');
  updateOverlay();
}
function versusOver(winner) {
  state.versusWinner = winner.isTop ? 2 : 1;
  state.screen = 'versusOver';
  playSound('win');
  updateOverlay();
}

// initial UI state
document.getElementById('muteBtn').textContent = state.muted ? '🔇' : '🔊';
updateOverlay();
requestAnimationFrame(frame);
