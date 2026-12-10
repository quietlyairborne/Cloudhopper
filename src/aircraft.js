/**
 * 飞行器三维建模与 120Hz 空气动力学物理模块（src/aircraft.js）
 * V2.0 升级：新增多机型气动参数与外观涂装预设（教练机 / 喷气机 / 滑翔机），
 * 并对外输出实时攻角、升力系数、升阻力加速度供气动遥测 HUD 展示。
 */
import * as THREE from 'three';
import { WATER_LEVEL } from './world.js';

// 起落架轮胎底部距机身中心的垂直高度（米）
export const GEAR_HEIGHT = 1.35;

// 通用物理常量（国际单位制：米、秒、加速度 m/s²）
const GRAVITY = 9.81;
const CL0 = 0.25; // 零攻角基础升力系数
const CL_SLOPE = 4.5; // 线性区升力斜率（每弧度攻角）
export const STALL_ANGLE = 0.3; // 临界失速攻角 ~17.2°
const CL_MAX = CL0 + CL_SLOPE * STALL_ANGLE;
const SIDE_FORCE = 0.006;

// 多机型气动与外观配置表（按 V 键或在主菜单切换）
export const AIRCRAFT_PRESET_ORDER = ['trainer', 'jet', 'glider'];
export const AIRCRAFT_PRESETS = {
  trainer: {
    id: 'trainer',
    nameKey: 'plane_trainer_name',
    tagKey: 'plane_trainer_tag',
    maxThrust: 7.5,
    liftK: 0.0096,
    dragBase: 0.0013,
    dragInduced: 0.0012,
    pitchRate: 1.5,
    rollRate: 1.5,
    yawRate: 0.5,
    wingSpanScale: 1.0,
    wingSweep: 0.0,
    hasPropeller: true,
    hasAfterburner: false,
    bodyColor: '#f3f1ea',
    accentColor: '#d6332b',
    canopyColor: '#1d3247',
  },
  jet: {
    id: 'jet',
    nameKey: 'plane_jet_name',
    tagKey: 'plane_jet_tag',
    maxThrust: 13.8,
    liftK: 0.0088,
    dragBase: 0.00102,
    dragInduced: 0.00095,
    pitchRate: 1.9,
    rollRate: 2.35,
    yawRate: 0.6,
    wingSpanScale: 0.82,
    wingSweep: 0.24,
    hasPropeller: false,
    hasAfterburner: true,
    bodyColor: '#e2e8f0',
    accentColor: '#2563eb',
    canopyColor: '#0f172a',
  },
  glider: {
    id: 'glider',
    nameKey: 'plane_glider_name',
    tagKey: 'plane_glider_tag',
    maxThrust: 4.8,
    liftK: 0.0138,
    dragBase: 0.00068,
    dragInduced: 0.00072,
    pitchRate: 1.25,
    rollRate: 1.15,
    yawRate: 0.55,
    wingSpanScale: 1.46,
    wingSweep: 0.0,
    hasPropeller: true,
    hasAfterburner: false,
    bodyColor: '#f8fafc',
    accentColor: '#10b981',
    canopyColor: '#134e4a',
  },
};

const { clamp } = THREE.MathUtils;
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _local = new THREE.Vector3();
const _airflow = new THREE.Vector3();
const _liftDir = new THREE.Vector3();
const _acc = new THREE.Vector3();
const _inverse = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _euler = new THREE.Euler();

// 计算给定攻角 alpha（弧度）下的机翼升力系数 C_L(α)
export function liftCoefficient(alpha) {
  if (alpha > STALL_ANGLE) return Math.max(CL_MAX - (alpha - STALL_ANGLE) * 3, 0);
  const negativeStall = CL0 - CL_SLOPE * STALL_ANGLE;
  if (alpha < -STALL_ANGLE) return Math.min(negativeStall + (-STALL_ANGLE - alpha) * 3, 0);
  return CL0 + CL_SLOPE * alpha;
}

