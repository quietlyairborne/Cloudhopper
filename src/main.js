import * as THREE from 'three';
import { World, RUNWAY, WATER_LEVEL } from './world.js';
import { Aircraft, GEAR_HEIGHT, STALL_ANGLE } from './aircraft.js';
import { RingCourse } from './course.js';
import { CameraRig } from './camera.js';
import { Hud, formatTime } from './hud.js';
import { Input } from './input.js';
import { EngineAudio } from './audio.js';
import { Explosion } from './effects.js';

const PHYSICS_STEP = 1 / 120; // the flight model runs at a fixed 120 steps per second
const DEG = Math.PI / 180;

// ---- Set up the renderer, scene and everything in it -------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.3, 20000);

const world = new World(scene);
const aircraft = new Aircraft(scene);
const course = new RingCourse(scene, world);
const rig = new CameraRig(camera, world);
const hud = new Hud();
const input = new Input();
const audio = new EngineAudio();
const explosion = new Explosion(scene);

const RUNWAY_START = new THREE.Vector3(RUNWAY.x, RUNWAY.height + GEAR_HEIGHT, RUNWAY.z + RUNWAY.length / 2 - 40);
const RUNWAY_CENTER = new THREE.Vector3(RUNWAY.x, RUNWAY.height, RUNWAY.z);
const menu = document.getElementById('menu');

const game = {
  mode: 'menu', // 'menu' | 'flying' | 'crashed'
  start: 'runway', // where the current flight began: 'runway' | 'air'
  paused: false,
  raceTime: 0,
  racing: false,
  finished: false,
  landed: false,
  hasFlown: false,
  elapsed: 0,
};

const prevPosition = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
let accumulator = 0;

// ---- Game flow ----------------------------------------------------------------
function parkOnRunway() {
  aircraft.reset({ position: RUNWAY_START, heading: 0, speed: 0, throttle: 0, onGround: true });
}

function startFlight(start) {
  Object.assign(game, { start, mode: 'flying', paused: false, raceTime: 0, racing: true, finished: false, landed: false });
  game.hasFlown = start === 'air';
  if (start === 'air') {
    aircraft.reset({ position: new THREE.Vector3(0, 160, 700), heading: 0, speed: 52, throttle: 0.65 });
  } else {
    parkOnRunway();
  }
  accumulator = 0;
  course.reset();
  explosion.reset();
  rig.snap(aircraft);
  menu.classList.add('hidden');
  hud.show();
  audio.start();
  if (start === 'runway') {
    hud.message('Ready for takeoff', 'Hold R for full throttle. At about 110 km/h, hold S to lift off.', 7);
  } else {
    hud.message('Fly through the gold rings', 'Follow the gold marker. A/D to roll, S to pull up, R/F for throttle.', 6);
  }
}

function showMenu() {
  Object.assign(game, { mode: 'menu', paused: false, racing: false });
  parkOnRunway();
  course.reset();
  explosion.reset();
  hud.hide();
  menu.classList.remove('hidden');
}

function togglePause() {
  if (game.mode !== 'flying') return;
  game.paused = !game.paused;
  if (game.paused) hud.message('Paused', 'P to resume · Enter to restart · Backspace for the menu', Infinity);
  else hud.clearMessage();
}

function bestKey() {
  return `cloudhopper.best.${game.start}`;
}

