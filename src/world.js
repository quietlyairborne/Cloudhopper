import * as THREE from 'three';
import { mulberry32, createNoise2D, fbm } from './noise.js';

export const WORLD_SIZE = 6000; // metres, edge to edge
export const WATER_LEVEL = 0;
export const RUNWAY = { x: 0, z: 0, length: 800, width: 36, height: 12 };
export const SUN_DIRECTION = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();

const SEGMENTS = 240; // terrain grid cells per side
const CELL = WORLD_SIZE / SEGMENTS; // 25 m
const HALF = WORLD_SIZE / 2;
const VERTS = SEGMENTS + 1;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

const SKY = {
  top: new THREE.Color('#2f78d0'),
  horizon: new THREE.Color('#cde3f3'),
  sun: new THREE.Color('#fff2d6'),
};

const PALETTE = {
  deep: new THREE.Color('#2b5f72'),
  seabed: new THREE.Color('#c2b38a'),
  sand: new THREE.Color('#e4d4a2'),
  grass: new THREE.Color('#6aaa4e'),
  meadow: new THREE.Color('#a3c25f'),
  forest: new THREE.Color('#3f7c36'),
  rock: new THREE.Color('#8b8279'),
  rockDark: new THREE.Color('#6a635b'),
  snow: new THREE.Color('#f4f7fb'),
};