// 机身局部坐标系：机头指向 -Z，机身正上方为 +Y，右翼指向 +X
export class Aircraft {
  constructor(scene) {
    this.parts = buildModel();
    this.mesh = this.parts.group;
    scene.add(this.mesh);

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    this.throttle = 0;
    this.onGround = false;
    this.crashed = false;
    this.stalled = false;
    this.alpha = 0; // 攻角（弧度）
    this.gForce = 1;
    this.airTime = 0;
    this.time = 0;
    this.assist = true; // 新手飞行辅助：限制最大坡度并自动改平

    // 实时气动遥测缓存（供左上角遥测面板展示）
    this.lastCl = CL0;
    this.lastLiftAcc = 0;
    this.lastDragAcc = 0;

    this.presetId = 'trainer';
    this.preset = AIRCRAFT_PRESETS.trainer;
    this.setPreset('trainer');
  }

  // 切换机型：实时更新气动参数与 3D 机身涂装/翼展/尾喷特效
  setPreset(presetId) {
    const preset = AIRCRAFT_PRESETS[presetId] || AIRCRAFT_PRESETS.trainer;
    this.presetId = preset.id;
    this.preset = preset;

    const { bodyMat, accentMat, canopyMat, wings, propeller, jetExhaust } = this.parts;
    bodyMat.color.set(preset.bodyColor);
    accentMat.color.set(preset.accentColor);
    canopyMat.color.set(preset.canopyColor);

    for (const { group, side } of wings) {
      group.scale.x = preset.wingSpanScale;
      group.rotation.y = -side * preset.wingSweep;
    }
    propeller.visible = preset.hasPropeller;
    jetExhaust.visible = preset.hasAfterburner;
    return preset;
  }

  cyclePreset() {
    const idx = AIRCRAFT_PRESET_ORDER.indexOf(this.presetId);
    const next = AIRCRAFT_PRESET_ORDER[(idx + 1) % AIRCRAFT_PRESET_ORDER.length];
    return this.setPreset(next);
  }

  // heading 为罗盘航向（弧度）：0 = 正北(-Z)，π/2 = 正东(+X)
  reset({ position, heading = 0, speed = 0, throttle = 0, onGround = false }) {
    this.position.copy(position);
    this.quaternion.setFromEuler(_euler.set(0, -heading, 0, 'YXZ'));
    this.velocity.set(0, 0, -speed).applyQuaternion(this.quaternion);
    this.throttle = throttle;
    this.onGround = onGround;
    this.crashed = false;
    this.stalled = false;
    this.alpha = 0;
    this.gForce = 1;
    this.airTime = 0;
    this.lastCl = CL0;
    this.lastLiftAcc = 0;
    this.lastDragAcc = 0;
    this.mesh.visible = true;
  }

  getAxes(forward, up, right) {
    forward.set(0, 0, -1).applyQuaternion(this.quaternion);
    up.set(0, 1, 0).applyQuaternion(this.quaternion);
    right.set(1, 0, 0).applyQuaternion(this.quaternion);
  }

