/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Water } from "three/examples/jsm/objects/Water.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { motion, AnimatePresence } from "motion/react";
import {
  Play,
  Pause,
  RotateCcw,
  Ship,
  Truck,
  Warehouse,
  Sun,
  Sunset,
  Moon,
  Maximize2,
  Minimize2,
  Anchor,
  ShieldCheck,
  Sparkles,
  Gauge,
  Box,
  Compass,
  Layers
} from "lucide-react";

type CameraPreset = "OVERVIEW" | "WAREHOUSE" | "TRUCK" | "CRANES" | "TUGBOAT";
type TimeOfDay = "DAY" | "SUNSET" | "NIGHT";
type CraneSelection = "AUTO" | 0 | 1 | 2 | 3;

interface StageInfo {
  id: number;
  label: string;
  shortLabel: string;
  desc: string;
  range: [number, number];
}

const SIMULATION_STAGES: StageInfo[] = [
  {
    id: 1,
    label: "1. Forklift Loading di Gudang Merak",
    shortLabel: "Muat Gudang",
    desc: "Shutter loading bay terbuka, forklift memuat peti suku cadang ke semi-trailer PT. BAG.",
    range: [0, 0.16]
  },
  {
    id: 2,
    label: "2. Transit Semi-Trailer ke Dermaga",
    shortLabel: "Transit Truk",
    desc: "Prime mover 6x4 melewati pos keamanan menuju apron dermaga tepat di sisi crane aktif.",
    range: [0.16, 0.40]
  },
  {
    id: 3,
    label: "3. Manuver Lattice Crane & Pengaitan",
    shortLabel: "Kait Crane",
    desc: "Geared lattice crane kapal berputar ke dermaga dan menurunkan spreader hook ke trailer.",
    range: [0.40, 0.55]
  },
  {
    id: 4,
    label: "4. Hoisting & Swing ke Palka Utama",
    shortLabel: "Hoist & Swing",
    desc: "Crane mengangkat kargo melintasi bulwark kapal menuju palka terbuka, dikawal Tug Boat.",
    range: [0.55, 0.77]
  },
  {
    id: 5,
    label: "5. Penurunan Presisi ke Palka Vessel",
    shortLabel: "Masuk Palka",
    desc: "Peti suku cadang diturunkan ke dalam palka MV. Arimbi Baruna dan diserahterimakan.",
    range: [0.77, 0.89]
  },
  {
    id: 6,
    label: "6. Armada Kembali ke Gudang Merak",
    shortLabel: "Kembali",
    desc: "Semi-trailer kembali melalui jalur lingkar pelabuhan menuju Gudang Merak untuk siklus berikutnya.",
    range: [0.89, 1.0]
  }
];

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function subProgress(p: number, start: number, end: number): number {
  if (p <= start) return 0;
  if (p >= end) return 1;
  return (p - start) / (end - start);
}

// ============================================================================
// PROCEDURAL PBR TEXTURES & SEAMLESS SHADER NORMAL MAPS
// ============================================================================

