import * as THREE from "three";

const ARENA = 20;
const WALL_HEIGHT = 6.4;
const PLAYER_RADIUS = 0.48;
const ENEMY_RADIUS = 0.55;
const EYE_HEIGHT = 1.68;
const MOVE_SPEED = 7.4;
const TURN_SPEED = 2.15;
const PLAYER_COOLDOWN = 0.28;
const ENEMY_COOLDOWN = 0.72;
const PLAYER_DAMAGE = 20;
const ENEMY_DAMAGE = 11;
const MAX_HEALTH = 100;

const keys = new Set();
const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const tmpVec = new THREE.Vector3();
const tmpVec2 = new THREE.Vector3();

const viewport = document.getElementById("viewport");
const hud = document.getElementById("hud");
const overlay = document.getElementById("overlay");
const result = document.getElementById("result");
const startBtn = document.getElementById("start-btn");
const restartBtn = document.getElementById("restart-btn");
const statusLine = document.getElementById("status-line");
const playerHealthBar = document.getElementById("player-health");
const enemyHealthBar = document.getElementById("enemy-health");
const playerHealthLabel = document.getElementById("player-health-label");
const enemyHealthLabel = document.getElementById("enemy-health-label");
const crosshair = document.getElementById("crosshair");
const hitMarker = document.getElementById("hit-marker");
const damageFlash = document.getElementById("damage-flash");
const resultTitle = document.getElementById("result-title");
const resultCopy = document.getElementById("result-copy");

const pillars = [
  { x: -7.5, z: -6.2, r: 1.15 },
  { x: 7.5, z: -6.2, r: 1.15 },
  { x: -7.5, z: 6.2, r: 1.15 },
  { x: 7.5, z: 6.2, r: 1.15 },
  { x: 0, z: 0, r: 1.45 },
];

const worldSolids = [];
const enemyHitboxes = [];
const tracers = [];
const sparks = [];

let renderer;
let scene;
let camera;
let gun;
let enemy;
let audioCtx;
let playing = false;
let matchOver = false;
let orbitAngle = 0.4;
let enemyFlashTimer = 0;

const player = {
  x: 0,
  z: 14.5,
  yaw: 0,
  health: MAX_HEALTH,
  cooldown: 0,
  bob: 0,
};

const rival = {
  x: 0,
  z: -14.5,
  yaw: 0,
  health: MAX_HEALTH,
  cooldown: 0.8,
  strafeDir: 1,
  think: 0,
  seenFor: 0,
  walk: 0,
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function makeCanvasTexture(draw, size = 1024) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d"), size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function paintNoise(ctx, size, alpha = 18) {
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (Math.random() - 0.5) * alpha;
    image.data[i] += n;
    image.data[i + 1] += n;
    image.data[i + 2] += n;
  }
  ctx.putImageData(image, 0, 0);
}

function floorTexture() {
  return makeCanvasTexture((ctx, size) => {
    ctx.fillStyle = "#7d786f";
    ctx.fillRect(0, 0, size, size);
    paintNoise(ctx, size, 22);

    ctx.strokeStyle = "#3a6a62";
    ctx.lineWidth = 18;
    ctx.strokeRect(90, 90, size - 180, size - 180);

    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 150, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(90, size / 2);
    ctx.lineTo(size - 90, size / 2);
    ctx.stroke();

    ctx.fillStyle = "rgba(217, 146, 59, 0.85)";
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 16, 0, Math.PI * 2);
    ctx.fill();
  });
}

function wallTexture() {
  return makeCanvasTexture((ctx, size) => {
    ctx.fillStyle = "#8d877d";
    ctx.fillRect(0, 0, size, size);
    paintNoise(ctx, size, 16);
    ctx.strokeStyle = "rgba(50, 46, 40, 0.28)";
    ctx.lineWidth = 4;
    for (let y = 0; y < size; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
    ctx.fillStyle = "#3a6a62";
    ctx.fillRect(0, size - 70, size, 18);
  }, 512);
}

function addSolid(mesh) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  worldSolids.push(mesh);
  return mesh;
}

