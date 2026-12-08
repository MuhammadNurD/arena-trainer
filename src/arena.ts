import * as THREE from 'three';

export interface HealthPickup {
  mesh: THREE.Group;
  position: THREE.Vector3;
  active: boolean;
  respawnTimer: number;
}

export interface ArenaData {
  halfSize: number;
  colliders: THREE.Box3[];
  obstacleMeshes: THREE.Object3D[];
  pickups: HealthPickup[];
  playerSpawn: { pos: THREE.Vector3; yaw: number };
  botSpawn: { pos: THREE.Vector3; yaw: number };
}

export function buildArena(scene: THREE.Scene): ArenaData {
  const halfSize = 22;
  const wallHeight = 6.5;
  const colliders: THREE.Box3[] = [];
  const obstacleMeshes: THREE.Object3D[] = [];

  // Bright training-studio lighting
  const hemi = new THREE.HemisphereLight(0xffffff, 0xc5d0de, 1.55);
  scene.add(hemi);

  const dirLight = new THREE.DirectionalLight(0xffffff, 1.45);
  dirLight.position.set(18, 34, 16);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 2048;
  dirLight.shadow.mapSize.height = 2048;
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 80;
  const d = 26;
  dirLight.shadow.camera.left = -d;
  dirLight.shadow.camera.right = d;
  dirLight.shadow.camera.top = d;
  dirLight.shadow.camera.bottom = -d;
  dirLight.shadow.bias = -0.0005;
  scene.add(dirLight);

  const fillLight = new THREE.DirectionalLight(0xf8fbff, 0.7);
  fillLight.position.set(-16, 20, -14);
  scene.add(fillLight);

  const floorGeo = new THREE.PlaneGeometry(halfSize * 2, halfSize * 2);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xeef2f7,
    roughness: 0.9,
    metalness: 0.02,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const grid = new THREE.GridHelper(halfSize * 2, 22, 0xb7c2d0, 0xd7dee8);
  grid.position.y = 0.012;
  scene.add(grid);

  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xd9e1eb,
    roughness: 0.88,
    metalness: 0.04,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xff6a00,
    roughness: 0.45,
    metalness: 0.08,
  });

  const addBoxObstacle = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    dSize: number,
    mat: THREE.Material,
    addTrim = false
  ) => {
    const geo = new THREE.BoxGeometry(w, h, dSize);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    obstacleMeshes.push(mesh);

    const box = new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(x, y, z),
      new THREE.Vector3(w, h, dSize)
    );
    colliders.push(box);

    if (addTrim) {
      const trimGeo = new THREE.BoxGeometry(w + 0.04, 0.12, dSize + 0.04);
      const trim = new THREE.Mesh(trimGeo, trimMat);
      trim.position.set(x, y + h / 2 - 0.18, z);
      scene.add(trim);
    }
  };

  // Perimeter Walls
  const wallThickness = 1.5;
  const span = halfSize * 2 + wallThickness * 2;
  addBoxObstacle(0, wallHeight / 2, -halfSize - wallThickness / 2, span, wallHeight, wallThickness, wallMat, true);
  addBoxObstacle(0, wallHeight / 2, halfSize + wallThickness / 2, span, wallHeight, wallThickness, wallMat, true);
  addBoxObstacle(-halfSize - wallThickness / 2, wallHeight / 2, 0, wallThickness, wallHeight, span, wallMat, true);
  addBoxObstacle(halfSize + wallThickness / 2, wallHeight / 2, 0, wallThickness, wallHeight, span, wallMat, true);

  const coverMat = new THREE.MeshStandardMaterial({
    color: 0x9aa8b8,
    roughness: 0.78,
    metalness: 0.08,
  });

  const accentCoverMat = new THREE.MeshStandardMaterial({
    color: 0x8796a8,
    roughness: 0.76,
    metalness: 0.1,
  });

  // Central tactical structure
  addBoxObstacle(0, 1.6, 0, 3.6, 3.2, 3.6, accentCoverMat, true);

  // Mid-lane cover walls
  addBoxObstacle(-7.5, 1.25, 0, 2.2, 2.5, 5.2, coverMat, false);
  addBoxObstacle(7.5, 1.25, 0, 2.2, 2.5, 5.2, coverMat, false);

  // Forward/Back staggered cover blocks
  addBoxObstacle(-4.5, 1.1, -9.5, 3.4, 2.2, 1.8, coverMat, false);
  addBoxObstacle(4.5, 1.1, -9.5, 3.4, 2.2, 1.8, coverMat, false);
  addBoxObstacle(-4.5, 1.1, 9.5, 3.4, 2.2, 1.8, coverMat, false);
  addBoxObstacle(4.5, 1.1, 9.5, 3.4, 2.2, 1.8, coverMat, false);

  // Corner pillars
  addBoxObstacle(-14.5, 2.1, -14.5, 2.4, 4.2, 2.4, accentCoverMat, false);
  addBoxObstacle(14.5, 2.1, -14.5, 2.4, 4.2, 2.4, accentCoverMat, false);
  addBoxObstacle(-14.5, 2.1, 14.5, 2.4, 4.2, 2.4, accentCoverMat, false);
  addBoxObstacle(14.5, 2.1, 14.5, 2.4, 4.2, 2.4, accentCoverMat, false);

  // Health Pickups in side lanes
  const pickups: HealthPickup[] = [];
  const pickupPositions = [new THREE.Vector3(-14.5, 0.9, 0), new THREE.Vector3(14.5, 0.9, 0)];

  for (const pos of pickupPositions) {
    const group = new THREE.Group();
    group.position.copy(pos);

    const orbGeo = new THREE.OctahedronGeometry(0.42, 0);
    const orbMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.2,
    });
    const orb = new THREE.Mesh(orbGeo, orbMat);
    group.add(orb);

    const ringGeo = new THREE.RingGeometry(0.52, 0.68, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.7,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.82;
    group.add(ring);

    scene.add(group);
    pickups.push({
      mesh: group,
      position: pos.clone(),
      active: true,
      respawnTimer: 0,
    });
  }

  return {
    halfSize,
    colliders,
    obstacleMeshes,
    pickups,
    playerSpawn: { pos: new THREE.Vector3(0, 1.7, 17), yaw: 0 },
    botSpawn: { pos: new THREE.Vector3(0, 0, -17), yaw: Math.PI },
  };
}

export function resolveCircleBoxCollisions(
  pos: THREE.Vector3,
  radius: number,
  colliders: THREE.Box3[]
): void {
  for (const box of colliders) {
    const closestX = Math.max(box.min.x, Math.min(pos.x, box.max.x));
    const closestZ = Math.max(box.min.z, Math.min(pos.z, box.max.z));

    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.0001) {
        const overlap = radius - dist;
        pos.x += (dx / dist) * overlap;
        pos.z += (dz / dist) * overlap;
      } else {
        const leftPen = Math.abs(pos.x - box.min.x);
        const rightPen = Math.abs(box.max.x - pos.x);
        const topPen = Math.abs(pos.z - box.min.z);
        const bottomPen = Math.abs(box.max.z - pos.z);
        const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
        if (minPen === leftPen) pos.x = box.min.x - radius;
        else if (minPen === rightPen) pos.x = box.max.x + radius;
        else if (minPen === topPen) pos.z = box.min.z - radius;
        else pos.z = box.max.z + radius;
      }
    }
  }
}