const { clamp, lerp } = THREE.MathUtils;
const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export class World {
  constructor(scene, seed = 2024) {
    this.scene = scene;
    this.random = mulberry32(seed);
    this.hillNoise = createNoise2D(this.random);
    this.ridgeNoise = createNoise2D(this.random);
    this.detailNoise = createNoise2D(this.random);

    // Height of every terrain grid point. Collisions read the same numbers the mesh is built from.
    this.heights = new Float32Array(VERTS * VERTS);
    for (let iz = 0; iz < VERTS; iz++) {
      for (let ix = 0; ix < VERTS; ix++) {
        this.heights[iz * VERTS + ix] = this.generateHeight(-HALF + ix * CELL, -HALF + iz * CELL);
      }
    }

    this.buildTerrain();
    this.buildWater();
    this.buildRunway();
    this.buildAirportBuildings();
    this.buildTrees();
    this.buildClouds();
    this.buildSky();
    this.buildLights();
    scene.fog = new THREE.Fog(SKY.horizon, 900, 5600);
  }

  // ---------------------------------------------------------------- terrain shape

  generateHeight(x, z) {
    // 0 at the island centre, 1 at the map edge, wobbled so the coastline isn't a perfect circle
    const d = Math.hypot(x, z) / HALF + fbm(this.detailNoise, x / 1500, z / 1500, 3) * 0.18;
    const hills = fbm(this.hillNoise, x / 1100, z / 1100, 5) * 70;
    const ridge = 1 - Math.abs(fbm(this.ridgeNoise, x / 750, z / 750, 4));
    const mountains = ridge ** 3 * 430 * smoothstep(0.15, 0.55, d);
    // a long valley runs along the runway from sea to sea, leaving clear approaches at both ends
    const valley = smoothstep(150, 750, Math.abs(x - RUNWAY.x));
    let h = 22 + hills * lerp(0.35, 1, valley) + mountains * valley;
    h = lerp(h, -60, smoothstep(0.62, 0.95, d)); // sink the edges into the sea

    // flatten the land around the runway
    const dx = Math.max(Math.abs(x - RUNWAY.x) - RUNWAY.width / 2 - 40, 0);
    const dz = Math.max(Math.abs(z - RUNWAY.z) - RUNWAY.length / 2 - 80, 0);
    return lerp(RUNWAY.height, h, smoothstep(0, 260, Math.hypot(dx, dz)));
  }

  gridHeight(ix, iz) {
    return this.heights[iz * VERTS + ix];
  }

  // Exact height of the rendered terrain surface at (x, z).
  heightAt(x, z) {
    const fx = (x + HALF) / CELL;
    const fz = (z + HALF) / CELL;
    if (fx < 0 || fz < 0 || fx >= SEGMENTS || fz >= SEGMENTS) return -60; // open sea
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const u = fx - ix;
    const v = fz - iz;
    const h00 = this.gridHeight(ix, iz);
    const h10 = this.gridHeight(ix + 1, iz);
    const h01 = this.gridHeight(ix, iz + 1);
    const h11 = this.gridHeight(ix + 1, iz + 1);
    // each grid cell is two triangles split along the 10–01 diagonal (matches buildTerrain)
    if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
    return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  }

  // 1 = perfectly flat ground, 0 = a vertical cliff.
  flatnessAt(x, z) {
    const e = 2;
    const dx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const dz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    return 1 / Math.sqrt(1 + dx * dx + dz * dz);
  }

  isOnRunway(x, z) {
    return Math.abs(x - RUNWAY.x) < RUNWAY.width / 2 + 2 && Math.abs(z - RUNWAY.z) < RUNWAY.length / 2 + 5;
  }

  // ---------------------------------------------------------------- scenery

  buildTerrain() {
    const positions = new Float32Array(SEGMENTS * SEGMENTS * 18);
    const colors = new Float32Array(SEGMENTS * SEGMENTS * 18);
    const color = new THREE.Color();
    let i = 0;

    const triangle = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const flatness = ny / Math.hypot(nx, ny, nz);
      this.terrainColor((ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3, flatness, color);
      positions.set([ax, ay, az, bx, by, bz, cx, cy, cz], i);
      for (let k = 0; k < 9; k += 3) colors.set([color.r, color.g, color.b], i + k);
      i += 9;
    };

    for (let iz = 0; iz < SEGMENTS; iz++) {
      for (let ix = 0; ix < SEGMENTS; ix++) {
        const x0 = -HALF + ix * CELL, x1 = x0 + CELL;
        const z0 = -HALF + iz * CELL, z1 = z0 + CELL;
        const h00 = this.gridHeight(ix, iz);
        const h10 = this.gridHeight(ix + 1, iz);
        const h01 = this.gridHeight(ix, iz + 1);
        const h11 = this.gridHeight(ix + 1, iz + 1);
        triangle(x0, h00, z0, x0, h01, z1, x1, h10, z0);
        triangle(x1, h10, z0, x0, h01, z1, x1, h11, z1);
      }
    }

    // Every triangle has its own vertices and a single colour: that's the low-poly look.
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const terrain = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
    terrain.receiveShadow = true;
    this.scene.add(terrain);
  }

  terrainColor(x, height, z, flatness, out) {
    const jitter = this.random() - 0.5;
    if (height < -0.5) {
      out.copy(PALETTE.seabed).lerp(PALETTE.deep, smoothstep(0, 35, -height));
    } else if (height < 4 + jitter * 2) {
      out.copy(PALETTE.sand);
    } else if (height > 330 + jitter * 60 && flatness > 0.55) {
      out.copy(PALETTE.snow);
    } else if (flatness < 0.78 || height > 250 + jitter * 50) {
      out.copy(PALETTE.rock).lerp(PALETTE.rockDark, jitter + 0.5);
    } else {
      const meadow = smoothstep(0.15, 0.6, this.detailNoise(x / 450, z / 450));
      out.copy(PALETTE.grass).lerp(PALETTE.meadow, meadow).lerp(PALETTE.forest, smoothstep(60, 230, height) * 0.8);
    }
    out.offsetHSL(0, 0, jitter * 0.035);
  }

  buildWater() {
    const geometry = new THREE.PlaneGeometry(60000, 60000).rotateX(-Math.PI / 2);
    const material = new THREE.MeshPhongMaterial({
      color: '#2d78a0',
      specular: '#bfe6ff',
      shininess: 90,
      transparent: true,
      opacity: 0.85,
    });
    const water = new THREE.Mesh(geometry, material);
    water.position.y = WATER_LEVEL;
    water.receiveShadow = true;
    this.scene.add(water);
  }

  buildRunway() {
    const { x, z, length, width, height } = RUNWAY;
    const asphalt = new THREE.Mesh(
      new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: '#3b3f45' }),
    );
    asphalt.position.set(x, height + 0.06, z);
    asphalt.receiveShadow = true;
    this.scene.add(asphalt);

    // White markings: [x, z, width, length]
    const marks = [];
    for (let mz = -length / 2 + 70; mz <= length / 2 - 70; mz += 40) marks.push([0, mz, 1, 18]);
    for (const side of [-1, 1]) {
      marks.push([side * (width / 2 - 1.2), 0, 0.8, length - 10]); // edge lines
      for (const end of [-1, 1]) {
        marks.push([side * 7, end * (length / 2 - 160), 4, 40]); // aiming points
        for (let k = 0; k < 4; k++) marks.push([side * (3 + k * 3.6), end * (length / 2 - 22), 1.8, 28]); // threshold
      }
    }
    const markings = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: '#f2f2ee' }),
      marks.length,
    );
    const matrix = new THREE.Matrix4();
    marks.forEach(([mx, mz, w, l], i) => {
      matrix.makeScale(w, 1, l).setPosition(x + mx, height + 0.12, z + mz);
      markings.setMatrixAt(i, matrix);
    });
    markings.receiveShadow = true;
    this.scene.add(markings);
  }

  buildAirportBuildings() {
    const y = RUNWAY.height;
    const wall = new THREE.MeshLambertMaterial({ color: '#c9ccd1' });
    const roof = new THREE.MeshLambertMaterial({ color: '#7b8590' });
    const door = new THREE.MeshLambertMaterial({ color: '#4a5058' });
    const glass = new THREE.MeshLambertMaterial({ color: '#7fb4d6', emissive: '#1d3a52' });
    const red = new THREE.MeshLambertMaterial({ color: '#d6332b' });
    const orange = new THREE.MeshLambertMaterial({ color: '#ff7a1a' });

    const add = (geometry, material, px, py, pz) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(px, py, pz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      return mesh;
    };

    // Hangar with a curved roof, doors facing the runway
    add(new THREE.BoxGeometry(28, 10, 24), wall, 75, y + 5, 120);
    const hangarRoof = add(new THREE.CylinderGeometry(14.5, 14.5, 24.4, 14, 1, false, Math.PI / 2, Math.PI), roof, 75, y + 10, 120);
    hangarRoof.rotation.x = Math.PI / 2;
    hangarRoof.scale.z = 0.45;
    add(new THREE.BoxGeometry(0.4, 8, 18), door, 60.9, y + 4, 120);

    // Control tower
    add(new THREE.CylinderGeometry(2.4, 3, 16, 8), wall, 60, y + 8, -40);
    add(new THREE.CylinderGeometry(4.2, 3.6, 4, 8), glass, 60, y + 18, -40);
    add(new THREE.CylinderGeometry(4.8, 4.8, 0.6, 8), roof, 60, y + 20.3, -40);
    add(new THREE.SphereGeometry(0.5, 8, 6), red, 60, y + 21.2, -40);

    // Windsock
    add(new THREE.CylinderGeometry(0.1, 0.12, 7, 6), wall, -32, y + 3.5, -280);
    const sock = add(new THREE.ConeGeometry(0.7, 3.4, 10, 1, true), orange, -33.6, y + 6.6, -280);
    sock.rotation.z = Math.PI / 2 - 0.2;
  }

  buildTrees() {
    const max = 3500;
    const foliage = new THREE.InstancedMesh(
      new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0),
      new THREE.MeshLambertMaterial({ flatShading: true }),
      max,
    );
    const trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.5, 0.6, 1, 5).translate(0, 0.5, 0),
      new THREE.MeshLambertMaterial({ color: '#6b4a2f' }),
      max,
    );
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    const dark = new THREE.Color('#2d6a2e');
    const light = new THREE.Color('#5f9c3f');

    let n = 0;
    for (let attempt = 0; attempt < 40000 && n < max; attempt++) {
      const x = (this.random() * 2 - 1) * 2800;
      const z = (this.random() * 2 - 1) * 2800;
      if (Math.abs(x - RUNWAY.x) < 140 && Math.abs(z - RUNWAY.z) < RUNWAY.length / 2 + 200) continue; // keep the airfield clear
      if (fbm(this.detailNoise, x / 700, z / 700, 3) < 0.05) continue; // trees grow in patches
      const h = this.heightAt(x, z);
      if (h < 6 || h > 220 || this.flatnessAt(x, z) < 0.85) continue;

      const height = 8 + this.random() * 10;
      const width = height * (0.26 + this.random() * 0.1);
      rotation.setFromAxisAngle(Y_AXIS, this.random() * Math.PI * 2);
      trunks.setMatrixAt(n, matrix.compose(position.set(x, h - 0.5, z), rotation, scale.set(width * 0.25, height * 0.3, width * 0.25)));
      foliage.setMatrixAt(n, matrix.compose(position.set(x, h + height * 0.2, z), rotation, scale.set(width, height * 0.8, width)));
      foliage.setColorAt(n, color.copy(dark).lerp(light, this.random()));
      n++;
    }

    for (const mesh of [foliage, trunks]) {
      mesh.count = n;
      mesh.castShadow = true;
      mesh.frustumCulled = false; // instances are spread over the whole island
      this.scene.add(mesh);
    }
  }

  buildClouds() {
    const max = 900;
    const clouds = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#9fb4c8', emissiveIntensity: 0.35, flatShading: true }),
      max,
    );
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();

    let n = 0;
    for (let c = 0; c < 90 && n < max - 10; c++) {
      const angle = this.random() * Math.PI * 2;
      const distance = 300 + Math.sqrt(this.random()) * 4200;
      const cx = Math.cos(angle) * distance;
      const cz = Math.sin(angle) * distance;
      const cy = 330 + this.random() * 220;
      const size = 25 + this.random() * 35;
      const puffs = 5 + Math.floor(this.random() * 5);
      for (let k = 0; k < puffs; k++) {
        position.set(
          cx + (this.random() - 0.5) * size * 3,
          cy + (this.random() - 0.3) * size * 0.4,
          cz + (this.random() - 0.5) * size * 1.6,
        );
        const r = size * (0.5 + this.random() * 0.6);
        rotation.setFromAxisAngle(Y_AXIS, this.random() * Math.PI * 2);
        clouds.setMatrixAt(n++, matrix.compose(position, rotation, scale.set(r, r * 0.65, r)));
      }
    }
    clouds.count = n;
    clouds.frustumCulled = false;
    this.scene.add(clouds);
  }

  buildSky() {
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        topColor: { value: SKY.top },
        horizonColor: { value: SKY.horizon },
        sunColor: { value: SKY.sun },
        sunDirection: { value: SUN_DIRECTION },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPosition;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorldPosition = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 sunColor;
        uniform vec3 sunDirection;
        varying vec3 vWorldPosition;
        void main() {
          vec3 dir = normalize(vWorldPosition - cameraPosition);
          vec3 color = mix(horizonColor, topColor, pow(max(dir.y, 0.0), 0.6));
          float sun = max(dot(dir, sunDirection), 0.0);
          color += sunColor * (pow(sun, 900.0) * 3.0 + pow(sun, 24.0) * 0.35);
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 16), material);
    this.sky.renderOrder = -1; // drawn first, behind everything
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  buildLights() {
    this.scene.add(new THREE.HemisphereLight('#dbeeff', '#5d5a48', 1.2));
    const sun = new THREE.DirectionalLight('#fff3dd', 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const shadowCamera = sun.shadow.camera;
    shadowCamera.left = -80;
    shadowCamera.right = 80;
    shadowCamera.top = 80;
    shadowCamera.bottom = -80;
    shadowCamera.near = 1;
    shadowCamera.far = 1200;
    shadowCamera.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.4;
    this.scene.add(sun, sun.target);
    this.sun = sun;
  }

  // Keep the sky around the camera and the shadow-casting area around the plane.
  update(camera, focus) {
    this.sky.position.copy(camera.position);
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(SUN_DIRECTION, 500);
  }
}
