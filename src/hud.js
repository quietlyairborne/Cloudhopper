/**
 * 航空电子仪表（HUD）、实时地形雷达小地图与气动遥测模块（src/hud.js）
 * V2.0 升级：新增 Canvas 2D 实时海岛地形航图雷达（Minimap）、实时气动遥测面板、
 * 以及全双语动态状态标签刷新。
 */
import * as THREE from 'three';
import { WORLD_SIZE, RUNWAY, WATER_LEVEL } from './world.js';
import { t } from './i18n.js';

const DEG = Math.PI / 180;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const _view = new THREE.Vector3();
const _ndc = new THREE.Vector3();

export function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}

export class Hud {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      root: $('hud'),
      speed: $('hud-speed'),
      alt: $('hud-alt'),
      agl: $('hud-agl'),
      vs: $('hud-vs'),
      g: $('hud-g'),
      heading: $('hud-heading'),
      throttleFill: $('throttle-fill'),
      throttleText: $('throttle-text'),
      view: $('hud-view'),
      assist: $('hud-assist'),
      rings: $('hud-rings'),
      time: $('hud-time'),
      best: $('hud-best'),
      stall: $('warn-stall'),
      pullUp: $('warn-pullup'),
      message: $('message'),
      messageTitle: $('message-title'),
      messageSub: $('message-sub'),
      toast: $('toast'),
      marker: $('marker'),
      markerArrow: $('marker-arrow'),
      markerLabel: $('marker-label'),
      help: $('help'),
      // V2.0 新增：航图雷达与气动遥测
      radarPanel: $('radar-panel'),
      radarPlaneBadge: $('hud-plane-badge'),
      radarEnvBadge: $('hud-env-badge'),
      telePanel: $('telemetry-panel'),
      teleAoa: $('tele-aoa'),
      teleCl: $('tele-cl'),
      teleLift: $('tele-lift'),
      teleDrag: $('tele-drag'),
      teleFps: $('tele-fps'),
    };
    this.el.help.addEventListener('click', () => this.toggleHelp(false));

    // 1. 航空姿态仪（人工地平线）画布
    this.horizon = $('horizon');
    this.size = 168;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.horizon.width = this.size * dpr;
    this.horizon.height = this.size * dpr;
    this.ctx = this.horizon.getContext('2d');
    this.ctx.scale(dpr, dpr);

    // 2. 实时航图雷达画布
    this.radarCanvas = $('minimap');
    this.radarSize = 168;
    this.radarCanvas.width = this.radarSize * dpr;
    this.radarCanvas.height = this.radarSize * dpr;
    this.radarCtx = this.radarCanvas.getContext('2d');
    this.radarCtx.scale(dpr, dpr);
    this.radarBase = null;

    this.viewMode = 'chase';
    this.assistOn = true;
    this.radarVisible = true;
    this.telemetryVisible = true;
    this.messageTimer = 0;
    this.toastTimer = 0;
  }

  // 启动时将程序化海岛地形高程一次性离屏预渲染为雷达底图（零运行时性能开销）
  initMinimap(world) {
    const s = this.radarSize;
    const off = document.createElement('canvas');
    off.width = s;
    off.height = s;
    const ctx = off.getContext('2d');
    const img = ctx.createImageData(s, s);
    const data = img.data;
    const half = WORLD_SIZE / 2;

    for (let py = 0; py < s; py++) {
      const wz = (py / (s - 1) - 0.5) * WORLD_SIZE;
      for (let px = 0; px < s; px++) {
        const wx = (px / (s - 1) - 0.5) * WORLD_SIZE;
        const h = world.heightAt(wx, wz);
        let r, g, b;
        if (h < WATER_LEVEL - 12) {
          r = 14; g = 38; b = 62;
        } else if (h < WATER_LEVEL) {
          r = 25; g = 68; b = 102;
        } else if (h < 6) {
          r = 186; g = 171; b = 128;
        } else if (h < 95) {
          r = 66; g = 132; b = 78;
        } else if (h < 220) {
          r = 46; g = 96; b = 62;
        } else if (h < 320) {
          r = 112; g = 106; b = 100;
        } else {
          r = 224; g = 234; b = 244;
        }
        const idx = (py * s + px) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // 叠加雷达距离同心圆与坐标十字线
    ctx.strokeStyle = 'rgba(127, 227, 255, 0.18)';
    ctx.lineWidth = 1;
    const c = s / 2;
    for (const r of [s * 0.2, s * 0.38]) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(c, 4);
    ctx.lineTo(c, s - 4);
    ctx.moveTo(4, c);
    ctx.lineTo(s - 4, c);
    ctx.stroke();

    // 绘制中央机场跑道
    const toPx = (v) => ((v + half) / WORLD_SIZE) * s;
    const rx = toPx(RUNWAY.x);
    const rz = toPx(RUNWAY.z);
    const rw = Math.max(3, (RUNWAY.width / WORLD_SIZE) * s);
    const rl = Math.max(14, (RUNWAY.length / WORLD_SIZE) * s);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(rx - rw / 2, rz - rl / 2, rw, rl);

    this.radarBase = off;
  }

  show() {
    this.el.root.classList.remove('hidden');
  }

  hide() {
    this.el.root.classList.add('hidden');
    this.clearMessage();
  }

  toggleHelp(force) {
    this.el.help.classList.toggle('hidden', force === undefined ? undefined : !force);
  }

  toggleRadar(force) {
    this.radarVisible = force === undefined ? !this.radarVisible : force;
    this.el.radarPanel.classList.toggle('hidden', !this.radarVisible);
    return this.radarVisible;
  }

  toggleTelemetry(force) {
    this.telemetryVisible = force === undefined ? !this.telemetryVisible : force;
    this.el.telePanel.classList.toggle('hidden', !this.telemetryVisible);
    return this.telemetryVisible;
  }

  setAssist(on) {
    this.assistOn = on;
    this.el.assist.textContent = on ? t('assistOn') : t('assistOff');
    this.el.assist.classList.toggle('off', !on);
  }

  setView(view, silent = false) {
    this.viewMode = view;
    this.el.view.textContent = view === 'cockpit' ? t('viewCockpit') : t('viewChase');
    if (!silent) this.toast(view === 'cockpit' ? t('toastViewCockpit') : t('toastViewChase'));
  }

  setBadges(planeName, envName) {
    if (this.el.radarPlaneBadge) this.el.radarPlaneBadge.textContent = planeName;
    if (this.el.radarEnvBadge) this.el.radarEnvBadge.textContent = envName;
  }

  refreshStaticLabels(planeName, envName) {
    this.setAssist(this.assistOn);
    this.setView(this.viewMode, true);
    this.setBadges(planeName, envName);
  }

  message(title, sub = '', duration = 3, tone = '') {
    const { message, messageTitle, messageSub } = this.el;
    messageTitle.textContent = title;
    messageSub.textContent = sub;
    message.className = `message panel ${tone}`;
    this.messageTimer = duration;
  }

  clearMessage() {
    this.el.message.classList.add('hidden');
    this.messageTimer = 0;
  }

  toast(text) {
    this.el.toast.textContent = text;
    this.el.toast.classList.remove('hidden');
    this.toastTimer = 1.8;
  }

  update(dt, d) {
    const { el } = this;
    el.speed.textContent = Math.round(d.speed);
    el.alt.textContent = Math.round(d.altitude);
    el.agl.textContent = Math.max(0, Math.round(d.agl));
    el.vs.textContent = `${d.verticalSpeed >= 0 ? '+' : ''}${d.verticalSpeed.toFixed(1)}`;
    el.g.textContent = d.gForce.toFixed(1);
    const heading = Math.round(d.heading) % 360;
    el.heading.textContent = `${String(heading === 0 ? 360 : heading).padStart(3, '0')}° ${COMPASS[Math.round(heading / 45) % 8]}`;
    el.throttleFill.style.height = `${Math.round(d.throttle * 100)}%`;
    el.throttleText.textContent = `${Math.round(d.throttle * 100)}%`;
    el.rings.textContent = `${d.ringIndex} / ${d.ringCount}`;
    el.time.textContent = formatTime(d.time);
    el.best.textContent = d.best == null ? '—' : formatTime(d.best);
    el.stall.classList.toggle('on', d.stallWarning);
    el.pullUp.classList.toggle('on', d.pullUp);
    this.drawHorizon(d.pitch, d.bank);

    // 实时气动遥测面板刷新
    if (this.telemetryVisible && d.telemetry) {
      const tele = d.telemetry;
      el.teleAoa.textContent = `${tele.aoaDeg >= 0 ? '+' : ''}${tele.aoaDeg.toFixed(1)}°`;
      el.teleAoa.classList.toggle('warn', tele.aoaDeg > 13 && tele.aoaDeg <= 17.2);
      el.teleAoa.classList.toggle('danger', tele.aoaDeg > 17.2);
      el.teleCl.textContent = tele.cl.toFixed(2);
      el.teleLift.textContent = `${tele.liftAcc.toFixed(1)} m/s²`;
      el.teleDrag.textContent = `${tele.dragAcc.toFixed(1)} m/s²`;
      el.teleFps.textContent = `${Math.round(tele.fps)}`;
    }

    // 实时航图雷达绘制
    if (this.radarVisible && d.radar) {
      this.drawMinimap(d.radar);
    }

    if (this.messageTimer > 0 && this.messageTimer !== Infinity) {
      this.messageTimer -= dt;
      if (this.messageTimer <= 0) this.clearMessage();
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) el.toast.classList.add('hidden');
    }
  }

  // 绘制实时航图雷达（地形底图 + 金环航标 + 导航虚线 + 飞机实时航向图标）
  drawMinimap({ pos, headingDeg, rings, activeIndex, finished, elapsed }) {
    const ctx = this.radarCtx;
    const s = this.radarSize;
    const half = WORLD_SIZE / 2;
    const toPx = (v) => THREE.MathUtils.clamp(((v + half) / WORLD_SIZE) * s, 4, s - 4);

    ctx.clearRect(0, 0, s, s);
    if (this.radarBase) ctx.drawImage(this.radarBase, 0, 0, s, s);

    const px = toPx(pos.x);
    const pz = toPx(pos.z);

    // 绘制引导虚线（指向当前目标金环，或全部通过后指向中央跑道）
    const targetPoint = !finished && rings[activeIndex] ? rings[activeIndex].position : RUNWAY;
    if (targetPoint) {
      const tx = toPx(targetPoint.x);
      const tz = toPx(targetPoint.z);
      ctx.save();
      ctx.strokeStyle = finished ? 'rgba(110, 231, 160, 0.8)' : 'rgba(255, 210, 63, 0.78)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(px, pz);
      ctx.lineTo(tx, tz);
      ctx.stroke();
      ctx.restore();
    }

    // 绘制 10 个航标环位置
    rings.forEach((ring, i) => {
      const rx = toPx(ring.position.x);
      const rz = toPx(ring.position.z);
      if (ring.passed) {
        ctx.fillStyle = 'rgba(110, 231, 160, 0.55)';
        ctx.beginPath();
        ctx.arc(rx, rz, 2.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (i === activeIndex && !finished) {
        const pulse = 5 + Math.sin(elapsed * 5) * 1.8;
        ctx.strokeStyle = 'rgba(255, 210, 63, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(rx, rz, pulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#ffd23f';
        ctx.beginPath();
        ctx.arc(rx, rz, 3.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(127, 227, 255, 0.7)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(rx, rz, 2.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    });

    // 绘制飞机三角形航向图标
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(headingDeg * DEG);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0c1420';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(5, 5.5);
    ctx.lineTo(0, 2.8);
    ctx.lineTo(-5, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 正北标识 N
    ctx.fillStyle = 'rgba(238, 245, 255, 0.85)';
    ctx.font = '700 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('N', s / 2, 4);
  }

  // 航空人工地平线姿态仪
  drawHorizon(pitch, bank) {
    const ctx = this.ctx;
    const s = this.size;
    const r = s / 2;
    const pxPerDeg = r / 32;
    ctx.clearRect(0, 0, s, s);

    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r - 1, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(r, r);
    ctx.rotate(-bank);
    const offset = (pitch / DEG) * pxPerDeg;
    ctx.fillStyle = '#3f86d8';
    ctx.fillRect(-s * 2, -s * 4 + offset, s * 4, s * 4);
    ctx.fillStyle = '#8c5b30';
    ctx.fillRect(-s * 2, offset, s * 4, s * 4);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-s * 2, offset);
    ctx.lineTo(s * 2, offset);
    ctx.stroke();

    ctx.lineWidth = 1.5;
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 9px Consolas, monospace';
    ctx.textBaseline = 'middle';
    for (let deg = -80; deg <= 80; deg += 10) {
      if (deg === 0) continue;
      const y = offset - deg * pxPerDeg;
      const half = deg % 20 === 0 ? 26 : 14;
      ctx.beginPath();
      ctx.moveTo(-half, y);
      ctx.lineTo(half, y);
      ctx.stroke();
      if (deg % 20 === 0) ctx.fillText(String(Math.abs(deg)), half + 4, y);
    }
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.moveTo(0, -r + 6);
    ctx.lineTo(-6, -r + 16);
    ctx.lineTo(6, -r + 16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(r, r);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
      const angle = a * DEG - Math.PI / 2;
      const inner = r - (a % 30 === 0 ? 14 : 9);
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * (r - 3), Math.sin(angle) * (r - 3));
      ctx.stroke();
    }
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-44, 0);
    ctx.lineTo(-16, 0);
    ctx.lineTo(-8, 8);
    ctx.moveTo(44, 0);
    ctx.lineTo(16, 0);
    ctx.lineTo(8, 8);
    ctx.stroke();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 屏幕内目标菱形框 / 屏幕外边缘引导箭头
  updateMarker(camera, target, label) {
    const { marker, markerArrow, markerLabel } = this.el;
    if (!target) {
      marker.classList.add('hidden');
      return;
    }
    marker.classList.remove('hidden');
    markerLabel.textContent = label;

    _view.copy(target).applyMatrix4(camera.matrixWorldInverse);
    let x = 0;
    let y = 0;
    let onScreen = false;
    if (_view.z < 0) {
      _ndc.copy(target).project(camera);
      x = _ndc.x;
      y = _ndc.y;
      onScreen = Math.abs(x) < 0.9 && Math.abs(y) < 0.82;
    }
    if (!onScreen) {
      const angle = Math.atan2(_view.y, _view.x);
      x = Math.cos(angle) * 0.86;
      y = Math.sin(angle) * 0.72;
      markerArrow.style.transform = `rotate(${-angle}rad)`;
    }
    marker.classList.toggle('edge', !onScreen);
    const px = (x * 0.5 + 0.5) * window.innerWidth;
    const py = (0.5 - y * 0.5) * window.innerHeight;
    marker.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
  }
}
