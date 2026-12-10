/**
 * 主控入口与核心仿真循环（src/main.js）
 * 负责初始化 Three.js 渲染器与场景、编排 120Hz 固定步长物理循环、任务状态机，
 * 并集成 V2.0 的双语切换、多机型选择、昼夜天气切换、雷达小地图与气动遥测系统。
 */
import * as THREE from 'three';
import { World, RUNWAY, WATER_LEVEL, ENVIRONMENTS } from './world.js';
import { Aircraft, GEAR_HEIGHT, STALL_ANGLE } from './aircraft.js';
import { RingCourse } from './course.js';
import { CameraRig } from './camera.js';
import { Hud, formatTime } from './hud.js';
import { Input } from './input.js';
import { EngineAudio } from './audio.js';
import { Explosion } from './effects.js';
import { applyDomTranslations, toggleLang, setLang, t } from './i18n.js';

const PHYSICS_STEP = 1 / 120; // 物理模型固定 120Hz 步进，确保不同帧率下体验一致
const DEG = Math.PI / 180;

// ---- 初始化 WebGL 渲染器、三维场景与各功能子系统 ------------------------------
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

// 离屏预渲染雷达地形底图（只需计算一次）
hud.initMinimap(world);

const RUNWAY_START = new THREE.Vector3(RUNWAY.x, RUNWAY.height + GEAR_HEIGHT, RUNWAY.z + RUNWAY.length / 2 - 40);
const RUNWAY_CENTER = new THREE.Vector3(RUNWAY.x, RUNWAY.height, RUNWAY.z);
const menu = document.getElementById('menu');

const game = {
  mode: 'menu', // 'menu' | 'flying' | 'crashed'
  start: 'runway', // 'runway' | 'air'
  paused: false,
  raceTime: 0,
  racing: false,
  finished: false,
  landed: false,
  hasFlown: false,
  elapsed: 0,
  fps: 60,
};

const prevPosition = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
let accumulator = 0;

// ---- 机型、环境与语言联动同步 --------------------------------------------------
function syncSelectorChips() {
  document.querySelectorAll('#aircraft-selector .chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.plane === aircraft.presetId);
  });
  document.querySelectorAll('#env-selector .chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.env === world.envId);
  });
  const env = ENVIRONMENTS[world.envId] || ENVIRONMENTS.day;
  hud.refreshStaticLabels(t(aircraft.preset.nameKey), t(env.nameKey));
}

function selectAircraft(presetId, showToast = false) {
  aircraft.setPreset(presetId);
  syncSelectorChips();
  if (showToast) hud.toast(t('toastPlane', { name: t(aircraft.preset.nameKey) }));
}

function selectEnvironment(envId, showToast = false) {
  const env = world.setEnvironment(envId);
  syncSelectorChips();
  if (showToast) hud.toast(t('toastEnv', { name: t(env.nameKey) }));
}

function switchLanguage(lang = null, showToast = false) {
  if (lang) setLang(lang);
  else toggleLang();
  syncSelectorChips();
  if (showToast && game.mode !== 'menu') hud.toast(t('toastLang'));
}

// ---- 游戏流程控制 -------------------------------------------------------------
function parkOnRunway() {
  aircraft.reset({ position: RUNWAY_START, heading: 0, speed: 0, throttle: 0, onGround: true });
}