function loadBest() {
  try {
    const value = parseFloat(localStorage.getItem(bestKey()));
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function saveBest(seconds) {
  try {
    localStorage.setItem(bestKey(), String(seconds));
  } catch {
    // storage can be unavailable (private windows etc.) — the game works fine without it
  }
}

function handleAircraftEvent(event) {
  if (event.type === 'crash') {
    game.mode = 'crashed';
    game.racing = false;
    aircraft.mesh.visible = false;
    explosion.trigger(aircraft.position, aircraft.velocity, event.water);
    audio.crash();
    rig.crashAt(aircraft.position);
    hud.message('Crashed!', `${event.reason}. Press Enter to try again.`, Infinity, 'danger');
  } else if (event.type === 'takeoff') {
    if (!game.hasFlown) {
      game.hasFlown = true;
      hud.message('Airborne!', 'Follow the gold marker to the first ring.', 4);
    }
  } else if (event.type === 'touchdown' && event.airTime > 2) {
    const quality = event.sinkRate < 1.5 ? 'Butter-smooth landing!' : event.sinkRate < 3.5 ? 'Nice landing' : 'Firm landing';
    if (game.finished && event.onRunway && !game.landed) {
      game.landed = true;
      hud.message('Mission complete!', `${quality} Course time ${formatTime(game.raceTime)}.`, 8, 'success');
    } else {
      hud.message(quality, event.onRunway ? `Sink rate ${event.sinkRate.toFixed(1)} m/s` : 'An off-airport landing. Nice save!', 3);
    }
  }
}

function handleRingResult(result) {
  if (result === 'passed') {
    audio.chime();
    return;
  }
  audio.chime(true);
  game.racing = false;
  game.finished = true;
  const best = loadBest();
  const isRecord = best === null || game.raceTime < best;
  if (isRecord) saveBest(game.raceTime);
  hud.message(
    'Course complete!',
    `Time ${formatTime(game.raceTime)}${isRecord ? ' (new best!)' : ''}. Now land back on the runway.`,
    7,
    'success',
  );
}

// Will we hit something in the next few seconds, in a way that isn't a gentle landing?
function terrainWarning() {
  if (aircraft.onGround) return false;
  const p = aircraft.position;
  const v = aircraft.velocity;
  for (const t of [1, 2, 3, 4]) {
    const x = p.x + v.x * t;
    const z = p.z + v.z * t;
    const ground = world.heightAt(x, z);
    if (p.y + v.y * t - GEAR_HEIGHT < Math.max(ground, WATER_LEVEL) + 2) {
      const softLanding = ground > WATER_LEVEL && v.y > -5 && world.flatnessAt(x, z) > 0.93;
      return !softLanding;
    }
  }
  return false;
}

function handleKeys() {
  if (input.wasPressed('KeyH')) hud.toggleHelp();
  if (input.wasPressed('KeyM')) hud.toast(audio.toggleMute() ? 'Sound off' : 'Sound on');
  if (game.mode === 'menu') return;
  if (input.wasPressed('KeyC')) hud.setView(rig.toggleView());
  if (input.wasPressed('KeyI')) {
    input.invertPitch = !input.invertPitch;
    hud.toast(input.invertPitch ? 'Pitch inverted: W = nose up' : 'Pitch normal: W = nose down');
  }
  if (input.wasPressed('KeyX')) {
    aircraft.assist = !aircraft.assist;
    hud.setAssist(aircraft.assist);
    hud.toast(aircraft.assist ? 'Flight assist on' : 'Flight assist off: full aerobatics!');
  }
  if (input.wasPressed('KeyP') || input.wasPressed('Escape')) togglePause();
  if (input.wasPressed('Enter')) startFlight(game.start);
  if (input.wasPressed('Backspace')) showMenu();
}

function updateHud(dt) {
  aircraft.getAxes(_forward, _up, _right);
  const pos = aircraft.position;
  const ground = Math.max(world.heightAt(pos.x, pos.z), WATER_LEVEL);
  const flying = game.mode === 'flying';

  hud.update(dt, {
    speed: aircraft.velocity.length() * 3.6,
    altitude: pos.y,
    agl: pos.y - GEAR_HEIGHT - ground,
    verticalSpeed: aircraft.velocity.y,
    heading: (Math.atan2(_forward.x, -_forward.z) / DEG + 360) % 360,
    throttle: aircraft.throttle,
    gForce: aircraft.gForce,
    pitch: Math.asin(THREE.MathUtils.clamp(_forward.y, -1, 1)),
    bank: Math.atan2(-_right.y, _up.y),
    stallWarning: flying && !aircraft.onGround && aircraft.alpha > STALL_ANGLE - 0.04,
    pullUp: flying && terrainWarning(),
    ringIndex: course.index,
    ringCount: course.count,
    time: game.raceTime,
    best: loadBest(),
  });

  let target = null;
  let label = '';
  if (flying && !game.finished) {
    target = course.activeTarget;
    label = `${Math.round(target.distanceTo(pos))} m`;
  } else if (flying && !game.landed) {
    target = RUNWAY_CENTER;
    label = `RUNWAY ${(RUNWAY_CENTER.distanceTo(pos) / 1000).toFixed(1)} km`;
  }
  hud.updateMarker(camera, target, label);
}

// ---- The game loop ------------------------------------------------------------
const clock = new THREE.Clock();

function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  game.elapsed += dt;
  input.update(dt);
  handleKeys();

  if (game.mode === 'flying' && !game.paused) {
    accumulator += dt;
    while (accumulator >= PHYSICS_STEP && game.mode === 'flying') {
      accumulator -= PHYSICS_STEP;
      prevPosition.copy(aircraft.position);
      const event = aircraft.step(PHYSICS_STEP, input, world);
      if (event) handleAircraftEvent(event);
      if (game.mode === 'flying' && !game.finished) {
        const result = course.check(prevPosition, aircraft.position);
        if (result) handleRingResult(result);
      }
    }
    if (game.racing) game.raceTime += dt;
  }

  aircraft.updateVisuals(dt, input);
  course.animate(dt, game.elapsed);
  explosion.update(dt, world);
  rig.update(dt, aircraft, game.mode);
  camera.updateMatrixWorld();
  world.update(camera, game.mode === 'crashed' ? rig.focus : aircraft.position);
  if (game.mode !== 'menu') updateHud(dt);
  audio.update({
    throttle: aircraft.throttle,
    speed: aircraft.velocity.length(),
    active: game.mode === 'flying' && !game.paused,
    stall: aircraft.stalled,
  });

  renderer.render(scene, camera);
  input.endFrame();
  requestAnimationFrame(frame);
}

// ---- Wire up the page ---------------------------------------------------------
document.querySelectorAll('[data-start]').forEach((button) => {
  button.addEventListener('click', () => {
    button.blur();
    startFlight(button.dataset.start);
  });
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.mode === 'flying' && !game.paused) togglePause();
});

// Handy for poking around in the browser's developer console
window.sim = { aircraft, world, course, game, camera };

parkOnRunway();
document.getElementById('loading').remove();
requestAnimationFrame(frame);
