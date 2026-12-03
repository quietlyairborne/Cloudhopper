import * as THREE from 'three';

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
    };
    this.el.help.addEventListener('click', () => this.toggleHelp(false));

    this.horizon = $('horizon');
    this.size = 168;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.horizon.width = this.size * dpr;
    this.horizon.height = this.size * dpr;
    this.ctx = this.horizon.getContext('2d');
    this.ctx.scale(dpr, dpr);

    this.messageTimer = 0;
    this.toastTimer = 0;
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

  setAssist(on) {
    this.el.assist.textContent = on ? 'ASSIST' : 'NO ASSIST';
    this.el.assist.classList.toggle('off', !on);
  }

  setView(view) {
    this.el.view.textContent = view === 'cockpit' ? 'COCKPIT' : 'CHASE';
    this.toast(view === 'cockpit' ? 'Cockpit view' : 'Chase view');
  }

  // A big centred message. duration = Infinity keeps it until cleared.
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
    this.toastTimer = 1.6;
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

    if (this.messageTimer > 0 && this.messageTimer !== Infinity) {
      this.messageTimer -= dt;
      if (this.messageTimer <= 0) this.clearMessage();
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) el.toast.classList.add('hidden');
    }
  }

  // Artificial horizon: the sky/ground ball tilts and slides opposite to the plane.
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
    ctx.font = '600 9px "JetBrains Mono", monospace';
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

    // fixed parts: bank scale and the little aircraft symbol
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

  // A diamond over the next target, or an arrow at the screen edge pointing toward it.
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
