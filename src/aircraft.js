import * as THREE from 'three';
import { WATER_LEVEL } from './world.js';

// How far the bottom of the wheels sits below the plane's centre, in metres.
export const GEAR_HEIGHT = 1.35;

// ---- Flight model tuning ----------------------------------------------------
// Units are metres and seconds. Forces are stored as accelerations (m/s²).
const GRAVITY = 9.81;
const MAX_THRUST = 7.5;
const LIFT_K = 0.0096;
const CL0 = 0.25; // lift coefficient when the wing meets the air head-on
const CL_SLOPE = 4.5; // extra lift per radian of angle of attack
export const STALL_ANGLE = 0.3; // ~17°: past this the wing stops lifting properly
const CL_MAX = CL0 + CL_SLOPE * STALL_ANGLE;
const DRAG_BASE = 0.0013;
const DRAG_INDUCED = 0.0012; // lift isn't free: the harder the wing works, the more drag
const SIDE_FORCE = 0.006;
const PITCH_RATE = 1.5; // rad/s at full stick
const ROLL_RATE = 1.5;
const YAW_RATE = 0.5;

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

// How much lift the wing makes at a given angle of attack (radians).
function liftCoefficient(alpha) {
  if (alpha > STALL_ANGLE) return Math.max(CL_MAX - (alpha - STALL_ANGLE) * 3, 0);
  const negativeStall = CL0 - CL_SLOPE * STALL_ANGLE;
  if (alpha < -STALL_ANGLE) return Math.min(negativeStall + (-STALL_ANGLE - alpha) * 3, 0);
  return CL0 + CL_SLOPE * alpha;
}