  // 单步物理推进（固定 dt = 1/120 s），返回 takeoff / touchdown / crash 事件或 null
  step(dt, input, world) {
    if (this.crashed) return null;
    const p = this.preset;
    const q = this.quaternion;
    this.time += dt;
    this.throttle = clamp(this.throttle + input.throttle * dt * 0.6, 0, 1);

    // 1. 将世界速度变换至机身局部坐标系，求解攻角 alpha 与侧滑角 beta
    const speed = this.velocity.length();
    _local.copy(this.velocity).applyQuaternion(_inverse.copy(q).invert());
    this.alpha = speed > 2 ? Math.atan2(-_local.y, -_local.z) : 0;
    const beta = speed > 2 ? Math.atan2(_local.x, -_local.z) : 0;
    this.stalled = !this.onGround && this.alpha > STALL_ANGLE;
    this.getAxes(_forward, _up, _right);

    // 2. 姿态旋转：舵面效率随空速缩放 + 气动静稳定配平 + 新手飞行辅助
    const authority = clamp((speed - 4) / 36, 0, 1);

    let pitchInput = input.pitch;
    if (pitchInput > 0 && !this.onGround) pitchInput *= clamp((STALL_ANGLE - this.alpha) / 0.08, 0, 1);

    const bank = Math.atan2(-_right.y, _up.y);
    let rollInput = input.roll;
    if (this.assist && !this.onGround) {
      const limit = 1.05; // 辅助模式坡度上限约 60°
      if (rollInput > 0 && bank > 0) rollInput *= clamp((limit - bank) / 0.25, 0, 1);
      if (rollInput < 0 && bank < 0) rollInput *= clamp((limit + bank) / 0.25, 0, 1);
    }

    let pitchRate = pitchInput * p.pitchRate * authority;
    let rollRate = -rollInput * p.rollRate * authority;
    let yawRate = -input.yaw * p.yawRate * authority;

    if (this.onGround) {
      const steer = Math.abs(input.yaw) > 0.01 ? input.yaw : input.roll;
      yawRate -= steer * 0.7 * clamp(speed / 6, 0, 1);
      rollRate = 0;
    } else if (speed > 2) {
      const stability = clamp(speed / 25, 0, 1.3);
      const cosPitch = Math.sqrt(Math.max(1 - _forward.y * _forward.y, 0.0001));
      const cosBank = _up.y / cosPitch;
      let neededLift = cosBank > 0 ? (GRAVITY * cosPitch) / Math.max(cosBank, 0.5) : 0;
      if (this.assist && Math.abs(input.pitch) < 0.05 && cosBank > 0) {
        const climbAngle = Math.asin(clamp(this.velocity.y / speed, -1, 1));
        neededLift += GRAVITY * clamp(-climbAngle, -0.4, 0.4);
      }
      const trimLift = neededLift / (p.liftK * speed * speed);
      const trimAlpha = clamp((trimLift - CL0) / CL_SLOPE, -0.08, 0.22);
      pitchRate -= (this.alpha - trimAlpha) * 5.5 * stability;
      yawRate -= beta * 4 * stability;
      if (Math.abs(input.roll) < 0.05) {
        if (this.assist) rollRate += clamp(bank * (Math.abs(bank) > 1.25 ? 0.8 : 0.15), -1, 1) * stability;
        else if (_up.y > 0.3) rollRate -= _right.y * 0.1 * stability;
      }
      if (this.stalled) {
        pitchRate -= 0.7; // 失速自动低头
        rollRate += Math.sin(this.time * 2.7) * 0.8; // 机翼失速抖动
      }
    }

    q.multiply(_turn.setFromAxisAngle(AXIS_X, pitchRate * dt));
    q.multiply(_turn.setFromAxisAngle(AXIS_Z, rollRate * dt));
    q.multiply(_turn.setFromAxisAngle(AXIS_Y, yawRate * dt));
    q.normalize();
    this.getAxes(_forward, _up, _right);

    // 3. 四力合成：重力、发动机推力、垂直气流的升力与总阻力
    const acc = _acc.set(0, -GRAVITY, 0).addScaledVector(_forward, this.throttle * p.maxThrust);
    if (speed > 0.5) {
      _airflow.copy(this.velocity).divideScalar(speed);
      const dynamic = speed * speed;
      const cl = liftCoefficient(this.alpha);
      const liftMag = cl * p.liftK * dynamic;
      const dragMag = (p.dragBase + p.dragInduced * cl * cl) * dynamic;
      this.lastCl = cl;
      this.lastLiftAcc = liftMag;
      this.lastDragAcc = dragMag;

      _liftDir.crossVectors(_right, _airflow);
      if (_liftDir.lengthSq() > 1e-6) acc.addScaledVector(_liftDir.normalize(), liftMag);
      acc.addScaledVector(_airflow, -dragMag);
      acc.addScaledVector(_right, -Math.sin(beta) * SIDE_FORCE * dynamic);
    } else {
      this.lastCl = CL0;
      this.lastLiftAcc = 0;
      this.lastDragAcc = 0;
    }

    const load = (acc.dot(_up) + GRAVITY * _up.y) / GRAVITY;
    this.gForce += (load - this.gForce) * 0.05;

    // 4. 半隐式欧拉积分更新速度与空间坐标
    this.velocity.addScaledVector(acc, dt);
    this.position.addScaledVector(this.velocity, dt);
    return this.handleGround(dt, input, world);
  }

