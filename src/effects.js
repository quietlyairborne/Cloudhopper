/**
 * 坠毁粒子爆炸与水花特效模块（src/effects.js）
 * 模拟 36 块受重力与地面反弹作用的碎片、扩张火球/水花以及持续上升的烟柱效果。
 */
import * as THREE from 'three';
import { WATER_LEVEL } from './world.js';

const GRAVITY = 9.81;

// Debris, a fireball (or splash) and a column of smoke for when things go wrong.
export class Explosion {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    this.age = 0;

    const box = new THREE.BoxGeometry(1, 1, 1);
    const colors = ['#f3f1ea', '#d6332b', '#2b2e35'];
    this.debris = Array.from({ length: 36 }, (_, i) => {
      const mesh = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: colors[i % colors.length] }));
      mesh.castShadow = true;
      this.group.add(mesh);
      return { mesh, velocity: new THREE.Vector3(), spin: new THREE.Vector3() };
    });

    this.fireball = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 2),
      new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, depthWrite: false }),
    );
    this.group.add(this.fireball);

    const puff = new THREE.IcosahedronGeometry(1, 1);
    this.smoke = Array.from({ length: 24 }, () => {
      const mesh = new THREE.Mesh(
        puff,
        new THREE.MeshLambertMaterial({ color: '#4a4a4a', transparent: true, depthWrite: false, flatShading: true }),
      );
      this.group.add(mesh);
      return { mesh, age: 0, life: 1 };
    });
    this.origin = new THREE.Vector3();
  }

  trigger(position, velocity, water = false) {
    this.group.visible = true;
    this.age = 0;
    this.water = water;
    this.origin.copy(position);

    this.fireball.position.copy(position);
    this.fireball.material.color.set(water ? '#e8f6ff' : '#ffb347');
    for (const piece of this.debris) {
      piece.mesh.visible = true;
      piece.mesh.position.copy(position).add(new THREE.Vector3().randomDirection().multiplyScalar(2));
      piece.mesh.scale.set(0.3 + Math.random(), 0.2 + Math.random() * 0.4, 0.3 + Math.random());
      piece.velocity
        .copy(velocity)
        .multiplyScalar(0.25)
        .add(new THREE.Vector3().randomDirection().multiplyScalar(8 + Math.random() * 14))
        .add(new THREE.Vector3(0, 10, 0));
      piece.spin.set(Math.random() * 10 - 5, Math.random() * 10 - 5, Math.random() * 10 - 5);
    }
    this.smoke.forEach((puff, i) => {
      puff.mesh.material.color.set(water ? '#f2f6fa' : '#444444');
      puff.life = 3 + Math.random() * 2;
      puff.age = -i * 0.18; // stagger the puffs so smoke keeps rising
      puff.mesh.visible = false;
    });
  }

  reset() {
    this.group.visible = false;
  }

  update(dt, world) {
    if (!this.group.visible) return;
    this.age += dt;

    const t = this.age / 0.7;
    this.fireball.visible = t < 1;
    this.fireball.scale.setScalar(2 + t * 16);
    this.fireball.material.opacity = Math.max(0, 1 - t);

    for (const piece of this.debris) {
      const { mesh, velocity, spin } = piece;
      velocity.y -= GRAVITY * dt;
      mesh.position.addScaledVector(velocity, dt);
      const ground = Math.max(world.heightAt(mesh.position.x, mesh.position.z), WATER_LEVEL) + 0.2;
      if (mesh.position.y < ground) {
        mesh.position.y = ground;
        velocity.multiplyScalar(0.5);
        velocity.y = Math.abs(velocity.y) * 0.3;
        spin.multiplyScalar(0.5);
        if (this.water) mesh.visible = false; // sinks
      }
      mesh.rotation.x += spin.x * dt;
      mesh.rotation.y += spin.y * dt;
      mesh.rotation.z += spin.z * dt;
    }

    for (const puff of this.smoke) {
      puff.age += dt;
      if (puff.age < 0) continue;
      if (puff.age > puff.life) {
        if (this.water || this.age > 25) {
          puff.mesh.visible = false;
          continue;
        }
        puff.age = 0; // recycle into a new puff at the crash site
      }
      const p = puff.age / puff.life;
      if (puff.age < dt * 1.5) {
        puff.mesh.position.copy(this.origin).add(new THREE.Vector3(Math.random() * 4 - 2, 0, Math.random() * 4 - 2));
      }
      puff.mesh.visible = true;
      puff.mesh.position.y += dt * (this.water ? 3 : 6);
      puff.mesh.position.x += dt * 2; // drift with the wind
      puff.mesh.scale.setScalar(2 + p * 9);
      puff.mesh.material.opacity = 0.55 * (1 - p);
    }
  }
}