function buildArena() {
  const floorMap = floorTexture();
  floorMap.repeat.set(1, 1);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(ARENA * 2 + 2, ARENA * 2 + 2),
    new THREE.MeshStandardMaterial({
      map: floorMap,
      roughness: 0.92,
      metalness: 0.04,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const wallMap = wallTexture();
  wallMap.repeat.set(4, 1);
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallMap,
    roughness: 0.88,
    metalness: 0.05,
  });

  const wallGeoH = new THREE.BoxGeometry(ARENA * 2 + 1.2, WALL_HEIGHT, 0.7);
  const wallGeoV = new THREE.BoxGeometry(0.7, WALL_HEIGHT, ARENA * 2 + 1.2);
  const walls = [
    [0, WALL_HEIGHT / 2, -ARENA - 0.35, wallGeoH],
    [0, WALL_HEIGHT / 2, ARENA + 0.35, wallGeoH],
    [-ARENA - 0.35, WALL_HEIGHT / 2, 0, wallGeoV],
    [ARENA + 0.35, WALL_HEIGHT / 2, 0, wallGeoV],
  ];
  for (const [x, y, z, geo] of walls) {
    const wall = new THREE.Mesh(geo, wallMat);
    wall.position.set(x, y, z);
    addSolid(wall);
  }

  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x6f6a62,
    roughness: 0.8,
    metalness: 0.08,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0xb5523a,
    roughness: 0.55,
    metalness: 0.2,
  });

  for (const pillar of pillars) {
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(pillar.r, pillar.r * 1.05, WALL_HEIGHT, 18),
      pillarMat
    );
    column.position.set(pillar.x, WALL_HEIGHT / 2, pillar.z);
    addSolid(column);

    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(pillar.r + 0.04, pillar.r + 0.04, 0.28, 18),
      bandMat
    );
    band.position.set(pillar.x, 1.5, pillar.z);
    band.castShadow = true;
    scene.add(band);
  }

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x3b3a38,
    roughness: 0.45,
    metalness: 0.55,
  });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xffd7a1,
    emissive: 0xd9923b,
    emissiveIntensity: 1.4,
    roughness: 0.3,
  });

  const lampSpots = [
    [-14, -14],
    [14, -14],
    [-14, 14],
    [14, 14],
  ];
  for (const [x, z] of lampSpots) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 8.2, 10), poleMat);
    pole.position.set(x, 4.1, z);
    pole.castShadow = true;
    scene.add(pole);

    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 0.5), lampMat);
    lamp.position.set(x, 8.15, z);
    scene.add(lamp);

    const light = new THREE.PointLight(0xffc27a, 38, 34, 1.6);
    light.position.set(x, 7.8, z);
    scene.add(light);
  }

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(80, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x243044, side: THREE.BackSide })
  );
  scene.add(sky);
}

function buildGun() {
  gun = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({
    color: 0x2d3134,
    roughness: 0.35,
    metalness: 0.7,
  });
  const grip = new THREE.MeshStandardMaterial({
    color: 0x6a4330,
    roughness: 0.7,
    metalness: 0.1,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.55), metal);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.42, 10), metal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.03, -0.42);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.12), grip);
  handle.position.set(0, -0.16, 0.08);
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.08), metal);
  sight.position.set(0, 0.1, -0.12);

  gun.add(body, barrel, handle, sight);
  gun.position.set(0.28, -0.28, -0.55);
  camera.add(gun);
}

function buildEnemy() {
  enemy = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({
    color: 0xb5523a,
    roughness: 0.7,
    metalness: 0.08,
  });
  const cream = new THREE.MeshStandardMaterial({
    color: 0xe8d7b8,
    roughness: 0.55,
    metalness: 0.05,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x2a2c2b,
    roughness: 0.4,
    metalness: 0.35,
  });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.9, 0.4), cloth);
  torso.position.y = 1.15;
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.28, 0.36), dark);
  hips.position.y = 0.62;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.38), cream);
  head.position.y = 1.82;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.08), dark);
  visor.position.set(0, 1.84, 0.18);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.7, 0.18), cloth);
  armL.position.set(-0.48, 1.12, 0);
  const armR = armL.clone();
  armR.position.x = 0.48;
  const gunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.5), dark);
  gunMesh.position.set(0.48, 1.05, 0.32);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.62, 0.24), dark);
  legL.position.set(-0.16, 0.31, 0);
  const legR = legL.clone();
  legR.position.x = 0.16;

  const parts = [torso, hips, head, visor, armL, armR, gunMesh, legL, legR];
  for (const part of parts) {
    part.castShadow = true;
    part.receiveShadow = true;
    part.userData.kind = "enemy";
    part.material = part.material.clone();
    part.material.emissive = new THREE.Color(0x000000);
    enemy.add(part);
    enemyHitboxes.push(part);
  }

  enemy.userData.kind = "enemy";
  scene.add(enemy);
}