function startFlight(start) {
  Object.assign(game, { start, mode: 'flying', paused: false, raceTime: 0, racing: true, finished: false, landed: false });
  game.hasFlown = start === 'air';
  if (start === 'air') {
    const startSpeed = aircraft.presetId === 'jet' ? 76 : aircraft.presetId === 'glider' ? 38 : 52;
    aircraft.reset({ position: new THREE.Vector3(0, 160, 700), heading: 0, speed: startSpeed, throttle: 0.65 });
  } else {
    parkOnRunway();
  }
  accumulator = 0;
  course.reset();
  explosion.reset();
  rig.snap(aircraft);
  menu.classList.add('hidden');
  hud.show();
  syncSelectorChips();
  audio.start();
  if (start === 'runway') {
    hud.message(t('msgTakeoffTitle'), t('msgTakeoffSub'), 7);
  } else {
    hud.message(t('msgAirTitle'), t('msgAirSub'), 6);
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
  if (game.paused) hud.message(t('msgPausedTitle'), t('msgPausedSub'), Infinity);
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
    // 隐私模式无法写存储时静默忽略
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
    hud.message(t('msgCrashTitle'), t('msgCrashSub', { reason: t(event.reasonKey) }), Infinity, 'danger');
  } else if (event.type === 'takeoff') {
    if (!game.hasFlown) {
      game.hasFlown = true;
      hud.message(t('msgAirborneTitle'), t('msgAirborneSub'), 4);
    }
  } else if (event.type === 'touchdown' && event.airTime > 2) {
    const quality =
      event.sinkRate < 1.5 ? t('landingButter') : event.sinkRate < 3.5 ? t('landingNice') : t('landingFirm');
    if (game.finished && event.onRunway && !game.landed) {
      game.landed = true;
      hud.message(
        t('msgMissionDoneTitle'),
        t('msgMissionDoneSub', { quality, time: formatTime(game.raceTime) }),
        8,
        'success',
      );
    } else {
      hud.message(
        quality,
        event.onRunway ? t('landingSink', { sink: event.sinkRate.toFixed(1) }) : t('landingOffAirport'),
        3,
      );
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
    t('msgCourseDoneTitle'),
    t('msgCourseDoneSub', { time: formatTime(game.raceTime), record: isRecord ? t('recordTag') : '' }),
    7,
    'success',
  );
}

// 地形碰撞前瞻预测：向未来 1~4 秒线性外推，判定是否将发生非平稳撞地
function terrainWarning() {
  if (aircraft.onGround) return false;
  const p = aircraft.position;
  const v = aircraft.velocity;
  for (const sec of [1, 2, 3, 4]) {
    const x = p.x + v.x * sec;
    const z = p.z + v.z * sec;
    const ground = world.heightAt(x, z);
    if (p.y + v.y * sec - GEAR_HEIGHT < Math.max(ground, WATER_LEVEL) + 2) {
      const softLanding = ground > WATER_LEVEL && v.y > -5 && world.flatnessAt(x, z) > 0.93;
      return !softLanding;
    }
  }
  return false;
}

function handleKeys() {
  if (input.wasPressed('KeyH')) hud.toggleHelp();
  if (input.wasPressed('KeyM')) hud.toast(audio.toggleMute() ? t('toastSoundOff') : t('toastSoundOn'));
  if (input.wasPressed('KeyL')) switchLanguage(null, true);
  if (input.wasPressed('KeyT')) {
    const env = world.cycleEnvironment();
    syncSelectorChips();
    if (game.mode !== 'menu') hud.toast(t('toastEnv', { name: t(env.nameKey) }));
  }
  if (input.wasPressed('KeyV')) {
    const preset = aircraft.cyclePreset();
    syncSelectorChips();
    if (game.mode !== 'menu') hud.toast(t('toastPlane', { name: t(preset.nameKey) }));
  }

  if (game.mode === 'menu') return;
  if (input.wasPressed('KeyC')) hud.setView(rig.toggleView());
  if (input.wasPressed('KeyN')) hud.toast(hud.toggleRadar() ? t('toastRadarOn') : t('toastRadarOff'));
  if (input.wasPressed('KeyG')) hud.toast(hud.toggleTelemetry() ? t('toastTeleOn') : t('toastTeleOff'));
  if (input.wasPressed('KeyI')) {
    input.invertPitch = !input.invertPitch;
    hud.toast(input.invertPitch ? t('toastPitchInv') : t('toastPitchNorm'));
  }
  if (input.wasPressed('KeyX')) {
    aircraft.assist = !aircraft.assist;
    hud.setAssist(aircraft.assist);
    hud.toast(aircraft.assist ? t('toastAssistOn') : t('toastAssistOff'));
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
  const headingDeg = (Math.atan2(_forward.x, -_forward.z) / DEG + 360) % 360;

  hud.update(dt, {
    speed: aircraft.velocity.length() * 3.6,
    altitude: pos.y,
    agl: pos.y - GEAR_HEIGHT - ground,
    verticalSpeed: aircraft.velocity.y,
    heading: headingDeg,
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
    telemetry: {
      aoaDeg: aircraft.alpha / DEG,
      cl: aircraft.lastCl,
      liftAcc: aircraft.lastLiftAcc,
      dragAcc: aircraft.lastDragAcc,
      fps: game.fps,
    },
    radar: {
      pos,
      headingDeg,
      rings: course.rings,
      activeIndex: course.index,
      finished: game.finished,
      elapsed: game.elapsed,
    },
  });

  let target = null;
  let label = '';
  if (flying && !game.finished) {
    target = course.activeTarget;
    label = `${Math.round(target.distanceTo(pos))} m`;
  } else if (flying && !game.landed) {
    target = RUNWAY_CENTER;
    label = `${t('runwayLabel')} ${(RUNWAY_CENTER.distanceTo(pos) / 1000).toFixed(1)} km`;
  }
  hud.updateMarker(camera, target, label);
}

// ---- 主渲染与固定步长物理循环 --------------------------------------------------
const clock = new THREE.Clock();

function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (dt > 0.0001) game.fps += (1 / dt - game.fps) * 0.1;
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

// ---- 页面交互事件绑定 ---------------------------------------------------------
document.querySelectorAll('[data-start]').forEach((button) => {
  button.addEventListener('click', () => {
    button.blur();
    startFlight(button.dataset.start);
  });
});

document.querySelectorAll('#aircraft-selector .chip').forEach((button) => {
  button.addEventListener('click', () => {
    button.blur();
    selectAircraft(button.dataset.plane, false);
  });
});

document.querySelectorAll('#env-selector .chip').forEach((button) => {
  button.addEventListener('click', () => {
    button.blur();
    selectEnvironment(button.dataset.env, false);
  });
});

document.getElementById('lang-toggle')?.addEventListener('click', (e) => {
  e.currentTarget.blur();
  switchLanguage(null, false);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.mode === 'flying' && !game.paused) togglePause();
});

// 暴露调试对象至控制台，便于实时参数观察与调试
window.sim = {
  aircraft,
  world,
  course,
  game,
  camera,
  hud,
  selectAircraft,
  selectEnvironment,
  switchLanguage,
  startFlight,
  showMenu,
};

applyDomTranslations();
syncSelectorChips();
parkOnRunway();
document.getElementById('loading').remove();
requestAnimationFrame(frame);
