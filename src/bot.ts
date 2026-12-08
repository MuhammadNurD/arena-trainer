import * as THREE from 'three';
import { ArenaData, resolveCircleBoxCollisions } from './arena';

export type Difficulty = 'easy' | 'normal' | 'hard';

interface DifficultyConfig {
  speed: number;
  fireInterval: number;
  spread: number;
  damage: number;
  turnSpeed: number;
}

const DIFFICULTY_MAP: Record<Difficulty, DifficultyConfig> = {
  easy: { speed: 5.2, fireInterval: 0.95, spread: 0.12, damage: 15, turnSpeed: 5.0 },
  normal: { speed: 7.0, fireInterval: 0.62, spread: 0.06, damage: 22, turnSpeed: 7.5 },
  hard: { speed: 8.6, fireInterval: 0.42, spread: 0.025, damage: 28, turnSpeed: 10.5 },
};

export interface BotFireEvent {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  damage: number;
}

export interface BotHitResult {
  zone: 'head' | 'body';
  point: THREE.Vector3;
  distance: number;
}

export class BotOpponent {
  public readonly group: THREE.Group;
  public readonly position = new THREE.Vector3();
  public readonly radius = 0.55;
  public readonly height = 1.98;
  public maxHealth = 100;
  public health = 100;
  public alive = true;

  private yaw = Math.PI;
  private strafeDir = 1;
  private strafeTimer = 1.2;
  private burstPauseTimer = 0;
  private fireCooldown = 0.8;
  private hitFlashTimer = 0;
  private walkPhase = 0;
  private respawnTimer = 0;

  private readonly armorMat: THREE.MeshStandardMaterial;
  private readonly underSuitMat: THREE.MeshStandardMaterial;
  private readonly accentMat: THREE.MeshStandardMaterial;
  private readonly headHitMesh: THREE.Mesh;
  private readonly bodyHitMesh: THREE.Mesh;
  private readonly leftLegGroup: THREE.Group;
  private readonly rightLegGroup: THREE.Group;
  private readonly hpBarFill: THREE.Mesh;
  private readonly hpBarGroup: THREE.Group;
  private readonly raycaster = new THREE.Raycaster();
  private config: DifficultyConfig = DIFFICULTY_MAP.normal;

