import * as THREE from './vendor/three/three.module.js';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from './vendor/three/addons/utils/SkeletonUtils.js';

const FILES = ['A', 'B', 'C', 'D', 'E'];
const TILE_MODELS = [
  ['sand-tile-a.glb', 'sand-tile-b.glb', 'grass-tile.glb', 'grass-tile-b.glb', 'grass-tile.glb'],
  ['sand-tile-b.glb', 'grass-tile.glb', 'grass-tile-b.glb', 'stone-tile-a.glb', 'grass-tile.glb'],
  ['grass-tile-b.glb', 'grass-tile.glb', 'stone-tile-b.glb', 'stone-tile-a.glb', 'grass-tile-b.glb'],
  ['grass-tile.glb', 'stone-tile-a.glb', 'stone-tile-b.glb', 'grass-tile.glb', 'sand-tile-a.glb'],
  ['sand-tile-a.glb', 'grass-tile-b.glb', 'grass-tile.glb', 'sand-tile-b.glb', 'sand-tile-a.glb'],
];
const CRACKED = {
  grass: 'grass-tile-cracked.glb',
  sand: 'sand-tile-cracked.glb',
  stone: 'stone-tile-cracked.glb',
};

const DIM_MS = 420;
const HOP_MS = 780;
const PAUSE_MS = 1400;
const SHAKE_MS = 1100;
const CRACK_MS = 700;
const TILT_MS = 800;
const SLIDE_MS = 1200;
const BOTTLE_MS = 900;

function tileName(col, row) {
  return `${FILES[col]}${row + 1}`;
}

function parseTile(tile) {
  if (!tile || tile.length < 2) {
    return null;
  }
  const col = FILES.indexOf(tile[0]);
  const row = Number(tile[1]) - 1;
  if (col < 0 || row < 0 || row > 4) {
    return null;
  }
  return { col, row };
}

function tilePosition(col, row) {
  return new THREE.Vector3(col - 2, 0, row - 2);
}

function terrainKind(file) {
  if (file.startsWith('sand')) return 'sand';
  if (file.startsWith('stone')) return 'stone';
  return 'grass';
}

function revealKey(next) {
  if (!next || !next.lastReveal) {
    return null;
  }
  const reveal = next.lastReveal;
  return [
    reveal.sunkNow.join(','),
    reveal.moves.join(','),
    reveal.roundWinner,
    reveal.matchWinner,
    reveal.replay,
    next.round,
    next.turn,
    next.scores.join('-'),
  ].join('|');
}

function canUseWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch (err) {
    return false;
  }
}

function forceFallback() {
  const params = new URLSearchParams(window.location.search);
  return params.get('webgl') === '0' || params.get('renderer') === '2d';
}