// The plane's local axes: nose points down -Z, up is +Y, right wing is +X.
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
    this.alpha = 0; // angle of attack
    this.gForce = 1;
    this.airTime = 0;
    this.time = 0;
    this.assist = true; // beginner flight assist: limits bank angle and levels the wings
  }

  // heading is a compass heading in radians: 0 = north (-Z), π/2 = east (+X)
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
    this.mesh.visible = true;
  }

  getAxes(forward, up, right) {
    forward.set(0, 0, -1).applyQuaternion(this.quaternion);
    up.set(0, 1, 0).applyQuaternion(this.quaternion);
    right.set(1, 0, 0).applyQuaternion(this.quaternion);
  }

  // Advance the simulation by dt seconds. Returns an event object (crash, touchdown, takeoff) or null.
  step(dt, input, world) {
    if (this.crashed) return null;
    const q = this.quaternion;
    this.time += dt;
    this.throttle = clamp(this.throttle + input.throttle * dt * 0.6, 0, 1);

    // Airflow as seen from the plane: how far the nose points away from where we're actually going
    const speed = this.velocity.length();
    _local.copy(this.velocity).applyQuaternion(_inverse.copy(q).invert());
    this.alpha = speed > 2 ? Math.atan2(-_local.y, -_local.z) : 0; // angle of attack
    const beta = speed > 2 ? Math.atan2(_local.x, -_local.z) : 0; // sideslip
    this.stalled = !this.onGround && this.alpha > STALL_ANGLE;
    this.getAxes(_forward, _up, _right);

    // ---- Rotation: control inputs, plus the airframe's natural stability
    const authority = clamp((speed - 4) / 36, 0, 1); // controls need airflow to work

    // Stall protection: pulling back fades out as the wing nears its stall angle
    let pitchInput = input.pitch;
    if (pitchInput > 0 && !this.onGround) pitchInput *= clamp((STALL_ANGLE - this.alpha) / 0.08, 0, 1);

    // Flight assist: rolling further fades out past ~60° of bank, so you can't flip over by accident
    const bank = Math.atan2(-_right.y, _up.y); // + = right wing down
    let rollInput = input.roll;
    if (this.assist && !this.onGround) {
      const limit = 1.05;
      if (rollInput > 0 && bank > 0) rollInput *= clamp((limit - bank) / 0.25, 0, 1);
      if (rollInput < 0 && bank < 0) rollInput *= clamp((limit + bank) / 0.25, 0, 1);
    }

    let pitchRate = pitchInput * PITCH_RATE * authority; // + = nose up
    let rollRate = -rollInput * ROLL_RATE * authority; // + = roll left
    let yawRate = -input.yaw * YAW_RATE * authority; // + = nose left

    if (this.onGround) {
      // nose-wheel steering with either the rudder or the roll keys
      const steer = Math.abs(input.yaw) > 0.01 ? input.yaw : input.roll;
      yawRate -= steer * 0.7 * clamp(speed / 6, 0, 1);
      rollRate = 0;
    } else if (speed > 2) {
      // Like an arrow, the plane wants to point into the airflow. It's trimmed so that,
      // hands off, the wing makes just enough lift to fly straight — and when banked,
      // enough extra lift for a level turn (a flight assist that makes A/D alone turn the plane).
      const stability = clamp(speed / 25, 0, 1.3);
      const cosPitch = Math.sqrt(Math.max(1 - _forward.y * _forward.y, 0.0001));
      const cosBank = _up.y / cosPitch;
      let neededLift = cosBank > 0 ? (GRAVITY * cosPitch) / Math.max(cosBank, 0.5) : 0;
      if (this.assist && Math.abs(input.pitch) < 0.05 && cosBank > 0) {
        // assist: hands off the stick, the flight path slowly levels out
        const climbAngle = Math.asin(clamp(this.velocity.y / speed, -1, 1));
        neededLift += GRAVITY * clamp(-climbAngle, -0.4, 0.4);
      }
      const trimLift = neededLift / (LIFT_K * speed * speed);
      const trimAlpha = clamp((trimLift - CL0) / CL_SLOPE, -0.08, 0.22);
      pitchRate -= (this.alpha - trimAlpha) * 5.5 * stability;
      yawRate -= beta * 4 * stability;
      // when the roll keys are released, the wings slowly level (firmly if the assist is on and we're past its limit)
      if (Math.abs(input.roll) < 0.05) {
        if (this.assist) rollRate += clamp(bank * (Math.abs(bank) > 1.25 ? 0.8 : 0.15), -1, 1) * stability;
        else if (_up.y > 0.3) rollRate -= _right.y * 0.1 * stability;
      }
      if (this.stalled) {
        pitchRate -= 0.7; // the nose drops...
        rollRate += Math.sin(this.time * 2.7) * 0.8; // ...and a wing wobbles
      }
    }

    q.multiply(_turn.setFromAxisAngle(AXIS_X, pitchRate * dt));
    q.multiply(_turn.setFromAxisAngle(AXIS_Z, rollRate * dt));
    q.multiply(_turn.setFromAxisAngle(AXIS_Y, yawRate * dt));
    q.normalize();
    this.getAxes(_forward, _up, _right);

    // ---- Forces: gravity, thrust, lift, drag
    const acc = _acc.set(0, -GRAVITY, 0).addScaledVector(_forward, this.throttle * MAX_THRUST);
    if (speed > 0.5) {
      _airflow.copy(this.velocity).divideScalar(speed);
      const dynamic = speed * speed;
      const cl = liftCoefficient(this.alpha);
      // lift acts at right angles to the direction of travel
      _liftDir.crossVectors(_right, _airflow);
      if (_liftDir.lengthSq() > 1e-6) acc.addScaledVector(_liftDir.normalize(), cl * LIFT_K * dynamic);
      acc.addScaledVector(_airflow, -(DRAG_BASE + DRAG_INDUCED * cl * cl) * dynamic);
      acc.addScaledVector(_right, -Math.sin(beta) * SIDE_FORCE * dynamic);
    }
    const load = (acc.dot(_up) + GRAVITY * _up.y) / GRAVITY;
    this.gForce += (load - this.gForce) * 0.05;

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

    // ---- The wheels (or something else!) touched the ground
    if (terrain < WATER_LEVEL) return this.crash('You ditched in the water', true);
    this.getAxes(_forward, _up, _right);
    const flat = world.flatnessAt(pos.x, pos.z) > 0.93;
    const sinkRate = -this.velocity.y;

    if (!this.onGround) {
      if (!flat) return this.crash('You flew into the side of a hill');
      if (sinkRate > 7) return this.crash('You hit the ground too hard');
      if (Math.abs(_right.y) > 0.3) return this.crash('A wingtip hit the ground');
      if (_forward.y < -0.12 || _forward.y > 0.45) return this.crash('You hit the ground at a bad angle');
    } else if (!flat) {
      return this.crash('You rolled into rough terrain');
    }

    const firstContact = !this.onGround;
    const airTime = this.airTime;
    this.onGround = true;
    this.airTime = 0;
    this.stalled = false;
    this.gForce += (1 - this.gForce) * 0.1; // the ground holds us up: 1 g

    // Sit on the wheels: wings level, nose between flat and the tail-strike limit
    const heading = Math.atan2(-_forward.x, -_forward.z);
    let pitch = clamp(Math.asin(clamp(_forward.y, -1, 1)), 0, 0.2);
    if (input.pitch < 0.1) pitch = Math.max(0, pitch - 0.3 * dt); // the nose settles back down
    this.quaternion.setFromEuler(_euler.set(pitch, heading, 0, 'YXZ'));
    pos.y = surface + GEAR_HEIGHT;
    if (this.velocity.y < 0) this.velocity.y = 0;

    // Wheels roll along the heading and don't slide sideways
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

  crash(reason, water = false) {
    this.crashed = true;
    this.stalled = false;
    return { type: 'crash', reason, water };
  }

  // Copy the simulation state onto the 3D model and animate the moving parts.
  updateVisuals(dt, input) {
    this.mesh.position.copy(this.position);
    this.mesh.quaternion.copy(this.quaternion);
    const { propeller, propDisc, ailerons, elevator, rudder } = this.parts;
    propeller.rotation.z += (this.crashed ? 0 : 12 + this.throttle * 60) * dt;
    propDisc.material.opacity = this.crashed ? 0 : 0.05 + this.throttle * 0.15;
    for (const { hinge, side } of ailerons) hinge.rotation.x = -input.roll * 0.35 * side;
    elevator.rotation.x = -input.pitch * 0.35;
    rudder.rotation.y = input.yaw * 0.4;
  }
}

