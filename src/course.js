/**
 * 环岛金环航线规划与连续穿环判定模块（src/course.js）
 * 通过射线与环面法向量点积符号变化，精确检测高速运动下两帧之间的穿环交点，防止漏判。
 */
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { RUNWAY, WATER_LEVEL } from './world.js';

const RING_RADIUS = 16;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _hit = new THREE.Vector3();

// A loop of rings around the island. Fly through them in order.
export class RingCourse {
  constructor(scene, world, count = 10, seed = 99) {
    this.world = world;
    this.random = mulberry32(seed);
    this.rings = [];
    this.index = 0;

    const geometry = new THREE.TorusGeometry(RING_RADIUS, 1.2, 10, 48);
    const points = this.planRoute(count);
    const start = new THREE.Vector3(RUNWAY.x, RUNWAY.height, RUNWAY.z);
    points.forEach((position, i) => {
      // each ring faces along the path from the previous point to the next one
      const previous = i === 0 ? start : points[i - 1];
      const next = i === count - 1 ? position.clone().multiplyScalar(2).sub(previous) : points[i + 1];
      const normal = next.clone().sub(previous).setY(0).normalize();
      const material = new THREE.MeshStandardMaterial({
        color: '#ffd23f',
        emissive: '#ffae00',
        emissiveIntensity: 0.6,
        roughness: 0.35,
        metalness: 0.2,
        transparent: true,
        fog: false, // stay visible from far away
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(position);
      mesh.lookAt(position.clone().add(normal));
      scene.add(mesh);
      this.rings.push({ mesh, position, normal, passed: false, pop: 0 });
    });
    this.refresh();
  }

  get count() {
    return this.rings.length;
  }

  get activeTarget() {
    return this.rings[this.index]?.position ?? null;
  }

  planRoute(count) {
    const points = [];
    // the first ring is straight ahead off the end of the runway
    points.push(this.placeRing(0, -(RUNWAY.length / 2 + 450)));
    for (let i = 1; i < count; i++) {
      const angle = (i / count) * Math.PI * 2; // clockwise from north
      // try a few distances from the centre and prefer low ground, so rings sit in valleys
      let best = null;
      for (const radius of [1000, 1250, 1500, 1750, 2000]) {
        const x = Math.sin(angle) * radius;
        const z = -Math.cos(angle) * radius;
        const score = this.groundUnder(x, z) + this.random() * 40;
        if (!best || score < best.score) best = { x, z, score };
      }
      points.push(this.placeRing(best.x, best.z));
    }
    return points;
  }

  placeRing(x, z) {
    return new THREE.Vector3(x, this.groundUnder(x, z) + 45 + this.random() * 50, z);
  }

  // Highest ground (or water) in a small area around a point.
  groundUnder(x, z) {
    let highest = Math.max(this.world.heightAt(x, z), WATER_LEVEL);
    for (let k = 0; k < 8; k++) {
      const angle = (k / 8) * Math.PI * 2;
      for (const r of [40, 80]) {
        highest = Math.max(highest, this.world.heightAt(x + Math.cos(angle) * r, z + Math.sin(angle) * r));
      }
    }
    return highest;
  }

  reset() {
    this.index = 0;
    for (const ring of this.rings) {
      ring.passed = false;
      ring.pop = 0;
    }
    this.refresh();
  }

  // Did the plane fly through the current ring between two physics steps?
  check(previous, current) {
    const ring = this.rings[this.index];
    if (!ring) return null;
    const d0 = _a.copy(previous).sub(ring.position).dot(ring.normal);
    const d1 = _b.copy(current).sub(ring.position).dot(ring.normal);
    if ((d0 > 0 && d1 > 0) || (d0 < 0 && d1 < 0) || d0 === d1) return null;
    _hit.copy(previous).lerp(current, d0 / (d0 - d1));
    if (_hit.distanceTo(ring.position) > RING_RADIUS + 1.5) return null;

    ring.passed = true;
    ring.pop = 0.001;
    this.index++;
    this.refresh();
    return this.index >= this.rings.length ? 'finished' : 'passed';
  }

  refresh() {
    this.rings.forEach((ring, i) => {
      const { mesh } = ring;
      const material = mesh.material;
      mesh.visible = !ring.passed || ring.pop > 0;
      mesh.scale.setScalar(1);
      if (i === this.index) {
        material.color.set('#ffd23f');
        material.emissive.set('#ffae00');
        material.opacity = 1;
      } else if (ring.passed) {
        material.color.set('#6ee7a0');
        material.emissive.set('#2bd47a');
      } else {
        material.color.set('#ffffff');
        material.emissive.set('#9fd8ff');
        material.opacity = i === this.index + 1 ? 0.55 : 0.25;
      }
    });
  }

  animate(dt, time) {
    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i];
      if (ring.passed && ring.pop > 0) {
        // a passed ring grows and fades away
        ring.pop += dt;
        const t = ring.pop / 0.6;
        ring.mesh.scale.setScalar(1 + t * 0.6);
        ring.mesh.material.opacity = Math.max(0, 1 - t);
        if (t >= 1) {
          ring.pop = 0;
          ring.mesh.visible = false;
        }
      } else if (i === this.index) {
        ring.mesh.scale.setScalar(1 + Math.sin(time * 4) * 0.04);
        ring.mesh.material.emissiveIntensity = 0.6 + Math.sin(time * 4) * 0.25;
      }
    }
  }
}