  handleGround(dt, input, world) {
    const pos = this.position;
    const terrain = world.heightAt(pos.x, pos.z);
    const surface = Math.max(terrain, WATER_LEVEL);

    if (pos.y - GEAR_HEIGHT > surface + 0.01) {
      this.airTime += dt;
      if (this.onGround) {
        this.onGround = false;
        return { type: 'takeoff' };
      }
      return null;
    }

    // 接地判定：水面、山坡、过大下沉率或滚转角均视为坠毁
    if (terrain < WATER_LEVEL) return this.crash('crashWater', true);
    this.getAxes(_forward, _up, _right);
    const flat = world.flatnessAt(pos.x, pos.z) > 0.93;
    const sinkRate = -this.velocity.y;

    if (!this.onGround) {
      if (!flat) return this.crash('crashHill');
      if (sinkRate > 7) return this.crash('crashHard');
      if (Math.abs(_right.y) > 0.3) return this.crash('crashWing');
      if (_forward.y < -0.12 || _forward.y > 0.45) return this.crash('crashAngle');
    } else if (!flat) {
      return this.crash('crashRough');
    }

    const firstContact = !this.onGround;
    const airTime = this.airTime;
    this.onGround = true;
    this.airTime = 0;
    this.stalled = false;
    this.gForce += (1 - this.gForce) * 0.1;

    const heading = Math.atan2(-_forward.x, -_forward.z);
    let pitch = clamp(Math.asin(clamp(_forward.y, -1, 1)), 0, 0.2);
    if (input.pitch < 0.1) pitch = Math.max(0, pitch - 0.3 * dt);
    this.quaternion.setFromEuler(_euler.set(pitch, heading, 0, 'YXZ'));
    pos.y = surface + GEAR_HEIGHT;
    if (this.velocity.y < 0) this.velocity.y = 0;

    // 机轮沿航向滚动并施加滚动阻尼与刹车制动力
    const hx = -Math.sin(heading);
    const hz = -Math.cos(heading);
    let along = this.velocity.x * hx + this.velocity.z * hz;
    const friction = 0.35 + input.brake * 6;
    along = Math.sign(along) * Math.max(Math.abs(along) - friction * dt, 0);
    this.velocity.x = hx * along;
    this.velocity.z = hz * along;

    if (firstContact) return { type: 'touchdown', sinkRate, airTime, onRunway: world.isOnRunway(pos.x, pos.z) };
    return null;
  }

  crash(reasonKey, water = false) {
    this.crashed = true;
    this.stalled = false;
    return { type: 'crash', reasonKey, water };
  }

  // 同步仿真状态至三维模型，驱动螺旋桨、尾焰及副翼/升降舵/方向舵偏转动画
  updateVisuals(dt, input) {
    this.mesh.position.copy(this.position);
    this.mesh.quaternion.copy(this.quaternion);
    const { propeller, propDisc, afterburner, ailerons, elevator, rudder } = this.parts;

    if (this.preset.hasPropeller) {
      propeller.rotation.z += (this.crashed ? 0 : 12 + this.throttle * 60) * dt;
      propDisc.material.opacity = this.crashed ? 0 : 0.05 + this.throttle * 0.15;
    }
    if (this.preset.hasAfterburner) {
      const flicker = 0.88 + Math.sin(this.time * 48) * 0.12;
      const power = this.crashed ? 0 : this.throttle;
      afterburner.visible = power > 0.08;
      afterburner.scale.set(0.75 + power * 0.35, 0.4 + power * 1.9 * flicker, 0.75 + power * 0.35);
      afterburner.material.opacity = clamp(0.25 + power * 0.65, 0, 0.92);
    }

    for (const { hinge, side } of ailerons) hinge.rotation.x = -input.roll * 0.35 * side;
    elevator.rotation.x = -input.pitch * 0.35;
    rudder.rotation.y = input.yaw * 0.4;
  }
}