function resolveCircle(entity, radius) {
  entity.x = clamp(entity.x, -ARENA + radius, ARENA - radius);
  entity.z = clamp(entity.z, -ARENA + radius, ARENA - radius);

  for (const pillar of pillars) {
    const dx = entity.x - pillar.x;
    const dz = entity.z - pillar.z;
    const dist = Math.hypot(dx, dz);
    const min = radius + pillar.r;
    if (dist < min) {
      if (dist < 0.0001) {
        entity.x += min;
      } else {
        entity.x = pillar.x + (dx / dist) * min;
        entity.z = pillar.z + (dz / dist) * min;
      }
    }
  }
}

function hasLineOfSight(ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const dist = Math.hypot(dx, dz);
  const steps = Math.ceil(dist / 0.35);
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const x = ax + dx * t;
    const z = az + dz * t;
    for (const pillar of pillars) {
      if (Math.hypot(x - pillar.x, z - pillar.z) < pillar.r + 0.2) {
        return false;
      }
    }
  }
  return true;
}

function occupiesWorld(x, z, radius) {
  if (
    x < -ARENA + radius ||
    x > ARENA - radius ||
    z < -ARENA + radius ||
    z > ARENA - radius
  ) {
    return true;
  }
  for (const pillar of pillars) {
    if (Math.hypot(x - pillar.x, z - pillar.z) < radius + pillar.r + 0.05) {
      return true;
    }
  }
  return false;
}

function chooseChaseHeading(fromX, fromZ, desiredYaw, preferDir) {
  const probe = 1.4;
  const offsets = [0, 0.4, 0.8, 1.2, 1.6, 2.1, 2.6];
  let bestYaw = desiredYaw + preferDir * 1.3;
  let bestScore = -Infinity;

  for (const magnitude of offsets) {
    const sides = magnitude === 0 ? [0] : [preferDir, -preferDir];
    for (const side of sides) {
      const yaw = desiredYaw + magnitude * side;
      const nextX = fromX + Math.sin(yaw) * probe;
      const nextZ = fromZ + Math.cos(yaw) * probe;
      if (occupiesWorld(nextX, nextZ, ENEMY_RADIUS)) continue;
      const seesPlayer = hasLineOfSight(nextX, nextZ, player.x, player.z) ? 3 : 0;
      const score = seesPlayer - magnitude;
      if (score > bestScore) {
        bestScore = score;
        bestYaw = yaw;
      }
    }
  }

  return bestYaw;
}

function separateFighters() {
  let dx = player.x - rival.x;
  let dz = player.z - rival.z;
  let gap = Math.hypot(dx, dz);
  const minGap = PLAYER_RADIUS + ENEMY_RADIUS;
  if (gap >= minGap) return;

  if (gap < 0.0001) {
    dx = -Math.sin(player.yaw);
    dz = -Math.cos(player.yaw);
  } else {
    dx /= gap;
    dz /= gap;
  }

  const playerX = player.x;
  const playerZ = player.z;
  player.x = rival.x + dx * minGap;
  player.z = rival.z + dz * minGap;
  resolveCircle(player, PLAYER_RADIUS);

  gap = Math.hypot(player.x - rival.x, player.z - rival.z);
  if (gap + 0.0001 >= minGap) return;

  player.x = playerX;
  player.z = playerZ;
  rival.x = player.x - dx * minGap;
  rival.z = player.z - dz * minGap;
  resolveCircle(rival, ENEMY_RADIUS);

  gap = Math.hypot(player.x - rival.x, player.z - rival.z);
  if (gap + 0.0001 >= minGap) return;

  const push = (minGap - gap) / 2;
  player.x += dx * push;
  player.z += dz * push;
  rival.x -= dx * push;
  rival.z -= dz * push;
  resolveCircle(player, PLAYER_RADIUS);
  resolveCircle(rival, ENEMY_RADIUS);
}

