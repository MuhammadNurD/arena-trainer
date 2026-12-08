import * as THREE from 'three';
import { ArenaData, buildArena, resolveCircleBoxCollisions } from './arena';
import { SoundEngine } from './audio';
import { BotOpponent, Difficulty } from './bot';
import {
  clearMatchHistory,
  loadMatchHistory,
  MatchRecord,
  renderProgressGraph,
  saveMatchRecord,
} from './history';
import { BlasterViewModel } from './weapon';

interface Projectile {
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  damage: number;
  life: number;
}

interface TracerBeam {
  line: THREE.Line;
  life: number;
}

interface ImpactParticle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
}

type GameState = 'menu' | 'playing' | 'paused' | 'ended';

const WIN_SCORE = 5;
const PLAYER_EYE_HEIGHT = 1.7;
const PLAYER_RADIUS = 0.6;
const PLAYER_SPEED = 9.4;
const PLAYER_TURN_SPEED = 2.45;
const PLAYER_FIRE_INTERVAL = 0.22;
const HEADSHOT_DAMAGE = 100;
const BODYSHOT_DAMAGE = 35;

export class ArenaGame {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly arena: ArenaData;
  private readonly bot: BotOpponent;
  private readonly weapon: BlasterViewModel;
  private readonly sound = new SoundEngine();
  private readonly hitscanRaycaster = new THREE.Raycaster();

  private state: GameState = 'menu';
  private difficulty: Difficulty = 'normal';
  private mouseSensitivity = 0.7;

  private readonly keys = new Set<string>();
  private mouseDown = false;
  private readonly playerPos = new THREE.Vector3();
  private playerYaw = 0;
  private playerPitch = 0;
  private playerHealth = 100;
  private playerCooldown = 0;
  private recoilBloom = 0;
  private playerRespawnTimer = 0;

  private playerScore = 0;
  private botScore = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private headshots = 0;
  private matchElapsed = 0;

  private projectiles: Projectile[] = [];
  private tracers: TracerBeam[] = [];
  private particles: ImpactParticle[] = [];
  private lastTime = performance.now();
  private hitMarkerTimeout: number | null = null;
  private feedTimeout: number | null = null;