// ---- 由基础几何体组装低多边形飞机三维模型 ----------------------------------
function buildModel() {
  const group = new THREE.Group();
  const material = (color, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, flatShading: true, ...extra });
  const bodyMat = material('#f3f1ea');
  const accentMat = material('#d6332b');
  const dark = material('#2b2e35', { roughness: 0.8 });
  const metal = material('#d9dde2', { roughness: 0.3, metalness: 0.6 });
  const canopyMat = material('#1d3247', { roughness: 0.15, metalness: 0.6 });

  const add = (geometry, mat, x = 0, y = 0, z = 0, parent = group) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const lathe = (points) =>
    new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 10).rotateX(Math.PI / 2);

  // 机身：彩色机头整流罩 + 机身主体 + 座舱盖
  add(lathe([[0, -3.7], [0.34, -3.6], [0.64, -3.2], [0.8, -2.4]]), accentMat);
  add(lathe([[0.8, -2.4], [0.82, -1.0], [0.72, 0.6], [0.46, 2.2], [0.22, 3.5], [0, 3.75]]), bodyMat);
  const canopy = add(new THREE.SphereGeometry(1, 14, 8), canopyMat, 0, 0.62, -1.0);
  canopy.scale.set(0.56, 0.52, 1.25);

  // 主翼（带微上反角）与可动副翼
  const wings = [];
  const ailerons = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 0.55, -0.34, -0.75);
    wing.rotation.z = side * 0.06;
    group.add(wing);
    add(new THREE.BoxGeometry(4.9, 0.16, 1.4), bodyMat, side * 2.45, 0, 0, wing);
    add(new THREE.BoxGeometry(0.45, 0.17, 1.75), accentMat, side * 5.12, 0, 0.17, wing);
    add(new THREE.BoxGeometry(2.5, 0.08, 0.34), bodyMat, side * 1.3, 0, 0.88, wing);
    const hinge = new THREE.Group();
    hinge.position.set(side * 3.75, 0, 0.71);
    wing.add(hinge);
    add(new THREE.BoxGeometry(2.2, 0.08, 0.34), accentMat, 0, 0, 0.17, hinge);
    wings.push({ group: wing, side });
    ailerons.push({ hinge, side });
  }

  // 尾翼：水平安定面 + 升降舵，垂直尾翼 + 方向舵
  add(new THREE.BoxGeometry(3.4, 0.1, 0.75), bodyMat, 0, 0.12, 3.05);
  const elevator = new THREE.Group();
  elevator.position.set(0, 0.12, 3.43);
  group.add(elevator);
  add(new THREE.BoxGeometry(3.4, 0.07, 0.4), accentMat, 0, 0, 0.2, elevator);

  const fin = new THREE.Group();
  fin.position.set(0, 0.25, 3.0);
  fin.rotation.x = 0.3;
  group.add(fin);
  add(new THREE.BoxGeometry(0.1, 1.5, 1.0), bodyMat, 0, 0.75, 0, fin);
  const rudder = new THREE.Group();
  rudder.position.set(0, 0.75, 0.5);
  fin.add(rudder);
  add(new THREE.BoxGeometry(0.08, 1.4, 0.4), accentMat, 0, 0, 0.2, rudder);

  // 螺旋桨组件（教练机 / 滑翔机显示）
  const propeller = new THREE.Group();
  propeller.position.set(0, 0, -3.78);
  group.add(propeller);
  add(new THREE.ConeGeometry(0.3, 0.6, 10).rotateX(-Math.PI / 2), metal, 0, 0, -0.15, propeller);
  const blade = add(new THREE.BoxGeometry(0.18, 2.3, 0.06), dark, 0, 0, 0, propeller);
  blade.rotation.y = 0.25;
  const propDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1.15, 32),
    new THREE.MeshBasicMaterial({ color: '#1a1a1a', transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }),
  );
  propeller.add(propDisc);

  // 喷气尾喷口与加力尾焰组件（雷鹰喷气机显示）
  const jetExhaust = new THREE.Group();
  jetExhaust.position.set(0, 0, 3.65);
  jetExhaust.visible = false;
  group.add(jetExhaust);
  add(new THREE.CylinderGeometry(0.28, 0.36, 0.55, 12).rotateX(Math.PI / 2), dark, 0, 0, 0.15, jetExhaust);
  const afterburner = new THREE.Mesh(
    new THREE.ConeGeometry(0.26, 2.1, 10).translate(0, 1.05, 0).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: '#ff8a1f',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  afterburner.position.set(0, 0, 0.35);
  jetExhaust.add(afterburner);

  // 前三点式起落架
  const wheel = new THREE.CylinderGeometry(0.32, 0.32, 0.2, 12).rotateZ(Math.PI / 2);
  for (const [x, z] of [[-1.5, -0.6], [1.5, -0.6], [0, -2.7]]) {
    add(wheel, dark, x, -1.03, z);
    add(new THREE.BoxGeometry(0.1, 0.8, 0.12), metal, x, -0.62, z);
  }

  return {
    group,
    canopy,
    bodyMat,
    accentMat,
    canopyMat,
    wings,
    propeller,
    propDisc,
    jetExhaust,
    afterburner,
    ailerons,
    elevator,
    rudder,
  };
}