function setEnemyFlash(on) {
  if (!enemy) return;
  enemy.traverse((child) => {
    if (child.isMesh && child.material && child.material.emissive) {
      if (on) {
        child.material.emissive.setHex(0xd9923b);
        child.material.emissiveIntensity = 0.7;
      } else {
        child.material.emissiveIntensity = 0;
      }
    }
  });
}

function flashEnemyHit() {
  setEnemyFlash(true);
  window.clearTimeout(enemyFlashTimer);
  enemyFlashTimer = window.setTimeout(() => setEnemyFlash(false), 80);
}

function beep(freq, duration, type = "square", gainValue = 0.04) {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.value = gainValue;
  gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

function spawnTracer(from, to, color) {
  const geometry = new THREE.BufferGeometry().setFromPoints([from, to]);
  const line = new THREE.Line(
    geometry,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 })
  );
  scene.add(line);
  tracers.push({ line, life: 0.08 });
}

function spawnSpark(point, color) {
  const spark = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 8),
    new THREE.MeshBasicMaterial({ color })
  );
  spark.position.copy(point);
  scene.add(spark);
  sparks.push({ spark, life: 0.16 });
}

function updateEffects(dt) {
  for (let i = tracers.length - 1; i >= 0; i -= 1) {
    const tracer = tracers[i];
    tracer.life -= dt;
    tracer.line.material.opacity = Math.max(0, tracer.life / 0.08);
    if (tracer.life <= 0) {
      scene.remove(tracer.line);
      tracer.line.geometry.dispose();
      tracer.line.material.dispose();
      tracers.splice(i, 1);
    }
  }

  for (let i = sparks.length - 1; i >= 0; i -= 1) {
    const item = sparks[i];
    item.life -= dt;
    item.spark.scale.setScalar(1 + (0.16 - item.life) * 8);
    if (item.life <= 0) {
      scene.remove(item.spark);
      item.spark.geometry.dispose();
      item.spark.material.dispose();
      sparks.splice(i, 1);
    }
  }
}

function setHealthUi() {
  playerHealthBar.style.transform = `scaleX(${player.health / MAX_HEALTH})`;
  enemyHealthBar.style.transform = `scaleX(${rival.health / MAX_HEALTH})`;
  playerHealthLabel.textContent = String(Math.max(0, Math.round(player.health)));
  enemyHealthLabel.textContent = String(Math.max(0, Math.round(rival.health)));
}

function flashDamage() {
  damageFlash.hidden = false;
  window.setTimeout(() => {
    damageFlash.hidden = true;
  }, 140);
}

function showHit() {
  hitMarker.hidden = false;
  window.setTimeout(() => {
    hitMarker.hidden = true;
  }, 160);
}

function endMatch(won) {
  matchOver = true;
  playing = false;
  hud.hidden = true;
  result.hidden = false;
  resultTitle.textContent = won ? "You took the pit" : "The rival held the pit";
  resultCopy.textContent = won
    ? "The rival is down. The hall is yours until the next bout."
    : "You were dropped. Catch your breath and step back in.";
  beep(won ? 520 : 160, 0.35, "triangle", 0.05);
}

function shootFromPlayer() {
  if (player.cooldown > 0 || matchOver) return;
  player.cooldown = PLAYER_COOLDOWN;
  crosshair.classList.add("firing");
  window.setTimeout(() => crosshair.classList.remove("firing"), 80);
  beep(240, 0.08, "square", 0.035);

  scene.updateMatrixWorld(true);
  const origin = camera.getWorldPosition(new THREE.Vector3());
  const direction = camera.getWorldDirection(new THREE.Vector3());
  raycaster.set(origin, direction);
  const hits = raycaster.intersectObjects([...worldSolids, ...enemyHitboxes], false);
  const muzzle = gun.localToWorld(new THREE.Vector3(0, 0.03, -0.64));
  let end = origin.clone().add(direction.multiplyScalar(48));

  if (hits.length) {
    const hit = hits[0];
    end = hit.point.clone();
    spawnSpark(hit.point, hit.object.userData.kind === "enemy" ? 0xd9923b : 0xefe6d2);
    if (hit.object.userData.kind === "enemy") {
      rival.health -= PLAYER_DAMAGE;
      showHit();
      beep(620, 0.07, "triangle", 0.04);
      flashEnemyHit();
      if (rival.health <= 0) {
        rival.health = 0;
        setHealthUi();
        endMatch(true);
      }
    }
  }

  spawnTracer(muzzle, end, 0xffe1a8);
  gun.position.z = -0.48;
}