  private readonly botBoltGeo = new THREE.SphereGeometry(0.13, 8, 8);
  private readonly botBoltMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
  private readonly particleGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);

  // DOM Elements
  private readonly hudEl = document.getElementById('hud')!;
  private readonly startScreenEl = document.getElementById('start-screen')!;
  private readonly historyScreenEl = document.getElementById('history-screen')!;
  private readonly pauseScreenEl = document.getElementById('pause-screen')!;
  private readonly endScreenEl = document.getElementById('end-screen')!;
  private historyReturnTo: 'menu' | 'ended' = 'menu';
  private readonly playerScoreEl = document.getElementById('player-score')!;
  private readonly botScoreEl = document.getElementById('bot-score')!;
  private readonly timerEl = document.getElementById('match-timer')!;
  private readonly healthValEl = document.getElementById('health-value')!;
  private readonly healthBarEl = document.getElementById('health-bar')!;
  private readonly ammoValEl = document.getElementById('ammo-value')!;
  private readonly cooldownBarEl = document.getElementById('cooldown-bar')!;
  private readonly crosshairEl = document.getElementById('crosshair')!;
  private readonly hitMarkerEl = document.getElementById('hit-marker')!;
  private readonly feedBannerEl = document.getElementById('feed-banner')!;
  private readonly pointerHintEl = document.getElementById('pointer-hint')!;
  private readonly damageVigEl = document.getElementById('damage-vignette')!;
  private readonly healVigEl = document.getElementById('heal-vignette')!;
  private readonly muteBtnEl = document.getElementById('mute-btn')!;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xeef3f8);
    this.scene.fog = new THREE.FogExp2(0xeef3f8, 0.005);

    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 120);
    this.scene.add(this.camera);

    this.arena = buildArena(this.scene);
    this.bot = new BotOpponent(this.scene, this.arena.botSpawn.pos, this.arena.botSpawn.yaw);
    this.weapon = new BlasterViewModel(this.camera);

    this.resetPlayerToSpawn();
    this.bindEvents();
    this.loop(performance.now());
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Pointer Lock for Mouse Look
    this.canvas.addEventListener('click', () => {
      if (this.state === 'playing' && document.pointerLockElement !== this.canvas) {
        this.canvas.requestPointerLock?.();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      this.pointerHintEl.classList.toggle('hidden', locked || this.state !== 'playing');
    });

    window.addEventListener('mousemove', (e) => {
      if (this.state !== 'playing') return;
      if (document.pointerLockElement !== this.canvas) return;

      const sensScale = 0.0022 * this.mouseSensitivity;
      this.playerYaw -= e.movementX * sensScale;
      this.playerPitch -= e.movementY * sensScale;
      this.playerPitch = Math.max(-1.45, Math.min(1.45, this.playerPitch));
    });

    window.addEventListener('mousedown', (e) => {
      if (e.button === 0 && this.state === 'playing') {
        this.mouseDown = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.mouseDown = false;
      }
    });

    window.addEventListener('keydown', (e) => {
      const preventKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
      if (preventKeys.includes(e.code)) {
        e.preventDefault();
      }

      if (this.state === 'menu' && (e.code === 'Space' || e.code === 'Enter')) {
        this.startMatch();
        return;
      }

      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (this.state === 'playing') this.pauseMatch();
        else if (this.state === 'paused') this.resumeMatch();
        return;
      }

      if (e.code === 'KeyM') {
        this.toggleMute();
        return;
      }

      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });

    // Sensitivity Sliders (Start & Pause synced)
    const sensSlider = document.getElementById('sens-slider') as HTMLInputElement;
    const sensVal = document.getElementById('sens-value')!;
    const pauseSensSlider = document.getElementById('pause-sens-slider') as HTMLInputElement;
    const pauseSensVal = document.getElementById('pause-sens-value')!;

    const updateSens = (val: number) => {
      this.mouseSensitivity = val;
      sensSlider.value = String(val);
      pauseSensSlider.value = String(val);
      sensVal.textContent = val.toFixed(2);
      pauseSensVal.textContent = val.toFixed(2);
    };

    sensSlider.addEventListener('input', () => updateSens(parseFloat(sensSlider.value)));
    pauseSensSlider.addEventListener('input', () => updateSens(parseFloat(pauseSensSlider.value)));

    // Difficulty buttons
    document.querySelectorAll<HTMLButtonElement>('.diff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.diff-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.difficulty = (btn.dataset.diff as Difficulty) || 'normal';
        this.bot.setDifficulty(this.difficulty);
      });
    });

    document.getElementById('start-btn')!.addEventListener('click', () => this.startMatch());
    document.getElementById('resume-btn')!.addEventListener('click', () => this.resumeMatch());
    document.getElementById('restart-btn')!.addEventListener('click', () => this.startMatch());
    document.getElementById('play-again-btn')!.addEventListener('click', () => this.startMatch());
    document.getElementById('quit-btn')!.addEventListener('click', () => this.goToMenu());
    document.getElementById('menu-btn')!.addEventListener('click', () => this.goToMenu());
    document.getElementById('open-history-btn')!.addEventListener('click', () => this.openHistory('menu'));
    document.getElementById('end-history-btn')!.addEventListener('click', () => this.openHistory('ended'));
    document.getElementById('close-history-btn')!.addEventListener('click', () => this.closeHistory());
    document.getElementById('clear-history-btn')!.addEventListener('click', () => {
      clearMatchHistory();
      this.renderHistoryView();
    });
    document.getElementById('pause-btn')!.addEventListener('click', () => {
      if (this.state === 'playing') this.pauseMatch();
    });
    this.muteBtnEl.addEventListener('click', () => this.toggleMute());
  }

  private toggleMute(): void {
    const muted = this.sound.toggleMute();
    this.muteBtnEl.textContent = muted ? 'Sound Off' : 'Sound On';
  }

  private releasePointerLock(): void {
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
  }

  private startMatch(): void {
    this.sound.unlock();
    this.clearEntities();

    this.playerScore = 0;
    this.botScore = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.headshots = 0;
    this.matchElapsed = 0;
    this.mouseDown = false;

    this.bot.setDifficulty(this.difficulty);
    this.bot.reset(this.arena.botSpawn.pos, this.arena.botSpawn.yaw);
    this.resetPlayerToSpawn();

    for (const p of this.arena.pickups) {
      p.active = true;
      p.respawnTimer = 0;
      p.mesh.visible = true;
    }

    this.state = 'playing';
    this.startScreenEl.classList.add('hidden');
    this.pauseScreenEl.classList.add('hidden');
    this.endScreenEl.classList.add('hidden');
    this.hudEl.classList.remove('hidden');
    this.pointerHintEl.classList.remove('hidden');

    this.canvas.requestPointerLock?.();

    this.updateHud();
    this.showFeed('Aim for the head');
  }

  private pauseMatch(): void {
    this.state = 'paused';
    this.keys.clear();
    this.mouseDown = false;
    this.releasePointerLock();
    this.pauseScreenEl.classList.remove('hidden');
  }

  private resumeMatch(): void {
    this.state = 'playing';
    this.pauseScreenEl.classList.add('hidden');
    this.canvas.requestPointerLock?.();
  }

  private goToMenu(): void {
    this.state = 'menu';
    this.keys.clear();
    this.mouseDown = false;
    this.releasePointerLock();
    this.hudEl.classList.add('hidden');
    this.pauseScreenEl.classList.add('hidden');
    this.endScreenEl.classList.add('hidden');
    this.historyScreenEl.classList.add('hidden');
    this.startScreenEl.classList.remove('hidden');
  }

  private endMatch(playerWon: boolean): void {
    this.state = 'ended';
    this.keys.clear();
    this.mouseDown = false;
    this.releasePointerLock();
    this.sound.playMatchEnd(playerWon);

    this.hudEl.classList.add('hidden');
    this.endScreenEl.classList.remove('hidden');

    const endTitle = document.getElementById('end-title')!;
    const endSubtitle = document.getElementById('end-subtitle')!;
    const endBadge = document.getElementById('end-badge')!;

    if (playerWon) {
      endBadge.textContent = 'Session complete';
      endTitle.textContent = 'Victory';
      endSubtitle.textContent = 'Nice work. This session was saved to your progress graph.';
    } else {
      endBadge.textContent = 'Session complete';
      endTitle.textContent = 'Defeat';
      endSubtitle.textContent = 'Reset, review your graph, and keep training headshots.';
    }

    const accuracy = this.shotsFired > 0 ? Math.round((this.shotsHit / this.shotsFired) * 100) : 0;
    const hsPct = this.shotsHit > 0 ? Math.round((this.headshots / this.shotsHit) * 100) : 0;
    document.getElementById('stat-score')!.textContent = `${this.playerScore} - ${this.botScore}`;
    document.getElementById('stat-accuracy')!.textContent = `${accuracy}%`;
    document.getElementById('stat-hs')!.textContent = `${hsPct}%`;
    document.getElementById('stat-time')!.textContent = this.formatTime(this.matchElapsed);

    const record: MatchRecord = {
      id: `${Date.now()}`,
      timestamp: Date.now(),
      difficulty: this.difficulty,
      playerScore: this.playerScore,
      botScore: this.botScore,
      won: playerWon,
      accuracy,
      headshotPct: hsPct,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      headshots: this.headshots,
      durationSec: Math.round(this.matchElapsed),
    };
    saveMatchRecord(record);
  }

  private openHistory(from: 'menu' | 'ended'): void {
    this.historyReturnTo = from;
    this.startScreenEl.classList.add('hidden');
    this.endScreenEl.classList.add('hidden');
    this.historyScreenEl.classList.remove('hidden');
    this.renderHistoryView();
  }

  private closeHistory(): void {
    this.historyScreenEl.classList.add('hidden');
    if (this.historyReturnTo === 'ended') {
      this.endScreenEl.classList.remove('hidden');
    } else {
      this.startScreenEl.classList.remove('hidden');
    }
  }

  private renderHistoryView(): void {
    const history = loadMatchHistory();
    const total = history.length;
    const wins = history.filter((m) => m.won).length;
    const avgAcc = total > 0 ? Math.round(history.reduce((s, m) => s + m.accuracy, 0) / total) : 0;
    const avgHs = total > 0 ? Math.round(history.reduce((s, m) => s + m.headshotPct, 0) / total) : 0;

    document.getElementById('hist-total')!.textContent = String(total);
    document.getElementById('hist-winrate')!.textContent = total > 0 ? `${Math.round((wins / total) * 100)}%` : '0%';
    document.getElementById('hist-avg-acc')!.textContent = `${avgAcc}%`;
    document.getElementById('hist-avg-hs')!.textContent = `${avgHs}%`;

    const svgEl = document.getElementById('progress-svg') as unknown as SVGSVGElement;
    renderProgressGraph(svgEl, history);

    const tbody = document.getElementById('history-tbody')!;
    if (history.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#64748b;padding:18px;">No completed sessions yet.</td></tr>';
      return;
    }

    tbody.innerHTML = [...history]
      .reverse()
      .map((m) => {
        const d = new Date(m.timestamp);
        const dateStr = `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        const resClass = m.won ? 'res-win' : 'res-loss';
        const resLabel = m.won ? 'WIN' : 'LOSS';
        return `
          <tr>
            <td>${dateStr}</td>
            <td class="${resClass}">${resLabel}</td>
            <td>${m.playerScore} - ${m.botScore}</td>
            <td style="text-transform:uppercase;">${m.difficulty}</td>
            <td>${m.accuracy}%</td>
            <td>${m.headshotPct}%</td>
            <td>${this.formatTime(m.durationSec)}</td>
          </tr>
        `;
      })
      .join('');
  }

  private resetPlayerToSpawn(): void {
    this.playerPos.copy(this.arena.playerSpawn.pos);
    this.playerPos.y = PLAYER_EYE_HEIGHT;
    this.playerYaw = this.arena.playerSpawn.yaw;
    this.playerPitch = 0;
    this.playerHealth = 100;
    this.playerCooldown = 0;
    this.recoilBloom = 0;
    this.playerRespawnTimer = 0;
    this.syncCamera();
  }

  private syncCamera(): void {
    this.camera.position.copy(this.playerPos);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.playerYaw;
    this.camera.rotation.x = this.playerPitch;
    this.camera.rotation.z = 0;
  }

  private clearEntities(): void {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles = [];
    for (const t of this.tracers) this.scene.remove(t.line);
    this.tracers = [];
    for (const pt of this.particles) this.scene.remove(pt.mesh);
    this.particles = [];
  }

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.state === 'playing') {
      this.updatePlaying(dt);
    } else if (this.state === 'menu') {
      const t = now * 0.00022;
      this.camera.position.set(Math.sin(t) * 18, 9.5, Math.cos(t) * 18);
      this.camera.lookAt(0, 1.5, 0);
    }

    this.renderer.render(this.scene, this.camera);
  };

  private updatePlaying(dt: number): void {
    this.matchElapsed += dt;

    if (this.playerRespawnTimer > 0) {
      this.playerRespawnTimer -= dt;
      if (this.playerRespawnTimer <= 0) {
        this.resetPlayerToSpawn();
        this.showFeed('Respawned');
      }
    } else {
      this.updatePlayer(dt);
    }

    this.updatePickups(dt);

    const botShot = this.bot.update(dt, this.playerPos, this.arena, this.camera.position);
    if (botShot) {
      this.spawnBotProjectile(botShot.origin, botShot.direction, botShot.damage);
      this.sound.playBotShot();
    }

    this.updateProjectiles(dt);
    this.updateTracers(dt);
    this.updateParticles(dt);

    this.updateHud();
  }

  private updatePlayer(dt: number): void {
    // Keyboard turning with Left / Right arrow keys (works seamlessly alongside mouse look)
    let turnInput = 0;
    if (this.keys.has('ArrowLeft')) turnInput += 1;
    if (this.keys.has('ArrowRight')) turnInput -= 1;
    this.playerYaw += turnInput * PLAYER_TURN_SPEED * dt;

    // Movement: ArrowUp/Down or W/S, Strafe: A/D
    let forwardInput = 0;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) forwardInput += 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) forwardInput -= 1;

    let strafeInput = 0;
    if (this.keys.has('KeyA')) strafeInput -= 1;
    if (this.keys.has('KeyD')) strafeInput += 1;

    const forwardDir = new THREE.Vector3(-Math.sin(this.playerYaw), 0, -Math.cos(this.playerYaw));
    const rightDir = new THREE.Vector3(Math.cos(this.playerYaw), 0, -Math.sin(this.playerYaw));

    const moveVec = new THREE.Vector3();
    moveVec.addScaledVector(forwardDir, forwardInput);
    moveVec.addScaledVector(rightDir, strafeInput);

    const isMoving = moveVec.lengthSq() > 0.001;
    if (isMoving) {
      moveVec.normalize();
      this.playerPos.x += moveVec.x * PLAYER_SPEED * dt;
      this.playerPos.z += moveVec.z * PLAYER_SPEED * dt;

      resolveCircleBoxCollisions(this.playerPos, PLAYER_RADIUS, this.arena.colliders);

      const limit = this.arena.halfSize - PLAYER_RADIUS;
      this.playerPos.x = Math.max(-limit, Math.min(limit, this.playerPos.x));
      this.playerPos.z = Math.max(-limit, Math.min(limit, this.playerPos.z));
    }

    this.syncCamera();

    // Decay recoil bloom & update dynamic crosshair gap (Valorant-style movement + recoil feedback)
    this.recoilBloom = Math.max(0, this.recoilBloom - dt * 3.8);
    const moveSpreadPx = isMoving ? 5 : 0;
    const recoilPx = Math.min(10, this.recoilBloom * 8);
    this.crosshairEl.style.setProperty('--ch-gap', `${(moveSpreadPx + recoilPx).toFixed(1)}px`);

    // Shooting with Spacebar OR Left Mouse Button
    this.playerCooldown = Math.max(0, this.playerCooldown - dt);
    if ((this.keys.has('Space') || this.mouseDown) && this.playerCooldown <= 0) {
      this.firePlayerWeapon(isMoving);
    }

    this.weapon.update(dt, isMoving);
  }

  private firePlayerWeapon(isMoving: boolean): void {
    this.playerCooldown = PLAYER_FIRE_INTERVAL;
    this.shotsFired++;
    this.weapon.triggerShot();
    this.sound.playPlayerShot();

    // Calculate precision ray with slight movement/recoil spread
    const baseDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const spreadAmount = (isMoving ? 0.018 : 0) + this.recoilBloom * 0.016;
    if (spreadAmount > 0) {
      baseDir.x += (Math.random() - 0.5) * spreadAmount;
      baseDir.y += (Math.random() - 0.5) * spreadAmount;
      baseDir.z += (Math.random() - 0.5) * spreadAmount;
      baseDir.normalize();
    }

    this.recoilBloom = Math.min(1.2, this.recoilBloom + 0.35);

    this.hitscanRaycaster.set(this.playerPos, baseDir);
    this.hitscanRaycaster.far = 90;

    // Check arena obstacles
    const wallHits = this.hitscanRaycaster.intersectObjects(this.arena.obstacleMeshes, false);
    const wallDist = wallHits.length > 0 ? wallHits[0].distance : 90;

    // Check enemy bot head/body hitboxes
    const botHit = this.bot.checkRaycastHit(this.hitscanRaycaster);

    // Compute tracer start from weapon muzzle in world space
    const muzzleWorld = new THREE.Vector3(0.32, -0.22, -1.05).applyMatrix4(this.camera.matrixWorld);
    let impactPoint = this.playerPos.clone().addScaledVector(baseDir, wallDist);

    if (botHit && botHit.distance < wallDist) {
      impactPoint = botHit.point;
      this.shotsHit++;

      const isHeadshot = botHit.zone === 'head';
      const dmg = isHeadshot ? HEADSHOT_DAMAGE : BODYSHOT_DAMAGE;

      if (isHeadshot) {
        this.headshots++;
        this.sound.playHeadshot();
        this.triggerHitMarker(true);
        this.spawnImpactSparks(impactPoint, 0xfbbf24, 10);
      } else {
        this.sound.playHitMarker();
        this.triggerHitMarker(false);
        this.spawnImpactSparks(impactPoint, 0x1f8fff, 6);
      }

      const eliminated = this.bot.takeDamage(dmg);
      if (eliminated) {
        this.playerScore++;
        this.sound.playElimination(true);
        this.spawnImpactSparks(this.bot.position.clone().setY(1.2), 0xff6a00, 16);
        this.showFeed(isHeadshot ? 'Headshot elim' : 'Eliminated');
        if (this.playerScore >= WIN_SCORE) {
          this.endMatch(true);
        }
      } else if (isHeadshot) {
        this.showFeed('Headshot');
      }
    } else if (wallHits.length > 0) {
      impactPoint = wallHits[0].point;
      this.spawnImpactSparks(impactPoint, 0x9aa8b8, 5);
    }

    this.spawnTracer(muzzleWorld, impactPoint);
  }

  private spawnTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    const mat = new THREE.LineBasicMaterial({
      color: 0xff8a3d,
      transparent: true,
      opacity: 0.85,
    });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.085 });
  }

  private updateTracers(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.line);
        t.line.geometry.dispose();
        (t.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (t.line.material as THREE.LineBasicMaterial).opacity = t.life / 0.085;
      }
    }
  }

  private spawnBotProjectile(origin: THREE.Vector3, direction: THREE.Vector3, damage: number): void {
    const mesh = new THREE.Mesh(this.botBoltGeo, this.botBoltMat);
    mesh.position.copy(origin);
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      position: origin.clone(),
      velocity: direction.clone().multiplyScalar(36),
      damage,
      life: 2.0,
    });
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.removeProjectile(i);
        continue;
      }

      const steps = 2;
      const stepDt = dt / steps;
      let hit = false;

      for (let s = 0; s < steps; s++) {
        p.position.addScaledVector(p.velocity, stepDt);

        for (const box of this.arena.colliders) {
          if (box.containsPoint(p.position)) {
            this.spawnImpactSparks(p.position, 0xf43f5e);
            hit = true;
            break;
          }
        }
        if (hit) break;

        if (p.position.y <= 0.05 || p.position.y >= 6.5) {
          this.spawnImpactSparks(p.position, 0xf43f5e);
          hit = true;
          break;
        }

        if (this.playerRespawnTimer <= 0) {
          const dx = p.position.x - this.playerPos.x;
          const dz = p.position.z - this.playerPos.z;
          const horizDistSq = dx * dx + dz * dz;
          const hitRadius = PLAYER_RADIUS + 0.15;
          if (horizDistSq <= hitRadius * hitRadius && p.position.y >= 0 && p.position.y <= 2.0) {
            this.damagePlayer(p.damage);
            hit = true;
            break;
          }
        }
      }

      if (hit) {
        this.removeProjectile(i);
      } else {
        p.mesh.position.copy(p.position);
      }
    }
  }

  private removeProjectile(index: number): void {
    const p = this.projectiles[index];
    this.scene.remove(p.mesh);
    this.projectiles.splice(index, 1);
  }

  private damagePlayer(amount: number): void {
    this.playerHealth = Math.max(0, this.playerHealth - amount);
    this.sound.playPlayerHurt();
    this.flashVignette(this.damageVigEl);

    if (this.playerHealth <= 0) {
      this.botScore++;
      this.sound.playElimination(false);
      this.showFeed('You were eliminated');
      if (this.botScore >= WIN_SCORE) {
        this.endMatch(false);
      } else {
        this.playerRespawnTimer = 1.5;
      }
    }
  }

  private updatePickups(dt: number): void {
    const now = performance.now() * 0.003;
    for (const pickup of this.arena.pickups) {
      if (!pickup.active) {
        pickup.respawnTimer -= dt;
        if (pickup.respawnTimer <= 0) {
          pickup.active = true;
          pickup.mesh.visible = true;
        }
        continue;
      }

      pickup.mesh.rotation.y = now;
      pickup.mesh.position.y = pickup.position.y + Math.sin(now * 1.6) * 0.12;

      if (this.playerRespawnTimer <= 0 && this.playerHealth < 100) {
        const dx = this.playerPos.x - pickup.position.x;
        const dz = this.playerPos.z - pickup.position.z;
        if (dx * dx + dz * dz < 1.75 * 1.75) {
          this.playerHealth = Math.min(100, this.playerHealth + 35);
          pickup.active = false;
          pickup.respawnTimer = 12;
          pickup.mesh.visible = false;
          this.sound.playPickup();
          this.flashVignette(this.healVigEl);
          this.showFeed('+35 health');
        }
      }
    }
  }

  private spawnImpactSparks(pos: THREE.Vector3, colorHex: number, count = 6): void {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.copy(pos);
      this.scene.add(mesh);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 9,
        Math.random() * 6 + 1,
        (Math.random() - 0.5) * 9
      );
      this.particles.push({ mesh, velocity: vel, life: 0.25 + Math.random() * 0.15 });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      pt.velocity.y -= 18 * dt;
      pt.mesh.position.addScaledVector(pt.velocity, dt);
      pt.mesh.scale.setScalar(Math.max(0.1, pt.life * 3));
    }
  }

  private triggerHitMarker(isHeadshot: boolean): void {
    this.hitMarkerEl.classList.toggle('headshot', isHeadshot);
    this.hitMarkerEl.classList.add('active');
    if (this.hitMarkerTimeout) window.clearTimeout(this.hitMarkerTimeout);
    this.hitMarkerTimeout = window.setTimeout(() => {
      this.hitMarkerEl.classList.remove('active', 'headshot');
    }, isHeadshot ? 170 : 110);
  }

  private flashVignette(el: HTMLElement): void {
    el.classList.add('active');
    window.setTimeout(() => el.classList.remove('active'), 160);
  }

  private showFeed(text: string): void {
    this.feedBannerEl.textContent = text;
    this.feedBannerEl.classList.remove('hidden');
    if (this.feedTimeout) window.clearTimeout(this.feedTimeout);
    this.feedTimeout = window.setTimeout(() => {
      this.feedBannerEl.classList.add('hidden');
    }, 1600);
  }

  private updateHud(): void {
    this.playerScoreEl.textContent = String(this.playerScore);
    this.botScoreEl.textContent = String(this.botScore);
    this.timerEl.textContent = this.formatTime(this.matchElapsed);

    this.healthValEl.textContent = String(this.playerHealth);
    this.healthBarEl.style.width = `${this.playerHealth}%`;
    this.healthBarEl.classList.toggle('low', this.playerHealth <= 30);

    const readyRatio = 1 - this.playerCooldown / PLAYER_FIRE_INTERVAL;
    this.cooldownBarEl.style.width = `${Math.round(readyRatio * 100)}%`;
    this.ammoValEl.textContent = this.playerCooldown <= 0.01 ? 'Ready' : 'Charging';
  }

  private formatTime(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
}