  constructor(scene: THREE.Scene, spawnPos: THREE.Vector3, spawnYaw: number) {
    this.group = new THREE.Group();

    this.armorMat = new THREE.MeshStandardMaterial({
      color: 0x2b3445,
      roughness: 0.5,
      metalness: 0.35,
    });

    this.underSuitMat = new THREE.MeshStandardMaterial({
      color: 0x1a2230,
      roughness: 0.8,
      metalness: 0.12,
    });

    // High-contrast orange target accents for bright training rooms
    this.accentMat = new THREE.MeshStandardMaterial({
      color: 0xff6a00,
      emissive: 0xff6a00,
      emissiveIntensity: 0.55,
      roughness: 0.35,
    });

    // --- LEGS (articulated for stride animation) ---
    this.leftLegGroup = this.createLeg();
    this.leftLegGroup.position.set(-0.18, 0.86, 0);
    this.group.add(this.leftLegGroup);

    this.rightLegGroup = this.createLeg();
    this.rightLegGroup.position.set(0.18, 0.86, 0);
    this.group.add(this.rightLegGroup);

    // Pelvis / Belt
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.2, 0.34), this.underSuitMat);
    pelvis.position.set(0, 0.9, 0);
    pelvis.castShadow = true;
    this.group.add(pelvis);

    const beltTrim = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.05, 0.36), this.accentMat);
    beltTrim.position.set(0, 0.96, 0);
    this.group.add(beltTrim);

    // --- TORSO & TACTICAL CHEST RIG ---
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.56, 0.36), this.underSuitMat);
    torso.position.set(0, 1.26, 0);
    torso.castShadow = true;
    this.group.add(torso);

    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.41), this.armorMat);
    chestPlate.position.set(0, 1.29, 0.01);
    chestPlate.castShadow = true;
    this.group.add(chestPlate);

    // Tactical chest core / emblem
    const chestCore = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.04), this.accentMat);
    chestCore.position.set(0, 1.33, 0.22);
    this.group.add(chestCore);

    // Backpack / comms unit
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.42, 0.18), this.armorMat);
    pack.position.set(0, 1.28, -0.25);
    pack.castShadow = true;
    this.group.add(pack);

    // --- SHOULDERS & ARMS HOLDING TACTICAL RIFLE ---
    const leftPauldron = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.28), this.armorMat);
    leftPauldron.position.set(-0.42, 1.44, 0);
    leftPauldron.castShadow = true;
    this.group.add(leftPauldron);

    const rightPauldron = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.28), this.armorMat);
    rightPauldron.position.set(0.42, 1.44, 0);
    rightPauldron.castShadow = true;
    this.group.add(rightPauldron);

    // Shoulder trim strips for instant silhouette readability
    const leftTrim = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.3), this.accentMat);
    leftTrim.position.set(-0.42, 1.54, 0);
    this.group.add(leftTrim);

    const rightTrim = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.3), this.accentMat);
    rightTrim.position.set(0.42, 1.54, 0);
    this.group.add(rightTrim);

    // Right arm aiming forward
    const rightUpperArm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.14), this.underSuitMat);
    rightUpperArm.position.set(0.42, 1.22, 0.12);
    rightUpperArm.rotation.x = -0.65;
    this.group.add(rightUpperArm);

    const rightForearm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.34), this.armorMat);
    rightForearm.position.set(0.32, 1.15, 0.34);
    this.group.add(rightForearm);

    // Left arm supporting rifle
    const leftUpperArm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.14), this.underSuitMat);
    leftUpperArm.position.set(-0.36, 1.22, 0.18);
    leftUpperArm.rotation.x = -0.8;
    leftUpperArm.rotation.z = -0.35;
    this.group.add(leftUpperArm);

    const leftForearm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.34), this.armorMat);
    leftForearm.position.set(-0.04, 1.14, 0.44);
    leftForearm.rotation.y = 0.55;
    this.group.add(leftForearm);

    // Tactical Rifle
    const rifleGroup = new THREE.Group();
    rifleGroup.position.set(0.18, 1.18, 0.52);

    const rifleBody = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.56), this.armorMat);
    rifleGroup.add(rifleBody);

    const rifleBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.38, 10), this.underSuitMat);
    rifleBarrel.rotation.x = Math.PI / 2;
    rifleBarrel.position.set(0, 0.02, 0.42);
    rifleGroup.add(rifleBarrel);

    const rifleSight = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.09), this.accentMat);
    rifleSight.position.set(0, 0.08, 0.02);
    rifleGroup.add(rifleSight);

    this.group.add(rifleGroup);

    // --- NECK & HELMETED HEAD ---
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.12, 10), this.underSuitMat);
    neck.position.set(0, 1.59, 0);
    this.group.add(neck);

    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.34), this.armorMat);
    helmet.position.set(0, 1.79, 0);
    helmet.castShadow = true;
    this.group.add(helmet);

    const helmetCrest = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.36), this.accentMat);
    helmetCrest.position.set(0, 1.96, -0.01);
    this.group.add(helmetCrest);

    // Glowing Tactical Visor + Eyes
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.11, 0.06), this.accentMat);
    visor.position.set(0, 1.8, 0.16);
    this.group.add(visor);

    // Chin guard
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.12), this.underSuitMat);
    mask.position.set(0, 1.69, 0.13);
    this.group.add(mask);

    // --- INVISIBLE PRECISION HITBOXES FOR RAYCAST AIM TRAINING ---
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.headHitMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), hitMat);
    this.headHitMesh.position.set(0, 1.8, 0);
    this.group.add(this.headHitMesh);

    this.bodyHitMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 1.56, 12), hitMat);
    this.bodyHitMesh.position.set(0, 0.8, 0);
    this.group.add(this.bodyHitMesh);

    // --- OVERHEAD HEALTH BAR ---
    this.hpBarGroup = new THREE.Group();
    this.hpBarGroup.position.set(0, 2.28, 0);

    const bgBar = new THREE.Mesh(
      new THREE.PlaneGeometry(1.05, 0.11),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide })
    );
    this.hpBarGroup.add(bgBar);

    this.hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 0.07),
      new THREE.MeshBasicMaterial({ color: 0xff6a00, side: THREE.DoubleSide })
    );
    this.hpBarFill.position.z = 0.005;
    this.hpBarGroup.add(this.hpBarFill);

    this.group.add(this.hpBarGroup);

    scene.add(this.group);
    this.reset(spawnPos, spawnYaw);
  }

  private createLeg(): THREE.Group {
    const leg = new THREE.Group();

    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.42, 0.22), this.underSuitMat);
    thigh.position.set(0, -0.21, 0);
    thigh.castShadow = true;
    leg.add(thigh);

    const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.24), this.armorMat);
    kneePad.position.set(0, -0.43, 0.02);
    leg.add(kneePad);

    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.36, 0.2), this.armorMat);
    shin.position.set(0, -0.64, 0);
    shin.castShadow = true;
    leg.add(shin);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.28), this.underSuitMat);
    boot.position.set(0, -0.8, 0.04);
    boot.castShadow = true;
    leg.add(boot);

    return leg;
  }

  public setDifficulty(diff: Difficulty): void {
    this.config = DIFFICULTY_MAP[diff];
  }

  public reset(spawnPos: THREE.Vector3, spawnYaw: number): void {
    this.position.copy(spawnPos);
    this.position.y = 0;
    this.yaw = spawnYaw;
    this.health = this.maxHealth;
    this.alive = true;
    this.fireCooldown = 0.85;
    this.hitFlashTimer = 0;
    this.respawnTimer = 0;
    this.burstPauseTimer = 0;
    this.group.visible = true;
    this.updateHpBar();
    this.syncTransform(false, 0);
  }

  public checkRaycastHit(raycaster: THREE.Raycaster): BotHitResult | null {
    if (!this.alive) return null;
    this.group.updateMatrixWorld(true);

    const headHits = raycaster.intersectObject(this.headHitMesh, false);
    if (headHits.length > 0) {
      return {
        zone: 'head',
        point: headHits[0].point.clone(),
        distance: headHits[0].distance,
      };
    }

    const bodyHits = raycaster.intersectObject(this.bodyHitMesh, false);
    if (bodyHits.length > 0) {
      return {
        zone: 'body',
        point: bodyHits[0].point.clone(),
        distance: bodyHits[0].distance,
      };
    }

    return null;
  }

  public takeDamage(amount: number): boolean {
    if (!this.alive) return false;
    this.health = Math.max(0, this.health - amount);
    this.hitFlashTimer = 0.11;
    this.armorMat.emissive.setHex(0xffffff);
    this.armorMat.emissiveIntensity = 0.5;
    this.updateHpBar();

    if (this.health <= 0) {
      this.alive = false;
      this.group.visible = false;
      this.respawnTimer = 1.65;
      return true;
    }
    return false;
  }

  private updateHpBar(): void {
    const ratio = Math.max(0.001, this.health / this.maxHealth);
    this.hpBarFill.scale.x = ratio;
    this.hpBarFill.position.x = -(1 - ratio) * 0.5;
  }

  private syncTransform(isMoving: boolean, dt: number): void {
    this.group.position.set(this.position.x, 0, this.position.z);
    this.group.rotation.y = this.yaw;

    if (isMoving) {
      this.walkPhase += dt * 11;
      const swing = Math.sin(this.walkPhase) * 0.45;
      this.leftLegGroup.rotation.x = swing;
      this.rightLegGroup.rotation.x = -swing;
    } else {
      this.leftLegGroup.rotation.x *= 0.82;
      this.rightLegGroup.rotation.x *= 0.82;
    }
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    arena: ArenaData,
    cameraPos: THREE.Vector3
  ): BotFireEvent | null {
    this.hpBarGroup.lookAt(cameraPos);

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) {
        this.armorMat.emissive.setHex(0x000000);
        this.armorMat.emissiveIntensity = 0;
      }
    }

    if (!this.alive) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        const spawn = this.pickRespawnPoint(playerPos);
        this.reset(spawn, Math.atan2(playerPos.x - spawn.x, playerPos.z - spawn.z));
      }
      return null;
    }

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeDir *= -1;
      this.strafeTimer = 0.85 + Math.random() * 1.1;
      // Occasional micro counter-strafe pause like a Valorant peek
      if (Math.random() < 0.45) {
        this.burstPauseTimer = 0.22;
      }
    }

    if (this.burstPauseTimer > 0) {
      this.burstPauseTimer -= dt;
    }

    const toPlayer = new THREE.Vector3(
      playerPos.x - this.position.x,
      0,
      playerPos.z - this.position.z
    );
    const distToPlayer = toPlayer.length();
    const dirToPlayer = distToPlayer > 0.001 ? toPlayer.clone().normalize() : new THREE.Vector3(0, 0, 1);

    // Line of sight check
    const eyeOrigin = new THREE.Vector3(this.position.x, 1.72, this.position.z);
    const playerEye = new THREE.Vector3(playerPos.x, 1.62, playerPos.z);
    const losVec = playerEye.clone().sub(eyeOrigin);
    const losDist = losVec.length();
    this.raycaster.set(eyeOrigin, losVec.clone().normalize());
    this.raycaster.far = losDist;
    const hits = this.raycaster.intersectObjects(arena.obstacleMeshes, false);
    const hasLOS = hits.length === 0;

    // Smoothly turn toward player
    const targetYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
    let angleDiff = targetYaw - this.yaw;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
    this.yaw += angleDiff * Math.min(1, dt * this.config.turnSpeed);

    const moveDir = new THREE.Vector3();
    const rightVec = new THREE.Vector3(-dirToPlayer.z, 0, dirToPlayer.x);

    if (hasLOS) {
      if (this.burstPauseTimer <= 0) {
        if (distToPlayer > 15) {
          moveDir.addScaledVector(dirToPlayer, 0.8);
        } else if (distToPlayer < 7.5) {
          moveDir.addScaledVector(dirToPlayer, -0.75);
        }
        moveDir.addScaledVector(rightVec, this.strafeDir * 0.95);
      }
    } else {
      const chosenDir = this.findClearSteeringDir(dirToPlayer, arena);
      moveDir.copy(chosenDir);
    }

    let isMoving = false;
    if (moveDir.lengthSq() > 0.001) {
      isMoving = true;
      moveDir.normalize();
      const prevX = this.position.x;
      const prevZ = this.position.z;

      this.position.x += moveDir.x * this.config.speed * dt;
      this.position.z += moveDir.z * this.config.speed * dt;

      resolveCircleBoxCollisions(this.position, this.radius, arena.colliders);

      const limit = arena.halfSize - this.radius;
      this.position.x = Math.max(-limit, Math.min(limit, this.position.x));
      this.position.z = Math.max(-limit, Math.min(limit, this.position.z));

      const movedDist = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
      if (movedDist < this.config.speed * dt * 0.2) {
        this.strafeDir *= -1;
      }
    }

    this.syncTransform(isMoving, dt);

    if (hasLOS && this.fireCooldown <= 0 && Math.abs(angleDiff) < 0.42) {
      this.fireCooldown = this.config.fireInterval;

      const muzzleOrigin = new THREE.Vector3(
        this.position.x + Math.sin(this.yaw) * 0.65,
        1.24,
        this.position.z + Math.cos(this.yaw) * 0.65
      );
      const aimDir = playerEye.clone().sub(muzzleOrigin).normalize();

      aimDir.x += (Math.random() - 0.5) * this.config.spread;
      aimDir.y += (Math.random() - 0.5) * this.config.spread * 0.6;
      aimDir.z += (Math.random() - 0.5) * this.config.spread;
      aimDir.normalize();

      return {
        origin: muzzleOrigin,
        direction: aimDir,
        damage: this.config.damage,
      };
    }

    return null;
  }

  private findClearSteeringDir(desired: THREE.Vector3, arena: ArenaData): THREE.Vector3 {
    const origin = new THREE.Vector3(this.position.x, 1.0, this.position.z);
    const angles = [0, 0.55, -0.55, 1.1, -1.1, 1.6, -1.6];

    for (const a of angles) {
      const candidate = desired.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a).normalize();
      this.raycaster.set(origin, candidate);
      this.raycaster.far = 2.6;
      const blocked = this.raycaster.intersectObjects(arena.obstacleMeshes, false);
      if (blocked.length === 0) {
        return candidate;
      }
    }
    return desired;
  }

  private pickRespawnPoint(playerPos: THREE.Vector3): THREE.Vector3 {
    const candidates = [
      new THREE.Vector3(0, 0, -17),
      new THREE.Vector3(0, 0, 17),
      new THREE.Vector3(-17, 0, -17),
      new THREE.Vector3(17, 0, -17),
      new THREE.Vector3(-17, 0, 17),
      new THREE.Vector3(17, 0, 17),
    ];

    let best = candidates[0];
    let bestDist = -1;
    for (const c of candidates) {
      const d = c.distanceTo(playerPos);
      if (d > bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return best.clone();
  }
}