function shootFromEnemy() {
  if (rival.cooldown > 0 || matchOver) return;
  rival.cooldown = ENEMY_COOLDOWN;
  beep(180, 0.08, "sawtooth", 0.03);

  const origin = new THREE.Vector3(rival.x, 1.45, rival.z);
  const target = new THREE.Vector3(player.x, EYE_HEIGHT, player.z);
  const distance = origin.distanceTo(target);
  const spread = 0.035 + distance * 0.0045;
  target.x += (Math.random() - 0.5) * spread * 18;
  target.y += (Math.random() - 0.5) * spread * 10;
  target.z += (Math.random() - 0.5) * spread * 18;

  const direction = target.sub(origin).normalize();
  scene.updateMatrixWorld(true);
  raycaster.set(origin, direction);
  const hits = raycaster.intersectObjects(worldSolids, false);
  let end = origin.clone().add(direction.multiplyScalar(48));
  let struckPlayer = false;

  const playerHitDist = rayToPlayer(origin, direction);
  const wallDist = hits.length ? hits[0].distance : Infinity;
  if (playerHitDist < wallDist && playerHitDist < 48) {
    struckPlayer = true;
    end = origin.clone().add(direction.multiplyScalar(playerHitDist));
  } else if (hits.length) {
    end = hits[0].point.clone();
    spawnSpark(hits[0].point, 0xefe6d2);
  }

  spawnTracer(new THREE.Vector3(rival.x, 1.2, rival.z), end, 0xff8a6a);

  if (struckPlayer) {
    player.health -= ENEMY_DAMAGE;
    flashDamage();
    beep(110, 0.12, "square", 0.045);
    if (player.health <= 0) {
      player.health = 0;
      setHealthUi();
      endMatch(false);
    }
  }
}

function rayToPlayer(origin, direction) {
  tmpVec.set(player.x, EYE_HEIGHT * 0.72, player.z).sub(origin);
  const along = tmpVec.dot(direction);
  if (along < 0) return Infinity;
  tmpVec2.copy(direction).multiplyScalar(along);
  const closest = origin.clone().add(tmpVec2);
  const dx = closest.x - player.x;
  const dy = closest.y - EYE_HEIGHT * 0.72;
  const dz = closest.z - player.z;
  const radius = 0.52;
  if (dx * dx + dz * dz < radius * radius && Math.abs(dy) < 0.95) {
    return along;
  }
  return Infinity;
}

function updatePlayer(dt) {
  if (keys.has("ArrowLeft")) player.yaw += TURN_SPEED * dt;
  if (keys.has("ArrowRight")) player.yaw -= TURN_SPEED * dt;

  let step = 0;
  if (keys.has("ArrowUp")) step += 1;
  if (keys.has("ArrowDown")) step -= 1;

  if (step !== 0) {
    player.x -= Math.sin(player.yaw) * MOVE_SPEED * step * dt;
    player.z -= Math.cos(player.yaw) * MOVE_SPEED * step * dt;
    player.bob += dt * 10;
  } else {
    player.bob += dt * 2;
  }

  resolveCircle(player, PLAYER_RADIUS);
  separateFighters();

  camera.position.set(
    player.x,
    EYE_HEIGHT + Math.sin(player.bob) * (step !== 0 ? 0.035 : 0.01),
    player.z
  );
  camera.rotation.set(0, player.yaw, 0);
  gun.position.z += (-0.55 - gun.position.z) * Math.min(1, dt * 14);

  player.cooldown = Math.max(0, player.cooldown - dt);
  if (keys.has("Space")) shootFromPlayer();
}