function createBoard3D(canvas, wrap) {
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = motionQuery.matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x07111f, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x07111f, 14, 26);

  const camera = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.1, 40);
  camera.position.set(7.2, 8.4, 7.2);
  camera.lookAt(0, 0.05, 0);

  scene.add(new THREE.HemisphereLight(0x8fb0d8, 0x1a140e, 0.55));
  const key = new THREE.DirectionalLight(0xffe2b8, 1.35);
  key.position.set(4.5, 8.5, 3.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 24;
  key.shadow.camera.left = -6;
  key.shadow.camera.right = 6;
  key.shadow.camera.top = 6;
  key.shadow.camera.bottom = -6;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x6f93c4, 0.35);
  fill.position.set(-5, 3.5, -2);
  scene.add(fill);

  const waterUniforms = {
    uTime: { value: 0 },
    uStorm: { value: 0 },
    uDeep: { value: new THREE.Color(0x123552) },
    uCrest: { value: new THREE.Color(0x3d7eaa) },
  };
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18, 48, 48),
    new THREE.ShaderMaterial({
      uniforms: waterUniforms,
      vertexShader: `
        uniform float uTime;
        uniform float uStorm;
        varying float vWave;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 pos = position;
          float storm = 0.7 + uStorm * 1.8;
          float wave = sin(pos.x * 1.7 + uTime * (0.8 + uStorm)) * 0.055 * storm;
          wave += cos(pos.y * 2.1 - uTime * (0.6 + uStorm * 0.8)) * 0.042 * storm;
          pos.z += wave;
          vWave = wave;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uDeep;
        uniform vec3 uCrest;
        uniform float uStorm;
        varying float vWave;
        varying vec2 vUv;
        void main() {
          float crest = smoothstep(-0.03, 0.06, vWave);
          vec3 color = mix(uDeep, uCrest, crest * (0.45 + uStorm * 0.45));
          float vignette = smoothstep(1.15, 0.42, distance(vUv, vec2(0.5)));
          gl_FragColor = vec4(color * (0.55 + 0.45 * vignette), 1.0);
        }
      `,
    })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.46;
  scene.add(water);

  const labels = document.createElement('div');
  labels.className = 'board-labels';
  labels.setAttribute('aria-hidden', 'true');
  wrap.appendChild(labels);

  const dim = document.createElement('div');
  dim.className = 'board-dim';
  wrap.appendChild(dim);

  const bottleNote = document.createElement('p');
  bottleNote.className = 'bottle-note';
  bottleNote.hidden = true;
  wrap.appendChild(bottleNote);

  const loader = new GLTFLoader();
  const tileRoots = new Map();
  const tileKinds = new Map();
  const tileMeshes = [];
  const tileLabelEls = new Map();
  const playerLabelEls = {};
  const tileMarks = new Map();
  const crackedSources = {};
  let figureSource = null;
  let figureClips = [];
  let bottleRoot = null;
  let scrollRoot = null;
  let youFigure = null;
  let opponentFigure = null;
  let view = null;
  let shown = null;
  let ready = false;
  let running = false;
  let raf = 0;
  let lastFrame = 0;
  let layout = { width: 360, height: 330 };
  let lastRevealKey = null;
  let sequence = null;
  let pendingView = null;
  let bottleUntil = 0;
  const ripples = [];
  const bubbles = [];
  const clock = new THREE.Clock();

  function stormAmount(next) {
    const sunk = (next && next.sunk && next.sunk.length) || 0;
    return Math.min(1, sunk / 16);
  }

  function resize() {
    const cssWidth = Math.max(260, Math.floor(wrap.clientWidth));
    const cssHeight = Math.round(cssWidth * 0.92);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    layout = { width: cssWidth, height: cssHeight };
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    renderer.setPixelRatio(dpr);
    renderer.setSize(cssWidth, cssHeight, false);
    const aspect = cssWidth / cssHeight;
    const viewSize = 7.8;
    camera.left = (-viewSize * aspect) / 2;
    camera.right = (viewSize * aspect) / 2;
    camera.top = viewSize / 2;
    camera.bottom = -viewSize / 2;
    camera.updateProjectionMatrix();
  }

  function prepareMaterials(root) {
    root.traverse((child) => {
      if (!child.isMesh) {
        return;
      }
      child.castShadow = true;
      child.receiveShadow = true;
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      const cloned = materials.map((material) => {
        const copy = material.clone();
        if (copy.map) {
          copy.map.colorSpace = THREE.SRGBColorSpace;
        }
        return copy;
      });
      child.material = Array.isArray(child.material) ? cloned : cloned[0];
    });
  }

  function hideStrayMeshes(root) {
    const doomed = [];
    root.traverse((child) => {
      if ((child.isMesh || child.isCamera || child.isLight) && /^(Icosphere|Camera|Cube|Light)$/i.test(child.name)) {
        doomed.push(child);
      }
    });
    doomed.forEach((child) => child.parent && child.parent.remove(child));
  }

  function recolorLantern(root, color) {
    root.traverse((child) => {
      if (!child.isMesh) {
        return;
      }
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((material) => {
        if (material.name !== 'Lantern') {
          return;
        }
        material.color = new THREE.Color(color);
        material.emissive = new THREE.Color(color);
        material.emissiveIntensity = 1.15;
        material.userData.baseEmissive = 1.15;
      });
    });
  }

  function makeFigure(lanternColor) {
    const figure = cloneSkinned(figureSource);
    hideStrayMeshes(figure);
    prepareMaterials(figure);
    recolorLantern(figure, lanternColor);
    const mixer = new THREE.AnimationMixer(figure);
    const actions = {};
    figureClips.forEach((clip) => {
      actions[clip.name] = mixer.clipAction(clip);
    });
    if (actions.idle) {
      actions.idle.play();
    }
    scene.add(figure);
    return { root: figure, mixer, actions, lantern: 1 };
  }

  function playAction(figure, name, loop) {
    if (!figure || !figure.actions[name]) {
      return;
    }
    Object.values(figure.actions).forEach((action) => {
      if (action !== figure.actions[name]) {
        action.fadeOut(0.12);
      }
    });
    const action = figure.actions[name];
    action.reset();
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.fadeIn(0.12);
    action.play();
  }

  function loadModel(file) {
    return loader.loadAsync(`/models/${file}`);
  }

  async function loadIsland() {
    const needed = new Set([...TILE_MODELS.flat(), ...Object.values(CRACKED), 'hooded-figure.glb', 'glass-bottle.glb', 'paper-scroll.glb']);
    const loaded = {};
    await Promise.all(
      [...needed].map(async (file) => {
        loaded[file] = await loadModel(file);
      })
    );

    Object.entries(CRACKED).forEach(([kind, file]) => {
      crackedSources[kind] = loaded[file].scene;
    });

    figureSource = loaded['hooded-figure.glb'].scene;
    figureClips = loaded['hooded-figure.glb'].animations || [];
    hideStrayMeshes(figureSource);

    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        const name = tileName(col, row);
        const file = TILE_MODELS[row][col];
        const tile = loaded[file].scene.clone(true);
        prepareMaterials(tile);
        tile.position.copy(tilePosition(col, row));
        tile.userData.tile = name;
        tile.traverse((child) => {
          if (child.isMesh) {
            child.userData.tile = name;
            tileMeshes.push(child);
          }
        });
        scene.add(tile);
        tileRoots.set(name, tile);
        tileKinds.set(name, terrainKind(file));
      }
    }

    youFigure = makeFigure(0xf0b24a);
    opponentFigure = makeFigure(0xef6f66);

    bottleRoot = loaded['glass-bottle.glb'].scene.clone(true);
    prepareMaterials(bottleRoot);
    bottleRoot.position.set(-0.15, 0.02, 2.95);
    bottleRoot.scale.setScalar(2.6);
    bottleRoot.visible = false;
    scene.add(bottleRoot);

    scrollRoot = loaded['paper-scroll.glb'].scene.clone(true);
    prepareMaterials(scrollRoot);
    scrollRoot.position.set(0.45, 0.04, 2.9);
    scrollRoot.scale.setScalar(1.8);
    scrollRoot.visible = false;
    scene.add(scrollRoot);

    const props = [
      ['grass-tuft.glb', 0.15, 0.02, -2.15, 1.6],
      ['pebbles.glb', -2.2, 0.02, 2.15, 1.5],
      ['driftwood.glb', 2.2, 0.01, -2.2, 1.4],
      ['broken-signpost.glb', -2.15, 0.02, -2.2, 1.5],
    ];
    await Promise.all(
      props.map(async ([file, x, y, z, scale]) => {
        const gltf = await loadModel(file);
        const prop = gltf.scene.clone(true);
        prepareMaterials(prop);
        prop.position.set(x, y, z);
        prop.scale.setScalar(scale);
        scene.add(prop);
      })
    );

    ready = true;
  }

  function setTileLook(tile, highlight, threat) {
    const root = tileRoots.get(tile);
    if (!root) {
      return;
    }
    root.traverse((child) => {
      if (!child.isMesh) {
        return;
      }
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((material) => {
        if (threat) {
          material.emissive = new THREE.Color(0xc4332c);
          material.emissiveIntensity = 0.72;
        } else if (highlight) {
          material.emissive = new THREE.Color(0xf0c56a);
          material.emissiveIntensity = 0.55;
        } else {
          material.emissive = new THREE.Color(0x000000);
          material.emissiveIntensity = 0;
        }
      });
    });
    setTileMark(tile, highlight, threat);
  }

  function setTileMark(tile, highlight, threat) {
    let mark = tileMarks.get(tile);
    if (!mark) {
      mark = new THREE.Mesh(
        new THREE.RingGeometry(0.28, 0.43, 28),
        new THREE.MeshBasicMaterial({
          color: 0xf0c56a,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      mark.rotation.x = -Math.PI / 2;
      mark.renderOrder = 2;
      scene.add(mark);
      tileMarks.set(tile, mark);
    }
    const root = tileRoots.get(tile);
    const show = Boolean(root && root.visible && (highlight || threat));
    mark.visible = show;
    if (!show) {
      return;
    }
    const parsed = parseTile(tile);
    const pos = tilePosition(parsed.col, parsed.row);
    mark.position.set(pos.x, 0.03, pos.z);
    mark.material.color.set(threat ? 0xff6a5c : 0xf0c56a);
  }

  function setLantern(figure, amount) {
    if (!figure) {
      return;
    }
    figure.lantern = amount;
    figure.root.traverse((child) => {
      if (!child.isMesh) {
        return;
      }
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((material) => {
        if (material.name === 'Lantern') {
          material.emissiveIntensity = (material.userData.baseEmissive || 1.15) * amount;
        }
      });
    });
  }

  function placeFigure(figure, tile, offsetX, y) {
    if (!figure) {
      return;
    }
    const parsed = parseTile(tile);
    if (!parsed) {
      figure.root.visible = false;
      return;
    }
    const pos = tilePosition(parsed.col, parsed.row);
    figure.root.visible = true;
    figure.root.position.set(pos.x + offsetX, y || 0, pos.z);
  }

  function snapshot(next) {
    return {
      sunk: new Set((next && next.sunk) || []),
      youTile: next && next.you ? next.you.tile : null,
      opponentTile: next && next.opponent ? next.opponent.tile : null,
      seenThreat: next ? next.seenThreat : null,
      warningTiles: new Set((next && next.phase === 'warning' && !next.you.warningSent && next.warningTiles) || []),
      moveTiles: new Set((next && next.phase === 'move' && !next.you.moveSent && next.moveTiles) || []),
      phase: next ? next.phase : null,
      warnings: next ? next.warnings : null,
    };
  }

  function project(point) {
    const projected = point.clone().project(camera);
    return {
      x: (projected.x * 0.5 + 0.5) * layout.width,
      y: (-projected.y * 0.5 + 0.5) * layout.height,
    };
  }

  function ensureLabels() {
    if (tileLabelEls.size) {
      return;
    }
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        const name = tileName(col, row);
        const el = document.createElement('span');
        el.className = 'tile-label';
        el.textContent = name;
        labels.appendChild(el);
        tileLabelEls.set(name, el);
      }
    }
    [
      { key: 'you', text: 'You' },
      { key: 'opponent', text: 'Opponent' },
    ].forEach((entry) => {
      const el = document.createElement('span');
      el.className = `player-label ${entry.key}`;
      el.textContent = entry.text;
      labels.appendChild(el);
      playerLabelEls[entry.key] = el;
    });
  }

  function renderLabels() {
    if (!shown) {
      return;
    }
    ensureLabels();
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        const name = tileName(col, row);
        const el = tileLabelEls.get(name);
        const root = tileRoots.get(name);
        if (!el) {
          continue;
        }
        if (!root || !root.visible) {
          el.hidden = true;
          continue;
        }
        const pos = tilePosition(col, row);
        const screen = project(new THREE.Vector3(pos.x, 0.04, pos.z + 0.28));
        el.hidden = false;
        el.style.left = `${screen.x}px`;
        el.style.top = `${screen.y}px`;
      }
    }

    [
      { figure: youFigure, key: 'you' },
      { figure: opponentFigure, key: 'opponent' },
    ].forEach((entry) => {
      const el = playerLabelEls[entry.key];
      if (!el) {
        return;
      }
      if (!entry.figure || !entry.figure.root.visible) {
        el.hidden = true;
        return;
      }
      const screen = project(entry.figure.root.position.clone().add(new THREE.Vector3(0, 0.62, 0)));
      el.hidden = false;
      el.style.left = `${screen.x}px`;
      el.style.top = `${screen.y}px`;
    });
  }

  function applyShown() {
    if (!ready || !shown) {
      return;
    }
    tileRoots.forEach((root, name) => {
      const cracking = sequence && sequence.cracks && sequence.cracks.has(name);
      root.visible = !shown.sunk.has(name) && !cracking;
      if (root.visible) {
        if (!sequence || sequence.phase === 'dim' || sequence.phase === 'hop' || sequence.phase === 'pause') {
          root.position.copy(tilePosition(parseTile(name).col, parseTile(name).row));
          root.rotation.set(0, 0, 0);
        }
        setTileLook(name, shown.warningTiles.has(name) || shown.moveTiles.has(name), shown.seenThreat === name);
      } else {
        setTileMark(name, false, false);
      }
    });

    const shared = shown.youTile && shown.youTile === shown.opponentTile;
    if (!sequence || sequence.phase === 'idle') {
      placeFigure(youFigure, shown.youTile, shared ? -0.16 : 0, 0);
      placeFigure(opponentFigure, shown.opponentTile, shared ? 0.16 : 0, 0);
    }

    const storm = stormAmount({ sunk: [...shown.sunk] });
    waterUniforms.uStorm.value = storm;
    const sky = new THREE.Color(0x07111f).lerp(new THREE.Color(0x101820), storm);
    renderer.setClearColor(sky, 1);
    scene.fog.color.copy(sky);

    const showBottle = Boolean(shown.warnings) && shown.phase === 'move';
    if (bottleRoot) {
      bottleRoot.visible = showBottle;
    }
    if (scrollRoot) {
      scrollRoot.visible = showBottle;
      const open = reducedMotion ? 1 : Math.min(1, Math.max(0, 1 - (bottleUntil - performance.now()) / BOTTLE_MS));
      scrollRoot.scale.set(0.7 + open * 1.1, 1.5, 0.7 + open * 1.1);
    }
    if (showBottle && shown.warnings) {
      const youWarn = shown.warnings.you == null ? 'no warning' : shown.warnings.you;
      const oppWarn = shown.warnings.opponent == null ? 'no warning' : shown.warnings.opponent;
      bottleNote.hidden = false;
      bottleNote.textContent = `Bottle: you warned ${youWarn}. Opponent warned ${oppWarn}.`;
    } else {
      bottleNote.hidden = true;
    }
  }

  function spawnRipple(tile) {
    const parsed = parseTile(tile);
    if (!parsed) {
      return;
    }
    const pos = tilePosition(parsed.col, parsed.row);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.16, 24),
      new THREE.MeshBasicMaterial({ color: 0xa4cee8, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, -0.32, pos.z);
    scene.add(ring);
    ripples.push({ mesh: ring, born: performance.now() });
  }

  function spawnBubbles(tile) {
    const parsed = parseTile(tile);
    if (!parsed) {
      return;
    }
    const pos = tilePosition(parsed.col, parsed.row);
    for (let i = 0; i < 5; i += 1) {
      const bubble = new THREE.Mesh(
        new THREE.SphereGeometry(0.025 + Math.random() * 0.02, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xd5e7f5, transparent: true, opacity: 0.7 })
      );
      bubble.position.set(pos.x + (Math.random() - 0.5) * 0.4, -0.34, pos.z + (Math.random() - 0.5) * 0.4);
      scene.add(bubble);
      bubbles.push({ mesh: bubble, born: performance.now(), speed: 0.18 + Math.random() * 0.12 });
    }
  }

  function showCracks(tile) {
    const kind = tileKinds.get(tile) || 'grass';
    const source = crackedSources[kind];
    if (!source) {
      return null;
    }
    const cracked = source.clone(true);
    prepareMaterials(cracked);
    const parsed = parseTile(tile);
    cracked.position.copy(tilePosition(parsed.col, parsed.row));
    scene.add(cracked);
    return cracked;
  }

  function clearFx() {
    ripples.splice(0).forEach((item) => scene.remove(item.mesh));
    bubbles.splice(0).forEach((item) => scene.remove(item.mesh));
    if (sequence && sequence.cracks) {
      sequence.cracks.forEach((group) => scene.remove(group));
    }
  }

  function markRevealBusy(busy) {
    document.body.dataset.revealBusy = busy ? '1' : '0';
    window.dispatchEvent(new Event('liars-reveal'));
  }

  function finishSequence() {
    clearFx();
    sequence = null;
    markRevealBusy(false);
    dim.style.opacity = '0';
    if (pendingView) {
      shown = snapshot(pendingView);
      view = pendingView;
      pendingView = null;
    }
    setLantern(youFigure, 1);
    setLantern(opponentFigure, 1);
    playAction(youFigure, 'idle', true);
    playAction(opponentFigure, 'idle', true);
    applyShown();
  }

  function startReveal(next) {
    const reveal = next.lastReveal;
    const fromYou = shown ? shown.youTile : next.you.tile;
    const fromOpp = shown ? shown.opponentTile : next.opponent.tile;
    const toYou = reveal.moves[next.you.seat];
    const toOpp = reveal.moves[next.opponent.seat];
    pendingView = next;
    markRevealBusy(true);

    if (reducedMotion) {
      shown = snapshot(next);
      finishSequence();
      return;
    }

    sequence = {
      phase: 'dim',
      start: performance.now(),
      fromYou,
      fromOpp,
      toYou,
      toOpp,
      sunkNow: reveal.sunkNow.slice(),
      cracks: new Map(),
      shook: false,
    };
    shown.warningTiles = new Set();
    shown.moveTiles = new Set();
    shown.seenThreat = null;
  }

  function lerpTile(fromTile, toTile, t, offsetX) {
    const from = parseTile(fromTile) || parseTile(toTile);
    const to = parseTile(toTile) || from;
    if (!from || !to) {
      return null;
    }
    const a = tilePosition(from.col, from.row);
    const b = tilePosition(to.col, to.row);
    const hop = Math.sin(Math.min(1, t) * Math.PI) * 0.16;
    return new THREE.Vector3(
      a.x + (b.x - a.x) * t + offsetX,
      hop,
      a.z + (b.z - a.z) * t
    );
  }

  function updateSequence(now) {
    if (!sequence) {
      return;
    }
    const elapsed = now - sequence.start;
    const sharedEnd = sequence.toYou && sequence.toYou === sequence.toOpp;

    if (sequence.phase === 'dim') {
      dim.style.opacity = String(Math.min(0.55, (elapsed / DIM_MS) * 0.55));
      if (elapsed >= DIM_MS) {
        sequence.phase = 'hop';
        sequence.start = now;
        playAction(youFigure, 'hop', false);
        playAction(opponentFigure, 'hop', false);
      }
      return;
    }

    if (sequence.phase === 'hop') {
      const t = Math.min(1, elapsed / HOP_MS);
      const youPos = lerpTile(sequence.fromYou, sequence.toYou, t, sharedEnd ? -0.16 : 0);
      const oppPos = lerpTile(sequence.fromOpp, sequence.toOpp, t, sharedEnd ? 0.16 : 0);
      if (youPos) {
        youFigure.root.visible = true;
        youFigure.root.position.copy(youPos);
      }
      if (oppPos) {
        opponentFigure.root.visible = true;
        opponentFigure.root.position.copy(oppPos);
      }
      shown.youTile = sequence.toYou;
      shown.opponentTile = sequence.toOpp;
      if (t >= 1) {
        sequence.phase = 'pause';
        sequence.start = now;
        playAction(youFigure, 'idle', true);
        playAction(opponentFigure, 'idle', true);
      }
      return;
    }

    if (sequence.phase === 'pause') {
      if (elapsed >= PAUSE_MS) {
        sequence.phase = 'shake';
        sequence.start = now;
      }
      return;
    }

    if (sequence.phase === 'shake') {
      const shake = Math.sin(elapsed / 28) * 0.035;
      sequence.sunkNow.forEach((tile) => {
        const root = tileRoots.get(tile);
        if (root) {
          const parsed = parseTile(tile);
          const pos = tilePosition(parsed.col, parsed.row);
          root.position.set(pos.x + shake, 0, pos.z);
        }
      });
      if (elapsed >= SHAKE_MS) {
        sequence.phase = 'crack';
        sequence.start = now;
        sequence.sunkNow.forEach((tile) => {
          const root = tileRoots.get(tile);
          if (root) {
            root.visible = false;
          }
          const cracked = showCracks(tile);
          if (cracked) {
            sequence.cracks.set(tile, cracked);
          }
        });
      }
      return;
    }

    if (sequence.phase === 'crack') {
      if (elapsed >= CRACK_MS) {
        sequence.phase = 'tilt';
        sequence.start = now;
      }
      return;
    }

    if (sequence.phase === 'tilt' || sequence.phase === 'slide') {
      const tiltT = sequence.phase === 'tilt' ? Math.min(1, elapsed / TILT_MS) : 1;
      const slideT = sequence.phase === 'slide' ? Math.min(1, elapsed / SLIDE_MS) : 0;
      sequence.cracks.forEach((group) => {
        group.rotation.z = 0.28 * tiltT + 0.18 * slideT;
        group.position.y = -0.04 * tiltT - slideT * 0.55;
      });
      sequence.sunkNow.forEach((tile) => {
        if (sequence.toYou === tile) {
          if (!sequence.sankYou) {
            playAction(youFigure, 'sink', false);
            sequence.sankYou = true;
          }
          youFigure.root.position.y = -slideT * 0.4;
          setLantern(youFigure, 1 - slideT);
        }
        if (sequence.toOpp === tile) {
          if (!sequence.sankOpp) {
            playAction(opponentFigure, 'sink', false);
            sequence.sankOpp = true;
          }
          opponentFigure.root.position.y = -slideT * 0.4;
          setLantern(opponentFigure, 1 - slideT);
        }
      });
      if (sequence.phase === 'tilt' && elapsed >= TILT_MS) {
        sequence.phase = 'slide';
        sequence.start = now;
        sequence.sunkNow.forEach((tile) => {
          spawnRipple(tile);
          spawnBubbles(tile);
        });
      } else if (sequence.phase === 'slide' && elapsed >= SLIDE_MS) {
        sequence.sunkNow.forEach((tile) => shown.sunk.add(tile));
        finishSequence();
      }
    }
  }

  function updateFx(now, dt) {
    for (let i = ripples.length - 1; i >= 0; i -= 1) {
      const item = ripples[i];
      const t = (now - item.born) / 700;
      item.mesh.scale.setScalar(1 + t * 4);
      item.mesh.material.opacity = Math.max(0, 0.55 * (1 - t));
      if (t >= 1) {
        scene.remove(item.mesh);
        ripples.splice(i, 1);
      }
    }
    for (let i = bubbles.length - 1; i >= 0; i -= 1) {
      const item = bubbles[i];
      const t = (now - item.born) / 900;
      item.mesh.position.y += item.speed * dt;
      item.mesh.material.opacity = Math.max(0, 0.7 * (1 - t));
      if (t >= 1) {
        scene.remove(item.mesh);
        bubbles.splice(i, 1);
      }
    }
  }

  function frame(now) {
    if (!running) {
      return;
    }
    const dt = Math.min(0.05, (now - lastFrame) / 1000 || 0.016);
    lastFrame = now;
    if (!reducedMotion) {
      waterUniforms.uTime.value += dt;
    }
    if (youFigure) youFigure.mixer.update(dt);
    if (opponentFigure) opponentFigure.mixer.update(dt);
    updateSequence(now);
    updateFx(now, dt);
    if (ready) {
      applyShown();
      renderer.render(scene, camera);
      renderLabels();
    } else {
      renderer.render(scene, camera);
    }
    raf = requestAnimationFrame(frame);
  }

  function start() {
    running = true;
    resize();
    if (!raf) {
      lastFrame = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  function stop() {
    running = false;
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    labels.innerHTML = '';
    tileLabelEls.clear();
    playerLabelEls.you = null;
    playerLabelEls.opponent = null;
  }

  function setView(next) {
    view = next;
    const key = revealKey(next);
    if (!shown) {
      shown = snapshot(next);
      lastRevealKey = key;
      start();
      return;
    }
    if (
      key &&
      key !== lastRevealKey &&
      next.lastReveal &&
      next.lastReveal.sunkNow.length &&
      next.lastReveal.sunkNow.every((tile) => (next.sunk || []).includes(tile))
    ) {
      lastRevealKey = key;
      if (next.phase === 'move' || next.warnings) {
        bottleUntil = performance.now() + BOTTLE_MS;
      }
      startReveal(next);
      start();
      return;
    }
    lastRevealKey = key;
    if (next.warnings && next.phase === 'move' && (!shown.warnings || shown.phase !== 'move')) {
      bottleUntil = performance.now() + BOTTLE_MS;
    }
    if (!sequence) {
      shown = snapshot(next);
    } else {
      pendingView = next;
    }
    start();
  }

  function tileAt(cssX, cssY) {
    if (!ready) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2((cssX / rect.width) * 2 - 1, -(cssY / rect.height) * 2 + 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(tileMeshes, false);
    const hit = hits.find((entry) => {
      const tile = entry.object.userData.tile;
      const root = tileRoots.get(tile);
      return root && root.visible;
    });
    return hit ? hit.object.userData.tile : null;
  }

  motionQuery.addEventListener('change', () => {
    reducedMotion = motionQuery.matches;
    if (reducedMotion && sequence) {
      finishSequence();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    } else if (running) {
      start();
    }
  });

  const loaded = loadIsland()
    .then(() => {
      resize();
      applyShown();
    })
    .catch((err) => {
      console.error(err);
      throw err;
    });

  resize();

  return {
    setView,
    resize,
    tileAt,
    start,
    stop,
    loaded,
    canvas,
  };
}

async function createBoard(fallbackCanvas) {
  const wrap = fallbackCanvas.parentElement;
  if (forceFallback() || !canUseWebGL()) {
    fallbackCanvas.hidden = false;
    document.body.dataset.boardRenderer = '2d';
    return window.LiarsBoard2D.createBoard(fallbackCanvas);
  }

  const canvas = document.createElement('canvas');
  canvas.id = 'board-3d';
  canvas.setAttribute('aria-label', '5 by 5 board labeled A1 to E5');
  wrap.appendChild(canvas);
  fallbackCanvas.hidden = true;

  try {
    const board = createBoard3D(canvas, wrap);
    await board.loaded;
    document.body.dataset.boardRenderer = '3d';
    return board;
  } catch (err) {
    canvas.remove();
    wrap.querySelectorAll('.board-labels, .board-dim, .bottle-note').forEach((node) => node.remove());
    fallbackCanvas.hidden = false;
    document.body.dataset.boardRenderer = '2d';
    return window.LiarsBoard2D.createBoard(fallbackCanvas);
  }
}

export { createBoard, canUseWebGL, forceFallback };
window.LiarsBoard3D = { createBoard, canUseWebGL, forceFallback };
