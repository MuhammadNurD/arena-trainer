import * as THREE from 'three';

export class BlasterViewModel {
  public readonly group: THREE.Group;
  private readonly muzzleMesh: THREE.Mesh;
  private readonly muzzleLight: THREE.PointLight;
  private recoil = 0;
  private flashTimer = 0;
  private bobPhase = 0;

  private readonly basePos = new THREE.Vector3(0.32, -0.27, -0.52);

  constructor(camera: THREE.Camera) {
    this.group = new THREE.Group();
    this.group.position.copy(this.basePos);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.75,
    });

    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xff6a00,
      emissive: 0xff6a00,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });

    // Main receiver
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.48), bodyMat);
    this.group.add(receiver);

    // Barrel
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, 0.32, 12), bodyMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.34);
    this.group.add(barrel);

    // Glowing energy rail
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.025, 0.38), accentMat);
    rail.position.set(0, 0.072, -0.05);
    this.group.add(rail);

    // Muzzle flash
    const flashGeo = new THREE.SphereGeometry(0.075, 8, 8);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffb070,
      transparent: true,
      opacity: 0.9,
    });
    this.muzzleMesh = new THREE.Mesh(flashGeo, flashMat);
    this.muzzleMesh.position.set(0, 0.02, -0.53);
    this.muzzleMesh.visible = false;
    this.group.add(this.muzzleMesh);

    this.muzzleLight = new THREE.PointLight(0xff6a00, 0, 5);
    this.muzzleLight.position.set(0, 0.04, -0.56);
    this.group.add(this.muzzleLight);

    camera.add(this.group);
  }

  public triggerShot(): void {
    this.recoil = 1;
    this.flashTimer = 0.055;
    this.muzzleMesh.visible = true;
    this.muzzleLight.intensity = 3.5;
  }

  public update(dt: number, isMoving: boolean): void {
    this.recoil = Math.max(0, this.recoil - dt * 8.5);

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.muzzleMesh.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    if (isMoving) {
      this.bobPhase += dt * 10;
    } else {
      this.bobPhase += dt * 1.8;
    }

    const bobX = isMoving ? Math.cos(this.bobPhase * 0.5) * 0.012 : 0;
    const bobY = isMoving ? Math.abs(Math.sin(this.bobPhase)) * 0.014 : Math.sin(this.bobPhase) * 0.003;

    this.group.position.set(
      this.basePos.x + bobX,
      this.basePos.y + bobY - this.recoil * 0.015,
      this.basePos.z + this.recoil * 0.085
    );
    this.group.rotation.x = this.recoil * 0.14;
  }
}