function updateEnemy(dt) {
  rival.think -= dt;
  rival.cooldown = Math.max(0, rival.cooldown - dt);

  const dx = player.x - rival.x;
  const dz = player.z - rival.z;
  const dist = Math.hypot(dx, dz);
  const desiredYaw = Math.atan2(dx, dz);
  let yawDiff = desiredYaw - rival.yaw;
  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
  rival.yaw += clamp(yawDiff, -2.4 * dt, 2.4 * dt);

  const los = hasLineOfSight(rival.x, rival.z, player.x, player.z);
  rival.seenFor = los ? rival.seenFor + dt : 0;

  if (rival.think <= 0) {
    rival.strafeDir = Math.random() > 0.5 ? 1 : -1;
    rival.think = 0.55 + Math.random() * 0.7;
  }

  let mx = 0;
  let mz = 0;
  if (!los || dist > 11) {
    const heading = chooseChaseHeading(rival.x, rival.z, desiredYaw, rival.strafeDir);
    mx = Math.sin(heading);
    mz = Math.cos(heading);
  } else if (dist < 6) {
    mx = -Math.sin(desiredYaw);
    mz = -Math.cos(desiredYaw);
  } else {
    mx = Math.cos(desiredYaw) * rival.strafeDir;
    mz = -Math.sin(desiredYaw) * rival.strafeDir;
  }

  const speed = los ? 4.6 : 5.5;
  rival.x += mx * speed * dt;
  rival.z += mz * speed * dt;
  rival.walk += dt * 9;
  resolveCircle(rival, ENEMY_RADIUS);
  separateFighters();

  enemy.position.set(rival.x, 0, rival.z);
  enemy.rotation.y = rival.yaw;
  enemy.position.y = Math.abs(Math.sin(rival.walk)) * 0.04;

  const facing = Math.abs(yawDiff) < 0.22;
  if (los && facing && rival.seenFor > 0.35 && dist < 22) {
    shootFromEnemy();
  }
}

function updateIdleCamera(dt) {
  orbitAngle += dt * 0.12;
  camera.position.set(Math.sin(orbitAngle) * 26, 11, Math.cos(orbitAngle) * 26);
  camera.lookAt(0, 1.2, 0);
  enemy.rotation.y += dt * 0.3;
}

function resetMatch() {
  player.x = 0;
  player.z = 14.5;
  player.yaw = 0;
  player.health = MAX_HEALTH;
  player.cooldown = 0;
  player.bob = 0;

  rival.x = 0;
  rival.z = -14.5;
  rival.yaw = 0;
  rival.health = MAX_HEALTH;
  rival.cooldown = 0.9;
  rival.strafeDir = 1;
  rival.think = 0.4;
  rival.seenFor = 0;
  rival.walk = 0;

  matchOver = false;
  window.clearTimeout(enemyFlashTimer);
  setEnemyFlash(false);
  setHealthUi();
  enemy.position.set(rival.x, 0, rival.z);
  enemy.rotation.y = rival.yaw;
}

function startMatch() {
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === "suspended") audioCtx.resume();
  resetMatch();
  overlay.hidden = true;
  result.hidden = true;
  hud.hidden = false;
  playing = true;
  startBtn.blur();
  restartBtn.blur();
  camera.fov = 72;
  camera.updateProjectionMatrix();
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function tick() {
  const dt = Math.min(clock.getDelta(), 0.033);
  if (playing && !matchOver) {
    updatePlayer(dt);
    updateEnemy(dt);
  } else if (!playing && overlay.hidden === false) {
    updateIdleCamera(dt);
  } else if (matchOver) {
    camera.position.y = EYE_HEIGHT;
  }

  updateEffects(dt);
  setHealthUi();
  renderer.render(scene, camera);
}

function init() {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch (error) {
    statusLine.hidden = false;
    statusLine.textContent = "This browser could not start WebGL, so the arena cannot open.";
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  viewport.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x243044, 28, 70);
  scene.background = new THREE.Color(0x243044);

  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.08, 120);
  scene.add(camera);

  const hemi = new THREE.HemisphereLight(0xb9c6d6, 0x5a5348, 0.7);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd2a1, 1.15);
  sun.position.set(8, 16, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -28;
  sun.shadow.camera.right = 28;
  sun.shadow.camera.top = 28;
  sun.shadow.camera.bottom = -28;
  scene.add(sun);

  buildArena();
  buildGun();
  buildEnemy();
  resetMatch();

  window.addEventListener("resize", onResize);
  window.addEventListener("keydown", (event) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) {
      event.preventDefault();
      keys.add(event.code);
    }
  });
  window.addEventListener("keyup", (event) => {
    keys.delete(event.code);
  });
  window.addEventListener("blur", () => keys.clear());

  startBtn.addEventListener("click", startMatch);
  restartBtn.addEventListener("click", startMatch);

  renderer.setAnimationLoop(tick);
}

init();
