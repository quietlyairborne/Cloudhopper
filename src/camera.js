/**
 * 多视角镜头控制模块（src/camera.js）
 * 支持追尾视角（带速度动态 FOV 与防穿地钳位）、第一人称驾驶舱视角、主菜单与坠机环绕视角。
 */
import * as THREE from 'three';

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const COCKPIT_EYE = new THREE.Vector3(0, 1.35, -0.9); // pilot's eye, in the plane's local space
const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _desired = new THREE.Vector3();
const _look = new THREE.Vector3();
const _mixedUp = new THREE.Vector3();

export class CameraRig {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.view = 'chase';
    this.offset = new THREE.Vector3(0, 5, 18); // chase camera position relative to the plane
    this.smoothUp = new THREE.Vector3(0, 1, 0);
    this.orbitAngle = 0.7;
    this.focus = new THREE.Vector3();
  }

  toggleView() {
    this.view = this.view === 'chase' ? 'cockpit' : 'chase';
    return this.view;
  }

  snap(aircraft) {
    this.update(0, aircraft, 'flying', true);
  }

  crashAt(position) {
    this.focus.copy(position);
    const cam = this.camera.position;
    this.orbitAngle = Math.atan2(cam.x - position.x, cam.z - position.z);
  }

  update(dt, aircraft, mode, instant = false) {
    const cam = this.camera;
    // in the cockpit, hide the canopy so we don't look through its tinted glass
    aircraft.parts.canopy.visible = !(mode === 'flying' && this.view === 'cockpit');
    if (mode === 'menu') {
      this.orbit(dt, aircraft.position, 26, 6);
      this.setFov(55, dt, instant);
      return;
    }
    if (mode === 'crashed') {
      this.orbit(dt, this.focus, 48, 20);
      this.setFov(55, dt, instant);
      return;
    }

    aircraft.getAxes(_forward, _up, _right);
    const speed = aircraft.velocity.length();
    const k = instant ? 1 : 1 - Math.exp(-dt * 4);

    // the chase offset keeps updating even in the cockpit, so switching back is seamless
    _mixedUp.copy(_up).lerp(WORLD_UP, 0.35).normalize();
    _desired.copy(_forward).multiplyScalar(-(16 + speed * 0.04)).addScaledVector(_mixedUp, 4.2);
    this.offset.lerp(_desired, k);
    this.smoothUp.lerp(_up, instant ? 1 : 1 - Math.exp(-dt * 3)).normalize();

    if (this.view === 'cockpit') {
      cam.position.copy(COCKPIT_EYE).applyQuaternion(aircraft.quaternion).add(aircraft.position);
      cam.quaternion.copy(aircraft.quaternion);
    } else {
      cam.position.copy(aircraft.position).add(this.offset);
      const ground = Math.max(this.world.heightAt(cam.position.x, cam.position.z), 0) + 1.5;
      if (cam.position.y < ground) cam.position.y = ground;
      cam.up.copy(this.smoothUp);
      _look.copy(aircraft.position).addScaledVector(_forward, 10).addScaledVector(_up, 1.5);
      cam.lookAt(_look);
    }

    // widen the field of view a little at high speed for a sense of rush
    const rush = THREE.MathUtils.clamp((speed - 30) / 50, 0, 1);
    this.setFov(60 + rush * 12, dt, instant);
  }

  orbit(dt, target, radius, height) {
    const cam = this.camera;
    this.orbitAngle += dt * 0.15;
    cam.position.set(
      target.x + Math.sin(this.orbitAngle) * radius,
      target.y + height,
      target.z + Math.cos(this.orbitAngle) * radius,
    );
    const ground = Math.max(this.world.heightAt(cam.position.x, cam.position.z), 0) + 2;
    cam.position.y = Math.max(cam.position.y, ground);
    cam.up.copy(WORLD_UP);
    this.smoothUp.copy(WORLD_UP);
    cam.lookAt(target.x, target.y + 1, target.z);
  }

  setFov(target, dt, instant) {
    const cam = this.camera;
    const next = instant ? target : cam.fov + (target - cam.fov) * (1 - Math.exp(-dt * 2));
    if (Math.abs(next - cam.fov) > 0.01) {
      cam.fov = next;
      cam.updateProjectionMatrix();
    }
  }
}