// ---- The 3D model, built from simple shapes ----------------------------------
function buildModel() {
  const group = new THREE.Group();
  const material = (color, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, flatShading: true, ...extra });
  const white = material('#f3f1ea');
  const red = material('#d6332b');
  const dark = material('#2b2e35', { roughness: 0.8 });
  const metal = material('#d9dde2', { roughness: 0.3, metalness: 0.6 });
  const glass = material('#1d3247', { roughness: 0.15, metalness: 0.6 });

  const add = (geometry, mat, x = 0, y = 0, z = 0, parent = group) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  // A lathe spins a 2D outline around an axis; we then lay it along the plane's length.
  const lathe = (points) =>
    new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 10).rotateX(Math.PI / 2);

  // Fuselage: red nose cowling + white body
  add(lathe([[0, -3.7], [0.34, -3.6], [0.64, -3.2], [0.8, -2.4]]), red);
  add(lathe([[0.8, -2.4], [0.82, -1.0], [0.72, 0.6], [0.46, 2.2], [0.22, 3.5], [0, 3.75]]), white);
  const canopy = add(new THREE.SphereGeometry(1, 14, 8), glass, 0, 0.62, -1.0);
  canopy.scale.set(0.56, 0.52, 1.25);

  // Wings (with a little upward "dihedral" angle) and ailerons hinged at the trailing edge
  const ailerons = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 0.55, -0.34, -0.75);
    wing.rotation.z = side * 0.06;
    group.add(wing);
    add(new THREE.BoxGeometry(4.9, 0.16, 1.4), white, side * 2.45, 0, 0, wing);
    add(new THREE.BoxGeometry(0.45, 0.17, 1.75), red, side * 5.12, 0, 0.17, wing);
    add(new THREE.BoxGeometry(2.5, 0.08, 0.34), white, side * 1.3, 0, 0.88, wing); // flap
    const hinge = new THREE.Group();
    hinge.position.set(side * 3.75, 0, 0.71);
    wing.add(hinge);
    add(new THREE.BoxGeometry(2.2, 0.08, 0.34), red, 0, 0, 0.17, hinge);
    ailerons.push({ hinge, side });
  }

  // Tail: horizontal stabiliser + elevator, fin + rudder
  add(new THREE.BoxGeometry(3.4, 0.1, 0.75), white, 0, 0.12, 3.05);
  const elevator = new THREE.Group();
  elevator.position.set(0, 0.12, 3.43);
  group.add(elevator);
  add(new THREE.BoxGeometry(3.4, 0.07, 0.4), red, 0, 0, 0.2, elevator);

  const fin = new THREE.Group();
  fin.position.set(0, 0.25, 3.0);
  fin.rotation.x = 0.3;
  group.add(fin);
  add(new THREE.BoxGeometry(0.1, 1.5, 1.0), white, 0, 0.75, 0, fin);
  const rudder = new THREE.Group();
  rudder.position.set(0, 0.75, 0.5);
  fin.add(rudder);
  add(new THREE.BoxGeometry(0.08, 1.4, 0.4), red, 0, 0, 0.2, rudder);

  // Propeller: spinner, blade and a faint blur disc that shows when it spins fast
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

  // Landing gear
  const wheel = new THREE.CylinderGeometry(0.32, 0.32, 0.2, 12).rotateZ(Math.PI / 2);
  for (const [x, z] of [[-1.5, -0.6], [1.5, -0.6], [0, -2.7]]) {
    add(wheel, dark, x, -1.03, z);
    add(new THREE.BoxGeometry(0.1, 0.8, 0.12), metal, x, -0.62, z);
  }

  return { group, canopy, propeller, propDisc, ailerons, elevator, rudder };
}