// 1. Mathematically seamless 2D periodic multi-octave Ocean Normal Map for Water.js
function createOceanNormalTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const waves = [
    { kx: 1, ky: 1, amp: 0.20, phase: 0.4 },
    { kx: 2, ky: -1, amp: 0.14, phase: 1.7 },
    { kx: -1, ky: 3, amp: 0.11, phase: 2.9 },
    { kx: 4, ky: 2, amp: 0.075, phase: 0.8 },
    { kx: -3, ky: 5, amp: 0.055, phase: 4.1 },
    { kx: 7, ky: -4, amp: 0.038, phase: 2.2 },
    { kx: 9, ky: 8, amp: 0.024, phase: 5.0 },
    { kx: -11, ky: 6, amp: 0.018, phase: 1.2 },
    { kx: 15, ky: -13, amp: 0.012, phase: 3.6 }
  ];
  const TAU = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let dhdu = 0;
      let dhdv = 0;

      for (let i = 0; i < waves.length; i++) {
        const w = waves[i];
        const arg = TAU * (w.kx * u + w.ky * v) + w.phase;
        const c = Math.cos(arg);
        dhdu += w.amp * w.kx * c;
        dhdv += w.amp * w.ky * c;
      }

      const nx = -dhdu * 0.42;
      const ny = -dhdv * 0.42;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((nx * invLen) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((ny * invLen) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((nz * invLen) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// 2. Brushed Concrete Port Apron Slab Texture + Bump Map
function createConcreteApronTextures() {
  const size = 512;
  const albedoCanvas = document.createElement("canvas");
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext("2d")!;

  ctx.fillStyle = "#b8c2cc";
  ctx.fillRect(0, 0, size, size);

  // Subtle weathered aggregate speckle & salt/tire stains
  for (let i = 0; i < 6500; i++) {
    const rx = (i * 73) % size;
    const ry = (i * 139) % size;
    const shade = 165 + ((i * 29) % 42);
    ctx.fillStyle = `rgba(${shade},${shade + 3},${shade + 6},0.28)`;
    ctx.fillRect(rx, ry, 2, 2);
  }

  // Expansion joint grid lines (4x4 slabs per tile)
  ctx.strokeStyle = "rgba(51,65,85,0.48)";
  ctx.lineWidth = 3;
  const step = size / 4;
  for (let g = 0; g <= size; g += step) {
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, g);
    ctx.lineTo(size, g);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14, 7);

  const bump = new THREE.CanvasTexture(albedoCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(14, 7);

  return { map, bump };
}

// 3. Weathered Asphalt Road Texture with Tire Wear Tracks
function createAsphaltTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#262f3d";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 5000; i++) {
    const x = (i * 97) % size;
    const y = (i * 53) % size;
    const v = 30 + ((i * 19) % 34);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle edge shoulder lines
  ctx.fillStyle = "rgba(248,250,252,0.55)";
  ctx.fillRect(0, 8, size, 4);
  ctx.fillRect(0, size - 12, size, 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// 4. Corrugated Trapezoidal Steel Bump Map (Containers & Warehouse Cladding)
function createCorrugatedBumpTexture(repeatsX = 18): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  for (let x = 0; x < w; x++) {
    const wave = Math.sin((x / w) * Math.PI * 2 * 16);
    const trap = Math.max(-0.85, Math.min(0.85, wave * 1.6));
    const lum = Math.round((trap * 0.5 + 0.5) * 255);
    ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
    ctx.fillRect(x, 0, 1, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatsX, 1);
  return tex;
}

// 5. Soft Ambient-Occlusion Contact Shadow Decal Texture
function createContactAOTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.5
  );
  grad.addColorStop(0, "rgba(2, 6, 23, 0.62)");
  grad.addColorStop(0.55, "rgba(2, 6, 23, 0.28)");
  grad.addColorStop(1, "rgba(2, 6, 23, 0.0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

// 6. Crisp Industrial Signage Texture
function createSignTexture(
  title: string,
  subtitle: string,
  bgColor = "#0f172a",
  accentColor = "#38bdf8",
  textColor = "#ffffff",
  width = 512,
  height = 128
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, width - 12, height - 12);

    ctx.fillStyle = accentColor;
    ctx.fillRect(14, 14, 12, height - 28);

    ctx.fillStyle = textColor;
    ctx.font = "900 34px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(title, 42, subtitle ? height * 0.38 : height * 0.5);

    if (subtitle) {
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "700 19px sans-serif";
      ctx.fillText(subtitle, 42, height * 0.73);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// NAVAL LOFTED SHIP HULL & OPEN-LATTICE CRANE TRUSS BUILDERS
// ============================================================================

// Lofted Bulk/General Cargo Vessel Hull with Flared Bow, Bulbous Bow & Transom Stern
function createLoftedShipHullGeometry(): THREE.BufferGeometry {
  // Stations along X from stern (-35) to bow tip (+43.5)
  // Each station defines half-beam at keel, waterline, and main deck (y = 4.85), plus keelY & deckY
  const stations = [
    { x: -35.0, bBottom: 1.8, bMid: 5.8, bDeck: 6.8, yBottom: 0.4, yDeck: 5.0 },
    { x: -31.0, bBottom: 3.8, bMid: 7.1, bDeck: 7.45, yBottom: -2.2, yDeck: 4.9 },
    { x: -24.0, bBottom: 6.8, bMid: 7.55, bDeck: 7.6, yBottom: -2.6, yDeck: 4.82 },
    { x: -10.0, bBottom: 7.2, bMid: 7.6, bDeck: 7.6, yBottom: -2.6, yDeck: 4.8 },
    { x: 8.0, bBottom: 7.2, bMid: 7.6, bDeck: 7.6, yBottom: -2.6, yDeck: 4.8 },
    { x: 22.0, bBottom: 6.6, bMid: 7.35, bDeck: 7.55, yBottom: -2.6, yDeck: 4.88 },
    { x: 30.0, bBottom: 4.2, bMid: 5.6, bDeck: 6.6, yBottom: -2.5, yDeck: 5.25 },
    { x: 36.5, bBottom: 1.8, bMid: 2.8, bDeck: 4.3, yBottom: -2.3, yDeck: 5.65 },
    { x: 41.2, bBottom: 0.55, bMid: 0.75, bDeck: 1.85, yBottom: -1.8, yDeck: 6.05 },
    { x: 43.8, bBottom: 0.05, bMid: 0.08, bDeck: 0.15, yBottom: 0.5, yDeck: 6.35 }
  ];

  // Cross-section profile points around full hull perimeter (9 points per station, counter-clockwise)
  const profileCount = 9;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  stations.forEach((st, sIdx) => {
    const yMid = (st.yBottom + st.yDeck) * 0.42;
    const ring: Array<[number, number]> = [
      [st.yDeck, -st.bDeck], // 0: Port deck gunwale
      [yMid + 1.1, -st.bMid], // 1: Port upper topside
      [yMid - 0.8, -st.bMid * 0.96], // 2: Port waterline
      [st.yBottom, -st.bBottom], // 3: Port bilge
      [st.yBottom - 0.15, 0], // 4: Center keel
      [st.yBottom, st.bBottom], // 5: Starboard bilge
      [yMid - 0.8, st.bMid * 0.96], // 6: Starboard waterline
      [yMid + 1.1, st.bMid], // 7: Starboard upper topside
      [st.yDeck, st.bDeck] // 8: Starboard deck gunwale
    ];

    const u = sIdx / (stations.length - 1);
    ring.forEach(([py, pz], pIdx) => {
      positions.push(st.x, py, pz);
      uvs.push(u * 8, pIdx / (profileCount - 1));
    });
  });

  for (let s = 0; s < stations.length - 1; s++) {
    for (let p = 0; p < profileCount - 1; p++) {
      const a = s * profileCount + p;
      const b = (s + 1) * profileCount + p;
      const c = (s + 1) * profileCount + (p + 1);
      const d = s * profileCount + (p + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  // Cap Stern Transom (s = 0)
  const sternCenterIdx = positions.length / 3;
  positions.push(stations[0].x, 2.6, 0);
  uvs.push(0, 0.5);
  for (let p = 0; p < profileCount - 1; p++) {
    indices.push(sternCenterIdx, p, p + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Orient cylinder helper
const _tmpDir = new THREE.Vector3();
const _tmpMid = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);

function orientCylinderBetween(
  mesh: THREE.Mesh,
  pA: THREE.Vector3,
  pB: THREE.Vector3,
  thickness: number
) {
  _tmpDir.subVectors(pB, pA);
  const len = _tmpDir.length();
  if (len < 0.001) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  _tmpMid.addVectors(pA, pB).multiplyScalar(0.5);
  mesh.position.copy(_tmpMid);
  mesh.scale.set(thickness, len, thickness);
  mesh.quaternion.setFromUnitVectors(_upVec, _tmpDir.normalize());
}

function createStrutMesh(
  pA: THREE.Vector3,
  pB: THREE.Vector3,
  radius: number,
  mat: THREE.Material
): THREE.Mesh {
  const dist = pA.distanceTo(pB);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, dist, 6),
    mat
  );
  mesh.position.addVectors(pA, pB).multiplyScalar(0.5);
  const dir = new THREE.Vector3().subVectors(pB, pA).normalize();
  mesh.quaternion.setFromUnitVectors(_upVec, dir);
  mesh.castShadow = true;
  return mesh;
}

// Real 3D Open-Lattice Steel Truss Boom along local +Z (from 0 to length)
function buildLatticeBoomGroup(
  length: number,
  matMain: THREE.Material,
  matBrace: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  const bays = 11;
  const dz = length / bays;

  const halfSizeAt = (zFrac: number) => {
    // Tapers smoothly at root and tip, widest in mid-boom
    const profile = Math.sin(zFrac * Math.PI * 0.88 + 0.12);
    const halfW = 0.34 + profile * 0.34;
    const halfH = 0.32 + profile * 0.32;
    return { halfW, halfH };
  };

  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1]
  ];

  for (let b = 0; b < bays; b++) {
    const z0 = b * dz;
    const z1 = (b + 1) * dz;
    const s0 = halfSizeAt(b / bays);
    const s1 = halfSizeAt((b + 1) / bays);

    const pts0 = corners.map(
      ([cx, cy]) => new THREE.Vector3(cx * s0.halfW, cy * s0.halfH, z0)
    );
    const pts1 = corners.map(
      ([cx, cy]) => new THREE.Vector3(cx * s1.halfW, cy * s1.halfH, z1)
    );

    // 4 Longitudinal main corner chords
    for (let c = 0; c < 4; c++) {
      group.add(createStrutMesh(pts0[c], pts1[c], 0.068, matMain));
    }

    // Rectangular cross-frames + 4-face diagonal zig-zag lacing
    for (let c = 0; c < 4; c++) {
      const cNext = (c + 1) % 4;
      group.add(createStrutMesh(pts1[c], pts1[cNext], 0.036, matBrace));
      if (b % 2 === 0) {
        group.add(createStrutMesh(pts0[c], pts1[cNext], 0.034, matBrace));
      } else {
        group.add(createStrutMesh(pts1[c], pts0[cNext], 0.034, matBrace));
      }
    }
  }

  return group;
}

export default function DeliverySimulation3DView() {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState<number>(1);
  const [progress, setProgress] = useState<number>(0.02);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("OVERVIEW");
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>("DAY");
  const [ultraQuality, setUltraQuality] = useState<boolean>(true);
  const [craneSelection, setCraneSelection] = useState<CraneSelection>("AUTO");
  const [completedCount, setCompletedCount] = useState<number>(12);
  const [activeCraneIdx, setActiveCraneIdx] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [telemetry, setTelemetry] = useState({
    truckSpeedKmh: 0,
    craneSlewDeg: 90,
    craneRadiusM: 5.5,
    hookHeightM: 14.0
  });

  const simRef = useRef({
    isPlaying: true,
    speed: 1,
    progress: 0.02,
    cameraPreset: "OVERVIEW" as CameraPreset,
    presetJustChanged: true,
    timeOfDay: "DAY" as TimeOfDay,
    timeOfDayDirty: true,
    ultraQuality: true,
    craneSelection: "AUTO" as CraneSelection,
    autoCraneIdx: 1
  });

  useEffect(() => {
    simRef.current.isPlaying = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    simRef.current.speed = speed;
  }, [speed]);

  useEffect(() => {
    simRef.current.cameraPreset = cameraPreset;
    simRef.current.presetJustChanged = true;
  }, [cameraPreset]);

  useEffect(() => {
    simRef.current.timeOfDay = timeOfDay;
    simRef.current.timeOfDayDirty = true;
  }, [timeOfDay]);

  useEffect(() => {
    simRef.current.ultraQuality = ultraQuality;
  }, [ultraQuality]);

  useEffect(() => {
    simRef.current.craneSelection = craneSelection;
    if (craneSelection !== "AUTO") {
      simRef.current.autoCraneIdx = craneSelection;
      setActiveCraneIdx(craneSelection);
    }
  }, [craneSelection]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!wrapperRef.current) return;
    if (!document.fullscreenElement) {
      wrapperRef.current.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const handleScrub = (val: number) => {
    simRef.current.progress = val;
    setProgress(val);
  };

  const handleResetCycle = () => {
    simRef.current.progress = 0;
    setProgress(0);
    setIsPlaying(true);
  };

  const currentStage =
    SIMULATION_STAGES.find(
      (s) => progress >= s.range[0] && progress <= s.range[1]
    ) || SIMULATION_STAGES[0];

  // ============================================================================
  // THREE.JS REALISTIC PBR + WATER SHADER + SKY + POSTPROCESSING INITIALIZATION
  // ============================================================================
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 1100;
    const height = container.clientHeight || 640;

    // 1. Scene, Camera, WebGL2 Renderer
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2("#cfe4f7", 0.0022);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 1600);
    camera.position.set(-56, 36, 66);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance"
    });
    renderer.setSize(width, height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.56;

    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // 2. Post-Processing Pipeline (4x MSAA HalfFloat + RenderPass + UnrealBloomPass + OutputPass)
    const msaaTarget = new THREE.WebGLRenderTarget(width * dpr, height * dpr, {
      type: THREE.HalfFloatType,
      samples: 4
    });
    const composer = new EffectComposer(renderer, msaaTarget);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);

    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.22,
      0.45,
      0.88
    );
    composer.addPass(bloomPass);

    const outputPass = new OutputPass();
    composer.addPass(outputPass);

    // 3. OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.maxPolarAngle = Math.PI * 0.486;
    controls.minDistance = 11;
    controls.maxDistance = 210;
    controls.target.set(-3, 5.5, 10);

    const onUserControlStart = () => {
      simRef.current.presetJustChanged = false;
    };
    controls.addEventListener("start", onUserControlStart);

    // 4. Physical Atmospheric Sky + PMREM Live HDRI Environment Reflections
    const sky = new Sky();
    sky.scale.setScalar(4500);
    scene.add(sky);

    const envSky = new Sky();
    envSky.scale.setScalar(450);
    const envScene = new THREE.Scene();
    envScene.add(envSky);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    let currentEnvRT: THREE.WebGLRenderTarget | null = null;

    // 5. Real Planar-Reflection GLSL Ocean (`Water.js`)
    const oceanNormals = createOceanNormalTexture(256);
    const waterGeo = new THREE.PlaneGeometry(1400, 1400);
    const water = new Water(waterGeo, {
      textureWidth: 1024,
      textureHeight: 1024,
      waterNormals: oceanNormals,
      sunDirection: new THREE.Vector3(),
      sunColor: 0xffffff,
      waterColor: 0x003b5c,
      distortionScale: 2.6,
      fog: true
    });
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, 0, 140);
    if (water.material.uniforms.size) {
      water.material.uniforms.size.value = 2.4;
    }
    scene.add(water);

    // 6. Primary Directional Sun Light + Hemisphere Fill + Port Night Floodlights
    const hemiLight = new THREE.HemisphereLight("#e0f2fe", "#334155", 0.75);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight("#fffbeb", 2.8);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 260;
    const dShadow = 74;
    sunLight.shadow.camera.left = -dShadow;
    sunLight.shadow.camera.right = dShadow;
    sunLight.shadow.camera.top = dShadow;
    sunLight.shadow.camera.bottom = -dShadow;
    sunLight.shadow.bias = -0.0004;
    scene.add(sunLight);

    const portNightLights: THREE.PointLight[] = [];
    const lampEmissiveMats: THREE.MeshStandardMaterial[] = [];

    // Helper to update Physical Sky, Sun, Water Mirror & HDRI Environment Map
    const sunVec = new THREE.Vector3();
    const applyAtmosphere = (mode: TimeOfDay) => {
      const presets = {
        DAY: {
          elevation: 25,
          azimuth: 136,
          turbidity: 3.2,
          rayleigh: 1.55,
          mie: 0.0045,
          cloudCov: 0.42,
          exposure: 0.56,
          sunColor: "#fffbeb",
          sunInt: 2.85,
          hemiInt: 0.85,
          waterColor: "#034c70",
          fogColor: "#cbe3f7",
          bloom: 0.2,
          nightGlow: 0
        },
        SUNSET: {
          elevation: 3.1,
          azimuth: 158,
          turbidity: 8.5,
          rayleigh: 2.85,
          mie: 0.012,
          cloudCov: 0.48,
          exposure: 0.52,
          sunColor: "#fdba74",
          sunInt: 2.15,
          hemiInt: 0.52,
          waterColor: "#083344",
          fogColor: "#fed7aa",
          bloom: 0.36,
          nightGlow: 0.75
        },
        NIGHT: {
          elevation: -6.5,
          azimuth: 160,
          turbidity: 4.0,
          rayleigh: 0.65,
          mie: 0.003,
          cloudCov: 0.22,
          exposure: 0.48,
          sunColor: "#60a5fa",
          sunInt: 0.35,
          hemiInt: 0.28,
          waterColor: "#041626",
          fogColor: "#081224",
          bloom: 0.56,
          nightGlow: 2.2
        }
      }[mode];

      const phi = THREE.MathUtils.degToRad(90 - presets.elevation);
      const theta = THREE.MathUtils.degToRad(presets.azimuth);
      sunVec.setFromSphericalCoords(1, phi, theta);

      for (const s of [sky, envSky]) {
        const u = s.material.uniforms;
        u.turbidity.value = presets.turbidity;
        u.rayleigh.value = presets.rayleigh;
        u.mieCoefficient.value = presets.mie;
        u.mieDirectionalG.value = 0.82;
        u.sunPosition.value.copy(sunVec);
        if (u.cloudCoverage) u.cloudCoverage.value = presets.cloudCov;
        if (u.cloudDensity) u.cloudDensity.value = 0.42;
        if (u.cloudElevation) u.cloudElevation.value = 0.48;
      }
      if (envSky.material.uniforms.showSunDisc) {
        envSky.material.uniforms.showSunDisc.value = 0.0;
      }
      if (sky.material.uniforms.showSunDisc) {
        sky.material.uniforms.showSunDisc.value = mode === "NIGHT" ? 0.0 : 1.0;
      }

      // Bake real IBL environment reflections from atmospheric sky
      const nextEnvRT = pmremGenerator.fromScene(envScene, 0.03);
      if (currentEnvRT) currentEnvRT.dispose();
      currentEnvRT = nextEnvRT;
      scene.environment = nextEnvRT.texture;
      scene.environmentIntensity = mode === "NIGHT" ? 0.45 : 0.92;

      // Sync sun directional light & ocean shader
      if (mode === "NIGHT") {
        sunLight.position.set(-40, 62, 48);
      } else {
        sunLight.position.copy(sunVec).multiplyScalar(110);
      }
      sunLight.color.set(presets.sunColor);
      sunLight.intensity = presets.sunInt;
      hemiLight.intensity = presets.hemiInt;
      renderer.toneMappingExposure = presets.exposure;
      bloomPass.strength = presets.bloom;

      water.material.uniforms.sunDirection.value.copy(sunVec).normalize();
      water.material.uniforms.sunColor.value.set(presets.sunColor);
      water.material.uniforms.waterColor.value.set(presets.waterColor);

      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.set(presets.fogColor);
      }

      portNightLights.forEach((pl) => {
        pl.intensity = presets.nightGlow * 2.8;
      });
      lampEmissiveMats.forEach((lm) => {
        lm.emissiveIntensity = 0.25 + presets.nightGlow * 1.35;
      });
    };

    // ==========================================================================
    // SHARED PBR MATERIALS & CONTACT AO DECALS
    // ==========================================================================
    const APRON_Y = 2.6;
    const QUAY_Z = 12.0;

    const concreteTex = createConcreteApronTextures();
    const asphaltMap = createAsphaltTexture();
    const corrugatedBump = createCorrugatedBumpTexture(16);
    const contactAOTex = createContactAOTexture();

    const aoDecalMat = new THREE.MeshBasicMaterial({
      map: contactAOTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2
    });

    const addAODecal = (
      parent: THREE.Object3D,
      x: number,
      y: number,
      z: number,
      sx: number,
      sz: number,
      opacity = 0.72
    ) => {
      const m = aoDecalMat.clone();
      m.opacity = opacity;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), m);
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(x, y + 0.02, z);
      parent.add(plane);
      return plane;
    };

    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: "#1e293b",
      roughness: 0.45,
      metalness: 0.72
    });
    const rubberMat = new THREE.MeshStandardMaterial({
      color: "#111827",
      roughness: 0.88,
      metalness: 0.08
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: "#f1f5f9",
      roughness: 0.14,
      metalness: 0.95
    });
    const safetyYellowMat = new THREE.MeshStandardMaterial({
      color: "#facc15",
      roughness: 0.36,
      metalness: 0.28
    });
    const bagBlueMat = new THREE.MeshStandardMaterial({
      color: "#1d4ed8",
      roughness: 0.32,
      metalness: 0.42
    });

    // ==========================================================================
    // 7. PORT CONCRETE QUAY APRON, SEAWALL FENDERS & ROADWAYS
    // ==========================================================================
    const landGroup = new THREE.Group();
    scene.add(landGroup);

    const concreteApronMat = new THREE.MeshStandardMaterial({
      map: concreteTex.map,
      bumpMap: concreteTex.bump,
      bumpScale: 0.04,
      roughness: 0.82,
      metalness: 0.06
    });
    const mainSlab = new THREE.Mesh(
      new THREE.BoxGeometry(165, 6.8, 78),
      concreteApronMat
    );
    mainSlab.position.set(-2, APRON_Y - 3.4, QUAY_Z - 39);
    mainSlab.receiveShadow = true;
    landGroup.add(mainSlab);

    // Concrete Quay Coping Beam & Safety Striping
    const copingMat = new THREE.MeshStandardMaterial({
      color: "#94a3b8",
      roughness: 0.68,
      metalness: 0.12
    });
    const coping = new THREE.Mesh(
      new THREE.BoxGeometry(165, 0.48, 1.5),
      copingMat
    );
    coping.position.set(-2, APRON_Y + 0.08, QUAY_Z - 0.75);
    coping.receiveShadow = true;
    coping.castShadow = true;
    landGroup.add(coping);

    const quayStripe = new THREE.Mesh(
      new THREE.BoxGeometry(160, 0.06, 0.3),
      safetyYellowMat
    );
    quayStripe.position.set(-2, APRON_Y + 0.33, QUAY_Z - 1.32);
    landGroup.add(quayStripe);

    // Seawall Cone Rubber Fenders, Chains & Cast-Steel Bollards
    for (let bx = -54; bx <= 50; bx += 8) {
      const fender = new THREE.Mesh(
        new THREE.BoxGeometry(2.35, 2.05, 0.72),
        rubberMat
      );
      fender.position.set(bx, 1.38, QUAY_Z + 0.35);
      fender.castShadow = true;
      landGroup.add(fender);

      addAODecal(landGroup, bx, APRON_Y + 0.32, QUAY_Z - 0.7, 1.5, 1.2, 0.55);

      const bollardBase = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.16, 0.62),
        darkSteelMat
      );
      bollardBase.position.set(bx, APRON_Y + 0.36, QUAY_Z - 0.7);
      landGroup.add(bollardBase);

      for (const horn of [-0.22, 0.22]) {
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.18, 0.58, 14),
          safetyYellowMat
        );
        post.position.set(bx + horn, APRON_Y + 0.66, QUAY_Z - 0.7);
        post.castShadow = true;
        landGroup.add(post);
      }
    }

    // Textured Asphalt Port Roads
    const lineWhiteMat = new THREE.MeshBasicMaterial({ color: "#f8fafc" });
    const addRoadStrip = (
      x: number,
      z: number,
      w: number,
      d: number,
      axis: "X" | "Z"
    ) => {
      const rTex = asphaltMap.clone();
      rTex.needsUpdate = true;
      rTex.repeat.set(axis === "X" ? w / 7 : d / 7, 1);
      if (axis === "Z") {
        rTex.center.set(0.5, 0.5);
        rTex.rotation = Math.PI / 2;
      }
      const rMat = new THREE.MeshStandardMaterial({
        map: rTex,
        bumpMap: rTex,
        bumpScale: 0.025,
        roughness: 0.86,
        metalness: 0.08
      });
      const road = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), rMat);
      road.position.set(x, APRON_Y + 0.025, z);
      road.receiveShadow = true;
      landGroup.add(road);

      if (axis === "X") {
        for (let dx = -w / 2 + 2.5; dx < w / 2 - 2; dx += 4.4) {
          const dash = new THREE.Mesh(
            new THREE.PlaneGeometry(2.1, 0.15),
            lineWhiteMat
          );
          dash.rotation.x = -Math.PI / 2;
          dash.position.set(x + dx, APRON_Y + 0.06, z);
          landGroup.add(dash);
        }
      } else {
        for (let dz = -d / 2 + 2.5; dz < d / 2 - 2; dz += 4.4) {
          const dash = new THREE.Mesh(
            new THREE.PlaneGeometry(0.15, 2.1),
            lineWhiteMat
          );
          dash.rotation.x = -Math.PI / 2;
          dash.position.set(x, APRON_Y + 0.06, z + dz);
          landGroup.add(dash);
        }
      }
    };

    addRoadStrip(-34, -4.5, 7.4, 23.5, "Z");
    addRoadStrip(0.5, 6.5, 76.4, 7.4, "X");
    addRoadStrip(35, -1.5, 7.4, 19.5, "Z");
    addRoadStrip(0.5, -9.5, 76.4, 6.6, "X");

    // ==========================================================================
    // 8. WAREHOUSE MERAK - PT. BAG + ACTIVE COUNTERBALANCE FORKLIFT
    // ==========================================================================
    const whGroup = new THREE.Group();
    whGroup.position.set(-38, APRON_Y, -26);
    scene.add(whGroup);

    addAODecal(whGroup, 0, 0, 0, 34, 23, 0.85);

    const whCladdingMat = new THREE.MeshStandardMaterial({
      color: "#e2e8f0",
      bumpMap: corrugatedBump,
      bumpScale: 0.06,
      roughness: 0.48,
      metalness: 0.35
    });
    const whRoofMat = new THREE.MeshStandardMaterial({
      color: "#334155",
      bumpMap: corrugatedBump,
      bumpScale: 0.05,
      roughness: 0.52,
      metalness: 0.45
    });

    // Main Warehouse Structure + Exterior H-Columns
    const whBody = new THREE.Mesh(
      new THREE.BoxGeometry(28, 9.4, 18),
      whCladdingMat
    );
    whBody.position.set(0, 4.7, 0);
    whBody.castShadow = true;
    whBody.receiveShadow = true;
    whGroup.add(whBody);

    for (let px = -13.8; px <= 13.8; px += 4.6) {
      for (const pz of [-9.08, 9.08]) {
        const col = new THREE.Mesh(
          new THREE.BoxGeometry(0.38, 9.4, 0.36),
          darkSteelMat
        );
        col.position.set(px, 4.7, pz);
        col.castShadow = true;
        whGroup.add(col);
      }
    }

    const whFascia = new THREE.Mesh(
      new THREE.BoxGeometry(28.5, 1.4, 18.5),
      bagBlueMat
    );
    whFascia.position.set(0, 8.6, 0);
    whGroup.add(whFascia);

    // Pitched Industrial Roof + Translucent Skylights + Spinning Turbines
    const roofLeft = new THREE.Mesh(
      new THREE.BoxGeometry(29.4, 0.32, 10.3),
      whRoofMat
    );
    roofLeft.position.set(0, 10.45, -4.65);
    roofLeft.rotation.x = 0.22;
    roofLeft.castShadow = true;
    whGroup.add(roofLeft);

    const roofRight = new THREE.Mesh(
      new THREE.BoxGeometry(29.4, 0.32, 10.3),
      whRoofMat
    );
    roofRight.position.set(0, 10.45, 4.65);
    roofRight.rotation.x = -0.22;
    roofRight.castShadow = true;
    whGroup.add(roofRight);

    const roofTurbines: THREE.Mesh[] = [];
    for (let tx = -9; tx <= 9; tx += 6) {
      const vent = new THREE.Mesh(
        new THREE.CylinderGeometry(0.52, 0.42, 0.65, 14),
        chromeMat
      );
      vent.position.set(tx, 11.75, 0);
      whGroup.add(vent);
      roofTurbines.push(vent);
    }

    const whSignTex = createSignTexture(
      "WAREHOUSE MERAK",
      "PT. PELAYARAN BAHTERA ADHIGUNA | LOGISTICS HUB",
      "#0f172a",
      "#38bdf8"
    );
    const whSign = new THREE.Mesh(
      new THREE.PlaneGeometry(15.2, 2.85),
      new THREE.MeshBasicMaterial({ map: whSignTex })
    );
    whSign.position.set(-3.2, 6.65, 9.28);
    whGroup.add(whSign);

    // Lit Loading Dock Interior Cavity (at local x = +4 -> world x = -34)
    const bayCavity = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 5.5, 1.2),
      new THREE.MeshStandardMaterial({
        color: "#1e293b",
        emissive: "#fef3c7",
        emissiveIntensity: 0.22,
        roughness: 0.9
      })
    );
    bayCavity.position.set(4.0, 2.75, 8.55);
    whGroup.add(bayCavity);

    // Dock Rubber Bumpers & Safety Portal
    const bayTop = new THREE.Mesh(
      new THREE.BoxGeometry(7.0, 0.45, 0.65),
      safetyYellowMat
    );
    bayTop.position.set(4.0, 5.6, 9.1);
    whGroup.add(bayTop);
    for (const side of [-1, 1]) {
      const pil = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 5.6, 0.65),
        safetyYellowMat
      );
      pil.position.set(4.0 + side * 3.25, 2.8, 9.1);
      whGroup.add(pil);
    }

    // Animated Metallic Rollup Shutter Door
    const shutterDoor = new THREE.Mesh(
      new THREE.BoxGeometry(6.0, 5.2, 0.16),
      new THREE.MeshStandardMaterial({
        color: "#cbd5e1",
        bumpMap: corrugatedBump,
        bumpScale: 0.04,
        metalness: 0.68,
        roughness: 0.32
      })
    );
    shutterDoor.position.set(4.0, 2.7, 9.08);
    whGroup.add(shutterDoor);

    // Active Counterbalance Forklift at Warehouse Loading Dock (World Space)
    const forkliftGroup = new THREE.Group();
    forkliftGroup.position.set(-34.0, APRON_Y, -19.5);
    scene.add(forkliftGroup);

    const flBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.45, 1.15, 2.2),
      safetyYellowMat
    );
    flBody.position.set(0, 0.82, -0.3);
    flBody.castShadow = true;
    forkliftGroup.add(flBody);

    const flCounterweight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.72, 0.72, 1.05, 14),
      darkSteelMat
    );
    flCounterweight.position.set(0, 0.78, -1.25);
    forkliftGroup.add(flCounterweight);

    // Overhead ROPS Cage
    for (const cx of [-0.62, 0.62]) {
      for (const cz of [-0.95, 0.55]) {
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.045, 1.35, 8),
          darkSteelMat
        );
        post.position.set(cx, 1.95, cz);
        forkliftGroup.add(post);
      }
    }
    const flRoof = new THREE.Mesh(
      new THREE.BoxGeometry(1.38, 0.08, 1.65),
      darkSteelMat
    );
    flRoof.position.set(0, 2.62, -0.2);
    forkliftGroup.add(flRoof);

    // Hydraulic Mast + Forks
    for (const mx of [-0.42, 0.42]) {
      const mast = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 2.85, 0.14),
        darkSteelMat
      );
      mast.position.set(mx, 1.55, 0.92);
      forkliftGroup.add(mast);
    }
    const forkCarriage = new THREE.Group();
    forkCarriage.position.set(0, 1.35, 1.02);
    forkliftGroup.add(forkCarriage);
    for (const fx of [-0.42, 0.42]) {
      const tine = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.07, 1.35),
        darkSteelMat
      );
      tine.position.set(fx, 0, 0.62);
      forkCarriage.add(tine);
    }
    for (const wx of [-0.68, 0.68]) {
      for (const wz of [-1.05, 0.55]) {
        const fw = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.32, 0.24, 14),
          rubberMat
        );
        fw.rotation.z = Math.PI / 2;
        fw.position.set(wx, 0.32, wz);
        forkliftGroup.add(fw);
      }
    }

    // Security Gatehouse & Barrier Arm
    const gateGroup = new THREE.Group();
    gateGroup.position.set(-29.2, APRON_Y, -3.5);
    scene.add(gateGroup);
    addAODecal(gateGroup, 0, 0, 0, 4.6, 4.6, 0.75);

    const booth = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 3.1, 2.8),
      whCladdingMat
    );
    booth.position.set(0, 1.55, 0);
    booth.castShadow = true;
    gateGroup.add(booth);
    const boothRoof = new THREE.Mesh(
      new THREE.BoxGeometry(3.35, 0.3, 3.35),
      bagBlueMat
    );
    boothRoof.position.set(0, 3.2, 0);
    gateGroup.add(boothRoof);

    const barrierPost = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 1.25, 0.45),
      safetyYellowMat
    );
    barrierPost.position.set(-1.6, 0.62, 1.1);
    gateGroup.add(barrierPost);

    const barrierPivot = new THREE.Group();
    barrierPivot.position.set(-1.6, 1.15, 1.1);
    gateGroup.add(barrierPivot);

    const barrierArm = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 0.14, 0.14),
      new THREE.MeshStandardMaterial({ color: "#ef4444", roughness: 0.4 })
    );
    barrierArm.position.set(-3.1, 0, 0);
    barrierPivot.add(barrierArm);

    // 9. Corrugated ISO Shipping Containers & High-Mast Stadium Light Towers
    const containerPalette = ["#0369a1", "#c2410c", "#047857", "#1d4ed8", "#b91c1c"];
    const yardPlacements = [
      { x: -16, z: -22, tiers: 2 },
      { x: -2, z: -22, tiers: 3 },
      { x: 12, z: -22, tiers: 2 },
      { x: 26, z: -22, tiers: 2 },
      { x: -12, z: -2.2, tiers: 1 },
      { x: 4, z: -2.2, tiers: 2 },
      { x: 18, z: -2.2, tiers: 1 }
    ];
    yardPlacements.forEach((stack, sIdx) => {
      addAODecal(landGroup, stack.x, APRON_Y, stack.z, 13.8, 4.4, 0.82);
      for (let t = 0; t < stack.tiers; t++) {
        const cMat = new THREE.MeshStandardMaterial({
          color: containerPalette[(sIdx + t) % containerPalette.length],
          bumpMap: corrugatedBump,
          bumpScale: 0.085,
          roughness: 0.46,
          metalness: 0.38
        });
        const cont = new THREE.Mesh(
          new THREE.BoxGeometry(11.4, 2.6, 2.45),
          cMat
        );
        cont.position.set(stack.x, APRON_Y + 1.3 + t * 2.62, stack.z);
        cont.castShadow = true;
        cont.receiveShadow = true;
        landGroup.add(cont);

        // Corner castings / locking bars accent
        const doorTrim = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 2.52, 2.38),
          chromeMat
        );
        doorTrim.position.set(stack.x + 5.71, APRON_Y + 1.3 + t * 2.62, stack.z);
        landGroup.add(doorTrim);
      }
    });

    // High-Mast Floodlight Towers
    const towerCoords = [
      { x: -25, z: 10.2 },
      { x: 0, z: 10.2 },
      { x: 25, z: 10.2 },
      { x: -24, z: -13.5 }
    ];
    towerCoords.forEach((tc) => {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.34, 17, 12),
        darkSteelMat
      );
      pole.position.set(tc.x, APRON_Y + 8.5, tc.z);
      pole.castShadow = true;
      landGroup.add(pole);

      const lampMat = new THREE.MeshStandardMaterial({
        color: "#fef9c3",
        emissive: "#fde047",
        emissiveIntensity: 0.3
      });
      lampEmissiveMats.push(lampMat);

      const head = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.42, 0.95), lampMat);
      head.position.set(tc.x, APRON_Y + 17.1, tc.z);
      landGroup.add(head);

      const pLight = new THREE.PointLight("#fde68a", 0, 56, 1.5);
      pLight.position.set(tc.x, APRON_Y + 16.5, tc.z);
      scene.add(pLight);
      portNightLights.push(pLight);
    });

    // ==========================================================================
    // 10. VESSEL: MV. ARIMBI BARUNA (NAVAL LOFTED HULL + 4 LATTICE CRANES)
    // ==========================================================================
    const VESSEL_X = 4.0;
    const VESSEL_Z = 23.5;
    const DECK_H = 4.8;
    const CRANE_LOCAL_X = [-19.5, -8.5, 2.5, 13.5];
    const HOLD_LOCAL_X = [-14.0, -3.0, 8.0, 19.0];
    const BOOM_LEN = 21.8;

    const vesselGroup = new THREE.Group();
    vesselGroup.position.set(VESSEL_X, 0, VESSEL_Z);
    scene.add(vesselGroup);

    const hullNavyMat = new THREE.MeshStandardMaterial({
      color: "#0b1324",
      bumpMap: concreteTex.bump,
      bumpScale: 0.018,
      roughness: 0.36,
      metalness: 0.52,
      side: THREE.DoubleSide
    });
    const hullBootRedMat = new THREE.MeshStandardMaterial({
      color: "#881313",
      roughness: 0.48,
      metalness: 0.28
    });
    const deckGreenMat = new THREE.MeshStandardMaterial({
      color: "#1b3b32",
      bumpMap: concreteTex.bump,
      bumpScale: 0.02,
      roughness: 0.72,
      metalness: 0.22
    });
    const coamingRedMat = new THREE.MeshStandardMaterial({
      color: "#7f1d1d",
      roughness: 0.56,
      metalness: 0.32
    });
    const superstructureMat = new THREE.MeshStandardMaterial({
      color: "#f8fafc",
      roughness: 0.34,
      metalness: 0.18
    });
    const craneYellowMat = new THREE.MeshStandardMaterial({
      color: "#f59e0b",
      roughness: 0.32,
      metalness: 0.48
    });
    const craneBraceMat = new THREE.MeshStandardMaterial({
      color: "#d97706",
      roughness: 0.38,
      metalness: 0.55
    });

    // Lofted Naval Hull + Underwater Bulbous Bow
    const loftedHullGeo = createLoftedShipHullGeometry();
    const loftedHull = new THREE.Mesh(loftedHullGeo, hullNavyMat);
    loftedHull.castShadow = true;
    loftedHull.receiveShadow = true;
    vesselGroup.add(loftedHull);

    // Bulbous Bow Torpedo Nose at Waterline
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(1.65, 18, 14),
      hullBootRedMat
    );
    bulb.scale.set(2.4, 0.95, 0.85);
    bulb.position.set(42.2, -0.35, 0);
    vesselGroup.add(bulb);

    // Waterline Anti-Fouling Boot Belt
    const bootBelt = new THREE.Mesh(
      new THREE.BoxGeometry(66, 1.35, 15.26),
      hullBootRedMat
    );
    bootBelt.position.set(-1.5, 0.32, 0);
    vesselGroup.add(bootBelt);

    // Main Weather Deck + Raised Forecastle Deck
    const weatherDeck = new THREE.Mesh(
      new THREE.BoxGeometry(68, 0.24, 14.9),
      deckGreenMat
    );
    weatherDeck.position.set(-1, DECK_H, 0);
    weatherDeck.receiveShadow = true;
    vesselGroup.add(weatherDeck);

    const forecastleShape = new THREE.Shape();
    forecastleShape.moveTo(0, -6.8);
    forecastleShape.lineTo(13.8, 0);
    forecastleShape.lineTo(0, 6.8);
    forecastleShape.closePath();
    const fDeckGeo = new THREE.ExtrudeGeometry(forecastleShape, {
      depth: 0.45,
      bevelEnabled: false
    });
    fDeckGeo.rotateX(-Math.PI / 2);
    const fDeckMesh = new THREE.Mesh(fDeckGeo, deckGreenMat);
    fDeckMesh.position.set(29.8, DECK_H + 0.45, 0);
    vesselGroup.add(fDeckMesh);

    // Anchor Chains & Windlass on Forecastle
    for (const side of [-1, 1]) {
      const hawse = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 0.4, 12),
        darkSteelMat
      );
      hawse.rotation.x = Math.PI / 2;
      hawse.position.set(38.5, 3.8, side * 3.1);
      vesselGroup.add(hawse);
    }

    // Hull Nameplates
    const shipSignTex = createSignTexture(
      "MV. ARIMBI BARUNA",
      "JAKARTA | IMO 9842108 | PT. BAG FLEET",
      "#0b1324",
      "#f59e0b"
    );
    for (const side of [-1, 1]) {
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(16, 2.25),
        new THREE.MeshBasicMaterial({ map: shipSignTex })
      );
      plate.position.set(5.5, 3.25, side * 7.64);
      if (side === -1) plate.rotation.y = Math.PI;
      vesselGroup.add(plate);
    }

    // Mooring Hawsers to Quay
    const ropeMat = new THREE.MeshStandardMaterial({
      color: "#e2e8f0",
      roughness: 0.75
    });
    const addHawser = (p1: THREE.Vector3, p2: THREE.Vector3) => {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 6), ropeMat);
      orientCylinderBetween(h, p1, p2, 0.055);
      scene.add(h);
    };
    addHawser(
      new THREE.Vector3(VESSEL_X - 28, 4.95, VESSEL_Z - 7.3),
      new THREE.Vector3(-30, APRON_Y + 0.66, QUAY_Z - 0.7)
    );
    addHawser(
      new THREE.Vector3(VESSEL_X + 31, 5.25, VESSEL_Z - 5.6),
      new THREE.Vector3(34, APRON_Y + 0.66, QUAY_Z - 0.7)
    );

    // Stern 5-Tier Accommodation Superstructure, Bridge Wings, Lifeboats & VSAT Domes
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(-28.5, DECK_H, 0);
    vesselGroup.add(bridgeGroup);

    for (let tier = 0; tier < 4; tier++) {
      const blockW = 9.6 - tier * 1.05;
      const blockD = 13.0 - tier * 0.65;
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(blockW, 2.45, blockD),
        superstructureMat
      );
      block.position.set(-tier * 0.35, 1.22 + tier * 2.45, 0);
      block.castShadow = true;
      block.receiveShadow = true;
      bridgeGroup.add(block);

      // Porthole window band
      const winBand = new THREE.Mesh(
        new THREE.BoxGeometry(blockW + 0.08, 0.42, blockD + 0.08),
        darkSteelMat
      );
      winBand.position.set(-tier * 0.35, 1.55 + tier * 2.45, 0);
      bridgeGroup.add(winBand);
    }

    // Panoramic Bridge + Port (Red) & Starboard (Green) Navigation Lights
    const bridgeHouse = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 2.35, 16.2),
      superstructureMat
    );
    bridgeHouse.position.set(-1.0, 11.0, 0);
    bridgeHouse.castShadow = true;
    bridgeGroup.add(bridgeHouse);

    const bridgeGlassMat = new THREE.MeshStandardMaterial({
      color: "#0284c7",
      emissive: "#38bdf8",
      emissiveIntensity: 0.3,
      roughness: 0.08,
      metalness: 0.92
    });
    lampEmissiveMats.push(bridgeGlassMat);

    const bridgeWindshield = new THREE.Mesh(
      new THREE.BoxGeometry(5.78, 0.95, 15.0),
      bridgeGlassMat
    );
    bridgeWindshield.position.set(-0.88, 11.25, 0);
    bridgeGroup.add(bridgeWindshield);

    // Port Red & Starboard Green Navigation Lamps on Bridge Wings
    const portNavLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 10, 10),
      new THREE.MeshBasicMaterial({ color: "#ff2a2a" })
    );
    portNavLight.position.set(-0.9, 11.4, -8.15);
    bridgeGroup.add(portNavLight);

    const stbdNavLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 10, 10),
      new THREE.MeshBasicMaterial({ color: "#22ff66" })
    );
    stbdNavLight.position.set(-0.9, 11.4, 8.15);
    bridgeGroup.add(stbdNavLight);

    // Enclosed Orange Lifeboats on Both Quarters + White VSAT Radomes
    const lifeboatMat = new THREE.MeshStandardMaterial({
      color: "#ea580c",
      roughness: 0.28,
      metalness: 0.2
    });
    for (const side of [-1, 1]) {
      const boat = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.75, 2.8, 8, 14),
        lifeboatMat
      );
      boat.rotation.z = Math.PI / 2;
      boat.position.set(-1.2, 5.8, side * 6.9);
      boat.castShadow = true;
      bridgeGroup.add(boat);

      const radome = new THREE.Mesh(
        new THREE.SphereGeometry(0.68, 16, 14),
        superstructureMat
      );
      radome.position.set(-0.5, 12.85, side * 4.2);
      bridgeGroup.add(radome);
    }

    // Smokestack Funnel + Radar Mast
    const funnel = new THREE.Mesh(
      new THREE.CylinderGeometry(1.32, 1.78, 5.4, 18),
      bagBlueMat
    );
    funnel.position.set(-3.9, 12.7, 0);
    funnel.castShadow = true;
    bridgeGroup.add(funnel);

    const funnelBand = new THREE.Mesh(
      new THREE.CylinderGeometry(1.44, 1.54, 0.9, 18),
      craneYellowMat
    );
    funnelBand.position.set(-3.9, 13.5, 0);
    bridgeGroup.add(funnelBand);

    const radarMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.34, 5.4, 10),
      superstructureMat
    );
    radarMast.position.set(-0.8, 14.8, 0);
    bridgeGroup.add(radarMast);

    const radarScanner = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.26, 3.3),
      craneYellowMat
    );
    radarScanner.position.set(-0.8, 17.35, 0);
    bridgeGroup.add(radarScanner);

    // 4 Cargo Holds with Coamings & Sliding Steel Hatch Covers
    const woodCrateMat = new THREE.MeshStandardMaterial({
      color: "#b45309",
      bumpMap: corrugatedBump,
      bumpScale: 0.03,
      roughness: 0.68
    });
    const holdHatches: THREE.Mesh[] = [];
    HOLD_LOCAL_X.forEach((hx) => {
      addAODecal(vesselGroup, hx, DECK_H, 0, 9.2, 11.2, 0.65);

      const coaming = new THREE.Mesh(
        new THREE.BoxGeometry(7.6, 1.48, 9.8),
        coamingRedMat
      );
      coaming.position.set(hx, DECK_H + 0.74, 0);
      coaming.castShadow = true;
      coaming.receiveShadow = true;
      vesselGroup.add(coaming);

      const holdPit = new THREE.Mesh(
        new THREE.BoxGeometry(6.85, 0.22, 9.05),
        new THREE.MeshStandardMaterial({ color: "#090d16", roughness: 0.95 })
      );
      holdPit.position.set(hx, DECK_H + 1.4, 0);
      vesselGroup.add(holdPit);

      const stowed = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 1.35, 2.1),
        woodCrateMat
      );
      stowed.position.set(hx - 1.4, DECK_H + 1.68, -1.8);
      vesselGroup.add(stowed);

      const hatchCover = new THREE.Mesh(
        new THREE.BoxGeometry(3.55, 0.34, 9.45),
        new THREE.MeshStandardMaterial({
          color: "#64748b",
          bumpMap: corrugatedBump,
          bumpScale: 0.04,
          metalness: 0.55,
          roughness: 0.42
        })
      );
      hatchCover.position.set(hx - 1.8, DECK_H + 1.58, 0);
      hatchCover.castShadow = true;
      vesselGroup.add(hatchCover);
      holdHatches.push(hatchCover);
    });

    // 4 Geared Open-Lattice Marine Deck Cranes (#1, #2, #3, #4)
    interface CraneRig {
      turret: THREE.Group;
      boomPivot: THREE.Group;
      boomTip: THREE.Object3D;
      gantryTop: THREE.Object3D;
      ramBase: THREE.Object3D;
      ramAttach: THREE.Object3D;
      toppingWire: THREE.Mesh;
      luffingRam: THREE.Mesh;
      worldX: number;
    }

    const craneRigs: CraneRig[] = [];
    const wireSteelMat = new THREE.MeshStandardMaterial({
      color: "#1e293b",
      metalness: 0.9,
      roughness: 0.2
    });

    CRANE_LOCAL_X.forEach((cx, idx) => {
      const craneBaseGroup = new THREE.Group();
      craneBaseGroup.position.set(cx, DECK_H, 0);
      vesselGroup.add(craneBaseGroup);

      addAODecal(craneBaseGroup, 0, 0, 0, 4.2, 4.2, 0.72);

      // Pedestal Column + Circular Service Platform
      const pedestal = new THREE.Mesh(
        new THREE.CylinderGeometry(1.12, 1.38, 4.2, 20),
        superstructureMat
      );
      pedestal.position.set(0, 2.1, 0);
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;
      craneBaseGroup.add(pedestal);

      const platform = new THREE.Mesh(
        new THREE.CylinderGeometry(1.75, 1.75, 0.14, 20),
        darkSteelMat
      );
      platform.position.set(0, 3.95, 0);
      craneBaseGroup.add(platform);

      const slewRing = new THREE.Mesh(
        new THREE.CylinderGeometry(1.3, 1.3, 0.42, 20),
        darkSteelMat
      );
      slewRing.position.set(0, 4.25, 0);
      craneBaseGroup.add(slewRing);

      // Rotating Turret Group
      const turret = new THREE.Group();
      turret.position.set(0, 4.45, 0);
      craneBaseGroup.add(turret);

      const house = new THREE.Mesh(
        new THREE.BoxGeometry(2.45, 3.25, 3.5),
        craneYellowMat
      );
      house.position.set(0, 1.62, -0.45);
      house.castShadow = true;
      turret.add(house);

      // Glazed Side Operator Cabin
      const opCab = new THREE.Mesh(
        new THREE.BoxGeometry(1.18, 2.05, 1.8),
        superstructureMat
      );
      opCab.position.set(1.55, 1.52, 0.65);
      opCab.castShadow = true;
      turret.add(opCab);

      const opWindow = new THREE.Mesh(
        new THREE.BoxGeometry(1.24, 1.15, 1.35),
        bridgeGlassMat
      );
      opWindow.position.set(1.56, 1.68, 0.8);
      turret.add(opWindow);

      const numTex = createSignTexture(
        `CRANE #${idx + 1}`,
        "SWL 35T LATTICE",
        "#0f172a",
        "#f59e0b",
        "#ffffff",
        256,
        96
      );
      for (const s of [-1, 1]) {
        const badge = new THREE.Mesh(
          new THREE.PlaneGeometry(2.25, 0.82),
          new THREE.MeshBasicMaterial({ map: numTex })
        );
        badge.position.set(s * 1.26, 2.25, -0.5);
        badge.rotation.y = s === 1 ? Math.PI / 2 : -Math.PI / 2;
        turret.add(badge);
      }

      // Steel A-Frame Gantry Struts
      const gLeft = createStrutMesh(
        new THREE.Vector3(-0.95, 2.8, -1.2),
        new THREE.Vector3(-0.35, 5.4, -0.9),
        0.11,
        craneYellowMat
      );
      const gRight = createStrutMesh(
        new THREE.Vector3(0.95, 2.8, -1.2),
        new THREE.Vector3(0.35, 5.4, -0.9),
        0.11,
        craneYellowMat
      );
      turret.add(gLeft, gRight);

      const gantryCross = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 1.1, 10),
        darkSteelMat
      );
      gantryCross.rotation.z = Math.PI / 2;
      gantryCross.position.set(0, 5.4, -0.9);
      turret.add(gantryCross);

      const gantryTop = new THREE.Object3D();
      gantryTop.position.set(0, 5.4, -0.9);
      turret.add(gantryTop);

      const ramBase = new THREE.Object3D();
      ramBase.position.set(0, 0.55, 0.95);
      turret.add(ramBase);

      // Boom Pivot at (0, 1.1, 0.35)
      const boomPivot = new THREE.Group();
      boomPivot.position.set(0, 1.1, 0.35);
      turret.add(boomPivot);

      // Real 3D Open-Lattice Steel Truss Boom!
      const latticeBoom = buildLatticeBoomGroup(
        BOOM_LEN,
        craneYellowMat,
        craneBraceMat
      );
      boomPivot.add(latticeBoom);

      const ramAttach = new THREE.Object3D();
      ramAttach.position.set(0, -0.35, 5.2);
      boomPivot.add(ramAttach);

      // Twin Head Sheaves at Boom Tip
      const sheaveHead = new THREE.Mesh(
        new THREE.CylinderGeometry(0.56, 0.56, 0.95, 16),
        darkSteelMat
      );
      sheaveHead.rotation.z = Math.PI / 2;
      sheaveHead.position.set(0, 0, BOOM_LEN);
      boomPivot.add(sheaveHead);

      const boomTip = new THREE.Object3D();
      boomTip.position.set(0, 0, BOOM_LEN);
      boomPivot.add(boomTip);

      // Topping Lift Wire + Hydraulic Luffing Cylinder in world space
      const toppingWire = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 8),
        wireSteelMat
      );
      scene.add(toppingWire);

      const luffingRam = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 10),
        chromeMat
      );
      scene.add(luffingRam);

      turret.rotation.y = Math.PI / 2;
      boomPivot.rotation.x = -1.15;

      craneRigs.push({
        turret,
        boomPivot,
        boomTip,
        gantryTop,
        ramBase,
        ramAttach,
        toppingWire,
        luffingRam,
        worldX: VESSEL_X + cx
      });
    });

    // Active Hoist Wire Rope & Spreader Hook Block
    const hoistCable = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 8),
      wireSteelMat
    );
    scene.add(hoistCable);

    const hookGroup = new THREE.Group();
    scene.add(hookGroup);

    const hookBlock = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 0.85, 0.85),
      safetyYellowMat
    );
    hookBlock.castShadow = true;
    hookGroup.add(hookBlock);

    const spreaderBar = new THREE.Mesh(
      new THREE.BoxGeometry(2.65, 0.24, 1.95),
      craneYellowMat
    );
    spreaderBar.position.set(0, -0.62, 0);
    spreaderBar.castShadow = true;
    hookGroup.add(spreaderBar);

    const slingMeshes: THREE.Mesh[] = [];
    for (const sx of [-1.15, 1.15]) {
      for (const sz of [-0.82, 0.82]) {
        const sling = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6),
          wireSteelMat
        );
        sling.position.set(sx, -1.05, sz);
        hookGroup.add(sling);
        slingMeshes.push(sling);
      }
    }

    const idleCables: THREE.Mesh[] = craneRigs.map(() => {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.038, 6.8, 6),
        wireSteelMat
      );
      scene.add(m);
      return m;
    });

    // ==========================================================================
    // 11. TUG BOAT: TB. BAHTERA PERKASA (ASD Harbour Assist Tug)
    // ==========================================================================
    const tugGroup = new THREE.Group();
    tugGroup.position.set(22, 0, 41);
    scene.add(tugGroup);

    const tugHullMat = new THREE.MeshStandardMaterial({
      color: "#0f172a",
      roughness: 0.38,
      metalness: 0.48
    });
    const tugCabMat = new THREE.MeshStandardMaterial({
      color: "#ea580c",
      roughness: 0.34,
      metalness: 0.25
    });

    const tugHullBody = new THREE.Mesh(
      new THREE.BoxGeometry(6.6, 2.65, 11.6),
      tugHullMat
    );
    tugHullBody.position.set(0, 0.92, -0.8);
    tugHullBody.castShadow = true;
    tugGroup.add(tugHullBody);

    const tugBowCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(3.32, 3.05, 2.75, 20),
      tugHullMat
    );
    tugBowCyl.position.set(0, 0.96, 4.95);
    tugBowCyl.castShadow = true;
    tugGroup.add(tugBowCyl);

    const tugSternCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(3.3, 2.95, 2.55, 20),
      tugHullMat
    );
    tugSternCyl.position.set(0, 0.88, -6.55);
    tugGroup.add(tugSternCyl);

    // Red Waterline Belt on Tug
    const tugRedBelt = new THREE.Mesh(
      new THREE.BoxGeometry(6.72, 0.65, 12.2),
      hullBootRedMat
    );
    tugRedBelt.position.set(0, 0.25, -0.6);
    tugGroup.add(tugRedBelt);

    const bowFender = new THREE.Mesh(
      new THREE.TorusGeometry(3.4, 0.52, 12, 24, Math.PI),
      rubberMat
    );
    bowFender.rotation.x = Math.PI / 2;
    bowFender.position.set(0, 1.62, 4.95);
    tugGroup.add(bowFender);

    for (const side of [-1, 1]) {
      for (let tz = -4.5; tz <= 3.0; tz += 2.5) {
        const tire = new THREE.Mesh(
          new THREE.TorusGeometry(0.56, 0.23, 10, 16),
          rubberMat
        );
        tire.rotation.y = Math.PI / 2;
        tire.position.set(side * 3.44, 1.38, tz);
        tugGroup.add(tire);
      }
    }

    const tugDeck = new THREE.Mesh(
      new THREE.BoxGeometry(6.25, 0.22, 11.4),
      coamingRedMat
    );
    tugDeck.position.set(0, 2.28, -0.8);
    tugGroup.add(tugDeck);

    const tugHouse = new THREE.Mesh(
      new THREE.BoxGeometry(4.3, 2.3, 4.7),
      superstructureMat
    );
    tugHouse.position.set(0, 3.42, 0.85);
    tugHouse.castShadow = true;
    tugGroup.add(tugHouse);

    const tugBridge = new THREE.Mesh(
      new THREE.BoxGeometry(3.75, 1.85, 3.6),
      tugCabMat
    );
    tugBridge.position.set(0, 5.35, 1.1);
    tugBridge.castShadow = true;
    tugGroup.add(tugBridge);

    const tugGlass = new THREE.Mesh(
      new THREE.BoxGeometry(3.88, 0.88, 3.72),
      bridgeGlassMat
    );
    tugGlass.position.set(0, 5.5, 1.1);
    tugGroup.add(tugGlass);

    for (const sx of [-1.15, 1.15]) {
      const stack = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.38, 2.9, 14),
        darkSteelMat
      );
      stack.position.set(sx, 5.3, -1.55);
      tugGroup.add(stack);
    }

    // Soft Radial Foam Wake Rings behind Tug Boat
    const wakeTex = createContactAOTexture();
    const wakeMat = new THREE.MeshBasicMaterial({
      color: "#e0f2fe",
      alphaMap: wakeTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false
    });
    const tugWake = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 14.0), wakeMat);
    tugWake.rotation.x = -Math.PI / 2;
    tugWake.position.set(0, 0.14, -12.6);
    tugGroup.add(tugWake);

    // Volumetric Exhaust Smoke Puffs (Ship Funnel + Tug Stacks)
    interface SmokePuff {
      mesh: THREE.Mesh;
      mat: THREE.MeshStandardMaterial;
      age: number;
      source: "SHIP" | "TUG";
    }
    const smokePuffs: SmokePuff[] = [];
    const puffGeo = new THREE.SphereGeometry(0.65, 10, 8);
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: "#cbd5e1",
        roughness: 1.0,
        transparent: true,
        opacity: 0.3
      });
      const mesh = new THREE.Mesh(puffGeo, mat);
      scene.add(mesh);
      smokePuffs.push({
        mesh,
        mat,
        age: (i / 18) * 3.6,
        source: i < 10 ? "SHIP" : "TUG"
      });
    }

    // ==========================================================================
    // 12. ARTICULATED 6x4 SEMI-TRUCK TRACTOR-TRAILER + MARINE CARGO CRATE
    // ==========================================================================
    // Cab at local +Z, flatbed cargo centered at (0, 1.45, -1.65)
    const truckGroup = new THREE.Group();
    truckGroup.position.set(-34, APRON_Y, -13.5);
    scene.add(truckGroup);

    addAODecal(truckGroup, 0, 0, -0.3, 3.8, 11.4, 0.78);

    // Tractor + Semi-Trailer Chassis Rails
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 0.44, 10.2),
      darkSteelMat
    );
    chassis.position.set(0, 0.78, -0.2);
    chassis.castShadow = true;
    truckGroup.add(chassis);

    // 40ft Flatbed Semi-Trailer Deck (top at y = 1.34)
    const flatbed = new THREE.Mesh(
      new THREE.BoxGeometry(2.68, 0.28, 6.8),
      new THREE.MeshStandardMaterial({
        color: "#475569",
        bumpMap: corrugatedBump,
        bumpScale: 0.03,
        metalness: 0.55,
        roughness: 0.48
      })
    );
    flatbed.position.set(0, 1.2, -1.65);
    flatbed.castShadow = true;
    flatbed.receiveShadow = true;
    truckGroup.add(flatbed);

    // Trailer Safety Red/White Side Rail & Headboard
    const headboard = new THREE.Mesh(
      new THREE.BoxGeometry(2.68, 1.35, 0.16),
      bagBlueMat
    );
    headboard.position.set(0, 1.95, 1.68);
    truckGroup.add(headboard);

    // Prime Mover Cab-Over Tractor (local z = +3.35)
    const cabBody = new THREE.Mesh(
      new THREE.BoxGeometry(2.58, 2.45, 2.35),
      bagBlueMat
    );
    cabBody.position.set(0, 2.18, 3.35);
    cabBody.castShadow = true;
    truckGroup.add(cabBody);

    // Aerodynamic Roof Fairing / Wind Deflector
    const roofFairing = new THREE.Mesh(
      new THREE.BoxGeometry(2.48, 0.55, 1.45),
      bagBlueMat
    );
    roofFairing.position.set(0, 3.55, 2.95);
    roofFairing.rotation.x = 0.22;
    truckGroup.add(roofFairing);

    // Radiator Grille + Heavy Front Bumper + Chrome Exhaust Stacks + Fuel Tanks
    const grille = new THREE.Mesh(
      new THREE.BoxGeometry(2.05, 0.95, 0.08),
      darkSteelMat
    );
    grille.position.set(0, 1.55, 4.54);
    truckGroup.add(grille);

    const frontBumper = new THREE.Mesh(
      new THREE.BoxGeometry(2.64, 0.48, 0.35),
      darkSteelMat
    );
    frontBumper.position.set(0, 0.85, 4.48);
    truckGroup.add(frontBumper);

    for (const sx of [-1.15, 1.15]) {
      const exhaust = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.09, 2.75, 10),
        chromeMat
      );
      exhaust.position.set(sx, 2.55, 2.05);
      truckGroup.add(exhaust);

      const fuelTank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 1.35, 14),
        chromeMat
      );
      fuelTank.rotation.x = Math.PI / 2;
      fuelTank.position.set(sx * 0.96, 0.78, 2.25);
      truckGroup.add(fuelTank);

      // Side Wing Mirrors
      const mirror = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.55, 0.24),
        darkSteelMat
      );
      mirror.position.set(sx * 1.24, 2.55, 4.15);
      truckGroup.add(mirror);
    }

    const cabWindshield = new THREE.Mesh(
      new THREE.BoxGeometry(2.38, 0.92, 0.1),
      bridgeGlassMat
    );
    cabWindshield.position.set(0, 2.58, 4.51);
    truckGroup.add(cabWindshield);

    // Headlights, Brake Lights & Amber Roof Strobe
    const headlightMat = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      emissive: "#fef08a",
      emissiveIntensity: 1.6
    });
    for (const hx of [-0.95, 0.95]) {
      const hl = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.22, 0.08),
        headlightMat
      );
      hl.position.set(hx, 0.92, 4.66);
      truckGroup.add(hl);

      const tail = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.18, 0.08),
        new THREE.MeshStandardMaterial({
          color: "#ef4444",
          emissive: "#ef4444",
          emissiveIntensity: 1.3
        })
      );
      tail.position.set(hx, 1.05, -5.06);
      truckGroup.add(tail);
    }

    const strobeMat = new THREE.MeshStandardMaterial({
      color: "#f59e0b",
      emissive: "#f59e0b",
      emissiveIntensity: 2.2
    });
    const roofStrobe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.2, 0.24, 12),
      strobeMat
    );
    roofStrobe.position.set(0, 3.88, 3.1);
    truckGroup.add(roofStrobe);

    // 10-Axle Wheels (Front Steer, Tandem Drive, Tandem Trailer)
    const truckWheels: THREE.Group[] = [];
    const wheelZPositions = [3.65, 0.95, -0.35, -3.25, -4.45];
    wheelZPositions.forEach((wz) => {
      for (const side of [-1, 1]) {
        const wGroup = new THREE.Group();
        wGroup.position.set(side * 1.24, 0.54, wz);
        const tire = new THREE.Mesh(
          new THREE.CylinderGeometry(0.54, 0.54, 0.36, 20),
          rubberMat
        );
        tire.rotation.z = Math.PI / 2;
        tire.castShadow = true;
        wGroup.add(tire);

        const rim = new THREE.Mesh(
          new THREE.CylinderGeometry(0.29, 0.29, 0.38, 12),
          chromeMat
        );
        rim.rotation.z = Math.PI / 2;
        wGroup.add(rim);

        truckGroup.add(wGroup);
        truckWheels.push(wGroup);
      }
    });

    // Reinforced Marine Sparepart Crate
    const cargoCrateGroup = new THREE.Group();
    scene.add(cargoCrateGroup);

    const crateSignTex = createSignTexture(
      "MARINE SPARE PART",
      "PT. BAG | ENGINE OVERHAUL KIT",
      "#78350f",
      "#fde047"
    );
    const mainCrateBox = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 1.65, 1.85),
      woodCrateMat
    );
    mainCrateBox.castShadow = true;
    mainCrateBox.receiveShadow = true;
    cargoCrateGroup.add(mainCrateBox);

    for (const cy of [-0.76, 0.76]) {
      const band = new THREE.Mesh(
        new THREE.BoxGeometry(2.41, 0.12, 1.91),
        darkSteelMat
      );
      band.position.set(0, cy, 0);
      cargoCrateGroup.add(band);
    }

    for (const side of [-1, 1]) {
      const labelPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(2.05, 0.85),
        new THREE.MeshBasicMaterial({ map: crateSignTex })
      );
      labelPlane.position.set(0, 0, side * 0.94);
      if (side === -1) labelPlane.rotation.y = Math.PI;
      cargoCrateGroup.add(labelPlane);
    }

    // Apply initial atmosphere & HDRI bake
    applyAtmosphere(simRef.current.timeOfDay);
    simRef.current.timeOfDayDirty = false;

    // ==========================================================================
    // 13. ANIMATION LOOP & PRECISION KINEMATICS
    // ==========================================================================
    const clock = new THREE.Clock();
    let animFrameId = 0;
    let prevProgress = simRef.current.progress;
    let lastTelemetryPush = 0;

    const vTipWorld = new THREE.Vector3();
    const vGantryWorld = new THREE.Vector3();
    const vRamBaseWorld = new THREE.Vector3();
    const vRamAttWorld = new THREE.Vector3();
    const vIdleTip = new THREE.Vector3();
    const vTruckPos = new THREE.Vector3();
    const vTruckPrev = new THREE.Vector3(-34, APRON_Y, -13.5);
    const vTruckTan = new THREE.Vector3();
    const vCargoBedWorld = new THREE.Vector3();
    const vCamGoalPos = new THREE.Vector3();
    const vCamGoalTarget = new THREE.Vector3();

    let cachedCurveCraneIdx = -1;
    let outboundCurve: THREE.CatmullRomCurve3 | null = null;
    let returnCurve: THREE.CatmullRomCurve3 | null = null;

    const CARGO_Z_OFFSET = -1.65; // Semi-trailer cargo bed center

    const ensureTruckCurves = (cIdx: number) => {
      if (cachedCurveCraneIdx === cIdx && outboundCurve && returnCurve) return;
      cachedCurveCraneIdx = cIdx;
      const targetCraneX = craneRigs[cIdx].worldX;
      // When truck faces +X (rotation.y = +pi/2), local z = -1.65 maps to worldX = truckX - 1.65
      const truckStopX = targetCraneX - CARGO_Z_OFFSET;

      outboundCurve = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(-34.0, APRON_Y, -13.5),
          new THREE.Vector3(-34.0, APRON_Y, -5.5),
          new THREE.Vector3(-34.0, APRON_Y, 1.8),
          new THREE.Vector3(-30.2, APRON_Y, 5.8),
          new THREE.Vector3(-24.5, APRON_Y, 6.5),
          new THREE.Vector3((truckStopX - 24.5) * 0.5 - 24.5, APRON_Y, 6.5),
          new THREE.Vector3(truckStopX, APRON_Y, 6.5)
        ],
        false,
        "catmullrom",
        0.35
      );

      returnCurve = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(truckStopX, APRON_Y, 6.5),
          new THREE.Vector3(Math.max(truckStopX + 6, 30.0), APRON_Y, 6.5),
          new THREE.Vector3(35.0, APRON_Y, 3.2),
          new THREE.Vector3(35.0, APRON_Y, -5.8),
          new THREE.Vector3(31.5, APRON_Y, -9.5),
          new THREE.Vector3(-28.0, APRON_Y, -9.5),
          new THREE.Vector3(-33.5, APRON_Y, -10.8),
          new THREE.Vector3(-34.0, APRON_Y, -13.5)
        ],
        false,
        "catmullrom",
        0.35
      );
    };

    const animate = () => {
      animFrameId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      // A. Update Atmosphere & HDRI Environment if user toggled TimeOfDay
      if (simRef.current.timeOfDayDirty) {
        applyAtmosphere(simRef.current.timeOfDay);
        simRef.current.timeOfDayDirty = false;
      }

      // Advance Ocean Shader ripples & Sky volumetric clouds
      water.material.uniforms.time.value += dt * 0.68;
      if (sky.material.uniforms.time) {
        sky.material.uniforms.time.value = elapsed;
      }

      // Spin Warehouse Turbines, Ship Radar, and Truck Strobe
      roofTurbines.forEach((tb) => {
        tb.rotation.y = elapsed * 4.5;
      });
      vesselGroup.position.y = Math.sin(elapsed * 0.82) * 0.065;
      vesselGroup.rotation.z = Math.sin(elapsed * 0.62) * 0.005;
      radarScanner.rotation.y = elapsed * 2.1;
      strobeMat.emissiveIntensity = 0.7 + (Math.sin(elapsed * 10) > 0 ? 2.4 : 0.1);

      // B. Advance Simulation Cycle
      if (simRef.current.isPlaying) {
        const nextP = simRef.current.progress + (dt / 28) * simRef.current.speed;
        if (nextP >= 1) {
          simRef.current.progress = nextP % 1;
          setCompletedCount((c) => c + 1);
          if (simRef.current.craneSelection === "AUTO") {
            const nextCrane = (simRef.current.autoCraneIdx + 1) % 4;
            simRef.current.autoCraneIdx = nextCrane;
            setActiveCraneIdx(nextCrane);
          }
        } else {
          simRef.current.progress = nextP;
        }
      }
      const p = simRef.current.progress;

      const cIdx =
        simRef.current.craneSelection === "AUTO"
          ? simRef.current.autoCraneIdx
          : simRef.current.craneSelection;
      ensureTruckCurves(cIdx);
      const activeRig = craneRigs[cIdx];
      const targetCraneX = activeRig.worldX;
      const truckStopX = targetCraneX - CARGO_Z_OFFSET;

      // C. Warehouse Shutter Door, Forklift Loading & Gate Barrier
      const doorOpenFactor =
        p < 0.22
          ? smooth01(subProgress(p, 0.0, 0.05)) *
            (1 - smooth01(subProgress(p, 0.18, 0.22)))
          : p > 0.94
          ? smooth01(subProgress(p, 0.94, 0.99))
          : 0;
      shutterDoor.scale.y = Math.max(0.08, 1 - doorOpenFactor * 0.88);
      shutterDoor.position.y = 2.7 + (1 - shutterDoor.scale.y) * 2.6;

      // Forklift drives out with crate (0.02..0.11) then backs into bay (0.11..0.16)
      if (p < 0.16) {
        const flFwd =
          p < 0.11
            ? smooth01(subProgress(p, 0.02, 0.10))
            : 1 - smooth01(subProgress(p, 0.11, 0.155));
        forkliftGroup.position.set(
          -34.0,
          APRON_Y,
          THREE.MathUtils.lerp(-20.2, -16.85, flFwd)
        );
        forkCarriage.position.y = p < 0.105 ? 1.4 : 0.85;
      } else {
        forkliftGroup.position.set(-34.0, APRON_Y, -20.2);
      }

      const gateOpen =
        (p >= 0.14 && p <= 0.30
          ? smooth01(subProgress(p, 0.14, 0.18)) *
            (1 - smooth01(subProgress(p, 0.26, 0.30)))
          : 0) +
        (p >= 0.91 && p <= 0.99
          ? smooth01(subProgress(p, 0.91, 0.94)) *
            (1 - smooth01(subProgress(p, 0.97, 0.99)))
          : 0);
      barrierPivot.rotation.z = -Math.min(1, gateOpen) * (Math.PI * 0.44);

      // D. Semi-Truck Trajectory
      vTruckPrev.copy(truckGroup.position);
      if (p < 0.16) {
        truckGroup.position.set(-34.0, APRON_Y, -13.5);
        truckGroup.rotation.y = 0;
      } else if (p < 0.40 && outboundCurve) {
        const u = smooth01(subProgress(p, 0.16, 0.40));
        outboundCurve.getPointAt(u, vTruckPos);
        outboundCurve.getTangentAt(u, vTruckTan);
        truckGroup.position.copy(vTruckPos);
        truckGroup.rotation.y = Math.atan2(vTruckTan.x, vTruckTan.z);
      } else if (p < 0.89) {
        truckGroup.position.set(truckStopX, APRON_Y, 6.5);
        truckGroup.rotation.y = Math.PI / 2;
      } else if (returnCurve) {
        const u = smooth01(subProgress(p, 0.89, 1.0));
        returnCurve.getPointAt(u, vTruckPos);
        returnCurve.getTangentAt(u, vTruckTan);
        truckGroup.position.copy(vTruckPos);
        truckGroup.rotation.y = Math.atan2(vTruckTan.x, vTruckTan.z);
      }

      const movedDist = truckGroup.position.distanceTo(vTruckPrev);
      if (movedDist > 0.0001) {
        truckWheels.forEach((wg) => {
          wg.rotation.x += movedDist / 0.54;
        });
      }

      // E. Cargo Hold Hatch Animation
      holdHatches.forEach((hatch, hIdx) => {
        const baseHx = HOLD_LOCAL_X[hIdx] - 1.8;
        if (hIdx === cIdx && p >= 0.48 && p <= 0.92) {
          const openAmt =
            smooth01(subProgress(p, 0.48, 0.56)) *
            (1 - smooth01(subProgress(p, 0.87, 0.92)));
          hatch.position.x = baseHx + openAmt * 3.45;
        } else {
          hatch.position.x = THREE.MathUtils.lerp(hatch.position.x, baseHx, 0.1);
        }
      });

      // F. Precision Lattice Crane Kinematics + Hydraulic Rams
      const ELEV_QUAY = Math.acos(16.65 / BOOM_LEN);
      const ELEV_HOLD = Math.acos(5.15 / BOOM_LEN);
      const SLEW_QUAY = Math.PI;
      const SLEW_HOLD = Math.PI / 2;

      let activeSlew = SLEW_HOLD;
      let activeElev = 1.05;
      let hookY = 15.8;

      const truckCargoTopY = APRON_Y + 1.34 + 0.83;
      const HOOK_LATCH_Y = truckCargoTopY + 1.15;

      if (p < 0.36) {
        const preSlew = smooth01(subProgress(p, 0.28, 0.36));
        activeSlew = THREE.MathUtils.lerp(SLEW_HOLD, SLEW_QUAY, preSlew * 0.65);
        activeElev = THREE.MathUtils.lerp(1.12, ELEV_QUAY, preSlew * 0.65);
        hookY = 15.8;
      } else if (p < 0.55) {
        const alignT = smooth01(subProgress(p, 0.36, 0.44));
        const lowerT = smooth01(subProgress(p, 0.44, 0.54));
        activeSlew = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(SLEW_HOLD, SLEW_QUAY, 0.65),
          SLEW_QUAY,
          alignT
        );
        activeElev = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(1.12, ELEV_QUAY, 0.65),
          ELEV_QUAY,
          alignT
        );
        hookY = THREE.MathUtils.lerp(15.8, HOOK_LATCH_Y, lowerT);
      } else if (p < 0.77) {
        const liftT = smooth01(subProgress(p, 0.55, 0.63));
        const swingT = smooth01(subProgress(p, 0.61, 0.77));
        activeSlew = THREE.MathUtils.lerp(SLEW_QUAY, SLEW_HOLD, swingT);
        activeElev = THREE.MathUtils.lerp(ELEV_QUAY, ELEV_HOLD, swingT);
        hookY = THREE.MathUtils.lerp(HOOK_LATCH_Y, 16.6, liftT);
      } else if (p < 0.89) {
        activeSlew = SLEW_HOLD;
        activeElev = ELEV_HOLD;
        if (p < 0.85) {
          const dropT = smooth01(subProgress(p, 0.77, 0.85));
          hookY = THREE.MathUtils.lerp(16.6, 7.6, dropT);
        } else {
          const riseT = smooth01(subProgress(p, 0.85, 0.89));
          hookY = THREE.MathUtils.lerp(7.6, 15.8, riseT);
        }
      } else {
        activeSlew = SLEW_HOLD;
        activeElev = THREE.MathUtils.lerp(
          ELEV_HOLD,
          1.12,
          smooth01(subProgress(p, 0.89, 0.96))
        );
        hookY = 15.8;
      }

      vesselGroup.updateMatrixWorld(true);
      craneRigs.forEach((rig, idx) => {
        if (idx === cIdx) {
          rig.turret.rotation.y = activeSlew;
          rig.boomPivot.rotation.x = -activeElev;
          idleCables[idx].visible = false;
        } else {
          rig.turret.rotation.y =
            Math.PI / 2 + Math.sin(elapsed * 0.32 + idx * 1.7) * 0.18;
          rig.boomPivot.rotation.x =
            -1.08 + Math.cos(elapsed * 0.28 + idx) * 0.05;
          rig.boomPivot.updateMatrixWorld(true);
          rig.boomTip.getWorldPosition(vIdleTip);
          idleCables[idx].visible = true;
          idleCables[idx].position.set(vIdleTip.x, vIdleTip.y - 3.4, vIdleTip.z);
        }

        rig.turret.updateMatrixWorld(true);
        rig.boomTip.getWorldPosition(vTipWorld);
        rig.gantryTop.getWorldPosition(vGantryWorld);
        orientCylinderBetween(rig.toppingWire, vGantryWorld, vTipWorld, 0.042);

        rig.ramBase.getWorldPosition(vRamBaseWorld);
        rig.ramAttach.getWorldPosition(vRamAttWorld);
        orientCylinderBetween(rig.luffingRam, vRamBaseWorld, vRamAttWorld, 0.11);
      });

      activeRig.boomTip.getWorldPosition(vTipWorld);
      hookGroup.position.set(vTipWorld.x, hookY, vTipWorld.z);
      hookGroup.rotation.y = activeSlew;

      const vHookTop = vGantryWorld.set(vTipWorld.x, hookY + 0.42, vTipWorld.z);
      orientCylinderBetween(hoistCable, vTipWorld, vHookTop, 0.052);

      const isCarryingCrate = p >= 0.54 && p < 0.85;
      slingMeshes.forEach((s) => {
        s.visible = isCarryingCrate || (p >= 0.48 && p < 0.54);
      });

      // G. Cargo Crate Motion
      if (p < 0.16) {
        const loadT = smooth01(subProgress(p, 0.02, 0.10));
        cargoCrateGroup.visible = true;
        cargoCrateGroup.position.set(
          -34.0,
          APRON_Y + 1.34 + 0.83,
          THREE.MathUtils.lerp(-18.6, -13.5 + CARGO_Z_OFFSET, loadT)
        );
        cargoCrateGroup.rotation.set(0, 0, 0);
      } else if (p < 0.54) {
        cargoCrateGroup.visible = true;
        vCargoBedWorld.set(0, 1.34 + 0.83, CARGO_Z_OFFSET);
        truckGroup.localToWorld(vCargoBedWorld);
        cargoCrateGroup.position.copy(vCargoBedWorld);
        cargoCrateGroup.rotation.set(0, truckGroup.rotation.y, 0);
      } else if (p < 0.85) {
        cargoCrateGroup.visible = true;
        cargoCrateGroup.position.set(vTipWorld.x, hookY - 1.92, vTipWorld.z);
        cargoCrateGroup.rotation.set(
          Math.sin(elapsed * 2.2) * 0.02,
          activeSlew + Math.PI / 2,
          Math.cos(elapsed * 1.9) * 0.02
        );
      } else if (p < 0.90) {
        const fadeT = smooth01(subProgress(p, 0.85, 0.90));
        cargoCrateGroup.visible = fadeT < 0.98;
        cargoCrateGroup.position.set(
          VESSEL_X + HOLD_LOCAL_X[cIdx],
          THREE.MathUtils.lerp(5.68, 4.9, fadeT),
          VESSEL_Z
        );
      } else {
        cargoCrateGroup.visible = false;
      }

      // H. Tug Boat Patrol & Volumetric Smoke Puffs
      const tugOrbit = elapsed * 0.28;
      const assistPull =
        p >= 0.45 && p <= 0.85
          ? smooth01(subProgress(p, 0.45, 0.58)) *
            (1 - smooth01(subProgress(p, 0.78, 0.85)))
          : 0;
      const tugX = 16 + Math.sin(tugOrbit) * 14 * (1 - assistPull * 0.65);
      const tugZ =
        THREE.MathUtils.lerp(43.5, 36.2, assistPull) + Math.cos(tugOrbit) * 2.2;
      tugGroup.position.set(
        tugX,
        Math.sin(elapsed * 1.55 + 1.1) * 0.12,
        tugZ
      );
      const patrolYaw = Math.atan2(
        Math.cos(tugOrbit) * 14,
        -Math.sin(tugOrbit) * 2.2
      );
      tugGroup.rotation.y = THREE.MathUtils.lerp(patrolYaw, Math.PI, assistPull * 0.78);
      tugGroup.rotation.z = Math.sin(elapsed * 1.35) * 0.032;
      tugGroup.rotation.x = Math.cos(elapsed * 1.15) * 0.022;
      wakeMat.opacity = 0.48 + Math.sin(elapsed * 4.5) * 0.14;

      // Update Volumetric Smoke Puffs
      smokePuffs.forEach((sp, sIdx) => {
        sp.age += dt;
        if (sp.age > 3.6) sp.age = 0;
        const life = sp.age / 3.6;
        if (sp.source === "SHIP") {
          sp.mesh.position.set(
            VESSEL_X - 32.4 - life * 4.5,
            DECK_H + 15.6 + life * 6.5 + vesselGroup.position.y,
            VESSEL_Z + Math.sin(elapsed + sIdx) * 0.45 * life
          );
          sp.mesh.scale.setScalar(0.75 + life * 2.6);
          sp.mat.opacity = (1 - life) * 0.24;
        } else {
          sp.mesh.position.set(
            tugGroup.position.x + (sIdx % 2 === 0 ? -0.9 : 0.9) - life * 2.2,
            tugGroup.position.y + 6.9 + life * 4.2,
            tugGroup.position.z - 1.2 + Math.cos(elapsed + sIdx) * 0.35 * life
          );
          sp.mesh.scale.setScalar(0.42 + life * 1.65);
          sp.mat.opacity = (1 - life) * 0.2;
        }
      });

      // I. Camera Tracking / Presets
      const preset = simRef.current.cameraPreset;
      if (preset === "TRUCK") {
        vCamGoalTarget.set(
          truckGroup.position.x,
          truckGroup.position.y + 2.2,
          truckGroup.position.z
        );
        vCamGoalPos.set(
          truckGroup.position.x - 16,
          truckGroup.position.y + 11.5,
          truckGroup.position.z + 18
        );
        camera.position.lerp(vCamGoalPos, 0.055);
        controls.target.lerp(vCamGoalTarget, 0.08);
      } else if (simRef.current.presetJustChanged) {
        if (preset === "OVERVIEW") {
          vCamGoalPos.set(-56, 36, 66);
          vCamGoalTarget.set(-3, 5.5, 10);
        } else if (preset === "WAREHOUSE") {
          vCamGoalPos.set(-16, 14, 2);
          vCamGoalTarget.set(-35, 5.5, -20);
        } else if (preset === "CRANES") {
          vCamGoalPos.set(targetCraneX - 22, 23, 47);
          vCamGoalTarget.set(targetCraneX + 2, 11, 16);
        } else if (preset === "TUGBOAT") {
          vCamGoalPos.set(
            tugGroup.position.x + 20,
            10.5,
            tugGroup.position.z + 20
          );
          vCamGoalTarget.set(VESSEL_X + 10, 4, VESSEL_Z + 6);
        }
        camera.position.lerp(vCamGoalPos, 0.07);
        controls.target.lerp(vCamGoalTarget, 0.07);
        if (camera.position.distanceTo(vCamGoalPos) < 0.45) {
          simRef.current.presetJustChanged = false;
        }
      }

      controls.update();

      // J. Render via Post-Processing EffectComposer (Ultra PBR) or Direct Renderer
      if (simRef.current.ultraQuality) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      // K. Throttled Telemetry Sync
      if (
        elapsed - lastTelemetryPush > 0.08 ||
        Math.abs(p - prevProgress) > 0.02
      ) {
        lastTelemetryPush = elapsed;
        prevProgress = p;
        setProgress(p);
        const speedKmh =
          dt > 0 ? Math.min(44, Math.round((movedDist / dt) * 2.4)) : 0;
        const slewDeg = Math.round((activeSlew * 180) / Math.PI);
        const radiusM = Number(
          (0.35 + BOOM_LEN * Math.cos(activeElev)).toFixed(1)
        );
        setTelemetry({
          truckSpeedKmh: speedKmh,
          craneSlewDeg: slewDeg,
          craneRadiusM: radiusM,
          hookHeightM: Number(hookY.toFixed(1))
        });
      }
    };

    animate();

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(320, entry.contentRect.width);
      const h = Math.max(320, entry.contentRect.height);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
      bloomPass.resolution.set(w, h);
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(animFrameId);
      resizeObserver.disconnect();
      controls.removeEventListener("start", onUserControlStart);
      controls.dispose();
      if (currentEnvRT) currentEnvRT.dispose();
      pmremGenerator.dispose();
      oceanNormals.dispose();
      concreteTex.map.dispose();
      concreteTex.bump.dispose();
      asphaltMap.dispose();
      corrugatedBump.dispose();
      contactAOTex.dispose();
      composer.dispose();
      msaaTarget.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          const mat = obj.material;
          if (Array.isArray(mat)) {
            mat.forEach((m) => m.dispose());
          } else if (mat) {
            if ("map" in mat && mat.map instanceof THREE.Texture) {
              mat.map.dispose();
            }
            mat.dispose();
          }
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={wrapperRef}
      className="flex-1 flex flex-col p-4 sm:p-5 gap-4 overflow-y-auto bg-slate-950 text-slate-100 font-sans min-h-0 select-none"
    >
      {/* Top Executive Header */}
      <div className="shrink-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 rounded-2xl px-5 py-3.5 shadow-lg">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
              <ShieldCheck className="w-3 h-3 text-indigo-400" />
              Super Admin Exclusive | Realistic PBR Port Digital Twin
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <Sparkles className="w-2.5 h-2.5" />
              GLSL Ocean Mirror + Physical Sky + 4 Lattice Cranes
            </span>
          </div>
          <h1 className="text-base sm:text-lg font-black tracking-tight uppercase font-mono text-white flex items-center gap-2">
            <Ship className="w-5 h-5 text-sky-400" />
            <span>Simulasi 3D Pengiriman Gudang ke Kapal (Realistic PBR)</span>
          </h1>
          <p className="text-xs text-slate-400">
            Dilengkapi shader refleksi laut cermin, atmosfer awan fisik HDRI, efek Bloom sinematik, forklift aktif, semi-trailer 6x4, <strong className="text-amber-300">MV. Arimbi Baruna (4 Lattice Crane)</strong> &amp; <strong className="text-orange-300">TB. Bahtera Perkasa</strong>.
          </p>
        </div>

        {/* Atmosphere, Shader Quality & Fullscreen Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setUltraQuality((q) => !q)}
            className={`px-3 py-2 rounded-xl border text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
              ultraQuality
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                : "bg-slate-800 border-slate-700 text-slate-400"
            }`}
            title="Aktifkan/Matikan Post-Processing HDR Bloom & MSAA"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{ultraQuality ? "Ultra PBR + Bloom" : "Mode Standar"}</span>
          </button>

          <div className="flex items-center gap-1 bg-slate-950/90 p-1 rounded-xl border border-slate-800 text-xs font-mono font-bold">
            {(
              [
                { id: "DAY", label: "Siang", icon: Sun, color: "text-amber-400" },
                { id: "SUNSET", label: "Senja", icon: Sunset, color: "text-orange-400" },
                { id: "NIGHT", label: "Malam", icon: Moon, color: "text-sky-400" }
              ] as const
            ).map((mode) => {
              const Icon = mode.icon;
              const active = timeOfDay === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setTimeOfDay(mode.id)}
                  className={`relative px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active ? "text-white" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {active && (
                    <motion.div
                      layoutId="sim3dTimePill"
                      className="absolute inset-0 bg-slate-800 rounded-lg border border-slate-700"
                      transition={{ type: "spring", stiffness: 420, damping: 30 }}
                    />
                  )}
                  <Icon className={`w-3.5 h-3.5 relative z-10 ${mode.color}`} />
                  <span className="relative z-10">{mode.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-mono font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer transition-colors"
            title="Mode Layar Penuh"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-sky-400" />
                <span>Keluar Fullscreen</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
                <span>Fullscreen</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main 3D Viewport Container */}
      <div className="relative flex-1 min-h-[460px] rounded-3xl overflow-hidden border border-slate-800 shadow-2xl bg-slate-900">
        <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {/* Top-Left Floating Camera Preset Switcher */}
        <div className="absolute top-4 left-4 z-10 flex flex-wrap items-center gap-1.5 bg-slate-950/75 backdrop-blur-md p-1.5 rounded-2xl border border-slate-800/90 shadow-xl max-w-[92%]">
          <span className="px-2 text-[10px] font-mono font-bold uppercase text-slate-400 flex items-center gap-1">
            <Compass className="w-3.5 h-3.5 text-sky-400" />
            Kamera:
          </span>
          {(
            [
              { id: "OVERVIEW", label: "Panorama", icon: Sparkles },
              { id: "WAREHOUSE", label: "Gudang", icon: Warehouse },
              { id: "TRUCK", label: "Ikuti Truk", icon: Truck },
              { id: "CRANES", label: "Dek 4 Crane", icon: Anchor },
              { id: "TUGBOAT", label: "Tug Boat", icon: Ship }
            ] as const
          ).map((cam) => {
            const Icon = cam.icon;
            const active = cameraPreset === cam.id;
            return (
              <button
                key={cam.id}
                type="button"
                onClick={() => setCameraPreset(cam.id)}
                className={`relative px-2.5 py-1 rounded-xl text-[11px] font-mono font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active ? "text-white" : "text-slate-300 hover:text-white"
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="sim3dCamPill"
                    className="absolute inset-0 bg-blue-600/90 rounded-xl shadow-sm border border-blue-400/50"
                    transition={{ type: "spring", stiffness: 420, damping: 30 }}
                  />
                )}
                <Icon className="w-3 h-3 relative z-10" />
                <span className="relative z-10">{cam.label}</span>
              </button>
            );
          })}
        </div>

        {/* Top-Right Live Telemetry HUD Card */}
        <div className="hidden sm:flex absolute top-4 right-4 z-10 flex-col gap-2 bg-slate-950/75 backdrop-blur-md p-3.5 rounded-2xl border border-slate-800/90 shadow-xl w-64 font-mono">
          <div className="flex items-center justify-between text-[10px] text-slate-400 uppercase font-bold border-b border-slate-800 pb-1.5">
            <span className="flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5 text-emerald-400" />
              Live Port Telemetry
            </span>
            <span className="text-emerald-400">ONLINE</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="bg-slate-900/90 rounded-xl p-2 border border-slate-800/80">
              <span className="text-[9px] text-slate-400 block">CRANE AKTIF</span>
              <strong className="text-amber-300 text-xs">
                CRANE #{activeCraneIdx + 1} / 4
              </strong>
            </div>
            <div className="bg-slate-900/90 rounded-xl p-2 border border-slate-800/80">
              <span className="text-[9px] text-slate-400 block">TERKIRIM</span>
              <strong className="text-emerald-300 text-xs">
                {completedCount} Koli
              </strong>
            </div>
            <div className="bg-slate-900/90 rounded-xl p-2 border border-slate-800/80">
              <span className="text-[9px] text-slate-400 block">KEC. TRUK</span>
              <strong className="text-sky-300 text-xs">
                {telemetry.truckSpeedKmh} km/j
              </strong>
            </div>
            <div className="bg-slate-900/90 rounded-xl p-2 border border-slate-800/80">
              <span className="text-[9px] text-slate-400 block">SLEW | RADIUS</span>
              <strong className="text-slate-200 text-xs">
                {telemetry.craneSlewDeg}° | {telemetry.craneRadiusM}m
              </strong>
            </div>
          </div>
        </div>

        {/* Bottom-Left Active Stage Banner */}
        <div className="absolute bottom-4 left-4 right-4 sm:right-auto z-10 sm:max-w-md bg-slate-950/80 backdrop-blur-md px-4 py-3 rounded-2xl border border-slate-800/90 shadow-xl">
          <AnimatePresence mode="wait">
            <motion.div
              key={currentStage.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono font-black text-sky-300 uppercase">
                  {currentStage.label}
                </span>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-800 text-amber-300 border border-slate-700">
                  {Math.round(progress * 100)}%
                </span>
              </div>
              <p className="text-[11.5px] text-slate-300 leading-snug">
                {currentStage.desc}
              </p>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Mouse Interaction Hint */}
        <div className="hidden lg:flex absolute bottom-4 right-4 z-10 items-center gap-2 bg-slate-950/70 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-800 text-[10px] font-mono text-slate-400">
          <Box className="w-3.5 h-3.5 text-sky-400" />
          <span>Klik Kiri: Putar 3D | Scroll: Zoom | Klik Kanan: Geser</span>
        </div>
      </div>

      {/* Bottom Control Deck */}
      <div className="shrink-0 bg-slate-900/95 border border-slate-800 rounded-2xl p-4 shadow-lg space-y-3">
        <div className="space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
            {SIMULATION_STAGES.map((st) => {
              const isCurrent = currentStage.id === st.id;
              const isDone = progress > st.range[1];
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => handleScrub(st.range[0] + 0.01)}
                  className={`px-2.5 py-1.5 rounded-xl border text-left font-mono transition-all cursor-pointer ${
                    isCurrent
                      ? "bg-blue-600/25 border-blue-400 text-white shadow-xs"
                      : isDone
                      ? "bg-emerald-950/30 border-emerald-800/60 text-emerald-300 hover:bg-emerald-950/50"
                      : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
                  }`}
                >
                  <div className="text-[9.5px] font-bold uppercase truncate">
                    Tahap {st.id}
                  </div>
                  <div className="text-[11px] font-extrabold truncate">
                    {st.shortLabel}
                  </div>
                </button>
              );
            })}
          </div>

          <input
            type="range"
            min={0}
            max={0.999}
            step={0.002}
            value={progress}
            onChange={(e) => handleScrub(parseFloat(e.target.value))}
            className="w-full accent-sky-500 cursor-pointer h-1.5 bg-slate-800 rounded-lg"
            title="Geser timeline simulasi pengiriman"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-800/80">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPlaying((prev) => !prev)}
              className={`px-4 py-2 rounded-xl text-xs font-mono font-black uppercase flex items-center gap-2 cursor-pointer transition-all shadow-sm ${
                isPlaying
                  ? "bg-amber-500 hover:bg-amber-400 text-slate-950"
                  : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
              }`}
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause Simulasi</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Lanjutkan</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleResetCycle}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-mono font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-300" />
              <span>Ulangi Siklus</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-mono font-bold">
              <span className="px-2 text-[10px] text-slate-400 uppercase">Speed:</span>
              {[0.5, 1, 2, 3].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setSpeed(sp)}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                    speed === sp
                      ? "bg-sky-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {sp}x
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-mono font-bold">
              <span className="px-2 text-[10px] text-slate-400 uppercase">Target Crane:</span>
              {(["AUTO", 0, 1, 2, 3] as const).map((cr) => {
                const isSelected = craneSelection === cr;
                const label = cr === "AUTO" ? "Auto (1-4)" : `#${cr + 1}`;
                return (
                  <button
                    key={String(cr)}
                    type="button"
                    onClick={() => setCraneSelection(cr)}
                    className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-amber-500 text-slate-950 font-black"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
