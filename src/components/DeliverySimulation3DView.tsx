/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Water } from "three/examples/jsm/objects/Water.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import { motion } from "motion/react";
import {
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
  Users,
  Eye
} from "lucide-react";

type CameraPreset =
  | "OVERVIEW"
  | "PARKING_WAREHOUSE"
  | "TRUCK"
  | "SIGNAL_HOLDS"
  | "BRIDGE_DECK"
  | "TUGBOAT";
type TimeOfDay = "DAY" | "SUNSET" | "NIGHT";

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function smoother01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
}

function span01(val: number, a: number, b: number): number {
  if (val <= a) return 0;
  if (val >= b) return 1;
  return (val - a) / (b - a);
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

// ============================================================================
// CONTINUOUS PORT ROAD & MULTI-BAY TOPOLOGY (ZERO CYCLES, PURE AUTONOMOUS!)
// ============================================================================
const OVAL_HALF_STRAIGHT = 34.0;
const OVAL_STRAIGHT_LEN = OVAL_HALF_STRAIGHT * 2; // 68.0 m
const OVAL_CENTER_Z = -9.0;
const OVAL_RADIUS = 13.5;
const OVAL_NORTH_Z = OVAL_CENTER_Z - OVAL_RADIUS; // -22.5 (heading -X)
const OVAL_SOUTH_Z = OVAL_CENTER_Z + OVAL_RADIUS; // +4.5  (heading +X)
const OVAL_ARC_LEN = Math.PI * OVAL_RADIUS; // 42.4115 m
const OVAL_TOTAL_LEN = OVAL_STRAIGHT_LEN * 2 + OVAL_ARC_LEN * 2; // 220.823 m

const PARKING_STALL_ZS = [-14.8, -9.8] as const;
const PARKING_STOP_S = 22.5; // x = 34.0 - 22.5 = +11.5 (trailer +12.8..+20.5)
const WAREHOUSE_BAY_Z = -26.2;
const WAREHOUSE_STOP_S = 47.25; // x = 34.0 - 47.25 = -13.25 (trailer center at x = -8.8)
const QUAY_BAY_Z = 8.2;

interface TruckLapIntent {
  useParkingStall: number | null; // 0 | 1 | null
  visitWarehouse: boolean;
  targetCrane: number | null; // 0..3 | null
}

function sampleMainOvalRaw(sInput: number, outPos: THREE.Vector3, yLevel: number) {
  let s = sInput % OVAL_TOTAL_LEN;
  if (s < 0) s += OVAL_TOTAL_LEN;

  // 1. North straight: x from +34 down to -34 at z = -22.5
  if (s < OVAL_STRAIGHT_LEN) {
    outPos.set(OVAL_HALF_STRAIGHT - s, yLevel, OVAL_NORTH_Z);
    return;
  }
  s -= OVAL_STRAIGHT_LEN;

  // 2. West semicircle: (-34, -22.5) -> (-47.5, -9.0) -> (-34, +4.5)
  if (s < OVAL_ARC_LEN) {
    const frac = s / OVAL_ARC_LEN;
    const phi = -Math.PI / 2 - frac * Math.PI;
    outPos.set(
      -OVAL_HALF_STRAIGHT + OVAL_RADIUS * Math.cos(phi),
      yLevel,
      OVAL_CENTER_Z + OVAL_RADIUS * Math.sin(phi)
    );
    return;
  }
  s -= OVAL_ARC_LEN;

  // 3. South quay straight: x from -34 up to +34 at z = +4.5
  if (s < OVAL_STRAIGHT_LEN) {
    outPos.set(-OVAL_HALF_STRAIGHT + s, yLevel, OVAL_SOUTH_Z);
    return;
  }
  s -= OVAL_STRAIGHT_LEN;

  // 4. East semicircle: (+34, +4.5) -> (+47.5, -9.0) -> (+34, -22.5)
  const frac = s / OVAL_ARC_LEN;
  const phi = Math.PI / 2 - frac * Math.PI;
  outPos.set(
    OVAL_HALF_STRAIGHT + OVAL_RADIUS * Math.cos(phi),
    yLevel,
    OVAL_CENTER_Z + OVAL_RADIUS * Math.sin(phi)
  );
}

function computeLateralOffsetZ(
  sNorm: number,
  intent: TruckLapIntent,
  craneStopLocalS: number[]
): number {
  let latZ = 0;

  // North straightaway sNorm in [0, 68]
  if (sNorm < OVAL_STRAIGHT_LEN) {
    if (intent.useParkingStall !== null) {
      const targetZ = PARKING_STALL_ZS[intent.useParkingStall];
      const delta = targetZ - OVAL_NORTH_Z;
      if (sNorm >= 0.5 && sNorm <= 34.5) {
        const enter = smoother01(span01(sNorm, 0.5, 12.5));
        const exit = 1 - smoother01(span01(sNorm, 23.5, 34.5));
        latZ += delta * enter * exit;
      }
    }
    if (intent.visitWarehouse) {
      const delta = WAREHOUSE_BAY_Z - OVAL_NORTH_Z; // -3.7m toward warehouse
      if (sNorm >= 34.5 && sNorm <= 59.5) {
        const enter = smoother01(span01(sNorm, 34.5, 43.5));
        const exit = 1 - smoother01(span01(sNorm, 48.5, 59.5));
        latZ += delta * enter * exit;
      }
    }
  }

  // South straightaway
  const southStart = OVAL_STRAIGHT_LEN + OVAL_ARC_LEN;
  const southEnd = southStart + OVAL_STRAIGHT_LEN;
  if (sNorm >= southStart && sNorm <= southEnd && intent.targetCrane !== null) {
    const sLocal = sNorm - southStart;
    const stopLocal = craneStopLocalS[intent.targetCrane];
    const delta = QUAY_BAY_Z - OVAL_SOUTH_Z; // +3.7m toward ship crane
    const tStart = stopLocal - 16.0;
    const tFlatStart = stopLocal - 5.2;
    const tFlatEnd = stopLocal + 1.0;
    const tEnd = stopLocal + 10.8;
    if (sLocal >= tStart && sLocal <= tEnd) {
      const enter = smoother01(span01(sLocal, tStart, tFlatStart));
      const exit = 1 - smoother01(span01(sLocal, tFlatEnd, tEnd));
      latZ += delta * enter * exit;
    }
  }

  return latZ;
}

const _pPrev = new THREE.Vector3();
const _pNext = new THREE.Vector3();

function sampleTruckPath(
  sInput: number,
  intent: TruckLapIntent,
  craneStopLocalS: number[],
  yLevel: number,
  outPos: THREE.Vector3
): { yaw: number; curvature: number } {
  const evalAt = (sv: number, target: THREE.Vector3) => {
    let sn = sv % OVAL_TOTAL_LEN;
    if (sn < 0) sn += OVAL_TOTAL_LEN;
    sampleMainOvalRaw(sn, target, yLevel);
    target.z += computeLateralOffsetZ(sn, intent, craneStopLocalS);
  };

  const eps = 0.28;
  evalAt(sInput, outPos);
  evalAt(sInput - eps, _pPrev);
  evalAt(sInput + eps, _pNext);

  const dx1 = outPos.x - _pPrev.x;
  const dz1 = outPos.z - _pPrev.z;
  const dx2 = _pNext.x - outPos.x;
  const dz2 = _pNext.z - outPos.z;

  const yaw1 = Math.atan2(dx1, dz1);
  const yaw2 = Math.atan2(dx2, dz2);
  const yaw = Math.atan2(_pNext.x - _pPrev.x, _pNext.z - _pPrev.z);
  const ds = Math.max(0.05, _pPrev.distanceTo(_pNext) * 0.5);
  const curvature = -shortestAngleDiff(yaw1, yaw2) / ds;

  return { yaw, curvature };
}

// ============================================================================
// SMOOTH HIGH-RESOLUTION PROCEDURAL PBR TEXTURES (ZERO BOXY GRID ARTIFACTS!)
// ============================================================================

function createOceanNormalTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const waves = [
    { kx: 1, ky: 1, amp: 0.2, phase: 0.4 },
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
      const nx = -dhdu * 0.4;
      const ny = -dhdv * 0.4;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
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

function createSmoothApronTextures(maxAniso: number) {
  // Fine seamless brushed concrete/asphalt with ZERO square grid lines!
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#c2cbd4";
  ctx.fillRect(0, 0, size, size);

  // Soft cloud-like tonal patches so surface looks naturally weathered, never tiled
  for (let i = 0; i < 160; i++) {
    const cx = (i * 197) % size;
    const cy = (i * 311) % size;
    const r = 22 + ((i * 37) % 44);
    const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
    const bright = i % 2 === 0 ? "rgba(226,232,240,0.09)" : "rgba(100,116,139,0.08)";
    grad.addColorStop(0, bright);
    grad.addColorStop(1, "rgba(194,203,212,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ultra-fine mineral grain
  for (let i = 0; i < 9000; i++) {
    const rx = (i * 73 + 17) % size;
    const ry = (i * 139 + 31) % size;
    const shade = 178 + ((i * 29) % 30);
    ctx.fillStyle = `rgba(${shade},${shade + 3},${shade + 6},0.18)`;
    ctx.fillRect(rx, ry, 1.5, 1.5);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(10, 5);
  map.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(canvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(10, 5);
  bump.anisotropy = maxAniso;

  return { map, bump };
}

function createHullPaintTexture(
  maxAniso: number,
  mode: "VESSEL" | "TUG"
): THREE.CanvasTexture {
  // Smooth anti-aliased vertical paint gradient so waterline & plimsoll NEVER have jagged triangle edges!
  const w = 64;
  const h = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  // In Canvas 2D, y=0 is top (v=1 in Three.js UV), y=h is bottom (v=0 in Three.js UV)
  const grad = ctx.createLinearGradient(0, h, 0, 0);
  if (mode === "VESSEL") {
    // v mapped from py in [-3.0 .. +6.8] (span = 9.8m)
    // boot-top around py = 1.08 => v = (1.08 + 3.0)/9.8 = 0.416
    // plimsoll stripe py = 1.08..1.25 => v = 0.416..0.434
    grad.addColorStop(0.0, "#681111");
    grad.addColorStop(0.27, "#7f1414");
    grad.addColorStop(0.412, "#b91c1c");
    grad.addColorStop(0.416, "#f8fafc");
    grad.addColorStop(0.433, "#f8fafc");
    grad.addColorStop(0.438, "#0f172a");
    grad.addColorStop(0.84, "#111c30");
    grad.addColorStop(1.0, "#1e293b");
  } else {
    // Tugboat py in [-1.4 .. +3.2] (span = 4.6m)
    grad.addColorStop(0.0, "#7f1d1d");
    grad.addColorStop(0.37, "#991b1b");
    grad.addColorStop(0.382, "#0f172a");
    grad.addColorStop(0.76, "#0f172a");
    grad.addColorStop(0.772, "#f8fafc");
    grad.addColorStop(0.805, "#f8fafc");
    grad.addColorStop(0.818, "#0f172a");
    grad.addColorStop(1.0, "#1e293b");
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createCorrugatedBumpTexture(repeatsX = 18): THREE.CanvasTexture {
  const w = 512;
  const h = 64;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  for (let x = 0; x < w; x++) {
    const wave = Math.sin((x / w) * Math.PI * 2 * 16);
    const smoothWave = Math.tanh(wave * 1.8) * 0.88;
    const lum = Math.round((smoothWave * 0.5 + 0.5) * 255);
    ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
    ctx.fillRect(x, 0, 1, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatsX, 1);
  return tex;
}

function createContactAOTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.06,
    size / 2,
    size / 2,
    size * 0.5
  );
  grad.addColorStop(0, "rgba(2, 6, 23, 0.58)");
  grad.addColorStop(0.55, "rgba(2, 6, 23, 0.24)");
  grad.addColorStop(1, "rgba(2, 6, 23, 0.0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  return new THREE.CanvasTexture(canvas);
}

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
    ctx.font = "900 32px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(title, 40, subtitle ? height * 0.38 : height * 0.5);

    if (subtitle) {
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "700 18px sans-serif";
      ctx.fillText(subtitle, 40, height * 0.73);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createRoadStripedTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#222b38";
  ctx.fillRect(0, 0, w, h);

  // Subtle smooth asphalt tire-track sheen
  const trackGrad = ctx.createLinearGradient(0, 0, w, 0);
  trackGrad.addColorStop(0, "#1e2633");
  trackGrad.addColorStop(0.28, "#293445");
  trackGrad.addColorStop(0.5, "#222b38");
  trackGrad.addColorStop(0.72, "#293445");
  trackGrad.addColorStop(1, "#1e2633");
  ctx.fillStyle = trackGrad;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 8000; i++) {
    const x = (i * 89) % w;
    const y = (i * 53) % h;
    const v = 30 + ((i * 23) % 24);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.fillStyle = "#eab308";
  ctx.fillRect(18, 0, 10, h);
  ctx.fillRect(w - 28, 0, 10, h);

  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(w / 2 - 5, 48, 10, h * 0.5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createOvalRoadRibbonGeometry(
  roadHalfWidth: number,
  yOffset: number,
  segments = 360
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const pNext = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const dist = (i / segments) * OVAL_TOTAL_LEN;
    sampleMainOvalRaw(dist, p, yOffset);
    sampleMainOvalRaw(dist + 0.25, pNext, yOffset);
    const yaw = Math.atan2(pNext.x - p.x, pNext.z - p.z);
    const rx = Math.cos(yaw) * roadHalfWidth;
    const rz = -Math.sin(yaw) * roadHalfWidth;

    positions.push(p.x - rx, yOffset, p.z - rz);
    positions.push(p.x + rx, yOffset, p.z + rz);

    const vCoord = dist / 6.0;
    uvs.push(0, vCoord);
    uvs.push(1, vCoord);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b);
    indices.push(b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSmoothTurnoutRibbonGeometry(
  xStart: number,
  xEnd: number,
  zFrom: number,
  zTo: number,
  halfWidth: number,
  yOffset: number,
  segments = 48
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const x = THREE.MathUtils.lerp(xStart, xEnd, t);
    const z = THREE.MathUtils.lerp(zFrom, zTo, smoother01(t));

    const t2 = Math.min(1, t + 0.01);
    const x2 = THREE.MathUtils.lerp(xStart, xEnd, t2);
    const z2 = THREE.MathUtils.lerp(zFrom, zTo, smoother01(t2));
    const yaw = Math.atan2(x2 - x, z2 - z);
    const rx = Math.cos(yaw) * halfWidth;
    const rz = -Math.sin(yaw) * halfWidth;

    positions.push(x - rx, yOffset, z - rz);
    positions.push(x + rx, yOffset, z + rz);
    uvs.push(0, t * 3);
    uvs.push(1, t * 3);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b);
    indices.push(b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// ULTRA-SMOOTH HIGH-DENSITY VESSEL & TUGBOAT HULLS (ZERO FACETS / JAGGIES!)
// ============================================================================
function createHighDetailVesselHullGeometry(): THREE.BufferGeometry {
  const numStations = 88;
  const halfProfilePts = 28;
  const ringCount = halfProfilePts * 2 + 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const stationXs: number[] = [];

  for (let i = 0; i < numStations; i++) {
    const t = i / (numStations - 1);
    const x = -40.0 + t * 88.0;
    stationXs.push(x);

    let deckBeam = 7.8;
    let wlBeam = 7.75;
    let keelBeam = 6.35;
    let yKeel = -2.8;
    let yDeck = 4.85;
    let flare = 0.16;

    if (t < 0.17) {
      const s = t / 0.17;
      const easeS = Math.sin(s * Math.PI * 0.5);
      deckBeam = 4.6 + (7.8 - 4.6) * Math.pow(easeS, 0.72);
      wlBeam = 1.55 + (7.75 - 1.55) * Math.pow(easeS, 0.95);
      keelBeam = 0.25 + (6.35 - 0.25) * Math.pow(s, 1.5);
      yKeel = THREE.MathUtils.lerp(0.95, -2.8, smooth01(Math.min(1, s * 1.35)));
      yDeck = 4.85 + Math.pow(1 - s, 2) * 0.55;
      flare = 0.35 * (1 - s);
    } else if (t > 0.68) {
      const b = (t - 0.68) / 0.32;
      const bowEntrance = Math.cos(b * Math.PI * 0.5);
      deckBeam = 7.8 * Math.pow(Math.max(0, bowEntrance), 0.68) + 0.05 * (1 - b);
      wlBeam = 7.75 * Math.pow(Math.max(0, bowEntrance), 1.32);
      keelBeam = 6.35 * Math.pow(Math.max(0, bowEntrance), 1.95);
      yDeck = 4.85 + Math.pow(b, 1.55) * 1.78;
      if (b > 0.86) {
        const tipT = (b - 0.86) / 0.14;
        yKeel = THREE.MathUtils.lerp(-2.5, 1.5, tipT * tipT);
      } else {
        yKeel = THREE.MathUtils.lerp(-2.8, -2.5, b);
      }
      flare = 0.26 + b * 0.88;
    }

    for (let j = -halfProfilePts; j <= halfProfilePts; j++) {
      const side = j < 0 ? -1 : j > 0 ? 1 : 0;
      const u = Math.abs(j) / halfProfilePts;

      let py = yKeel;
      let halfZ = 0;

      if (u < 0.32) {
        const bu = u / 0.32;
        halfZ = keelBeam * bu;
        py = yKeel + Math.pow(bu, 2.2) * 0.28;
      } else {
        const su = (u - 0.32) / 0.68;
        const bilgeCurve = Math.sin(su * Math.PI * 0.5);
        py = yKeel + 0.28 + (yDeck - (yKeel + 0.28)) * Math.pow(su, 0.92);
        const midZ = keelBeam + (wlBeam - keelBeam) * Math.pow(bilgeCurve, 0.55);
        const topFlare = Math.pow(Math.max(0, su - 0.45) / 0.55, 1.65) * flare;
        halfZ =
          THREE.MathUtils.lerp(midZ, deckBeam, Math.pow(su, 1.25)) +
          topFlare * 0.35;
      }

      const pz = side * halfZ;
      positions.push(x, py, pz);
      // UV.y encodes exact height py in [-3.0 .. +6.8] for razor-smooth waterline paint!
      const vHeight = THREE.MathUtils.clamp((py + 3.0) / 9.8, 0.002, 0.998);
      uvs.push(t * 8, vHeight);
    }
  }

  for (let i = 0; i < numStations - 1; i++) {
    for (let j = 0; j < ringCount - 1; j++) {
      const a = i * ringCount + j;
      const b = (i + 1) * ringCount + j;
      const c = (i + 1) * ringCount + (j + 1);
      const d = i * ringCount + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const sternCenterIdx = positions.length / 3;
  positions.push(-40.0, 3.2, 0);
  uvs.push(0, (3.2 + 3.0) / 9.8);
  for (let j = 0; j < ringCount - 1; j++) {
    indices.push(sternCenterIdx, j, j + 1);
  }

  // Cap ONLY Stern Poop Deck (x <= -17.0) and Raised Forecastle Bow Deck (x >= 26.2)
  for (let i = 0; i < numStations - 1; i++) {
    const x0 = stationXs[i];
    const x1 = stationXs[i + 1];
    if (x1 <= -17.0 || x0 >= 26.2) {
      const port0 = i * ringCount;
      const port1 = (i + 1) * ringCount;
      const stbd0 = i * ringCount + (ringCount - 1);
      const stbd1 = (i + 1) * ringCount + (ringCount - 1);
      indices.push(port0, stbd0, port1);
      indices.push(port1, stbd0, stbd1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSmoothTugHullGeometry(): THREE.BufferGeometry {
  const numSt = 48;
  const halfPts = 20;
  const ringCount = halfPts * 2 + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < numSt; i++) {
    const t = i / (numSt - 1);
    const z = -7.6 + t * 15.8;

    let halfBeam = 3.45;
    if (t < 0.24) {
      halfBeam =
        3.45 *
        Math.sin((t / 0.24) * Math.PI * 0.5 * 0.88 + 0.12 * Math.PI * 0.5);
    } else if (t > 0.64) {
      const bt = (t - 0.64) / 0.36;
      halfBeam = 3.45 * Math.cos(bt * Math.PI * 0.49);
    }

    const yDeck = 2.22 + Math.pow(Math.max(0, t - 0.5) / 0.5, 1.7) * 0.72;
    const yKeel = -1.25 + (t > 0.8 ? ((t - 0.8) / 0.2) * 0.9 : 0);

    for (let j = -halfPts; j <= halfPts; j++) {
      const side = j < 0 ? -1 : j > 0 ? 1 : 0;
      const u = Math.abs(j) / halfPts;
      const py = yKeel + (yDeck - yKeel) * Math.pow(u, 1.35);
      const px = side * halfBeam * Math.sin(u * Math.PI * 0.5);

      positions.push(px, py, z);
      const vHeight = THREE.MathUtils.clamp((py + 1.4) / 4.6, 0.002, 0.998);
      uvs.push(t * 4, vHeight);
    }
  }

  for (let i = 0; i < numSt - 1; i++) {
    for (let j = 0; j < ringCount - 1; j++) {
      const a = i * ringCount + j;
      const b = (i + 1) * ringCount + j;
      const c = (i + 1) * ringCount + (j + 1);
      const d = i * ringCount + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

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
    new THREE.CylinderGeometry(radius, radius, dist, 12),
    mat
  );
  mesh.position.addVectors(pA, pB).multiplyScalar(0.5);
  const dir = new THREE.Vector3().subVectors(pB, pA).normalize();
  mesh.quaternion.setFromUnitVectors(_upVec, dir);
  mesh.castShadow = true;
  return mesh;
}

function buildLatticeBoomGroup(
  length: number,
  matMain: THREE.Material,
  matBrace: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  const bays = 12;
  const dz = length / bays;

  const halfSizeAt = (zFrac: number) => {
    const profile = Math.sin(zFrac * Math.PI * 0.88 + 0.12);
    return {
      halfW: 0.34 + profile * 0.34,
      halfH: 0.32 + profile * 0.32
    };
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

    for (let c = 0; c < 4; c++) {
      group.add(createStrutMesh(pts0[c], pts1[c], 0.068, matMain));
    }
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

function createAerodynamicRoofFairingGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.85, 0);
  shape.lineTo(0.85, 0);
  shape.quadraticCurveTo(0.45, 0.42, -0.55, 0.62);
  shape.quadraticCurveTo(-0.85, 0.64, -0.85, 0.35);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 2.16,
    bevelEnabled: true,
    bevelSegments: 5,
    steps: 1,
    bevelSize: 0.1,
    bevelThickness: 0.1,
    curveSegments: 20
  });
  geo.center();
  geo.rotateY(Math.PI / 2);
  return geo;
}

export default function DeliverySimulation3DView() {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("OVERVIEW");
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>("DAY");
  const [completedCount, setCompletedCount] = useState<number>(18);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [crewLoaded, setCrewLoaded] = useState<boolean>(false);
  const [followTruckIdx, setFollowTruckIdx] = useState<number>(0);
  const [telemetry, setTelemetry] = useState({
    movingTrucks: 2,
    parkedTrucks: 1,
    activeCranes: 1,
    signalStatus: "Siaga Dermaga & Palka"
  });

  const simRef = useRef({
    cameraPreset: "OVERVIEW" as CameraPreset,
    presetJustChanged: true,
    followTruckIdx: 0,
    timeOfDay: "DAY" as TimeOfDay,
    timeOfDayDirty: true
  });

  useEffect(() => {
    simRef.current.cameraPreset = cameraPreset;
    simRef.current.presetJustChanged = true;
  }, [cameraPreset]);

  useEffect(() => {
    simRef.current.followTruckIdx = followTruckIdx;
  }, [followTruckIdx]);

  useEffect(() => {
    simRef.current.timeOfDay = timeOfDay;
    simRef.current.timeOfDayDirty = true;
  }, [timeOfDay]);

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

  // ============================================================================
  // THREE.JS SCENE INITIALIZATION
  // ============================================================================
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 1100;
    const height = container.clientHeight || 680;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2("#cfe4f7", 0.0018);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.5, 1600);
    camera.position.set(-58, 37, 68);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance"
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.57;

    const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy() || 8);

    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI * 0.486;
    controls.minDistance = 4.5;
    controls.maxDistance = 230;
    controls.target.set(2, 5.5, 2);

    const onUserControlStart = () => {
      simRef.current.presetJustChanged = false;
    };
    controls.addEventListener("start", onUserControlStart);

    // Sky + PMREM HDRI Reflections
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

    // Ocean (`Water.js`)
    const oceanNormals = createOceanNormalTexture(256);
    const waterGeo = new THREE.PlaneGeometry(1500, 1500);
    const water = new Water(waterGeo, {
      textureWidth: 1024,
      textureHeight: 1024,
      waterNormals: oceanNormals,
      sunDirection: new THREE.Vector3(),
      sunColor: 0xffffff,
      waterColor: 0x003b5c,
      distortionScale: 2.2,
      fog: true
    });
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, 0, 145);
    if (water.material.uniforms.size) {
      water.material.uniforms.size.value = 2.4;
    }
    scene.add(water);

    // High-Resolution 4096x4096 Soft Shadows
    const hemiLight = new THREE.HemisphereLight("#e0f2fe", "#334155", 0.88);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight("#fffbeb", 2.8);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 4096;
    sunLight.shadow.mapSize.height = 4096;
    sunLight.shadow.camera.near = 12;
    sunLight.shadow.camera.far = 250;
    const dShadow = 74;
    sunLight.shadow.camera.left = -dShadow;
    sunLight.shadow.camera.right = dShadow;
    sunLight.shadow.camera.top = dShadow;
    sunLight.shadow.camera.bottom = -dShadow;
    sunLight.shadow.bias = -0.00025;
    sunLight.shadow.normalBias = 0.024;
    sunLight.shadow.radius = 2.2;
    scene.add(sunLight);

    const portNightLights: THREE.PointLight[] = [];
    const lampEmissiveMats: THREE.MeshStandardMaterial[] = [];

    const sunVec = new THREE.Vector3();
    const applyAtmosphere = (mode: TimeOfDay) => {
      const presets = {
        DAY: {
          elevation: 26,
          azimuth: 136,
          turbidity: 3.1,
          rayleigh: 1.5,
          mie: 0.0042,
          cloudCov: 0.4,
          exposure: 0.57,
          sunColor: "#fffbeb",
          sunInt: 2.85,
          hemiInt: 0.88,
          waterColor: "#034c70",
          fogColor: "#cbe3f7",
          nightGlow: 0
        },
        SUNSET: {
          elevation: 3.4,
          azimuth: 158,
          turbidity: 8.4,
          rayleigh: 2.8,
          mie: 0.011,
          cloudCov: 0.46,
          exposure: 0.53,
          sunColor: "#fdba74",
          sunInt: 2.2,
          hemiInt: 0.55,
          waterColor: "#083344",
          fogColor: "#fed7aa",
          nightGlow: 0.75
        },
        NIGHT: {
          elevation: -6.5,
          azimuth: 160,
          turbidity: 4.0,
          rayleigh: 0.65,
          mie: 0.003,
          cloudCov: 0.22,
          exposure: 0.5,
          sunColor: "#60a5fa",
          sunInt: 0.42,
          hemiInt: 0.35,
          waterColor: "#041626",
          fogColor: "#081224",
          nightGlow: 2.25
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

      const nextEnvRT = pmremGenerator.fromScene(envScene, 0.03);
      if (currentEnvRT) currentEnvRT.dispose();
      currentEnvRT = nextEnvRT;
      scene.environment = nextEnvRT.texture;
      scene.environmentIntensity = mode === "NIGHT" ? 0.52 : 0.95;

      if (mode === "NIGHT") {
        sunLight.position.set(-40, 62, 48);
      } else {
        sunLight.position.copy(sunVec).multiplyScalar(115);
      }
      sunLight.color.set(presets.sunColor);
      sunLight.intensity = presets.sunInt;
      hemiLight.intensity = presets.hemiInt;
      renderer.toneMappingExposure = presets.exposure;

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
        lm.emissiveIntensity = 0.25 + presets.nightGlow * 1.25;
      });
    };

    // ==========================================================================
    // SHARED SMOOTH PBR MATERIALS & TRANSPARENT GLASS
    // ==========================================================================
    const APRON_Y = 2.6;
    const QUAY_Z = 14.0;

    const concreteTex = createSmoothApronTextures(maxAniso);
    const roadStripeTex = createRoadStripedTexture(maxAniso);
    const vesselPaintTex = createHullPaintTexture(maxAniso, "VESSEL");
    const tugPaintTex = createHullPaintTexture(maxAniso, "TUG");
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
      opacity = 0.68
    ) => {
      const m = aoDecalMat.clone();
      m.opacity = opacity;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), m);
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(x, y + 0.02, z);
      parent.add(plane);
      return plane;
    };

    const clearCabinGlassMat = new THREE.MeshStandardMaterial({
      color: "#bae6fd",
      roughness: 0.05,
      metalness: 0.2,
      transparent: true,
      opacity: 0.23,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    const screenGlowCyanMat = new THREE.MeshStandardMaterial({
      color: "#0284c7",
      emissive: "#38bdf8",
      emissiveIntensity: 1.4,
      roughness: 0.2
    });
    const screenGlowGreenMat = new THREE.MeshStandardMaterial({
      color: "#059669",
      emissive: "#34d399",
      emissiveIntensity: 1.4,
      roughness: 0.2
    });

    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: "#1e293b",
      roughness: 0.4,
      metalness: 0.75
    });
    const rubberMat = new THREE.MeshStandardMaterial({
      color: "#111827",
      roughness: 0.85,
      metalness: 0.08
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: "#f8fafc",
      roughness: 0.12,
      metalness: 0.96
    });
    const safetyYellowMat = new THREE.MeshStandardMaterial({
      color: "#facc15",
      roughness: 0.32,
      metalness: 0.26
    });
    const bagBlueMat = new THREE.MeshStandardMaterial({
      color: "#1d4ed8",
      roughness: 0.24,
      metalness: 0.52
    });
    const bagTealMat = new THREE.MeshStandardMaterial({
      color: "#0369a1",
      roughness: 0.24,
      metalness: 0.52
    });
    const bagCrimsonMat = new THREE.MeshStandardMaterial({
      color: "#b91c1c",
      roughness: 0.26,
      metalness: 0.48
    });
    const darkAsphaltPadMat = new THREE.MeshStandardMaterial({
      color: "#252f3f",
      bumpMap: concreteTex.bump,
      bumpScale: 0.015,
      roughness: 0.84,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1
    });

    // ==========================================================================
    // PORT APRON, QUAY SEAWALL, CONTINUOUS ROAD & DEDICATED TRUCK PARKING AREA!
    // ==========================================================================
    const landGroup = new THREE.Group();
    scene.add(landGroup);

    const concreteApronMat = new THREE.MeshStandardMaterial({
      map: concreteTex.map,
      bumpMap: concreteTex.bump,
      bumpScale: 0.025,
      roughness: 0.8,
      metalness: 0.06
    });
    const mainSlab = new THREE.Mesh(
      new RoundedBoxGeometry(188, 6.8, 88, 4, 0.35),
      concreteApronMat
    );
    mainSlab.position.set(0, APRON_Y - 3.4, QUAY_Z - 44);
    mainSlab.receiveShadow = true;
    landGroup.add(mainSlab);

    const copingMat = new THREE.MeshStandardMaterial({
      color: "#94a3b8",
      roughness: 0.62,
      metalness: 0.14
    });
    const coping = new THREE.Mesh(
      new RoundedBoxGeometry(186, 0.5, 1.55, 4, 0.12),
      copingMat
    );
    coping.position.set(0, APRON_Y + 0.08, QUAY_Z - 0.78);
    coping.receiveShadow = true;
    coping.castShadow = true;
    landGroup.add(coping);

    const quayStripe = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 0.32),
      new THREE.MeshBasicMaterial({
        color: "#facc15",
        polygonOffset: true,
        polygonOffsetFactor: -2
      })
    );
    quayStripe.rotation.x = -Math.PI / 2;
    quayStripe.position.set(0, APRON_Y + 0.34, QUAY_Z - 1.38);
    landGroup.add(quayStripe);

    // Cylindrical Marine Rubber Fenders & Rounded Double-Bitt Bollards
    for (let bx = -56; bx <= 56; bx += 8) {
      const fender = new THREE.Mesh(
        new THREE.CylinderGeometry(0.46, 0.46, 2.4, 24),
        rubberMat
      );
      fender.rotation.z = Math.PI / 2;
      fender.position.set(bx, 1.48, QUAY_Z + 0.32);
      fender.castShadow = true;
      landGroup.add(fender);

      addAODecal(landGroup, bx, APRON_Y + 0.32, QUAY_Z - 0.72, 1.5, 1.2, 0.52);

      const bollardBase = new THREE.Mesh(
        new RoundedBoxGeometry(0.98, 0.18, 0.64, 3, 0.05),
        darkSteelMat
      );
      bollardBase.position.set(bx, APRON_Y + 0.36, QUAY_Z - 0.72);
      landGroup.add(bollardBase);

      for (const horn of [-0.22, 0.22]) {
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.18, 0.58, 20),
          safetyYellowMat
        );
        post.position.set(bx + horn, APRON_Y + 0.66, QUAY_Z - 0.72);
        post.castShadow = true;
        landGroup.add(post);

        const cap = new THREE.Mesh(
          new THREE.SphereGeometry(0.16, 16, 12),
          safetyYellowMat
        );
        cap.scale.set(1, 0.55, 1);
        cap.position.set(bx + horn, APRON_Y + 0.95, QUAY_Z - 0.72);
        landGroup.add(cap);
      }
    }

    // Smooth Main Asphalt Oval Ribbon
    const ovalRoadGeo = createOvalRoadRibbonGeometry(4.1, APRON_Y + 0.025, 360);
    const ovalRoadMat = new THREE.MeshStandardMaterial({
      map: roadStripeTex,
      roughness: 0.84,
      metalness: 0.08,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1
    });
    const ovalRoadMesh = new THREE.Mesh(ovalRoadGeo, ovalRoadMat);
    ovalRoadMesh.receiveShadow = true;
    landGroup.add(ovalRoadMesh);

    // ==========================================================================
    // DEDICATED PULL-THROUGH TRUCK PARKING AREA (PARKIR ARMADA LOGISTIK)
    // ==========================================================================
    const parkingGroup = new THREE.Group();
    landGroup.add(parkingGroup);

    // Smooth Asphalt Parking Pad + Entry/Exit S-Curve Ribbons
    const parkingPad = new THREE.Mesh(
      new THREE.PlaneGeometry(17.5, 11.8),
      darkAsphaltPadMat
    );
    parkingPad.rotation.x = -Math.PI / 2;
    parkingPad.position.set(16.0, APRON_Y + 0.022, -12.3);
    parkingPad.receiveShadow = true;
    parkingGroup.add(parkingPad);

    PARKING_STALL_ZS.forEach((sz, idx) => {
      const entryRibbon = new THREE.Mesh(
        createSmoothTurnoutRibbonGeometry(
          33.5,
          21.5,
          OVAL_NORTH_Z,
          sz,
          2.25,
          APRON_Y + 0.021
        ),
        darkAsphaltPadMat
      );
      entryRibbon.receiveShadow = true;
      parkingGroup.add(entryRibbon);

      const exitRibbon = new THREE.Mesh(
        createSmoothTurnoutRibbonGeometry(
          10.5,
          -0.5,
          sz,
          OVAL_NORTH_Z,
          2.25,
          APRON_Y + 0.021
        ),
        darkAsphaltPadMat
      );
      exitRibbon.receiveShadow = true;
      parkingGroup.add(exitRibbon);

      // Painted White/Yellow Parking Stall Lines & Stop Bar (Tractor stops at x = +11.5)
      for (const side of [-1.95, 1.95]) {
        const line = new THREE.Mesh(
          new THREE.PlaneGeometry(12.6, 0.16),
          new THREE.MeshBasicMaterial({
            color: "#f8fafc",
            polygonOffset: true,
            polygonOffsetFactor: -3
          })
        );
        line.rotation.x = -Math.PI / 2;
        line.position.set(16.0, APRON_Y + 0.035, sz + side);
        parkingGroup.add(line);
      }

      const stopLine = new THREE.Mesh(
        new THREE.PlaneGeometry(0.32, 3.9),
        new THREE.MeshBasicMaterial({
          color: "#facc15",
          polygonOffset: true,
          polygonOffsetFactor: -3
        })
      );
      stopLine.rotation.x = -Math.PI / 2;
      stopLine.position.set(9.8, APRON_Y + 0.036, sz);
      parkingGroup.add(stopLine);

      const stallTag = createSignTexture(
        `PARKIR #0${idx + 1}`,
        "PULL-THROUGH SEMI TRAILER",
        "#1e293b",
        "#38bdf8",
        "#f8fafc",
        256,
        80
      );
      const stallGroundLbl = new THREE.Mesh(
        new THREE.PlaneGeometry(3.4, 1.05),
        new THREE.MeshBasicMaterial({
          map: stallTag,
          polygonOffset: true,
          polygonOffsetFactor: -3
        })
      );
      stallGroundLbl.rotation.x = -Math.PI / 2;
      stallGroundLbl.rotation.z = Math.PI / 2;
      stallGroundLbl.position.set(14.5, APRON_Y + 0.036, sz);
      parkingGroup.add(stallGroundLbl);
    });

    // Sleek Curved Cantilever Parking Shelter & Driver Rest Lounge (z = -5.6)
    addAODecal(parkingGroup, 16.0, APRON_Y, -5.5, 11.5, 4.4, 0.65);
    const restShelterFloor = new THREE.Mesh(
      new RoundedBoxGeometry(10.6, 0.22, 3.4, 4, 0.08),
      copingMat
    );
    restShelterFloor.position.set(16.0, APRON_Y + 0.11, -5.5);
    restShelterFloor.receiveShadow = true;
    parkingGroup.add(restShelterFloor);

    const restBooth = new THREE.Mesh(
      new RoundedBoxGeometry(4.8, 2.75, 2.3, 5, 0.22),
      new THREE.MeshStandardMaterial({
        color: "#f1f5f9",
        roughness: 0.35,
        metalness: 0.18
      })
    );
    restBooth.position.set(14.2, APRON_Y + 1.48, -5.5);
    restBooth.castShadow = true;
    parkingGroup.add(restBooth);

    const restWindow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 1.15),
      clearCabinGlassMat
    );
    restWindow.rotation.y = Math.PI;
    restWindow.position.set(14.2, APRON_Y + 1.65, -6.67);
    parkingGroup.add(restWindow);

    const restRoof = new THREE.Mesh(
      new RoundedBoxGeometry(10.8, 0.26, 3.8, 4, 0.11),
      bagBlueMat
    );
    restRoof.position.set(16.0, APRON_Y + 2.95, -5.5);
    restRoof.castShadow = true;
    parkingGroup.add(restRoof);

    for (const px of [19.8, 20.8]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.12, 2.8, 16),
        darkSteelMat
      );
      post.position.set(px, APRON_Y + 1.48, -5.5);
      parkingGroup.add(post);
    }

    const parkSignTex = createSignTexture(
      "AREA PARKIR ARMADA TRUK",
      "STAGING & REST ZONE | PT. BAG LOGISTIK",
      "#0f172a",
      "#facc15"
    );
    const parkSign = new THREE.Mesh(
      new THREE.PlaneGeometry(7.2, 1.35),
      new THREE.MeshBasicMaterial({ map: parkSignTex, side: THREE.DoubleSide })
    );
    parkSign.position.set(16.0, APRON_Y + 3.78, -5.5);
    parkingGroup.add(parkSign);

    // Warehouse Loading Pocket Asphalt Ribbon
    const whPocketPad = new THREE.Mesh(
      new THREE.PlaneGeometry(24.0, 5.4),
      darkAsphaltPadMat
    );
    whPocketPad.rotation.x = -Math.PI / 2;
    whPocketPad.position.set(-11.5, APRON_Y + 0.021, WAREHOUSE_BAY_Z);
    whPocketPad.receiveShadow = true;
    landGroup.add(whPocketPad);

    // ==========================================================================
    // DRIVE-THROUGH WAREHOUSE MERAK (SMOOTH ROUNDED ARCHITECTURAL PANELS!)
    // ==========================================================================
    const WH_X = -11.0;
    const WH_Z = -40.5;
    const FORKLIFT_X = WH_X + 2.2; // -8.8

    const whGroup = new THREE.Group();
    whGroup.position.set(WH_X, APRON_Y, WH_Z);
    scene.add(whGroup);
    addAODecal(whGroup, 0, 0, 2, 42, 24, 0.82);

    const whCladdingMat = new THREE.MeshStandardMaterial({
      color: "#e2e8f0",
      bumpMap: corrugatedBump,
      bumpScale: 0.045,
      roughness: 0.44,
      metalness: 0.34
    });
    const whRoofMat = new THREE.MeshStandardMaterial({
      color: "#334155",
      bumpMap: corrugatedBump,
      bumpScale: 0.04,
      roughness: 0.48,
      metalness: 0.46
    });

    const whBody = new THREE.Mesh(
      new RoundedBoxGeometry(36, 9.6, 16, 5, 0.42),
      whCladdingMat
    );
    whBody.position.set(0, 4.8, 0);
    whBody.castShadow = true;
    whBody.receiveShadow = true;
    whGroup.add(whBody);

    const whFascia = new THREE.Mesh(
      new RoundedBoxGeometry(36.6, 1.48, 16.6, 5, 0.32),
      bagBlueMat
    );
    whFascia.position.set(0, 8.78, 0);
    whGroup.add(whFascia);

    const roofBack = new THREE.Mesh(
      new RoundedBoxGeometry(37.4, 0.34, 9.2, 4, 0.12),
      whRoofMat
    );
    roofBack.position.set(0, 10.55, -4.1);
    roofBack.rotation.x = 0.2;
    roofBack.castShadow = true;
    whGroup.add(roofBack);

    const roofFront = new THREE.Mesh(
      new RoundedBoxGeometry(37.4, 0.34, 9.2, 4, 0.12),
      whRoofMat
    );
    roofFront.position.set(0, 10.55, 4.1);
    roofFront.rotation.x = -0.2;
    roofFront.castShadow = true;
    whGroup.add(roofFront);

    const roofTurbines: THREE.Mesh[] = [];
    for (let tx = -12; tx <= 12; tx += 8) {
      const vent = new THREE.Mesh(
        new THREE.SphereGeometry(0.56, 24, 16),
        chromeMat
      );
      vent.scale.set(1, 0.78, 1);
      vent.position.set(tx, 11.72, 0);
      whGroup.add(vent);
      roofTurbines.push(vent);
    }

    const canopyRoof = new THREE.Mesh(
      new RoundedBoxGeometry(22.5, 0.38, 13.4, 4, 0.15),
      whRoofMat
    );
    canopyRoof.position.set(0, 6.68, 14.5);
    canopyRoof.castShadow = true;
    whGroup.add(canopyRoof);

    const canopyFascia = new THREE.Mesh(
      new RoundedBoxGeometry(22.8, 0.56, 13.6, 4, 0.2),
      bagBlueMat
    );
    canopyFascia.position.set(0, 6.75, 14.5);
    whGroup.add(canopyFascia);

    for (const cx of [-10.2, 10.2]) {
      const frontPillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.28, 6.6, 24),
        darkSteelMat
      );
      frontPillar.position.set(cx, 3.3, 20.8);
      frontPillar.castShadow = true;
      whGroup.add(frontPillar);

      const baseGuard = new THREE.Mesh(
        new THREE.CylinderGeometry(0.4, 0.44, 0.9, 24),
        safetyYellowMat
      );
      baseGuard.position.set(cx, 0.45, 20.8);
      whGroup.add(baseGuard);
    }

    const whSignTex = createSignTexture(
      "WAREHOUSE MERAK",
      "PT. PELAYARAN BAHTERA ADHIGUNA | AUTONOMOUS DISPATCH BAY",
      "#0f172a",
      "#38bdf8"
    );
    const whSign = new THREE.Mesh(
      new THREE.PlaneGeometry(17.5, 2.75),
      new THREE.MeshBasicMaterial({ map: whSignTex })
    );
    whSign.position.set(0, 8.2, 8.35);
    whGroup.add(whSign);

    const bayCavity = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 5.4, 1.2),
      new THREE.MeshStandardMaterial({
        color: "#1e293b",
        emissive: "#fef3c7",
        emissiveIntensity: 0.3,
        roughness: 0.9
      })
    );
    bayCavity.position.set(2.2, 2.7, 7.55);
    whGroup.add(bayCavity);

    const shutterDoor = new THREE.Mesh(
      new RoundedBoxGeometry(6.2, 5.1, 0.18, 3, 0.05),
      new THREE.MeshStandardMaterial({
        color: "#cbd5e1",
        bumpMap: corrugatedBump,
        bumpScale: 0.04,
        metalness: 0.68,
        roughness: 0.32
      })
    );
    shutterDoor.position.set(2.2, 2.65, 8.06);
    whGroup.add(shutterDoor);

    // Smooth Sculpted Forklift
    const forkliftGroup = new THREE.Group();
    forkliftGroup.position.set(FORKLIFT_X, APRON_Y, -34.0);
    scene.add(forkliftGroup);

    const flBody = new THREE.Mesh(
      new RoundedBoxGeometry(1.44, 1.08, 2.1, 5, 0.24),
      safetyYellowMat
    );
    flBody.position.set(0, 0.8, -0.28);
    flBody.castShadow = true;
    forkliftGroup.add(flBody);

    const flCounterweight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.72, 0.72, 1.04, 28),
      darkSteelMat
    );
    flCounterweight.position.set(0, 0.78, -1.2);
    forkliftGroup.add(flCounterweight);

    for (const cx of [-0.58, 0.58]) {
      for (const cz of [-0.9, 0.5]) {
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.045, 1.32, 14),
          darkSteelMat
        );
        post.position.set(cx, 1.92, cz);
        forkliftGroup.add(post);
      }
    }
    const flRoof = new THREE.Mesh(
      new RoundedBoxGeometry(1.36, 0.1, 1.62, 4, 0.04),
      darkSteelMat
    );
    flRoof.position.set(0, 2.58, -0.2);
    forkliftGroup.add(flRoof);

    for (const mx of [-0.4, 0.4]) {
      const mast = new THREE.Mesh(
        new RoundedBoxGeometry(0.12, 2.75, 0.14, 3, 0.03),
        darkSteelMat
      );
      mast.position.set(mx, 1.5, 0.9);
      forkliftGroup.add(mast);
    }
    const forkCarriage = new THREE.Group();
    forkCarriage.position.set(0, 1.38, 1.0);
    forkliftGroup.add(forkCarriage);
    for (const fx of [-0.4, 0.4]) {
      const tine = new THREE.Mesh(
        new RoundedBoxGeometry(0.13, 0.065, 1.38, 3, 0.02),
        darkSteelMat
      );
      tine.position.set(fx, 0, 0.64);
      forkCarriage.add(tine);
    }
    for (const wx of [-0.66, 0.66]) {
      for (const wz of [-1.0, 0.52]) {
        const fw = new THREE.Mesh(
          new THREE.CylinderGeometry(0.31, 0.31, 0.24, 24),
          rubberMat
        );
        fw.rotation.z = Math.PI / 2;
        fw.position.set(wx, 0.31, wz);
        forkliftGroup.add(fw);
      }
    }

    // Flanking Rounded Intermodal Containers & High-Mast Light Towers
    const containerPalette = ["#0369a1", "#c2410c", "#047857", "#1d4ed8", "#b91c1c"];
    const flankStacks = [
      { x: -42, z: -40, tiers: 2 },
      { x: -58, z: -40, tiers: 3 },
      { x: 24, z: -40, tiers: 2 },
      { x: 42, z: -40, tiers: 3 },
      { x: -62, z: -12, tiers: 2 },
      { x: 62, z: -12, tiers: 2 }
    ];
    flankStacks.forEach((stack, sIdx) => {
      addAODecal(landGroup, stack.x, APRON_Y, stack.z, 13.8, 4.4, 0.8);
      for (let t = 0; t < stack.tiers; t++) {
        const cMat = new THREE.MeshStandardMaterial({
          color: containerPalette[(sIdx + t) % containerPalette.length],
          bumpMap: corrugatedBump,
          bumpScale: 0.075,
          roughness: 0.44,
          metalness: 0.38
        });
        const cont = new THREE.Mesh(
          new RoundedBoxGeometry(11.4, 2.6, 2.45, 4, 0.14),
          cMat
        );
        cont.position.set(stack.x, APRON_Y + 1.3 + t * 2.62, stack.z);
        cont.castShadow = true;
        cont.receiveShadow = true;
        landGroup.add(cont);
      }
    });

    const towerCoords = [
      { x: -50, z: 11.8 },
      { x: 50, z: 11.8 },
      { x: -30, z: -30.5 },
      { x: 30, z: -30.5 }
    ];
    towerCoords.forEach((tc) => {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.34, 17.5, 20),
        darkSteelMat
      );
      pole.position.set(tc.x, APRON_Y + 8.75, tc.z);
      pole.castShadow = true;
      landGroup.add(pole);

      const lampMat = new THREE.MeshStandardMaterial({
        color: "#fef9c3",
        emissive: "#fde047",
        emissiveIntensity: 0.3
      });
      lampEmissiveMats.push(lampMat);

      const head = new THREE.Mesh(
        new RoundedBoxGeometry(2.2, 0.42, 0.95, 3, 0.1),
        lampMat
      );
      head.position.set(tc.x, APRON_Y + 17.6, tc.z);
      landGroup.add(head);

      const pLight = new THREE.PointLight("#fde68a", 0, 68, 1.5);
      pLight.position.set(tc.x, APRON_Y + 17.0, tc.z);
      scene.add(pLight);
      portNightLights.push(pLight);
    });

    // ==========================================================================
    // MV. ARIMBI BARUNA: ULTRA-SMOOTH HULL, OPEN HOLDS, GLASS BRIDGE & 4 CRANES
    // ==========================================================================
    const VESSEL_X = 2.0;
    const VESSEL_Z = 24.5;
    const DECK_H = 4.85;
    const HOLD_FLOOR_Y = 1.15;
    const CRANE_LOCAL_X = [-19.5, -7.5, 4.5, 16.5];
    const HOLD_LOCAL_X = [-13.5, -1.5, 10.5, 22.5];
    const HOLD_OPEN_W = 6.8;
    const HOLD_OPEN_D = 8.8;
    const BOOM_LEN = 23.2;

    const vesselGroup = new THREE.Group();
    vesselGroup.position.set(VESSEL_X, 0, VESSEL_Z);
    scene.add(vesselGroup);

    const vesselHullMat = new THREE.MeshStandardMaterial({
      map: vesselPaintTex,
      roughness: 0.32,
      metalness: 0.48,
      side: THREE.DoubleSide
    });
    const hullRedMat = new THREE.MeshStandardMaterial({
      color: "#881313",
      roughness: 0.42,
      metalness: 0.3
    });
    const deckGreenMat = new THREE.MeshStandardMaterial({
      color: "#1b3b32",
      bumpMap: concreteTex.bump,
      bumpScale: 0.015,
      roughness: 0.7,
      metalness: 0.22
    });
    const coamingRedMat = new THREE.MeshStandardMaterial({
      color: "#7f1d1d",
      roughness: 0.48,
      metalness: 0.32
    });
    const holdBulkheadMat = new THREE.MeshStandardMaterial({
      color: "#cbd5e1",
      bumpMap: corrugatedBump,
      bumpScale: 0.045,
      roughness: 0.55,
      metalness: 0.22
    });
    const holdFloorMat = new THREE.MeshStandardMaterial({
      color: "#334155",
      bumpMap: concreteTex.bump,
      bumpScale: 0.02,
      roughness: 0.76,
      metalness: 0.25
    });
    const superstructureMat = new THREE.MeshStandardMaterial({
      color: "#f8fafc",
      roughness: 0.3,
      metalness: 0.16
    });
    const craneYellowMat = new THREE.MeshStandardMaterial({
      color: "#f59e0b",
      roughness: 0.28,
      metalness: 0.5
    });
    const craneBraceMat = new THREE.MeshStandardMaterial({
      color: "#d97706",
      roughness: 0.34,
      metalness: 0.56
    });
    const woodCrateMat = new THREE.MeshStandardMaterial({
      color: "#b45309",
      bumpMap: corrugatedBump,
      bumpScale: 0.025,
      roughness: 0.62
    });
    const blueDrumMat = new THREE.MeshStandardMaterial({
      color: "#0284c7",
      roughness: 0.32,
      metalness: 0.48
    });
    const greenDrumMat = new THREE.MeshStandardMaterial({
      color: "#059669",
      roughness: 0.32,
      metalness: 0.48
    });

    const shipHullGeo = createHighDetailVesselHullGeometry();
    const shipHullMesh = new THREE.Mesh(shipHullGeo, vesselHullMat);
    shipHullMesh.castShadow = true;
    shipHullMesh.receiveShadow = true;
    vesselGroup.add(shipHullMesh);

    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(1.52, 32, 24),
      hullRedMat
    );
    bulb.scale.set(2.9, 0.92, 0.82);
    bulb.position.set(46.2, -0.55, 0);
    vesselGroup.add(bulb);

    const rudder = new THREE.Mesh(
      new RoundedBoxGeometry(2.5, 3.2, 0.3, 4, 0.1),
      hullRedMat
    );
    rudder.position.set(-38.0, -1.0, 0);
    vesselGroup.add(rudder);

    const bronzeProp = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.22, 16, 28),
      craneYellowMat
    );
    bronzeProp.rotation.y = Math.PI / 2;
    bronzeProp.position.set(-36.0, -1.2, 0);
    vesselGroup.add(bronzeProp);

    for (const side of [-1, 1]) {
      const sideWalk = new THREE.Mesh(
        new THREE.BoxGeometry(49.5, 0.18, 3.25),
        deckGreenMat
      );
      sideWalk.position.set(4.5, DECK_H, side * 6.02);
      sideWalk.receiveShadow = true;
      vesselGroup.add(sideWalk);
    }

    const crossDecks = [
      { x1: -24.0, x2: -16.9 },
      { x1: -10.1, x2: -4.9 },
      { x1: 1.9, x2: 7.1 },
      { x1: 13.9, x2: 19.1 },
      { x1: 25.9, x2: 30.2 }
    ];
    crossDecks.forEach((cd) => {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(cd.x2 - cd.x1, 0.18, 9.0),
        deckGreenMat
      );
      strip.position.set((cd.x1 + cd.x2) * 0.5, DECK_H, 0);
      strip.receiveShadow = true;
      vesselGroup.add(strip);
    });

    for (const side of [-1, 1]) {
      const topRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 58, 12),
        superstructureMat
      );
      topRail.rotation.z = Math.PI / 2;
      topRail.position.set(0, DECK_H + 1.05, side * 7.55);
      vesselGroup.add(topRail);

      const midRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 58, 12),
        superstructureMat
      );
      midRail.rotation.z = Math.PI / 2;
      midRail.position.set(0, DECK_H + 0.58, side * 7.55);
      vesselGroup.add(midRail);

      for (let rx = -28; rx <= 28; rx += 3.5) {
        const stanchion = new THREE.Mesh(
          new THREE.CylinderGeometry(0.035, 0.035, 1.05, 10),
          superstructureMat
        );
        stanchion.position.set(rx, DECK_H + 0.54, side * 7.55);
        vesselGroup.add(stanchion);
      }

      const deckPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.1, 54, 16),
        side === 1 ? hullRedMat : deckGreenMat
      );
      deckPipe.rotation.z = Math.PI / 2;
      deckPipe.position.set(2, DECK_H + 0.22, side * 6.85);
      vesselGroup.add(deckPipe);
    }

    for (const side of [-1, 1]) {
      const windlass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.55, 1.35, 24),
        darkSteelMat
      );
      windlass.rotation.x = Math.PI / 2;
      windlass.position.set(37.5, DECK_H + 1.2, side * 1.9);
      vesselGroup.add(windlass);

      const anchorFluke = new THREE.Mesh(
        new RoundedBoxGeometry(1.35, 1.55, 0.28, 3, 0.08),
        darkSteelMat
      );
      anchorFluke.position.set(42.2, 3.88, side * 3.22);
      anchorFluke.rotation.y = side * 0.42;
      anchorFluke.rotation.z = -0.35;
      vesselGroup.add(anchorFluke);
    }

    const foreMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.28, 9.2, 18),
      superstructureMat
    );
    foreMast.position.set(40.0, DECK_H + 5.5, 0);
    foreMast.rotation.z = 0.08;
    foreMast.castShadow = true;
    vesselGroup.add(foreMast);

    const shipSignTex = createSignTexture(
      "MV. ARIMBI BARUNA",
      "JAKARTA | IMO 9842108 | PT. BAG FLEET",
      "#0b1324",
      "#f59e0b"
    );
    for (const side of [-1, 1]) {
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(16.0, 2.2),
        new THREE.MeshBasicMaterial({ map: shipSignTex })
      );
      plate.position.set(6.5, 3.28, side * 7.82);
      if (side === -1) plate.rotation.y = Math.PI;
      vesselGroup.add(plate);
    }

    const ropeMat = new THREE.MeshStandardMaterial({
      color: "#e2e8f0",
      roughness: 0.75
    });
    const addHawser = (p1: THREE.Vector3, p2: THREE.Vector3) => {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 10), ropeMat);
      orientCylinderBetween(h, p1, p2, 0.055);
      scene.add(h);
    };
    addHawser(
      new THREE.Vector3(VESSEL_X - 31, 5.08, VESSEL_Z - 7.1),
      new THREE.Vector3(-32, APRON_Y + 0.66, QUAY_Z - 0.72)
    );
    addHawser(
      new THREE.Vector3(VESSEL_X + 35, 5.58, VESSEL_Z - 4.9),
      new THREE.Vector3(40, APRON_Y + 0.66, QUAY_Z - 0.72)
    );

    // 4 Deep Open Cargo Holds + Quay Loading Zone Markings
    const holdCrateSign = createSignTexture(
      "PT. BAG CARGO",
      "SPARE PART ENGINE",
      "#78350f",
      "#fde047",
      "#ffffff",
      256,
      96
    );

    HOLD_LOCAL_X.forEach((hx, hIdx) => {
      const holdGroup = new THREE.Group();
      holdGroup.position.set(hx, 0, 0);
      vesselGroup.add(holdGroup);

      const wallH = DECK_H + 1.5 - HOLD_FLOOR_Y;
      const wallCenterY = HOLD_FLOOR_Y + wallH * 0.5;

      const tankTop = new THREE.Mesh(
        new THREE.BoxGeometry(HOLD_OPEN_W + 0.4, 0.2, HOLD_OPEN_D + 0.4),
        holdFloorMat
      );
      tankTop.position.set(0, HOLD_FLOOR_Y, 0);
      tankTop.receiveShadow = true;
      holdGroup.add(tankTop);

      const bayBorder = new THREE.Mesh(
        new THREE.RingGeometry(2.4, 2.55, 4),
        new THREE.MeshBasicMaterial({ color: "#facc15", side: THREE.DoubleSide })
      );
      bayBorder.rotation.x = -Math.PI / 2;
      bayBorder.rotation.z = Math.PI / 4;
      bayBorder.position.set(0, HOLD_FLOOR_Y + 0.12, 0);
      holdGroup.add(bayBorder);

      for (const side of [-1, 1]) {
        const sideWallIn = new THREE.Mesh(
          new THREE.BoxGeometry(HOLD_OPEN_W, wallH, 0.18),
          holdBulkheadMat
        );
        sideWallIn.position.set(0, wallCenterY, side * (HOLD_OPEN_D * 0.5));
        sideWallIn.receiveShadow = true;
        holdGroup.add(sideWallIn);

        const coamingSide = new THREE.Mesh(
          new RoundedBoxGeometry(HOLD_OPEN_W + 0.5, 1.55, 0.28, 3, 0.06),
          coamingRedMat
        );
        coamingSide.position.set(0, DECK_H + 0.76, side * (HOLD_OPEN_D * 0.5 + 0.14));
        coamingSide.castShadow = true;
        holdGroup.add(coamingSide);

        const endWallIn = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, wallH, HOLD_OPEN_D),
          holdBulkheadMat
        );
        endWallIn.position.set(side * (HOLD_OPEN_W * 0.5), wallCenterY, 0);
        endWallIn.receiveShadow = true;
        holdGroup.add(endWallIn);

        const coamingEnd = new THREE.Mesh(
          new RoundedBoxGeometry(0.28, 1.55, HOLD_OPEN_D + 0.55, 3, 0.06),
          coamingRedMat
        );
        coamingEnd.position.set(side * (HOLD_OPEN_W * 0.5 + 0.14), DECK_H + 0.76, 0);
        coamingEnd.castShadow = true;
        holdGroup.add(coamingEnd);
      }

      for (let f = 0; f < 2; f++) {
        const foldedLeaf = new THREE.Mesh(
          new RoundedBoxGeometry(0.32, 1.65, HOLD_OPEN_D + 0.2, 3, 0.06),
          new THREE.MeshStandardMaterial({
            color: "#475569",
            bumpMap: corrugatedBump,
            bumpScale: 0.04,
            metalness: 0.5,
            roughness: 0.45
          })
        );
        foldedLeaf.position.set(
          -HOLD_OPEN_W * 0.5 - 0.35 - f * 0.36,
          DECK_H + 1.65,
          0
        );
        foldedLeaf.rotation.z = f === 0 ? 0.08 : -0.08;
        foldedLeaf.castShadow = true;
        holdGroup.add(foldedLeaf);
      }

      for (const lz of [-0.28, 0.28]) {
        const rail = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.03, wallH - 0.2, 10),
          safetyYellowMat
        );
        rail.position.set(-HOLD_OPEN_W * 0.5 + 0.18, wallCenterY, -3.2 + lz);
        holdGroup.add(rail);
      }
      for (let ry = HOLD_FLOOR_Y + 0.4; ry < DECK_H + 1.3; ry += 0.42) {
        const rung = new THREE.Mesh(
          new THREE.CylinderGeometry(0.022, 0.022, 0.56, 10),
          safetyYellowMat
        );
        rung.rotation.x = Math.PI / 2;
        rung.position.set(-HOLD_OPEN_W * 0.5 + 0.18, ry, -3.2);
        holdGroup.add(rung);
      }

      const holdLight = new THREE.PointLight("#fff7ed", 3.2, 14, 1.3);
      holdLight.position.set(0, DECK_H + 0.6, 0);
      holdGroup.add(holdLight);

      const cratePositions = [
        { x: -1.7, y: HOLD_FLOOR_Y + 0.85, z: -2.1 },
        { x: -1.7, y: HOLD_FLOOR_Y + 2.42, z: -2.1 },
        { x: -1.7, y: HOLD_FLOOR_Y + 0.85, z: 0.2 }
      ];
      cratePositions.forEach((cp) => {
        const cMesh = new THREE.Mesh(
          new RoundedBoxGeometry(2.15, 1.5, 1.75, 4, 0.1),
          woodCrateMat
        );
        cMesh.position.set(cp.x, cp.y, cp.z);
        cMesh.castShadow = true;
        cMesh.receiveShadow = true;
        holdGroup.add(cMesh);

        const topLbl = new THREE.Mesh(
          new THREE.PlaneGeometry(1.7, 0.7),
          new THREE.MeshBasicMaterial({ map: holdCrateSign })
        );
        topLbl.rotation.x = -Math.PI / 2;
        topLbl.position.set(cp.x, cp.y + 0.76, cp.z);
        holdGroup.add(topLbl);
      });

      const pallet = new THREE.Mesh(
        new RoundedBoxGeometry(2.1, 0.16, 2.1, 3, 0.04),
        woodCrateMat
      );
      pallet.position.set(1.75, HOLD_FLOOR_Y + 0.18, 2.1);
      holdGroup.add(pallet);

      for (const dx of [-0.52, 0.52]) {
        for (const dz of [-0.52, 0.52]) {
          const drum = new THREE.Mesh(
            new THREE.CylinderGeometry(0.42, 0.42, 1.22, 24),
            hIdx % 2 === 0 ? blueDrumMat : greenDrumMat
          );
          drum.position.set(1.75 + dx, HOLD_FLOOR_Y + 0.86, 2.1 + dz);
          drum.castShadow = true;
          holdGroup.add(drum);
        }
      }

      for (let sc = 0; sc < 2; sc++) {
        const coil = new THREE.Mesh(
          new THREE.TorusGeometry(0.68, 0.36, 20, 32),
          chromeMat
        );
        coil.rotation.y = Math.PI / 2;
        coil.position.set(1.75, HOLD_FLOOR_Y + 1.02, -2.2 + sc * 1.65);
        coil.castShadow = true;
        holdGroup.add(coil);
      }
    });

    // Smooth Rounded Accommodation Superstructure & Walk-In Transparent Navigation Bridge
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(-31.2, DECK_H, 0);
    vesselGroup.add(bridgeGroup);

    for (let tier = 0; tier < 4; tier++) {
      const blockW = 9.8 - tier * 1.15;
      const blockD = 12.8 - tier * 0.6;
      const yCenter = 1.25 + tier * 2.45;
      const xCenter = -tier * 0.45;

      const block = new THREE.Mesh(
        new RoundedBoxGeometry(blockW, 2.45, blockD, 5, 0.32),
        superstructureMat
      );
      block.position.set(xCenter, yCenter, 0);
      block.castShadow = true;
      block.receiveShadow = true;
      bridgeGroup.add(block);

      const walkLip = new THREE.Mesh(
        new RoundedBoxGeometry(blockW + 1.1, 0.18, blockD + 1.1, 4, 0.08),
        superstructureMat
      );
      walkLip.position.set(xCenter + 0.15, yCenter + 1.22, 0);
      bridgeGroup.add(walkLip);

      const winBand = new THREE.Mesh(
        new RoundedBoxGeometry(blockW + 0.08, 0.42, blockD + 0.08, 4, 0.14),
        darkSteelMat
      );
      winBand.position.set(xCenter, yCenter + 0.3, 0);
      bridgeGroup.add(winBand);
    }

    const BRIDGE_FLOOR_Y = 9.85;
    const BRIDGE_ROOF_Y = 12.35;

    const bridgeFloor = new THREE.Mesh(
      new RoundedBoxGeometry(6.2, 0.24, 17.2, 4, 0.1),
      new THREE.MeshStandardMaterial({ color: "#475569", roughness: 0.65 })
    );
    bridgeFloor.position.set(-1.2, BRIDGE_FLOOR_Y, 0);
    bridgeFloor.receiveShadow = true;
    bridgeGroup.add(bridgeFloor);

    for (const side of [-1, 1]) {
      const wingWall = new THREE.Mesh(
        new RoundedBoxGeometry(5.8, 1.05, 0.16, 3, 0.06),
        superstructureMat
      );
      wingWall.position.set(-1.2, BRIDGE_FLOOR_Y + 0.55, side * 8.5);
      bridgeGroup.add(wingWall);
    }

    const waistFront = new THREE.Mesh(
      new RoundedBoxGeometry(0.2, 0.95, 11.6, 3, 0.08),
      superstructureMat
    );
    waistFront.position.set(1.65, BRIDGE_FLOOR_Y + 0.52, 0);
    bridgeGroup.add(waistFront);

    for (const side of [-1, 1]) {
      const waistSide = new THREE.Mesh(
        new RoundedBoxGeometry(5.6, 0.95, 0.2, 3, 0.08),
        superstructureMat
      );
      waistSide.position.set(-1.15, BRIDGE_FLOOR_Y + 0.52, side * 5.8);
      bridgeGroup.add(waistSide);
    }

    const bridgeBackWall = new THREE.Mesh(
      new RoundedBoxGeometry(0.26, 2.5, 11.6, 4, 0.1),
      superstructureMat
    );
    bridgeBackWall.position.set(-3.95, BRIDGE_FLOOR_Y + 1.25, 0);
    bridgeGroup.add(bridgeBackWall);

    const bridgeRoof = new THREE.Mesh(
      new RoundedBoxGeometry(6.4, 0.3, 12.5, 5, 0.14),
      superstructureMat
    );
    bridgeRoof.position.set(-1.1, BRIDGE_ROOF_Y, 0);
    bridgeRoof.castShadow = true;
    bridgeGroup.add(bridgeRoof);

    for (let mz = -5.8; mz <= 5.81; mz += 1.933) {
      const mullion = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, 1.5, 12),
        darkSteelMat
      );
      mullion.position.set(1.65, BRIDGE_FLOOR_Y + 1.72, mz);
      bridgeGroup.add(mullion);
    }

    const frontBridgeGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(11.55, 1.48),
      clearCabinGlassMat
    );
    frontBridgeGlass.rotation.y = Math.PI / 2;
    frontBridgeGlass.position.set(1.66, BRIDGE_FLOOR_Y + 1.72, 0);
    bridgeGroup.add(frontBridgeGlass);

    for (const side of [-1, 1]) {
      const sideBridgeGlass = new THREE.Mesh(
        new THREE.PlaneGeometry(5.55, 1.48),
        clearCabinGlassMat
      );
      sideBridgeGlass.position.set(-1.15, BRIDGE_FLOOR_Y + 1.72, side * 5.81);
      bridgeGroup.add(sideBridgeGlass);
    }

    const navConsole = new THREE.Mesh(
      new RoundedBoxGeometry(0.95, 0.92, 7.6, 4, 0.14),
      darkSteelMat
    );
    navConsole.position.set(0.95, BRIDGE_FLOOR_Y + 0.5, 0);
    bridgeGroup.add(navConsole);

    for (let sc = -2.7; sc <= 2.75; sc += 1.8) {
      const monitor = new THREE.Mesh(
        new RoundedBoxGeometry(0.08, 0.42, 0.72, 3, 0.03),
        sc < 0 ? screenGlowGreenMat : screenGlowCyanMat
      );
      monitor.position.set(0.85, BRIDGE_FLOOR_Y + 1.12, sc);
      monitor.rotation.z = 0.35;
      bridgeGroup.add(monitor);
    }

    const shipHelm = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.035, 14, 28),
      chromeMat
    );
    shipHelm.rotation.y = Math.PI / 2;
    shipHelm.position.set(0.38, BRIDGE_FLOOR_Y + 1.15, 0);
    bridgeGroup.add(shipHelm);

    const bridgeIntLight = new THREE.PointLight("#e0f2fe", 2.4, 12, 1.2);
    bridgeIntLight.position.set(-0.6, BRIDGE_FLOOR_Y + 2.05, 0);
    bridgeGroup.add(bridgeIntLight);

    const lifeboatMat = new THREE.MeshStandardMaterial({
      color: "#ea580c",
      roughness: 0.25,
      metalness: 0.22
    });
    for (const side of [-1, 1]) {
      const boat = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.75, 2.9, 14, 24),
        lifeboatMat
      );
      boat.rotation.z = Math.PI / 2;
      boat.position.set(-1.4, 5.8, side * 6.95);
      boat.castShadow = true;
      bridgeGroup.add(boat);

      const radome = new THREE.Mesh(
        new THREE.SphereGeometry(0.68, 28, 20),
        superstructureMat
      );
      radome.position.set(-0.8, 13.1, side * 4.3);
      bridgeGroup.add(radome);
    }

    const funnelGroup = new THREE.Group();
    funnelGroup.position.set(-4.3, 12.6, 0);
    funnelGroup.rotation.z = 0.14;
    bridgeGroup.add(funnelGroup);

    const funnel = new THREE.Mesh(
      new THREE.CylinderGeometry(1.25, 1.82, 5.5, 32),
      bagBlueMat
    );
    funnel.scale.set(1.35, 1, 0.85);
    funnel.castShadow = true;
    funnelGroup.add(funnel);

    const funnelBand = new THREE.Mesh(
      new THREE.CylinderGeometry(1.38, 1.5, 0.9, 32),
      craneYellowMat
    );
    funnelBand.scale.set(1.36, 1, 0.86);
    funnelBand.position.set(0, 0.8, 0);
    funnelGroup.add(funnelBand);

    const radarMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.34, 5.4, 20),
      superstructureMat
    );
    radarMast.position.set(-1.0, 15.0, 0);
    bridgeGroup.add(radarMast);

    const radarScanner = new THREE.Mesh(
      new RoundedBoxGeometry(0.32, 0.26, 3.4, 3, 0.08),
      craneYellowMat
    );
    radarScanner.position.set(-1.0, 17.55, 0);
    bridgeGroup.add(radarScanner);

    // ==========================================================================
    // 4 AUTONOMOUS DECK CRANES + QUAY LOADING ZONE MARKINGS
    // ==========================================================================
    type CraneAutonomousPhase =
      | "IDLE"
      | "SLEW_TO_TRUCK"
      | "LOWER_TO_TRUCK"
      | "LATCHING"
      | "HOIST_FROM_TRUCK"
      | "SWING_TO_HOLD"
      | "LOWER_INTO_HOLD"
      | "RELEASE_IN_HOLD"
      | "RISE_FROM_HOLD";

    interface CraneRig {
      idx: number;
      turret: THREE.Group;
      cabInteriorGroup: THREE.Group;
      boomPivot: THREE.Group;
      boomTip: THREE.Object3D;
      gantryTop: THREE.Object3D;
      ramBase: THREE.Object3D;
      ramAttach: THREE.Object3D;
      toppingWire: THREE.Mesh;
      luffingRam: THREE.Mesh;
      hoistCable: THREE.Mesh;
      hookGroup: THREE.Group;
      slingMeshes: THREE.Mesh[];
      transferredCrate: THREE.Group;
      worldX: number;
      slew: number;
      elev: number;
      hookY: number;
      sway: number;
      phase: CraneAutonomousPhase;
      phaseTimer: number;
      reservedByTruck: number | null;
    }

    const craneRigs: CraneRig[] = [];
    const wireSteelMat = new THREE.MeshStandardMaterial({
      color: "#1e293b",
      metalness: 0.9,
      roughness: 0.2
    });

    const createRoundedCargoCrate = (title: string): THREE.Group => {
      const grp = new THREE.Group();
      const cSign = createSignTexture(
        title,
        "PT. BAG | MARINE ENGINE OVERHAUL",
        "#78350f",
        "#fde047"
      );
      const cBox = new THREE.Mesh(
        new RoundedBoxGeometry(2.32, 1.62, 1.85, 5, 0.14),
        woodCrateMat
      );
      cBox.castShadow = true;
      cBox.receiveShadow = true;
      grp.add(cBox);

      for (const cy of [-0.72, 0.72]) {
        const band = new THREE.Mesh(
          new RoundedBoxGeometry(2.38, 0.11, 1.91, 4, 0.04),
          darkSteelMat
        );
        band.position.set(0, cy, 0);
        grp.add(band);
      }
      for (const side of [-1, 1]) {
        const lbl = new THREE.Mesh(
          new THREE.PlaneGeometry(1.95, 0.8),
          new THREE.MeshBasicMaterial({ map: cSign })
        );
        lbl.position.set(0, 0, side * 0.94);
        if (side === -1) lbl.rotation.y = Math.PI;
        grp.add(lbl);
      }
      return grp;
    };

    CRANE_LOCAL_X.forEach((cx, idx) => {
      const worldX = VESSEL_X + cx;

      // Painted Quay Crane Loading Bay Pocket on the Shore Apron (z = +8.2)
      const quayPocket = new THREE.Mesh(
        new THREE.PlaneGeometry(12.5, 4.4),
        darkAsphaltPadMat
      );
      quayPocket.rotation.x = -Math.PI / 2;
      quayPocket.position.set(worldX, APRON_Y + 0.021, QUAY_BAY_Z);
      quayPocket.receiveShadow = true;
      landGroup.add(quayPocket);

      const bayFrame = new THREE.Mesh(
        new THREE.PlaneGeometry(9.6, 3.2),
        new THREE.MeshBasicMaterial({
          color: "#facc15",
          wireframe: false,
          transparent: true,
          opacity: 0.16,
          polygonOffset: true,
          polygonOffsetFactor: -2
        })
      );
      bayFrame.rotation.x = -Math.PI / 2;
      bayFrame.position.set(worldX, APRON_Y + 0.032, QUAY_BAY_Z);
      landGroup.add(bayFrame);

      const craneBaseGroup = new THREE.Group();
      craneBaseGroup.position.set(cx, DECK_H, 0);
      vesselGroup.add(craneBaseGroup);
      addAODecal(craneBaseGroup, 0, 0, 0, 4.2, 4.2, 0.7);

      const pedestal = new THREE.Mesh(
        new THREE.CylinderGeometry(1.12, 1.38, 4.2, 28),
        superstructureMat
      );
      pedestal.position.set(0, 2.1, 0);
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;
      craneBaseGroup.add(pedestal);

      const platform = new THREE.Mesh(
        new THREE.CylinderGeometry(1.75, 1.75, 0.16, 28),
        darkSteelMat
      );
      platform.position.set(0, 3.95, 0);
      craneBaseGroup.add(platform);

      const slewRing = new THREE.Mesh(
        new THREE.CylinderGeometry(1.3, 1.3, 0.42, 28),
        darkSteelMat
      );
      slewRing.position.set(0, 4.25, 0);
      craneBaseGroup.add(slewRing);

      const turret = new THREE.Group();
      turret.position.set(0, 4.45, 0);
      craneBaseGroup.add(turret);

      const house = new THREE.Mesh(
        new RoundedBoxGeometry(2.42, 3.25, 3.52, 5, 0.28),
        craneYellowMat
      );
      house.position.set(0, 1.62, -0.45);
      house.castShadow = true;
      turret.add(house);

      // Transparent Panoramic Operator Cabin
      const cabInteriorGroup = new THREE.Group();
      cabInteriorGroup.position.set(1.92, 0.55, 0.75);
      turret.add(cabInteriorGroup);

      const cabFloor = new THREE.Mesh(
        new RoundedBoxGeometry(1.48, 0.14, 2.25, 4, 0.05),
        darkSteelMat
      );
      cabFloor.position.set(0, 0.06, 0);
      cabInteriorGroup.add(cabFloor);

      const cabRoof = new THREE.Mesh(
        new RoundedBoxGeometry(1.58, 0.16, 2.4, 4, 0.07),
        superstructureMat
      );
      cabRoof.position.set(0, 2.32, 0.04);
      cabRoof.castShadow = true;
      cabInteriorGroup.add(cabRoof);

      const cabBackWall = new THREE.Mesh(
        new RoundedBoxGeometry(1.48, 2.25, 0.14, 4, 0.06),
        superstructureMat
      );
      cabBackWall.position.set(0, 1.18, -1.08);
      cabInteriorGroup.add(cabBackWall);

      for (const mx of [-0.7, 0.7]) {
        for (const mz of [-1.05, 1.08]) {
          const post = new THREE.Mesh(
            new THREE.CylinderGeometry(0.032, 0.032, 2.24, 10),
            darkSteelMat
          );
          post.position.set(mx, 1.18, mz);
          cabInteriorGroup.add(post);
        }
      }

      const cabFrontGlass = new THREE.Mesh(
        new THREE.PlaneGeometry(1.38, 2.16),
        clearCabinGlassMat
      );
      cabFrontGlass.position.set(0, 1.18, 1.1);
      cabInteriorGroup.add(cabFrontGlass);

      for (const side of [-1, 1]) {
        const cabSideGlass = new THREE.Mesh(
          new THREE.PlaneGeometry(2.12, 2.16),
          clearCabinGlassMat
        );
        cabSideGlass.rotation.y = Math.PI / 2;
        cabSideGlass.position.set(side * 0.72, 1.18, 0.02);
        cabInteriorGroup.add(cabSideGlass);
      }

      const seatBase = new THREE.Mesh(
        new RoundedBoxGeometry(0.58, 0.46, 0.56, 4, 0.08),
        darkSteelMat
      );
      seatBase.position.set(0, 0.32, -0.22);
      cabInteriorGroup.add(seatBase);

      const seatBack = new THREE.Mesh(
        new RoundedBoxGeometry(0.56, 0.78, 0.14, 4, 0.06),
        rubberMat
      );
      seatBack.position.set(0, 0.88, -0.46);
      cabInteriorGroup.add(seatBack);

      for (const jx of [-0.4, 0.4]) {
        const pod = new THREE.Mesh(
          new RoundedBoxGeometry(0.16, 0.55, 0.48, 3, 0.05),
          darkSteelMat
        );
        pod.position.set(jx, 0.42, 0.12);
        cabInteriorGroup.add(pod);

        const stick = new THREE.Mesh(
          new THREE.CylinderGeometry(0.022, 0.028, 0.28, 12),
          safetyYellowMat
        );
        stick.rotation.x = 0.25;
        stick.position.set(jx, 0.8, 0.22);
        cabInteriorGroup.add(stick);
      }

      const lmiMonitor = new THREE.Mesh(
        new RoundedBoxGeometry(0.42, 0.28, 0.06, 3, 0.02),
        screenGlowGreenMat
      );
      lmiMonitor.position.set(0.32, 0.95, 0.72);
      lmiMonitor.rotation.y = -0.35;
      cabInteriorGroup.add(lmiMonitor);

      const cabLight = new THREE.PointLight("#fef3c7", 1.35, 4.5, 1.4);
      cabLight.position.set(0, 2.05, 0.2);
      cabInteriorGroup.add(cabLight);

      const numTex = createSignTexture(
        `CRANE #${idx + 1}`,
        "SWL 35T LATTICE",
        "#0f172a",
        "#f59e0b",
        "#ffffff",
        256,
        96
      );
      const badge = new THREE.Mesh(
        new THREE.PlaneGeometry(2.25, 0.82),
        new THREE.MeshBasicMaterial({ map: numTex })
      );
      badge.position.set(-1.24, 2.25, -0.5);
      badge.rotation.y = -Math.PI / 2;
      turret.add(badge);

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
        new THREE.CylinderGeometry(0.12, 0.12, 1.1, 16),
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

      const boomPivot = new THREE.Group();
      boomPivot.position.set(0, 1.1, 0.35);
      turret.add(boomPivot);

      const latticeBoom = buildLatticeBoomGroup(
        BOOM_LEN,
        craneYellowMat,
        craneBraceMat
      );
      boomPivot.add(latticeBoom);

      const ramAttach = new THREE.Object3D();
      ramAttach.position.set(0, -0.35, 5.2);
      boomPivot.add(ramAttach);

      const sheaveHead = new THREE.Mesh(
        new THREE.CylinderGeometry(0.56, 0.56, 0.95, 24),
        darkSteelMat
      );
      sheaveHead.rotation.z = Math.PI / 2;
      sheaveHead.position.set(0, 0, BOOM_LEN);
      boomPivot.add(sheaveHead);

      const boomTip = new THREE.Object3D();
      boomTip.position.set(0, 0, BOOM_LEN);
      boomPivot.add(boomTip);

      const toppingWire = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 12),
        wireSteelMat
      );
      scene.add(toppingWire);

      const luffingRam = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 16),
        chromeMat
      );
      scene.add(luffingRam);

      const hoistCable = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 12),
        wireSteelMat
      );
      scene.add(hoistCable);

      const hookGroup = new THREE.Group();
      scene.add(hookGroup);

      const hookBlock = new THREE.Mesh(
        new RoundedBoxGeometry(1.0, 0.82, 0.82, 4, 0.16),
        safetyYellowMat
      );
      hookBlock.castShadow = true;
      hookGroup.add(hookBlock);

      const spreaderBar = new THREE.Mesh(
        new RoundedBoxGeometry(2.55, 0.24, 1.88, 4, 0.08),
        craneYellowMat
      );
      spreaderBar.position.set(0, -0.58, 0);
      spreaderBar.castShadow = true;
      hookGroup.add(spreaderBar);

      const slingMeshes: THREE.Mesh[] = [];
      for (const sx of [-1.1, 1.1]) {
        for (const sz of [-0.78, 0.78]) {
          const sling = new THREE.Mesh(
            new THREE.CylinderGeometry(0.028, 0.028, 0.88, 10),
            wireSteelMat
          );
          sling.position.set(sx, -1.0, sz);
          sling.visible = false;
          hookGroup.add(sling);
          slingMeshes.push(sling);
        }
      }

      const transferredCrate = createRoundedCargoCrate(`HOLD #${idx + 1} CARGO`);
      transferredCrate.visible = false;
      scene.add(transferredCrate);

      turret.rotation.y = Math.PI / 2;
      boomPivot.rotation.x = -1.12;

      craneRigs.push({
        idx,
        turret,
        cabInteriorGroup,
        boomPivot,
        boomTip,
        gantryTop,
        ramBase,
        ramAttach,
        toppingWire,
        luffingRam,
        hoistCable,
        hookGroup,
        slingMeshes,
        transferredCrate,
        worldX,
        slew: Math.PI / 2,
        elev: 1.12,
        hookY: 16.5,
        sway: 0,
        phase: "IDLE",
        phaseTimer: 0,
        reservedByTruck: null
      });
    });

    // ==========================================================================
    // ASD TUGBOAT: TB. BAHTERA PERKASA (SMOOTH HULL + ROUNDED 360° WHEELHOUSE)
    // ==========================================================================
    const TUG_BASE_X = VESSEL_X + 20.5;
    const TUG_BASE_Z = VESSEL_Z + 7.75 + 8.35;
    const tugGroup = new THREE.Group();
    tugGroup.position.set(TUG_BASE_X, 0, TUG_BASE_Z);
    tugGroup.rotation.y = Math.PI;
    scene.add(tugGroup);

    const tugHullMat = new THREE.MeshStandardMaterial({
      map: tugPaintTex,
      roughness: 0.32,
      metalness: 0.45,
      side: THREE.DoubleSide
    });
    const tugHullGeo = createSmoothTugHullGeometry();
    const tugHullMesh = new THREE.Mesh(tugHullGeo, tugHullMat);
    tugHullMesh.castShadow = true;
    tugHullMesh.receiveShadow = true;
    tugGroup.add(tugHullMesh);

    const tugDeckMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.2, 0.18, 32),
      coamingRedMat
    );
    tugDeckMesh.scale.set(1, 1, 2.25);
    tugDeckMesh.position.set(0, 2.22, 0.2);
    tugGroup.add(tugDeckMesh);

    const bowFender = new THREE.Mesh(
      new THREE.TorusGeometry(3.22, 0.52, 18, 36, Math.PI),
      rubberMat
    );
    bowFender.rotation.x = Math.PI / 2;
    bowFender.position.set(0, 1.85, 5.05);
    tugGroup.add(bowFender);

    for (const side of [-1, 1]) {
      for (let tz = -4.5; tz <= 3.0; tz += 2.5) {
        const tire = new THREE.Mesh(
          new THREE.TorusGeometry(0.54, 0.22, 16, 28),
          rubberMat
        );
        tire.rotation.y = Math.PI / 2;
        tire.position.set(side * 3.42, 1.45, tz);
        tugGroup.add(tire);
      }
    }

    const tugWinch = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 1.4, 24),
      safetyYellowMat
    );
    tugWinch.rotation.z = Math.PI / 2;
    tugWinch.position.set(0, 2.65, -3.2);
    tugGroup.add(tugWinch);

    const tugHouse = new THREE.Mesh(
      new RoundedBoxGeometry(4.2, 2.15, 4.4, 5, 0.34),
      superstructureMat
    );
    tugHouse.position.set(0, 3.35, 0.85);
    tugHouse.castShadow = true;
    tugGroup.add(tugHouse);

    const tugCabMat = new THREE.MeshStandardMaterial({
      color: "#ea580c",
      roughness: 0.28,
      metalness: 0.26
    });
    const TUG_WH_FLOOR_Y = 4.45;

    const tugWhFloor = new THREE.Mesh(
      new RoundedBoxGeometry(3.75, 0.16, 3.95, 4, 0.1),
      darkSteelMat
    );
    tugWhFloor.position.set(0, TUG_WH_FLOOR_Y, 0.95);
    tugGroup.add(tugWhFloor);

    for (const side of [-1, 1]) {
      const wZ = new THREE.Mesh(
        new RoundedBoxGeometry(3.6, 0.72, 0.16, 3, 0.06),
        tugCabMat
      );
      wZ.position.set(0, TUG_WH_FLOOR_Y + 0.38, 0.95 + side * 1.82);
      tugGroup.add(wZ);

      const wX = new THREE.Mesh(
        new RoundedBoxGeometry(0.16, 0.72, 3.64, 3, 0.06),
        tugCabMat
      );
      wX.position.set(side * 1.76, TUG_WH_FLOOR_Y + 0.38, 0.95);
      tugGroup.add(wX);
    }

    for (const mx of [-1.72, 1.72]) {
      for (const mz of [-0.84, 2.74]) {
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.045, 1.52, 12),
          darkSteelMat
        );
        post.position.set(mx, TUG_WH_FLOOR_Y + 1.48, mz);
        tugGroup.add(post);
      }
    }

    const tugWhRoof = new THREE.Mesh(
      new RoundedBoxGeometry(4.08, 0.24, 4.28, 4, 0.12),
      tugCabMat
    );
    tugWhRoof.position.set(0, TUG_WH_FLOOR_Y + 2.28, 0.95);
    tugWhRoof.castShadow = true;
    tugGroup.add(tugWhRoof);

    for (const side of [-1, 1]) {
      const gFrontBack = new THREE.Mesh(
        new THREE.PlaneGeometry(3.42, 1.46),
        clearCabinGlassMat
      );
      gFrontBack.position.set(0, TUG_WH_FLOOR_Y + 1.48, 0.95 + side * 1.82);
      tugGroup.add(gFrontBack);

      const gLeftRight = new THREE.Mesh(
        new THREE.PlaneGeometry(3.58, 1.46),
        clearCabinGlassMat
      );
      gLeftRight.rotation.y = Math.PI / 2;
      gLeftRight.position.set(side * 1.76, TUG_WH_FLOOR_Y + 1.48, 0.95);
      tugGroup.add(gLeftRight);
    }

    const tugConsole = new THREE.Mesh(
      new RoundedBoxGeometry(1.85, 0.88, 0.72, 4, 0.12),
      darkSteelMat
    );
    tugConsole.position.set(0, TUG_WH_FLOOR_Y + 0.48, 1.95);
    tugGroup.add(tugConsole);

    const tugRadarScreen = new THREE.Mesh(
      new RoundedBoxGeometry(0.55, 0.36, 0.06, 3, 0.02),
      screenGlowGreenMat
    );
    tugRadarScreen.position.set(0, TUG_WH_FLOOR_Y + 1.06, 2.02);
    tugRadarScreen.rotation.x = -0.35;
    tugGroup.add(tugRadarScreen);

    const tugIntLight = new THREE.PointLight("#fef3c7", 1.8, 7, 1.3);
    tugIntLight.position.set(0, TUG_WH_FLOOR_Y + 2.0, 0.95);
    tugGroup.add(tugIntLight);

    for (const sx of [-1.25, 1.25]) {
      const stack = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.38, 3.2, 24),
        darkSteelMat
      );
      stack.rotation.x = -0.14;
      stack.position.set(sx, 5.4, -1.75);
      tugGroup.add(stack);
    }

    const tugMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.16, 3.2, 16),
      superstructureMat
    );
    tugMast.position.set(0, 8.2, 0.95);
    tugGroup.add(tugMast);

    const wakeTex = createContactAOTexture();
    const wakeMat = new THREE.MeshBasicMaterial({
      color: "#e0f2fe",
      alphaMap: wakeTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    });
    const tugWake = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 13.5), wakeMat);
    tugWake.rotation.x = -Math.PI / 2;
    tugWake.position.set(0, 0.14, -12.2);
    tugGroup.add(tugWake);

    // Exhaust Smoke
    interface SmokePuff {
      mesh: THREE.Mesh;
      mat: THREE.MeshStandardMaterial;
      age: number;
      source: "SHIP" | "TUG";
    }
    const smokePuffs: SmokePuff[] = [];
    const puffGeo = new THREE.SphereGeometry(0.62, 16, 14);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: "#cbd5e1",
        roughness: 1.0,
        transparent: true,
        opacity: 0.2
      });
      const mesh = new THREE.Mesh(puffGeo, mat);
      scene.add(mesh);
      smokePuffs.push({
        mesh,
        mat,
        age: (i / 16) * 3.6,
        source: i < 9 ? "SHIP" : "TUG"
      });
    }

    // ==========================================================================
    // 3 AUTONOMOUS SCULPTED SEMI-TRAILER TRUCKS (SMOOTH ROUNDED CAB & WHEELS!)
    // ==========================================================================
    type TruckAutonomousMode =
      | "CRUISING"
      | "PARKED_RESTING"
      | "LOADING_WAREHOUSE"
      | "UNLOADING_QUAY";

    interface AutonomousTruckAgent {
      id: number;
      tractorGroup: THREE.Group;
      cabSuspensionGroup: THREE.Group;
      steerPivots: THREE.Group[];
      allWheelSpinners: THREE.Mesh[];
      kingpinNode: THREE.Object3D;
      trailerGroup: THREE.Group;
      trailerAxlePos: THREE.Vector3;
      prevTractorPos: THREE.Vector3;
      prevYaw: number;
      strobeMat: THREE.MeshStandardMaterial;
      brakeLightMat: THREE.MeshStandardMaterial;
      cargoCrate: THREE.Group;
      initialized: boolean;
      // Autonomous state
      s: number;
      speedMps: number;
      maxCruiseMps: number;
      mode: TruckAutonomousMode;
      timer: number;
      restDuration: number;
      hasCargo: boolean;
      hasRestedThisLap: boolean;
      tripsSincePark: number;
      intent: TruckLapIntent;
    }

    const TRAILER_WHEELBASE = 6.2;
    const CRATE_TRAILER_LOCAL_Z = -3.1;
    const aeroFairingGeo = createAerodynamicRoofFairingGeometry();

    const createSmoothWheel = (allWheelSpinners: THREE.Mesh[]) => {
      const wheelRoot = new THREE.Group();
      // Smooth rounded tire shoulder + tread (zero faceted polygon look!)
      const tireTread = new THREE.Mesh(
        new THREE.CylinderGeometry(0.51, 0.51, 0.28, 32),
        rubberMat
      );
      tireTread.rotation.z = Math.PI / 2;
      tireTread.castShadow = true;
      wheelRoot.add(tireTread);

      for (const side of [-0.11, 0.11]) {
        const shoulder = new THREE.Mesh(
          new THREE.TorusGeometry(0.41, 0.1, 14, 32),
          rubberMat
        );
        shoulder.rotation.y = Math.PI / 2;
        shoulder.position.x = side;
        tireTread.add(shoulder);
      }

      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.3, 0.37, 24),
        chromeMat
      );
      tireTread.add(rim);

      const hubCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.13, 18, 14),
        darkSteelMat
      );
      hubCap.scale.set(1, 0.65, 1);
      hubCap.position.y = 0.18;
      tireTread.add(hubCap);

      allWheelSpinners.push(tireTread);
      return wheelRoot;
    };

    const createAutonomousTruck = (
      id: number,
      cabMat: THREE.Material,
      crateTitle: string,
      initS: number,
      initMode: TruckAutonomousMode,
      initHasCargo: boolean,
      initIntent: TruckLapIntent
    ): AutonomousTruckAgent => {
      const tractorGroup = new THREE.Group();
      scene.add(tractorGroup);
      addAODecal(tractorGroup, 0, 0, 0.3, 3.5, 6.6, 0.68);

      const tractorChassis = new THREE.Mesh(
        new RoundedBoxGeometry(2.08, 0.42, 5.6, 4, 0.1),
        darkSteelMat
      );
      tractorChassis.position.set(0, 0.76, 0.35);
      tractorChassis.castShadow = true;
      tractorGroup.add(tractorChassis);

      // Smooth sculpted rear mudguards over tandem drive axles
      for (const side of [-1.08, 1.08]) {
        const mudguard = new THREE.Mesh(
          new RoundedBoxGeometry(0.52, 0.18, 2.75, 4, 0.08),
          darkSteelMat
        );
        mudguard.position.set(side, 1.12, -1.35);
        tractorGroup.add(mudguard);
      }

      const fifthWheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.58, 0.62, 0.14, 24),
        darkSteelMat
      );
      fifthWheel.position.set(0, 1.05, -1.35);
      tractorGroup.add(fifthWheel);

      const kingpinNode = new THREE.Object3D();
      kingpinNode.position.set(0, 1.12, -1.35);
      tractorGroup.add(kingpinNode);

      const cabSuspensionGroup = new THREE.Group();
      cabSuspensionGroup.position.set(0, 1.0, 1.85);
      tractorGroup.add(cabSuspensionGroup);

      // Sculpted Modern Rounded European Semi-Truck Cab (zero sharp 90° edges!)
      const cabLower = new THREE.Mesh(
        new RoundedBoxGeometry(2.5, 1.42, 2.28, 6, 0.26),
        cabMat
      );
      cabLower.position.set(0, 0.72, 0);
      cabLower.castShadow = true;
      cabSuspensionGroup.add(cabLower);

      const cabUpper = new THREE.Mesh(
        new RoundedBoxGeometry(2.44, 1.24, 2.12, 6, 0.28),
        cabMat
      );
      cabUpper.position.set(0, 1.76, -0.06);
      cabUpper.castShadow = true;
      cabSuspensionGroup.add(cabUpper);

      const roofFairing = new THREE.Mesh(aeroFairingGeo, cabMat);
      roofFairing.position.set(0, 2.55, -0.2);
      roofFairing.castShadow = true;
      cabSuspensionGroup.add(roofFairing);

      // Panoramic Sloped Transparent Windshield + Side Cab Windows
      const cabWindshield = new THREE.Mesh(
        new RoundedBoxGeometry(2.22, 0.86, 0.1, 4, 0.04),
        clearCabinGlassMat
      );
      cabWindshield.rotation.x = -0.14;
      cabWindshield.position.set(0, 1.66, 1.02);
      cabSuspensionGroup.add(cabWindshield);

      for (const side of [-1, 1]) {
        const sideWin = new THREE.Mesh(
          new THREE.PlaneGeometry(1.15, 0.78),
          clearCabinGlassMat
        );
        sideWin.rotation.y = side * (Math.PI / 2);
        sideWin.position.set(side * 1.23, 1.66, 0.22);
        cabSuspensionGroup.add(sideWin);
      }

      // Sun Visor & Sculpted Front Grille + Rounded Bumper
      const sunVisor = new THREE.Mesh(
        new RoundedBoxGeometry(2.34, 0.18, 0.34, 4, 0.07),
        darkSteelMat
      );
      sunVisor.rotation.x = 0.2;
      sunVisor.position.set(0, 2.15, 1.06);
      cabSuspensionGroup.add(sunVisor);

      const grille = new THREE.Mesh(
        new RoundedBoxGeometry(1.88, 0.88, 0.1, 4, 0.12),
        darkSteelMat
      );
      grille.position.set(0, 0.58, 1.12);
      cabSuspensionGroup.add(grille);

      for (let gy = 0.32; gy <= 0.84; gy += 0.17) {
        const chromeBar = new THREE.Mesh(
          new RoundedBoxGeometry(1.72, 0.045, 0.12, 3, 0.02),
          chromeMat
        );
        chromeBar.position.set(0, gy, 1.13);
        cabSuspensionGroup.add(chromeBar);
      }

      const bumper = new THREE.Mesh(
        new RoundedBoxGeometry(2.56, 0.46, 0.42, 5, 0.16),
        darkSteelMat
      );
      bumper.position.set(0, -0.1, 1.08);
      cabSuspensionGroup.add(bumper);

      const headlightMat = new THREE.MeshStandardMaterial({
        color: "#ffffff",
        emissive: "#fef08a",
        emissiveIntensity: 1.5
      });
      for (const hx of [-0.9, 0.9]) {
        const hl = new THREE.Mesh(
          new RoundedBoxGeometry(0.42, 0.19, 0.1, 3, 0.06),
          headlightMat
        );
        hl.position.set(hx, -0.08, 1.26);
        cabSuspensionGroup.add(hl);
      }

      for (const sx of [-1.1, 1.1]) {
        const exhaust = new THREE.Mesh(
          new THREE.CylinderGeometry(0.075, 0.085, 2.65, 18),
          chromeMat
        );
        exhaust.position.set(sx, 1.5, -1.22);
        cabSuspensionGroup.add(exhaust);

        const fuelTank = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.3, 0.72, 12, 24),
          chromeMat
        );
        fuelTank.rotation.x = Math.PI / 2;
        fuelTank.position.set(sx * 0.94, 0.76, 0.25);
        tractorGroup.add(fuelTank);

        const mirror = new THREE.Mesh(
          new RoundedBoxGeometry(0.14, 0.52, 0.24, 4, 0.06),
          darkSteelMat
        );
        mirror.position.set(sx * 1.2, 1.6, 0.78);
        cabSuspensionGroup.add(mirror);
      }

      const strobeMat = new THREE.MeshStandardMaterial({
        color: "#f59e0b",
        emissive: "#f59e0b",
        emissiveIntensity: 1.6
      });
      const strobe = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.13, 0.12, 10, 18),
        strobeMat
      );
      strobe.position.set(0, 2.92, -0.2);
      cabSuspensionGroup.add(strobe);

      const steerPivots: THREE.Group[] = [];
      const allWheelSpinners: THREE.Mesh[] = [];

      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * 1.14, 0.52, 2.15);
        pivot.add(createSmoothWheel(allWheelSpinners));
        tractorGroup.add(pivot);
        steerPivots.push(pivot);
      }
      for (const wz of [-0.75, -1.95]) {
        for (const side of [-1, 1]) {
          const wWrap = new THREE.Group();
          wWrap.position.set(side * 1.18, 0.52, wz);
          wWrap.add(createSmoothWheel(allWheelSpinners));
          tractorGroup.add(wWrap);
        }
      }

      const trailerGroup = new THREE.Group();
      scene.add(trailerGroup);
      addAODecal(trailerGroup, 0, 0, -3.8, 3.6, 8.8, 0.65);

      const trailerDeck = new THREE.Mesh(
        new RoundedBoxGeometry(2.62, 0.28, 8.2, 5, 0.1),
        new THREE.MeshStandardMaterial({
          color: "#475569",
          bumpMap: corrugatedBump,
          bumpScale: 0.025,
          metalness: 0.55,
          roughness: 0.45
        })
      );
      trailerDeck.position.set(0, 1.25, -3.65);
      trailerDeck.castShadow = true;
      trailerDeck.receiveShadow = true;
      trailerGroup.add(trailerDeck);

      const trailerSpine = new THREE.Mesh(
        new RoundedBoxGeometry(1.15, 0.36, 7.6, 4, 0.08),
        darkSteelMat
      );
      trailerSpine.position.set(0, 0.96, -3.8);
      trailerGroup.add(trailerSpine);

      const headboard = new THREE.Mesh(
        new RoundedBoxGeometry(2.58, 1.22, 0.16, 4, 0.07),
        cabMat
      );
      headboard.position.set(0, 1.95, 0.36);
      trailerGroup.add(headboard);

      for (const wz of [-5.6, -6.8]) {
        for (const side of [-1, 1]) {
          const wWrap = new THREE.Group();
          wWrap.position.set(side * 1.18, 0.52, wz);
          wWrap.add(createSmoothWheel(allWheelSpinners));
          trailerGroup.add(wWrap);
        }
      }

      const rearBumper = new THREE.Mesh(
        new RoundedBoxGeometry(2.58, 0.24, 0.2, 4, 0.07),
        safetyYellowMat
      );
      rearBumper.position.set(0, 0.78, -7.72);
      trailerGroup.add(rearBumper);

      const brakeLightMat = new THREE.MeshStandardMaterial({
        color: "#ef4444",
        emissive: "#ef4444",
        emissiveIntensity: 0.8
      });
      for (const hx of [-0.95, 0.95]) {
        const tail = new THREE.Mesh(
          new RoundedBoxGeometry(0.44, 0.18, 0.1, 3, 0.04),
          brakeLightMat
        );
        tail.position.set(hx, 1.08, -7.75);
        trailerGroup.add(tail);
      }

      const cargoCrate = createRoundedCargoCrate(crateTitle);
      cargoCrate.visible = initHasCargo;
      scene.add(cargoCrate);

      return {
        id,
        tractorGroup,
        cabSuspensionGroup,
        steerPivots,
        allWheelSpinners,
        kingpinNode,
        trailerGroup,
        trailerAxlePos: new THREE.Vector3(),
        prevTractorPos: new THREE.Vector3(),
        prevYaw: -Math.PI / 2,
        strobeMat,
        brakeLightMat,
        cargoCrate,
        initialized: false,
        s: initS,
        speedMps: initMode === "CRUISING" ? 7.5 : 0,
        maxCruiseMps: 8.6 + id * 0.35,
        mode: initMode,
        timer: 0,
        restDuration: 11 + id * 3,
        hasCargo: initHasCargo,
        hasRestedThisLap: initMode === "PARKED_RESTING",
        tripsSincePark: id === 1 ? 1 : 0,
        intent: initIntent
      };
    };

    // Start 3 independent trucks in staggered natural roles:
    // Truck #0: Unloading at Crane #2 on the Quay right away!
    // Truck #1: Loading at Warehouse Merak Canopy!
    // Truck #2: Parked neatly in Parking Stall #1 resting!
    const southStartS = OVAL_STRAIGHT_LEN + OVAL_ARC_LEN;
    const craneStopLocalS = craneRigs.map(
      (rig) => rig.worldX + 4.45 - -OVAL_HALF_STRAIGHT
    );

    const parkingOccupied: [number | null, number | null] = [2, null];
    craneRigs[1].reservedByTruck = 0;

    const trucks: AutonomousTruckAgent[] = [
      createAutonomousTruck(
        0,
        bagBlueMat,
        "SPAREPART #A1",
        southStartS + craneStopLocalS[1] - 14.0,
        "CRUISING",
        true,
        { useParkingStall: null, visitWarehouse: false, targetCrane: 1 }
      ),
      createAutonomousTruck(
        1,
        bagTealMat,
        "SPAREPART #B2",
        WAREHOUSE_STOP_S,
        "LOADING_WAREHOUSE",
        false,
        { useParkingStall: null, visitWarehouse: true, targetCrane: 3 }
      ),
      createAutonomousTruck(
        2,
        bagCrimsonMat,
        "SPAREPART #C3",
        PARKING_STOP_S,
        "PARKED_RESTING",
        false,
        { useParkingStall: 0, visitWarehouse: true, targetCrane: null }
      )
    ];
    craneRigs[3].reservedByTruck = 1;

    // Temporary forklift pickup crate inside Warehouse Bay
    const warehousePickupCrate = createRoundedCargoCrate("SPAREPART DISPATCH");
    warehousePickupCrate.visible = false;
    scene.add(warehousePickupCrate);

    // ==========================================================================
    // 19 MOCAP PERSONNEL INCLUDING QUAY & HOLD CRANE SIGNALMEN (JURU ISYARAT)!
    // ==========================================================================
    type SignalGesture =
      | "NONE"
      | "BECKON_TRUCK"
      | "STOP_HOLD"
      | "LOWER_HOOK"
      | "HOIST_UP"
      | "SWING_INTO_HOLD";

    interface PortHuman {
      role:
        | "PATROL"
        | "STANDING"
        | "SEATED_OPERATOR"
        | "QUAY_SIGNALMAN"
        | "HOLD_SIGNALMAN";
      holdZone?: [number, number]; // e.g. [0,1] or [2,3] for Hold Signalmen
      root: THREE.Group;
      mixer: THREE.AnimationMixer;
      idleAction: THREE.AnimationAction | null;
      walkAction: THREE.AnimationAction | null;
      currentState: "IDLE" | "WALK";
      pointA: THREE.Vector3;
      pointB: THREE.Vector3;
      lookAtPoint: THREE.Vector3;
      cycleDuration: number;
      phaseOffset: number;
      signalWeight: number;
      hipsBone: THREE.Object3D | null;
      leftUpLeg: THREE.Object3D | null;
      rightUpLeg: THREE.Object3D | null;
      leftLeg: THREE.Object3D | null;
      rightLeg: THREE.Object3D | null;
      rightArm: THREE.Object3D | null;
      rightForeArm: THREE.Object3D | null;
      leftArm: THREE.Object3D | null;
      leftForeArm: THREE.Object3D | null;
    }

    const humans: PortHuman[] = [];
    let isDisposed = false;

    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
      "/models/Xbot.glb",
      (gltf) => {
        if (isDisposed) return;
        const tmpScale = new THREE.Vector3();

        const spawnHuman = (opts: {
          role: PortHuman["role"];
          holdZone?: [number, number];
          suitColor: string;
          jointColor: string;
          helmetColor: string | null;
          hasSignalBatons?: boolean;
          parent: THREE.Object3D;
          pA: THREE.Vector3;
          pB?: THREE.Vector3;
          look?: THREE.Vector3;
          fixedYaw?: number;
          scale?: number;
          cycle?: number;
          offset?: number;
          addShadow?: boolean;
        }) => {
          const root = new THREE.Group();
          root.position.copy(opts.pA);
          if (opts.fixedYaw !== undefined) root.rotation.y = opts.fixedYaw;
          opts.parent.add(root);

          if (opts.addShadow !== false) {
            addAODecal(root, 0, 0, 0, 1.25, 1.25, 0.48);
          }

          const clonedModel = cloneSkeleton(gltf.scene);
          clonedModel.scale.setScalar(opts.scale ?? 1.04);
          root.add(clonedModel);

          const suitMat = new THREE.MeshStandardMaterial({
            color: opts.suitColor,
            roughness: 0.48,
            metalness: 0.12
          });
          const jointMat = new THREE.MeshStandardMaterial({
            color: opts.jointColor,
            roughness: 0.58,
            metalness: 0.2
          });

          let headBone: THREE.Object3D | null = null;
          let hipsBone: THREE.Object3D | null = null;
          let leftUpLeg: THREE.Object3D | null = null;
          let rightUpLeg: THREE.Object3D | null = null;
          let leftLeg: THREE.Object3D | null = null;
          let rightLeg: THREE.Object3D | null = null;
          let rightArm: THREE.Object3D | null = null;
          let rightForeArm: THREE.Object3D | null = null;
          let leftArm: THREE.Object3D | null = null;
          let leftForeArm: THREE.Object3D | null = null;
          let rightHand: THREE.Object3D | null = null;
          let leftHand: THREE.Object3D | null = null;

          clonedModel.traverse((node) => {
            if ((node as THREE.Mesh).isMesh) {
              const m = node as THREE.Mesh;
              m.castShadow = true;
              m.receiveShadow = true;
              const oldMat = Array.isArray(m.material)
                ? m.material[0]
                : m.material;
              m.material =
                oldMat && /Joints/i.test(oldMat.name) ? jointMat : suitMat;
            }
            const nm = node.name || "";
            if (/Head$/i.test(nm) && !/HeadTop/i.test(nm)) headBone = node;
            else if (/Hips$/i.test(nm)) hipsBone = node;
            else if (/LeftUpLeg$/i.test(nm)) leftUpLeg = node;
            else if (/RightUpLeg$/i.test(nm)) rightUpLeg = node;
            else if (/LeftLeg$/i.test(nm)) leftLeg = node;
            else if (/RightLeg$/i.test(nm)) rightLeg = node;
            else if (/RightArm$/i.test(nm)) rightArm = node;
            else if (/RightForeArm$/i.test(nm)) rightForeArm = node;
            else if (/LeftArm$/i.test(nm)) leftArm = node;
            else if (/LeftForeArm$/i.test(nm)) leftForeArm = node;
            else if (/RightHand$/i.test(nm)) rightHand = node;
            else if (/LeftHand$/i.test(nm)) leftHand = node;
          });

          root.updateMatrixWorld(true);

          if (headBone && opts.helmetColor) {
            (headBone as THREE.Object3D).getWorldScale(tmpScale);
            const invBoneScale = 1 / Math.max(0.0001, tmpScale.y);

            const helmetGroup = new THREE.Group();
            helmetGroup.scale.setScalar(invBoneScale);
            helmetGroup.position.set(
              0,
              0.145 * invBoneScale,
              0.01 * invBoneScale
            );

            const hMat = new THREE.MeshStandardMaterial({
              color: opts.helmetColor,
              roughness: 0.22,
              metalness: 0.16
            });
            const dome = new THREE.Mesh(
              new THREE.SphereGeometry(
                0.135,
                20,
                14,
                0,
                Math.PI * 2,
                0,
                Math.PI * 0.56
              ),
              hMat
            );
            dome.castShadow = true;
            helmetGroup.add(dome);

            const brim = new THREE.Mesh(
              new THREE.CylinderGeometry(0.155, 0.165, 0.018, 20),
              hMat
            );
            brim.position.set(0, 0.01, 0.02);
            helmetGroup.add(brim);

            (headBone as THREE.Object3D).add(helmetGroup);
          }

          // Glowing Marshalling Signal Batons attached to Signalmen's Hands!
          if (opts.hasSignalBatons && rightHand && leftHand) {
            (rightHand as THREE.Object3D).getWorldScale(tmpScale);
            const invS = 1 / Math.max(0.0001, tmpScale.y);

            const attachBaton = (hand: THREE.Object3D, glowHex: string, sideSign: number) => {
              const batonGrp = new THREE.Group();
              batonGrp.scale.setScalar(invS);
              batonGrp.position.set(sideSign * 0.08 * invS, 0, 0.04 * invS);
              batonGrp.rotation.z = sideSign * -0.35;

              const grip = new THREE.Mesh(
                new THREE.CylinderGeometry(0.018, 0.02, 0.12, 12),
                darkSteelMat
              );
              batonGrp.add(grip);

              const wand = new THREE.Mesh(
                new THREE.CapsuleGeometry(0.022, 0.28, 8, 14),
                new THREE.MeshStandardMaterial({
                  color: glowHex,
                  emissive: glowHex,
                  emissiveIntensity: 2.2,
                  roughness: 0.2
                })
              );
              wand.position.y = 0.21;
              batonGrp.add(wand);
              hand.add(batonGrp);
            };

            attachBaton(rightHand as THREE.Object3D, "#22c55e", -1);
            attachBaton(leftHand as THREE.Object3D, "#ef4444", 1);
          }

          const mixer = new THREE.AnimationMixer(clonedModel);
          const idleClip = gltf.animations.find(
            (a) => a.name.toLowerCase() === "idle"
          );
          const walkClip = gltf.animations.find(
            (a) => a.name.toLowerCase() === "walk"
          );

          const idleAction = idleClip ? mixer.clipAction(idleClip) : null;
          const walkAction = walkClip ? mixer.clipAction(walkClip) : null;
          if (idleAction) {
            idleAction.time = (opts.offset ?? 0) % 3;
            idleAction.play();
          }

          humans.push({
            role: opts.role,
            holdZone: opts.holdZone,
            root,
            mixer,
            idleAction,
            walkAction,
            currentState: "IDLE",
            pointA: opts.pA.clone(),
            pointB: opts.pB ? opts.pB.clone() : opts.pA.clone(),
            lookAtPoint: opts.look ? opts.look.clone() : opts.pA.clone(),
            cycleDuration: opts.cycle ?? 20,
            phaseOffset: opts.offset ?? 0,
            signalWeight: 0,
            hipsBone,
            leftUpLeg,
            rightUpLeg,
            leftLeg,
            rightLeg,
            rightArm,
            rightForeArm,
            leftArm,
            leftForeArm
          });
        };

        // 1. 4 SEATED CRANE OPERATORS INSIDE TRANSPARENT CRANE CABINS
        craneRigs.forEach((rig, cIdx) => {
          spawnHuman({
            role: "SEATED_OPERATOR",
            suitColor: cIdx % 2 === 0 ? "#2563eb" : "#ea580c",
            jointColor: "#0f172a",
            helmetColor: "#facc15",
            parent: rig.cabInteriorGroup,
            pA: new THREE.Vector3(0, 0.1, -0.18),
            fixedYaw: 0,
            scale: 0.96,
            offset: cIdx * 1.4,
            addShadow: false
          });
        });

        // 2. DEDICATED QUAY CRANE SIGNALMAN / BANKSMAN (Mengarahkan Truk & Kait Spreader Crane!)
        spawnHuman({
          role: "QUAY_SIGNALMAN",
          suitColor: "#84cc16", // High-vis neon lime-yellow rigger vest!
          jointColor: "#0f172a",
          helmetColor: "#f8fafc",
          hasSignalBatons: true,
          parent: scene,
          pA: new THREE.Vector3(-4.0, APRON_Y, 11.15),
          scale: 1.06,
          offset: 0.5
        });

        // 3. 2 DEDICATED DECK HATCH SIGNALMEN ON MV. ARIMBI BARUNA (Mengarahkan Muatan Masuk & Turun ke Palka!)
        // Aft Hatch Signalman (directs Crane #1 & #2 into Hold #1 & #2)
        spawnHuman({
          role: "HOLD_SIGNALMAN",
          holdZone: [0, 1],
          suitColor: "#facc15", // High-vis yellow-gold hatchman suit!
          jointColor: "#1e293b",
          helmetColor: "#ef4444", // Red signalman helmet
          hasSignalBatons: true,
          parent: vesselGroup,
          pA: new THREE.Vector3(-6.2, DECK_H + 0.1, -5.2),
          scale: 1.05,
          offset: 1.8
        });

        // Forward Hatch Signalman (directs Crane #3 & #4 into Hold #3 & #4)
        spawnHuman({
          role: "HOLD_SIGNALMAN",
          holdZone: [2, 3],
          suitColor: "#facc15",
          jointColor: "#1e293b",
          helmetColor: "#ef4444",
          hasSignalBatons: true,
          parent: vesselGroup,
          pA: new THREE.Vector3(17.8, DECK_H + 0.1, -5.2),
          scale: 1.05,
          offset: 3.4
        });

        // 4. VESSEL OFFICERS & PATROLLING CREW ON MV. ARIMBI BARUNA
        spawnHuman({
          role: "STANDING",
          suitColor: "#f8fafc",
          jointColor: "#0f172a",
          helmetColor: null,
          parent: bridgeGroup,
          pA: new THREE.Vector3(0.05, BRIDGE_FLOOR_Y + 0.12, -0.4),
          fixedYaw: Math.PI / 2,
          scale: 1.0,
          offset: 1.2,
          addShadow: false
        });
        spawnHuman({
          role: "STANDING",
          suitColor: "#f8fafc",
          jointColor: "#1e293b",
          helmetColor: null,
          parent: bridgeGroup,
          pA: new THREE.Vector3(0.05, BRIDGE_FLOOR_Y + 0.12, 2.3),
          fixedYaw: Math.PI / 2,
          scale: 1.0,
          offset: 3.1,
          addShadow: false
        });
        spawnHuman({
          role: "PATROL",
          suitColor: "#f8fafc",
          jointColor: "#0f172a",
          helmetColor: "#f8fafc",
          parent: bridgeGroup,
          pA: new THREE.Vector3(-2.3, BRIDGE_FLOOR_Y + 0.12, -7.6),
          pB: new THREE.Vector3(-2.3, BRIDGE_FLOOR_Y + 0.12, 7.6),
          look: new THREE.Vector3(10.0, BRIDGE_FLOOR_Y + 0.12, 0),
          scale: 1.0,
          cycle: 28,
          offset: 2.0,
          addShadow: false
        });
        spawnHuman({
          role: "PATROL",
          suitColor: "#ea580c",
          jointColor: "#1e293b",
          helmetColor: "#f8fafc",
          parent: vesselGroup,
          pA: new THREE.Vector3(-16.0, DECK_H + 0.1, 6.0),
          pB: new THREE.Vector3(20.0, DECK_H + 0.1, 6.0),
          look: new THREE.Vector3(4.5, DECK_H + 0.1, 0),
          cycle: 34,
          offset: 0.0
        });
        spawnHuman({
          role: "PATROL",
          suitColor: "#f97316",
          jointColor: "#1e293b",
          helmetColor: "#facc15",
          parent: vesselGroup,
          pA: new THREE.Vector3(-18.0, DECK_H + 0.1, -6.3),
          pB: new THREE.Vector3(12.0, DECK_H + 0.1, -6.3),
          look: new THREE.Vector3(-1.5, DECK_H + 0.1, 0),
          cycle: 32,
          offset: 9.0
        });

        // 5. TUGBOAT CAPTAIN & DECKHANDS ON TB. BAHTERA PERKASA
        spawnHuman({
          role: "STANDING",
          suitColor: "#f8fafc",
          jointColor: "#0f172a",
          helmetColor: null,
          parent: tugGroup,
          pA: new THREE.Vector3(0, TUG_WH_FLOOR_Y + 0.08, 1.15),
          fixedYaw: 0,
          scale: 0.98,
          offset: 2.5,
          addShadow: false
        });
        spawnHuman({
          role: "STANDING",
          suitColor: "#ea580c",
          jointColor: "#1e293b",
          helmetColor: "#facc15",
          parent: tugGroup,
          pA: new THREE.Vector3(-1.35, 2.32, 3.35),
          fixedYaw: 0.25,
          scale: 1.0,
          offset: 5.1
        });
        spawnHuman({
          role: "PATROL",
          suitColor: "#f97316",
          jointColor: "#1e293b",
          helmetColor: "#f8fafc",
          parent: tugGroup,
          pA: new THREE.Vector3(-1.75, 2.32, -4.4),
          pB: new THREE.Vector3(1.75, 2.32, -4.4),
          look: new THREE.Vector3(0, 2.32, -2.5),
          scale: 1.0,
          cycle: 16,
          offset: 1.0
        });

        // 6. SHORE WAREHOUSE SUPERVISOR & TRUCK PARKING DISPATCHER / DRIVER
        spawnHuman({
          role: "PATROL",
          suitColor: "#2563eb",
          jointColor: "#0f172a",
          helmetColor: "#facc15",
          parent: scene,
          pA: new THREE.Vector3(WH_X - 4.5, APRON_Y, -30.0),
          pB: new THREE.Vector3(WH_X - 1.2, APRON_Y, -30.0),
          look: new THREE.Vector3(FORKLIFT_X, APRON_Y, WAREHOUSE_BAY_Z),
          cycle: 18,
          offset: 0.0
        });
        spawnHuman({
          role: "PATROL",
          suitColor: "#0284c7",
          jointColor: "#0f172a",
          helmetColor: "#facc15",
          parent: scene,
          pA: new THREE.Vector3(17.2, APRON_Y + 0.22, -5.4),
          pB: new THREE.Vector3(20.4, APRON_Y + 0.22, -5.4),
          look: new THREE.Vector3(15.0, APRON_Y, -12.0),
          cycle: 17,
          offset: 4.0
        });

        setCrewLoaded(true);
      },
      undefined,
      () => {}
    );

    const setHumanMoveState = (
      h: PortHuman,
      state: "IDLE" | "WALK",
      walkRate = 1.0
    ) => {
      if (h.walkAction) h.walkAction.timeScale = walkRate;
      if (h.currentState === state) return;
      h.currentState = state;
      const from = state === "WALK" ? h.idleAction : h.walkAction;
      const to = state === "WALK" ? h.walkAction : h.idleAction;
      if (to) to.reset().fadeIn(0.32).play();
      if (from) from.fadeOut(0.32);
    };

    const _qEuler = new THREE.Euler();
    const _qTarget = new THREE.Quaternion();
    const applySmoothSignalGesture = (
      h: PortHuman,
      gesture: SignalGesture,
      elapsed: number,
      dt: number
    ) => {
      const wantSignal = gesture !== "NONE" && h.currentState === "IDLE" ? 1 : 0;
      h.signalWeight = THREE.MathUtils.lerp(
        h.signalWeight,
        wantSignal,
        Math.min(1, dt * 5.5)
      );
      if (
        h.signalWeight < 0.01 ||
        !h.rightArm ||
        !h.rightForeArm ||
        !h.leftArm ||
        !h.leftForeArm
      ) {
        return;
      }

      const w = h.signalWeight;
      // Verified Xbot Mixamo T-Pose Bone Axes:
      // RightArm extends along -X: rz > 0 lowers arm, rz < 0 raises arm above shoulder, ry > 0 swings forward (+Z).
      // LeftArm  extends along +X: rz < 0 lowers arm, rz > 0 raises arm above shoulder, ry < 0 swings forward (+Z).
      let rArmZ = 1.1;
      let rArmY = 0.1;
      let rForeY = 0.15;
      let rForeZ = 0.0;

      let lArmZ = -1.1;
      let lArmY = -0.1;
      let lForeY = -0.15;
      let lForeZ = 0.0;

      if (gesture === "BECKON_TRUCK") {
        // Waving incoming semi-truck smoothly toward the yellow stop mark
        const wave = Math.sin(elapsed * 4.6);
        rArmZ = -0.25 + wave * 0.18;
        rArmY = 0.42;
        rForeZ = -0.55 - wave * 0.32;
        lArmZ = 0.35;
        lArmY = -0.35;
        lForeY = -0.5;
      } else if (gesture === "STOP_HOLD") {
        // Crisp two-arm raised marshalling STOP / HOLD signal
        rArmZ = -0.45;
        rArmY = 0.35;
        rForeZ = -0.82;
        lArmZ = 0.45;
        lArmY = -0.35;
        lForeZ = 0.82;
      } else if (gesture === "HOIST_UP") {
        // Classic maritime crane "HOIST UP" signal: right arm high, forearm rotating overhead!
        rArmZ = -0.52;
        rArmY = 0.32 + Math.cos(elapsed * 5.4) * 0.16;
        rForeZ = -0.92 + Math.sin(elapsed * 5.4) * 0.22;
        lArmZ = -0.95;
        lArmY = -0.15;
      } else if (gesture === "SWING_INTO_HOLD") {
        // Directing crane boom to slew/luff inward over the open cargo hold ("Masukkan!")
        const sweep = Math.sin(elapsed * 3.8);
        rArmZ = -0.15;
        rArmY = 0.48 + sweep * 0.28;
        rForeY = 0.55 + sweep * 0.25;
        lArmZ = 0.12;
        lArmY = -0.55;
        lForeY = -0.2;
      } else if (gesture === "LOWER_HOOK") {
        // Guiding spreader / cargo crate smoothly DOWN into trailer or deep into open cargo hold ("Turunkan!")
        const pump = Math.sin(elapsed * 4.0);
        rArmZ = 0.18 + pump * 0.24;
        rArmY = 0.56;
        rForeY = 0.42;
        rForeZ = 0.22 + pump * 0.18;

        lArmZ = -0.18 - pump * 0.24;
        lArmY = -0.56;
        lForeY = -0.42;
        lForeZ = -0.22 - pump * 0.18;
      }

      const slerpBone = (
        bone: THREE.Object3D,
        rx: number,
        ry: number,
        rz: number
      ) => {
        _qEuler.set(rx, ry, rz, "XYZ");
        _qTarget.setFromEuler(_qEuler);
        bone.quaternion.slerp(_qTarget, w);
      };

      slerpBone(h.rightArm, 0, rArmY, rArmZ);
      slerpBone(h.rightForeArm, 0, rForeY, rForeZ);
      slerpBone(h.leftArm, 0, lArmY, lArmZ);
      slerpBone(h.leftForeArm, 0, lForeY, lForeZ);
    };

    applyAtmosphere(simRef.current.timeOfDay);
    simRef.current.timeOfDayDirty = false;

    // ==========================================================================
    // CONTINUOUS AUTONOMOUS SIMULATION LOOP (NO FIXED CYCLE!)
    // ==========================================================================
    const clock = new THREE.Clock();
    let animFrameId = 0;
    let lastTelemetryPush = 0;
    let nextCraneRoundRobin = 0;

    const vTipWorld = new THREE.Vector3();
    const vGantryWorld = new THREE.Vector3();
    const vRamBaseWorld = new THREE.Vector3();
    const vRamAttWorld = new THREE.Vector3();
    const vKingpinWorld = new THREE.Vector3();
    const vHitchDir = new THREE.Vector3();
    const vTruckPos = new THREE.Vector3();
    const vOtherPos = new THREE.Vector3();
    const vCrateWorld = new THREE.Vector3();
    const vCamGoalPos = new THREE.Vector3();
    const vCamGoalTarget = new THREE.Vector3();

    const QUAY_OUTREACH = VESSEL_Z - QUAY_BAY_Z; // 16.3 m
    const ELEV_QUAY = Math.acos((QUAY_OUTREACH - 0.35) / BOOM_LEN);
    const ELEV_HOLD = Math.acos((6.0 - 0.35) / BOOM_LEN);
    const SLEW_QUAY = Math.PI;
    const SLEW_HOLD = Math.PI / 2;
    const TRAILER_CRATE_TOP_Y = APRON_Y + 1.38 + 0.81;
    const LATCH_HOOK_Y = TRAILER_CRATE_TOP_Y + 1.1;
    const SAFE_CLEAR_HOOK_Y = 17.2;
    const DEEP_HOLD_HOOK_Y = 4.45;

    const pickFreeCrane = (): number | null => {
      for (let k = 0; k < 4; k++) {
        const idx = (nextCraneRoundRobin + k) % 4;
        if (
          craneRigs[idx].phase === "IDLE" &&
          craneRigs[idx].reservedByTruck === null
        ) {
          nextCraneRoundRobin = (idx + 1) % 4;
          return idx;
        }
      }
      // Fallback: any crane not currently reserved by another truck
      for (let k = 0; k < 4; k++) {
        const idx = (nextCraneRoundRobin + k) % 4;
        if (craneRigs[idx].reservedByTruck === null) {
          nextCraneRoundRobin = (idx + 1) % 4;
          return idx;
        }
      }
      return null;
    };

    const animate = () => {
      animFrameId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      if (simRef.current.timeOfDayDirty) {
        applyAtmosphere(simRef.current.timeOfDay);
        simRef.current.timeOfDayDirty = false;
      }

      water.material.uniforms.time.value += dt * 0.62;
      if (sky.material.uniforms.time) {
        sky.material.uniforms.time.value = elapsed;
      }

      roofTurbines.forEach((tb) => {
        tb.rotation.y = elapsed * 4.0;
      });
      vesselGroup.position.y = Math.sin(elapsed * 0.78) * 0.055;
      vesselGroup.rotation.z = Math.sin(elapsed * 0.58) * 0.004;
      radarScanner.rotation.y = elapsed * 2.0;
      bronzeProp.rotation.x = elapsed * 2.8;

      // ======================================================================
      // 1. UPDATE 3 AUTONOMOUS TRUCKS + WAREHOUSE FORKLIFT + PARKING STALLS
      // ======================================================================
      let warehouseDoorOpen = 0;
      let forkliftExtend = 0;
      let forkliftHigh = false;
      let showWarehousePickupCrate = false;

      const warehouseBusyBy = trucks.find(
        (t) =>
          t.mode === "LOADING_WAREHOUSE" ||
          (t.intent.visitWarehouse &&
            t.s > 35.0 &&
            t.s < 56.0 &&
            t.mode === "CRUISING")
      );

      trucks.forEach((tr) => {
        tr.strobeMat.emissiveIntensity =
          tr.mode === "PARKED_RESTING"
            ? 0.25 + Math.sin(elapsed * 2.5 + tr.id) * 0.15
            : 0.6 + (Math.sin(elapsed * 9.5 + tr.id * 2.1) > 0 ? 1.9 : 0.1);

        if (tr.mode === "PARKED_RESTING") {
          tr.speedMps = 0;
          tr.timer += dt;
          // Check if rest finished AND North merge zone around Warehouse is clear
          const mergeClear = !trucks.some(
            (other) =>
              other.id !== tr.id &&
              other.s > 8.0 &&
              other.s < 54.0 &&
              other.intent.useParkingStall === null
          );
          if (tr.timer >= tr.restDuration && mergeClear) {
            tr.hasRestedThisLap = true;
            tr.mode = "CRUISING";
            tr.timer = 0;
            tr.tripsSincePark = 0;
            tr.intent.visitWarehouse = !tr.hasCargo;
          }
        } else if (tr.mode === "LOADING_WAREHOUSE") {
          tr.speedMps = 0;
          tr.timer += dt;
          const totalLoadSec = 7.4;
          const u = Math.min(1, tr.timer / totalLoadSec);

          warehouseDoorOpen = Math.max(
            warehouseDoorOpen,
            smoother01(span01(u, 0.0, 0.18)) *
              (1 - smoother01(span01(u, 0.82, 1.0)))
          );
          if (u < 0.56) {
            forkliftExtend = smoother01(span01(u, 0.1, 0.52));
            forkliftHigh = true;
            showWarehousePickupCrate = u >= 0.08;
          } else {
            if (!tr.hasCargo) {
              tr.hasCargo = true;
              tr.cargoCrate.visible = true;
            }
            forkliftExtend = 1 - smoother01(span01(u, 0.58, 0.92));
            forkliftHigh = false;
          }

          if (tr.timer >= totalLoadSec) {
            if (tr.intent.targetCrane === null) {
              const c = pickFreeCrane();
              if (c !== null) {
                tr.intent.targetCrane = c;
                craneRigs[c].reservedByTruck = tr.id;
              }
            }
            tr.mode = "CRUISING";
            tr.timer = 0;
          }
        } else if (tr.mode === "UNLOADING_QUAY") {
          tr.speedMps = 0;
          tr.timer += dt;
          // Truck waits cleanly at Quay until Crane lifts cargo safely clear!
          const cIdx = tr.intent.targetCrane;
          if (cIdx !== null) {
            const cRig = craneRigs[cIdx];
            if (cRig.phase === "IDLE") {
              cRig.phase = "SLEW_TO_TRUCK";
              cRig.phaseTimer = 0;
            }
            // As soon as crane enters SWING_TO_HOLD (cargo hoisted clear!), Quay Signalman waves truck off!
            // Keep targetCrane set briefly while driving out so S-curve exit merge stays 100% smooth!
            if (
              !tr.hasCargo &&
              (cRig.phase === "SWING_TO_HOLD" ||
                cRig.phase === "LOWER_INTO_HOLD" ||
                cRig.phase === "RISE_FROM_HOLD")
            ) {
              cRig.reservedByTruck = null;
              tr.tripsSincePark += 1;
              tr.mode = "CRUISING";
              tr.timer = 0;
            }
          } else {
            tr.mode = "CRUISING";
          }
        } else {
          // CRUISING mode: clear completed pocket intents once exit S-curves are passed!
          if (tr.intent.useParkingStall !== null && tr.hasRestedThisLap && tr.s > 35.0) {
            parkingOccupied[tr.intent.useParkingStall] = null;
            tr.intent.useParkingStall = null;
          }
          if (tr.intent.visitWarehouse && tr.s > 60.0) {
            tr.intent.visitWarehouse = false;
          }
          if (!tr.hasCargo && tr.intent.targetCrane !== null) {
            const exitEndS = southStartS + craneStopLocalS[tr.intent.targetCrane] + 11.2;
            if (tr.s > exitEndS) {
              tr.intent.targetCrane = null;
            }
          }

          let targetSpeed = tr.maxCruiseMps;
          let distToStop = 999;

          // A. Check upcoming Parking Stall stop
          if (
            tr.intent.useParkingStall !== null &&
            !tr.hasRestedThisLap &&
            tr.s < PARKING_STOP_S + 0.35
          ) {
            distToStop = Math.max(0, PARKING_STOP_S - tr.s);
            if (distToStop < 0.18) {
              tr.s = PARKING_STOP_S;
              tr.speedMps = 0;
              tr.hasRestedThisLap = true;
              tr.mode = "PARKED_RESTING";
              tr.timer = 0;
              tr.restDuration = 10 + ((tr.id * 4 + Math.floor(elapsed)) % 8);
              return;
            }
          }

          // B. Check upcoming Warehouse Canopy stop (or wait before turnout if warehouse busy!)
          if (
            tr.intent.visitWarehouse &&
            !tr.hasCargo &&
            tr.intent.useParkingStall === null &&
            tr.s < WAREHOUSE_STOP_S + 0.35
          ) {
            if (warehouseBusyBy && warehouseBusyBy.id !== tr.id && tr.s < 34.0) {
              distToStop = Math.min(distToStop, Math.max(0, 32.5 - tr.s));
            } else {
              const dWh = Math.max(0, WAREHOUSE_STOP_S - tr.s);
              distToStop = Math.min(distToStop, dWh);
              if (dWh < 0.18) {
                tr.s = WAREHOUSE_STOP_S;
                tr.speedMps = 0;
                tr.mode = "LOADING_WAREHOUSE";
                tr.timer = 0;
                return;
              }
            }
          }

          // C. Pre-slew assigned crane as truck approaches Quay!
          if (tr.hasCargo && tr.intent.targetCrane === null) {
            const c = pickFreeCrane();
            if (c !== null) {
              tr.intent.targetCrane = c;
              craneRigs[c].reservedByTruck = tr.id;
            }
          }
          if (tr.hasCargo && tr.intent.targetCrane !== null) {
            const cIdx = tr.intent.targetCrane;
            const stopS = southStartS + craneStopLocalS[cIdx];
            if (tr.s > stopS - 28.0 && tr.s < stopS + 0.5) {
              if (craneRigs[cIdx].phase === "IDLE") {
                craneRigs[cIdx].phase = "SLEW_TO_TRUCK";
                craneRigs[cIdx].phaseTimer = 0;
              }
            }
            if (tr.s < stopS + 0.35 && tr.s > southStartS - 12.0) {
              const dQuay = Math.max(0, stopS - tr.s);
              distToStop = Math.min(distToStop, dQuay);
              if (dQuay < 0.18) {
                tr.s = stopS;
                tr.speedMps = 0;
                tr.mode = "UNLOADING_QUAY";
                tr.timer = 0;
                return;
              }
            }
          }

          // D. Smooth 3D proximity spacing so trucks NEVER collide on shared lanes
          sampleTruckPath(tr.s, tr.intent, craneStopLocalS, APRON_Y, vTruckPos);
          for (const other of trucks) {
            if (other.id === tr.id) continue;
            // Only check trucks that are on a similar lateral lane (within 2.8m Z or on curves)
            sampleTruckPath(
              other.s,
              other.intent,
              craneStopLocalS,
              APRON_Y,
              vOtherPos
            );
            let dsAhead = other.s - tr.s;
            if (dsAhead < 0) dsAhead += OVAL_TOTAL_LEN;
            if (dsAhead > 0 && dsAhead < 24.0) {
              const worldGap = vTruckPos.distanceTo(vOtherPos);
              // Check if they share the active lane (not tucked into separate parking/bay pockets)
              const zDiff = Math.abs(vTruckPos.z - vOtherPos.z);
              const onCurve =
                tr.s > OVAL_STRAIGHT_LEN - 4 &&
                (tr.s < southStartS + 4 || tr.s > southStartS + OVAL_STRAIGHT_LEN - 4);
              if (zDiff < 2.9 || onCurve || worldGap < 15.5) {
                const safeGap = Math.max(0, dsAhead - 15.8);
                distToStop = Math.min(distToStop, safeGap);
              }
            }
          }

          // Smooth kinematic braking curve: v = sqrt(2 * a * d)
          if (distToStop < 28.0) {
            targetSpeed = Math.min(
              targetSpeed,
              Math.sqrt(2 * 2.6 * Math.max(0, distToStop))
            );
            if (distToStop < 0.25) targetSpeed = 0;
          }

          // Reduce speed gently on semicircles for realistic heavy-truck cornering
          const onTurn =
            (tr.s > OVAL_STRAIGHT_LEN - 5 && tr.s < southStartS + 3) ||
            tr.s > southStartS + OVAL_STRAIGHT_LEN - 5;
          if (onTurn) {
            targetSpeed = Math.min(targetSpeed, 6.4);
          }

          const accelRate = targetSpeed < tr.speedMps ? 4.8 : 2.6;
          if (tr.speedMps < targetSpeed) {
            tr.speedMps = Math.min(targetSpeed, tr.speedMps + accelRate * dt);
          } else {
            tr.speedMps = Math.max(targetSpeed, tr.speedMps - accelRate * dt);
          }

          const prevS = tr.s;
          tr.s += tr.speedMps * dt;

          // Lap wraparound at East Semicircle exit (x = +34, z = -22.5): decide whether to park or load!
          if (tr.s >= OVAL_TOTAL_LEN) {
            tr.s -= OVAL_TOTAL_LEN;
            tr.hasRestedThisLap = false;
            tr.intent.useParkingStall = null;

            if (!tr.hasCargo) {
              // Free-running autonomous parking decision: if another truck is active & a stall is open!
              const freeStall =
                parkingOccupied[0] === null
                  ? 0
                  : parkingOccupied[1] === null
                  ? 1
                  : null;
              const currentlyParkedCount =
                (parkingOccupied[0] !== null ? 1 : 0) +
                (parkingOccupied[1] !== null ? 1 : 0);

              if (
                freeStall !== null &&
                currentlyParkedCount === 0 &&
                tr.tripsSincePark >= 1
              ) {
                parkingOccupied[freeStall] = tr.id;
                tr.intent.useParkingStall = freeStall;
                tr.intent.visitWarehouse = true;
              } else {
                tr.intent.visitWarehouse = true;
              }
            } else {
              tr.intent.visitWarehouse = false;
            }
          }
          void prevS;
        }
      });

      // Update Warehouse Door, Forklift & Pickup Crate
      shutterDoor.scale.y = Math.max(0.08, 1 - warehouseDoorOpen * 0.88);
      shutterDoor.position.y = 2.65 + (1 - shutterDoor.scale.y) * 2.55;
      const flZ = THREE.MathUtils.lerp(-34.0, -28.55, forkliftExtend);
      forkliftGroup.position.set(FORKLIFT_X, APRON_Y, flZ);
      forkCarriage.position.y = THREE.MathUtils.lerp(
        forkCarriage.position.y,
        forkliftHigh ? 1.42 : 0.82,
        Math.min(1, dt * 8)
      );

      warehousePickupCrate.visible = showWarehousePickupCrate;
      if (showWarehousePickupCrate) {
        warehousePickupCrate.position.set(
          FORKLIFT_X,
          APRON_Y + 1.38 + 0.81,
          THREE.MathUtils.lerp(-32.2, WAREHOUSE_BAY_Z, forkliftExtend)
        );
        warehousePickupCrate.rotation.set(0, -Math.PI / 2, 0);
      }

      // Position All 3 Articulated Trucks + Fifth-Wheel Hitch Physics + Brake Lights
      trucks.forEach((tr) => {
        tr.prevTractorPos.copy(tr.tractorGroup.position);
        const { yaw, curvature } = sampleTruckPath(
          tr.s,
          tr.intent,
          craneStopLocalS,
          APRON_Y,
          vTruckPos
        );
        tr.tractorGroup.position.copy(vTruckPos);
        tr.tractorGroup.rotation.y = yaw;

        const distMoved = tr.initialized
          ? tr.tractorGroup.position.distanceTo(tr.prevTractorPos)
          : 0;

        // Brake lights glow brightly when stopped or decelerating
        const isBraking = tr.speedMps < 1.2;
        tr.brakeLightMat.emissiveIntensity = isBraking ? 2.4 : 0.55;

        const steerAngle =
          distMoved > 0.0001
            ? THREE.MathUtils.clamp(Math.atan(curvature * 3.8), -0.52, 0.52)
            : 0;
        tr.steerPivots.forEach((sp) => {
          sp.rotation.y = THREE.MathUtils.lerp(sp.rotation.y, steerAngle, 0.22);
        });

        const yawRate = shortestAngleDiff(tr.prevYaw, yaw);
        tr.prevYaw = yaw;
        const targetCabRoll = THREE.MathUtils.clamp(-yawRate * 1.4, -0.04, 0.04);
        tr.cabSuspensionGroup.rotation.z = THREE.MathUtils.lerp(
          tr.cabSuspensionGroup.rotation.z,
          targetCabRoll,
          0.14
        );

        tr.tractorGroup.updateMatrixWorld(true);
        tr.kingpinNode.getWorldPosition(vKingpinWorld);

        if (!tr.initialized || distMoved > 6.0) {
          tr.trailerAxlePos.set(
            vKingpinWorld.x - Math.sin(yaw) * TRAILER_WHEELBASE,
            APRON_Y,
            vKingpinWorld.z - Math.cos(yaw) * TRAILER_WHEELBASE
          );
          tr.initialized = true;
        } else if (distMoved > 0.00005) {
          vHitchDir.set(
            vKingpinWorld.x - tr.trailerAxlePos.x,
            0,
            vKingpinWorld.z - tr.trailerAxlePos.z
          );
          if (vHitchDir.lengthSq() > 0.0001) vHitchDir.normalize();
          else vHitchDir.set(Math.sin(yaw), 0, Math.cos(yaw));

          tr.trailerAxlePos.set(
            vKingpinWorld.x - vHitchDir.x * TRAILER_WHEELBASE,
            APRON_Y,
            vKingpinWorld.z - vHitchDir.z * TRAILER_WHEELBASE
          );
        }

        const trailerYaw = Math.atan2(
          vKingpinWorld.x - tr.trailerAxlePos.x,
          vKingpinWorld.z - tr.trailerAxlePos.z
        );
        tr.trailerGroup.position.set(vKingpinWorld.x, APRON_Y, vKingpinWorld.z);
        tr.trailerGroup.rotation.y = trailerYaw;
        tr.trailerGroup.updateMatrixWorld(true);

        if (distMoved > 0.0001 && distMoved < 5.0) {
          tr.allWheelSpinners.forEach((w) => {
            w.rotation.x += distMoved / 0.51;
          });
        }

        if (tr.hasCargo) {
          tr.cargoCrate.visible = true;
          vCrateWorld.set(0, 1.38 + 0.81, CRATE_TRAILER_LOCAL_Z);
          tr.trailerGroup.localToWorld(vCrateWorld);
          tr.cargoCrate.position.copy(vCrateWorld);
          tr.cargoCrate.rotation.set(0, tr.trailerGroup.rotation.y, 0);
        } else {
          tr.cargoCrate.visible = false;
        }
      });

      // ======================================================================
      // 2. UPDATE 4 AUTONOMOUS DECK CRANES (INDEPENDENT STATE MACHINES!)
      // ======================================================================
      vesselGroup.updateMatrixWorld(true);

      craneRigs.forEach((rig) => {
        rig.phaseTimer += dt;
        let showSlings = false;
        let carryingCrate = false;

        if (rig.phase === "IDLE") {
          const idleSlew =
            SLEW_HOLD + Math.sin(elapsed * 0.25 + rig.idx * 1.7) * 0.08;
          const idleElev = 1.12 + Math.cos(elapsed * 0.22 + rig.idx) * 0.025;
          rig.slew = THREE.MathUtils.lerp(rig.slew, idleSlew, dt * 1.8);
          rig.elev = THREE.MathUtils.lerp(rig.elev, idleElev, dt * 1.8);
          rig.hookY = THREE.MathUtils.lerp(rig.hookY, 16.5, dt * 2.0);
          rig.sway = THREE.MathUtils.lerp(rig.sway, 0, dt * 3.0);
          rig.transferredCrate.visible = false;
        } else if (rig.phase === "SLEW_TO_TRUCK") {
          const t = smoother01(Math.min(1, rig.phaseTimer / 3.4));
          rig.slew = THREE.MathUtils.lerp(rig.slew, SLEW_QUAY, Math.min(1, dt * 2.4 + t * 0.15));
          rig.elev = THREE.MathUtils.lerp(rig.elev, ELEV_QUAY, Math.min(1, dt * 2.4 + t * 0.15));
          rig.hookY = THREE.MathUtils.lerp(rig.hookY, 16.2, dt * 3.0);

          // Wait until truck is actually parked at this crane's quay bay!
          const parkedTruck = trucks.find(
            (tr) =>
              tr.mode === "UNLOADING_QUAY" &&
              tr.intent.targetCrane === rig.idx &&
              tr.hasCargo
          );
          if (
            parkedTruck &&
            Math.abs(shortestAngleDiff(rig.slew, SLEW_QUAY)) < 0.04 &&
            Math.abs(rig.elev - ELEV_QUAY) < 0.04
          ) {
            rig.slew = SLEW_QUAY;
            rig.elev = ELEV_QUAY;
            rig.phase = "LOWER_TO_TRUCK";
            rig.phaseTimer = 0;
          }
        } else if (rig.phase === "LOWER_TO_TRUCK") {
          const u = smoother01(Math.min(1, rig.phaseTimer / 2.8));
          rig.slew = SLEW_QUAY;
          rig.elev = ELEV_QUAY;
          rig.hookY = THREE.MathUtils.lerp(16.2, LATCH_HOOK_Y, u);
          showSlings = u > 0.72;
          if (rig.phaseTimer >= 2.8) {
            rig.phase = "LATCHING";
            rig.phaseTimer = 0;
          }
        } else if (rig.phase === "LATCHING") {
          rig.slew = SLEW_QUAY;
          rig.elev = ELEV_QUAY;
          rig.hookY = LATCH_HOOK_Y;
          showSlings = true;
          if (rig.phaseTimer >= 1.1) {
            const parkedTruck = trucks.find(
              (tr) =>
                tr.mode === "UNLOADING_QUAY" && tr.intent.targetCrane === rig.idx
            );
            if (parkedTruck) {
              parkedTruck.hasCargo = false;
              parkedTruck.cargoCrate.visible = false;
            }
            rig.phase = "HOIST_FROM_TRUCK";
            rig.phaseTimer = 0;
          }
        } else if (rig.phase === "HOIST_FROM_TRUCK") {
          const u = smoother01(Math.min(1, rig.phaseTimer / 2.9));
          rig.slew = SLEW_QUAY;
          rig.elev = ELEV_QUAY;
          rig.hookY = THREE.MathUtils.lerp(LATCH_HOOK_Y, SAFE_CLEAR_HOOK_Y, u);
          showSlings = true;
          carryingCrate = true;
          rig.sway = Math.sin(u * Math.PI) * 0.02;
          if (rig.phaseTimer >= 2.9) {
            rig.phase = "SWING_TO_HOLD";
            rig.phaseTimer = 0;
          }
        } else if (rig.phase === "SWING_TO_HOLD") {
          // Truck can already depart freely while crane swings cargo over ship rail to open Hold!
          const u = smoother01(Math.min(1, rig.phaseTimer / 4.4));
          rig.slew = THREE.MathUtils.lerp(SLEW_QUAY, SLEW_HOLD, u);
          rig.elev = THREE.MathUtils.lerp(ELEV_QUAY, ELEV_HOLD, u);
          rig.hookY = SAFE_CLEAR_HOOK_Y;
          showSlings = true;
          carryingCrate = true;
          rig.sway = Math.sin(u * Math.PI) * 0.035;
          if (rig.phaseTimer >= 4.4) {
            rig.phase = "LOWER_INTO_HOLD";
            rig.phaseTimer = 0;
          }
        } else if (rig.phase === "LOWER_INTO_HOLD") {
          const u = smoother01(Math.min(1, rig.phaseTimer / 3.8));
          rig.slew = SLEW_HOLD;
          rig.elev = ELEV_HOLD;
          rig.hookY = THREE.MathUtils.lerp(SAFE_CLEAR_HOOK_Y, DEEP_HOLD_HOOK_Y, u);
          showSlings = true;
          carryingCrate = true;
          rig.sway = (1 - u) * 0.015;
          if (rig.phaseTimer >= 3.8) {
            rig.phase = "RELEASE_IN_HOLD";
            rig.phaseTimer = 0;
            setCompletedCount((c) => c + 1);
          }
        } else if (rig.phase === "RELEASE_IN_HOLD") {
          rig.slew = SLEW_HOLD;
          rig.elev = ELEV_HOLD;
          rig.hookY = DEEP_HOLD_HOOK_Y;
          const settle = smoother01(Math.min(1, rig.phaseTimer / 1.1));
          rig.transferredCrate.visible = settle < 0.96;
          rig.transferredCrate.position.set(
            VESSEL_X + HOLD_LOCAL_X[rig.idx],
            THREE.MathUtils.lerp(
              DEEP_HOLD_HOOK_Y - 1.85,
              HOLD_FLOOR_Y + 0.9 + vesselGroup.position.y,
              settle
            ),
            VESSEL_Z
          );
          rig.transferredCrate.rotation.set(0, Math.PI, 0);
          if (rig.phaseTimer >= 1.15) {
            rig.transferredCrate.visible = false;
            rig.phase = "RISE_FROM_HOLD";
            rig.phaseTimer = 0;
          }
        } else if (rig.phase === "RISE_FROM_HOLD") {
          const u = smoother01(Math.min(1, rig.phaseTimer / 2.6));
          rig.slew = SLEW_HOLD;
          rig.elev = THREE.MathUtils.lerp(ELEV_HOLD, 1.12, u);
          rig.hookY = THREE.MathUtils.lerp(DEEP_HOLD_HOOK_Y, 16.5, u);
          rig.sway = 0;
          if (rig.phaseTimer >= 2.6) {
            rig.phase = "IDLE";
            rig.phaseTimer = 0;
          }
        }

        rig.turret.rotation.y = rig.slew;
        rig.boomPivot.rotation.x = -rig.elev;
        rig.turret.updateMatrixWorld(true);

        rig.boomTip.getWorldPosition(vTipWorld);
        rig.gantryTop.getWorldPosition(vGantryWorld);
        orientCylinderBetween(rig.toppingWire, vGantryWorld, vTipWorld, 0.042);

        rig.ramBase.getWorldPosition(vRamBaseWorld);
        rig.ramAttach.getWorldPosition(vRamAttWorld);
        orientCylinderBetween(rig.luffingRam, vRamBaseWorld, vRamAttWorld, 0.11);

        rig.hookGroup.position.set(vTipWorld.x, rig.hookY, vTipWorld.z);
        rig.hookGroup.rotation.set(0, rig.slew, rig.sway);

        const vHookTop = vGantryWorld.set(
          vTipWorld.x,
          rig.hookY + 0.4,
          vTipWorld.z
        );
        orientCylinderBetween(rig.hoistCable, vTipWorld, vHookTop, 0.048);

        rig.slingMeshes.forEach((s) => {
          s.visible = showSlings;
        });

        if (carryingCrate) {
          rig.transferredCrate.visible = true;
          rig.transferredCrate.position.set(
            rig.hookGroup.position.x,
            rig.hookGroup.position.y - 1.85,
            rig.hookGroup.position.z
          );
          rig.transferredCrate.rotation.set(
            0,
            rig.hookGroup.rotation.y + Math.PI / 2,
            rig.sway
          );
        } else if (rig.phase !== "RELEASE_IN_HOLD") {
          rig.transferredCrate.visible = false;
        }
      });

      // ======================================================================
      // 3. UPDATE ALL PERSONNEL + QUAY & HOLD CRANE SIGNALMEN!
      // ======================================================================
      let activeSignalText = "Siaga Dermaga & Palka";

      humans.forEach((h) => {
        if (h.role === "SEATED_OPERATOR") {
          h.mixer.update(dt * 0.85);
          if (h.hipsBone) h.hipsBone.position.y = 58;
          if (h.leftUpLeg) h.leftUpLeg.rotation.set(-1.42, 0.08, 0);
          if (h.rightUpLeg) h.rightUpLeg.rotation.set(-1.42, -0.08, 0);
          if (h.leftLeg) h.leftLeg.rotation.set(1.42, 0, 0);
          if (h.rightLeg) h.rightLeg.rotation.set(1.42, 0, 0);
          return;
        }

        if (h.role === "STANDING") {
          setHumanMoveState(h, "IDLE");
          h.mixer.update(dt * 0.92);
          return;
        }

        // A. QUAY CRANE SIGNALMAN: walks along quay walkway to active crane & guides truck/spreader!
        if (h.role === "QUAY_SIGNALMAN") {
          const activeQuayCrane =
            craneRigs.find(
              (c) =>
                c.phase === "LOWER_TO_TRUCK" ||
                c.phase === "LATCHING" ||
                c.phase === "HOIST_FROM_TRUCK" ||
                c.phase === "SLEW_TO_TRUCK"
            ) ||
            craneRigs.find((c) => c.reservedByTruck !== null) ||
            craneRigs[1];

          const targetX = activeQuayCrane.worldX + 2.8;
          const targetZ = 11.15;
          const dx = targetX - h.root.position.x;
          const dz = targetZ - h.root.position.z;
          const dist = Math.hypot(dx, dz);

          let gesture: SignalGesture = "NONE";
          let desiredYaw = h.root.rotation.y;

          if (dist > 0.35) {
            const step = Math.min(dist, 2.35 * dt);
            h.root.position.x += (dx / dist) * step;
            h.root.position.z += (dz / dist) * step;
            desiredYaw = Math.atan2(dx, dz);
            setHumanMoveState(h, "WALK", 1.15);
          } else {
            setHumanMoveState(h, "IDLE");
            if (activeQuayCrane.phase === "SLEW_TO_TRUCK") {
              // Face incoming truck (-X/+Z) and wave marshalling batons!
              desiredYaw = -Math.PI * 0.72;
              gesture = "BECKON_TRUCK";
              activeSignalText = `Mengarahkan Parkir Truk (Crane #${activeQuayCrane.idx + 1})`;
            } else if (activeQuayCrane.phase === "LOWER_TO_TRUCK") {
              // Face toward Crane Cabin & Spreader, signaling LOWER HOOK!
              desiredYaw = Math.atan2(
                activeQuayCrane.worldX - h.root.position.x,
                VESSEL_Z - h.root.position.z
              );
              gesture = "LOWER_HOOK";
              activeSignalText = `Isyarat Turunkan Spreader (Crane #${activeQuayCrane.idx + 1})`;
            } else if (activeQuayCrane.phase === "LATCHING") {
              desiredYaw = Math.atan2(-2.2, QUAY_BAY_Z - h.root.position.z);
              gesture = "STOP_HOLD";
              activeSignalText = `Kunci Sling Muatan (Crane #${activeQuayCrane.idx + 1})`;
            } else if (activeQuayCrane.phase === "HOIST_FROM_TRUCK") {
              desiredYaw = Math.atan2(
                activeQuayCrane.worldX - h.root.position.x,
                VESSEL_Z - h.root.position.z
              );
              gesture = "HOIST_UP";
              activeSignalText = `Isyarat Angkat Kargo (Crane #${activeQuayCrane.idx + 1})`;
            } else {
              desiredYaw = Math.PI; // Watch quay traffic
            }
          }

          h.root.rotation.y +=
            shortestAngleDiff(h.root.rotation.y, desiredYaw) *
            Math.min(1, dt * 6.5);
          h.mixer.update(dt);
          applySmoothSignalGesture(h, gesture, elapsed, dt);
          return;
        }

        // B. DECK HATCH SIGNALMAN: stands on vessel deck beside open cargo hold, directing swing & deep lower!
        if (h.role === "HOLD_SIGNALMAN" && h.holdZone) {
          const [cA, cB] = h.holdZone;
          const activeHoldCrane = [craneRigs[cA], craneRigs[cB]].find(
            (c) =>
              c.phase === "SWING_TO_HOLD" ||
              c.phase === "LOWER_INTO_HOLD" ||
              c.phase === "RELEASE_IN_HOLD" ||
              c.phase === "RISE_FROM_HOLD"
          );

          const focusIdx = activeHoldCrane ? activeHoldCrane.idx : cA;
          // Walk along Port Walkway (z = -5.15) right up to the active Hold's coaming edge!
          const targetLocalX = HOLD_LOCAL_X[focusIdx] - 4.15;
          const targetLocalZ = -5.1;
          const dx = targetLocalX - h.root.position.x;
          const dz = targetLocalZ - h.root.position.z;
          const dist = Math.hypot(dx, dz);

          let gesture: SignalGesture = "NONE";
          let desiredYaw = Math.PI / 2;

          if (dist > 0.3) {
            const step = Math.min(dist, 2.0 * dt);
            h.root.position.x += (dx / dist) * step;
            h.root.position.z += (dz / dist) * step;
            desiredYaw = Math.atan2(dx, dz);
            setHumanMoveState(h, "WALK", 1.05);
          } else {
            setHumanMoveState(h, "IDLE");
            if (activeHoldCrane?.phase === "SWING_TO_HOLD") {
              // Face toward Crane Cabin & swinging load, gesturing "Masukkan ke atas Palka!"
              desiredYaw = Math.atan2(
                CRANE_LOCAL_X[focusIdx] - h.root.position.x,
                0 - h.root.position.z
              );
              gesture = "SWING_INTO_HOLD";
              activeSignalText = `Isyarat Masukkan ke Palka #${focusIdx + 1}`;
            } else if (activeHoldCrane?.phase === "LOWER_INTO_HOLD") {
              // Face straight into Open Cargo Hold, gesturing two-arm "Turunkan ke Dasar Palka!"
              desiredYaw = Math.atan2(
                HOLD_LOCAL_X[focusIdx] - h.root.position.x,
                0 - h.root.position.z
              );
              gesture = "LOWER_HOOK";
              activeSignalText = `Isyarat Turunkan ke Dasar Palka #${focusIdx + 1}`;
            } else if (activeHoldCrane?.phase === "RELEASE_IN_HOLD") {
              desiredYaw = Math.atan2(
                HOLD_LOCAL_X[focusIdx] - h.root.position.x,
                0 - h.root.position.z
              );
              gesture = "STOP_HOLD";
              activeSignalText = `Peti Tiba di Dasar Palka #${focusIdx + 1}`;
            } else if (activeHoldCrane?.phase === "RISE_FROM_HOLD") {
              desiredYaw = Math.atan2(
                HOLD_LOCAL_X[focusIdx] - h.root.position.x,
                0 - h.root.position.z
              );
              gesture = "HOIST_UP";
            } else {
              desiredYaw = Math.atan2(
                HOLD_LOCAL_X[focusIdx] - h.root.position.x,
                0 - h.root.position.z
              );
            }
          }

          h.root.rotation.y +=
            shortestAngleDiff(h.root.rotation.y, desiredYaw) *
            Math.min(1, dt * 6.0);
          h.mixer.update(dt);
          applySmoothSignalGesture(h, gesture, elapsed, dt);
          return;
        }

        // C. PATROL CREW (Smooth walk A -> idle -> walk B -> idle)
        const cPhase =
          ((elapsed + h.phaseOffset) % h.cycleDuration) / h.cycleDuration;
        const segDist = h.pointA.distanceTo(h.pointB);
        const walkDurationSec = 0.32 * h.cycleDuration;
        const avgWalkSpeed = segDist / Math.max(0.1, walkDurationSec);

        let targetYaw = h.root.rotation.y;

        if (cPhase < 0.32) {
          const wt = smoother01(cPhase / 0.32);
          h.root.position.lerpVectors(h.pointA, h.pointB, wt);
          targetYaw = Math.atan2(
            h.pointB.x - h.pointA.x,
            h.pointB.z - h.pointA.z
          );
          setHumanMoveState(
            h,
            "WALK",
            THREE.MathUtils.clamp(avgWalkSpeed / 1.45, 0.72, 1.15)
          );
        } else if (cPhase < 0.5) {
          h.root.position.copy(h.pointB);
          targetYaw = Math.atan2(
            h.lookAtPoint.x - h.root.position.x,
            h.lookAtPoint.z - h.root.position.z
          );
          setHumanMoveState(h, "IDLE");
        } else if (cPhase < 0.82) {
          const wt = smoother01((cPhase - 0.5) / 0.32);
          h.root.position.lerpVectors(h.pointB, h.pointA, wt);
          targetYaw = Math.atan2(
            h.pointA.x - h.pointB.x,
            h.pointA.z - h.pointB.z
          );
          setHumanMoveState(
            h,
            "WALK",
            THREE.MathUtils.clamp(avgWalkSpeed / 1.45, 0.72, 1.15)
          );
        } else {
          h.root.position.copy(h.pointA);
          targetYaw = Math.atan2(
            h.lookAtPoint.x - h.root.position.x,
            h.lookAtPoint.z - h.root.position.z
          );
          setHumanMoveState(h, "IDLE");
        }

        const dyaw = shortestAngleDiff(h.root.rotation.y, targetYaw);
        h.root.rotation.y += dyaw * Math.min(1, dt * 6.0);
        h.mixer.update(dt);
      });

      // Calm Harbour Assist Tugboat
      tugGroup.position.set(
        TUG_BASE_X + Math.sin(elapsed * 0.45) * 0.18,
        Math.sin(elapsed * 1.4 + 0.8) * 0.1,
        TUG_BASE_Z + Math.cos(elapsed * 0.55) * 0.15
      );
      tugGroup.rotation.y = Math.PI + Math.sin(elapsed * 0.4) * 0.025;
      tugGroup.rotation.z = Math.sin(elapsed * 1.25) * 0.024;
      tugGroup.rotation.x = Math.cos(elapsed * 1.05) * 0.018;
      wakeMat.opacity = 0.45 + Math.sin(elapsed * 4.2) * 0.12;

      smokePuffs.forEach((sp, sIdx) => {
        sp.age += dt;
        if (sp.age > 3.6) sp.age = 0;
        const life = sp.age / 3.6;
        if (sp.source === "SHIP") {
          sp.mesh.position.set(
            VESSEL_X - 35.8 - life * 4.2,
            DECK_H + 15.6 + life * 6.2 + vesselGroup.position.y,
            VESSEL_Z + Math.sin(elapsed + sIdx) * 0.4 * life
          );
          sp.mesh.scale.setScalar(0.75 + life * 2.4);
          sp.mat.opacity = (1 - life) * 0.18;
        } else {
          sp.mesh.position.set(
            tugGroup.position.x + (sIdx % 2 === 0 ? -1.2 : 1.2),
            tugGroup.position.y + 7.1 + life * 4.0,
            tugGroup.position.z + 1.7 + life * 2.2
          );
          sp.mesh.scale.setScalar(0.4 + life * 1.5);
          sp.mat.opacity = (1 - life) * 0.15;
        }
      });

      // Camera Presets
      const activeActionCrane =
        craneRigs.find((c) => c.phase !== "IDLE") || craneRigs[1];
      const focusCraneX = activeActionCrane.worldX;
      const focusHoldWorldX = VESSEL_X + HOLD_LOCAL_X[activeActionCrane.idx];

      const preset = simRef.current.cameraPreset;
      if (preset === "TRUCK") {
        const targetTr = trucks[simRef.current.followTruckIdx % trucks.length];
        const tp = targetTr.tractorGroup.position;
        vCamGoalTarget.set(tp.x, tp.y + 2.0, tp.z);
        vCamGoalPos.set(tp.x - 14.5, tp.y + 10.2, tp.z + 16.5);
        camera.position.lerp(vCamGoalPos, 0.06);
        controls.target.lerp(vCamGoalTarget, 0.085);
      } else if (simRef.current.presetJustChanged) {
        if (preset === "OVERVIEW") {
          vCamGoalPos.set(-58, 37, 68);
          vCamGoalTarget.set(2, 5.5, 2);
        } else if (preset === "PARKING_WAREHOUSE") {
          vCamGoalPos.set(24, 17.5, 14);
          vCamGoalTarget.set(4, 4.2, -18);
        } else if (preset === "SIGNAL_HOLDS") {
          vCamGoalPos.set(focusCraneX - 11.5, 17.5, VESSEL_Z - 16.0);
          vCamGoalTarget.set(focusHoldWorldX - 2.0, 5.5, VESSEL_Z - 2.0);
        } else if (preset === "BRIDGE_DECK") {
          vCamGoalPos.set(VESSEL_X - 16.5, 19.2, VESSEL_Z - 14.5);
          vCamGoalTarget.set(VESSEL_X - 30.2, 15.2, VESSEL_Z);
        } else if (preset === "TUGBOAT") {
          vCamGoalPos.set(TUG_BASE_X + 12.5, 9.2, TUG_BASE_Z - 8.5);
          vCamGoalTarget.set(TUG_BASE_X, 5.2, TUG_BASE_Z + 0.5);
        }
        camera.position.lerp(vCamGoalPos, 0.075);
        controls.target.lerp(vCamGoalTarget, 0.075);
        if (camera.position.distanceTo(vCamGoalPos) < 0.45) {
          simRef.current.presetJustChanged = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (elapsed - lastTelemetryPush > 0.2) {
        lastTelemetryPush = elapsed;
        const parkedCount = trucks.filter(
          (t) => t.mode === "PARKED_RESTING"
        ).length;
        const activeCranesCount = craneRigs.filter(
          (c) => c.phase !== "IDLE"
        ).length;
        setTelemetry({
          movingTrucks: trucks.length - parkedCount,
          parkedTrucks: parkedCount,
          activeCranes: activeCranesCount,
          signalStatus: activeSignalText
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
    });
    resizeObserver.observe(container);

    return () => {
      isDisposed = true;
      cancelAnimationFrame(animFrameId);
      resizeObserver.disconnect();
      controls.removeEventListener("start", onUserControlStart);
      controls.dispose();
      humans.forEach((h) => h.mixer.stopAllAction());
      if (currentEnvRT) currentEnvRT.dispose();
      pmremGenerator.dispose();
      oceanNormals.dispose();
      concreteTex.map.dispose();
      concreteTex.bump.dispose();
      roadStripeTex.dispose();
      vesselPaintTex.dispose();
      tugPaintTex.dispose();
      corrugatedBump.dispose();
      contactAOTex.dispose();
      aeroFairingGeo.dispose();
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
      className="flex-1 flex flex-col p-4 sm:p-5 gap-3.5 overflow-hidden bg-slate-950 text-slate-100 font-sans min-h-0 select-none"
    >
      {/* Top Executive Header */}
      <div className="shrink-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 rounded-2xl px-5 py-3 shadow-lg">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
              <ShieldCheck className="w-3 h-3 text-indigo-400" />
              Super Admin Exclusive | Continuous Autonomous Simulation
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <Users className="w-2.5 h-2.5" />
              {crewLoaded
                ? "17 Kru & Juru Isyarat Crane Aktif Nonstop"
                : "Memuat Kru & Juru Isyarat 3D..."}
            </span>
          </div>
          <h1 className="text-base sm:text-lg font-black tracking-tight uppercase font-mono text-white flex items-center gap-2">
            <Ship className="w-5 h-5 text-sky-400" />
            <span>Simulasi 3D Operasional Pelabuhan &amp; Pengiriman Kapal</span>
          </h1>
          <p className="text-xs text-slate-400">
            Berjalan bebas tanpa siklus: 3 truk semi-trailer bergantian memuat di gudang, membongkar di dermaga, dan beristirahat di <strong className="text-sky-300">Area Parkir Armada</strong> dengan arahan langsung <strong className="text-amber-300">Juru Isyarat Crane &amp; Palka</strong>.
          </p>
        </div>

        {/* Atmosphere & Fullscreen Controls */}
        <div className="flex flex-wrap items-center gap-2">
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

      {/* Full-Height 3D Viewport Container (Zero Bottom Cycle Bar!) */}
      <div className="relative flex-1 min-h-[540px] rounded-3xl overflow-hidden border border-slate-800 shadow-2xl bg-slate-900">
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
              { id: "PARKING_WAREHOUSE", label: "Parkir & Gudang", icon: Warehouse },
              {
                id: "TRUCK",
                label:
                  cameraPreset === "TRUCK"
                    ? `Ikuti Truk #${followTruckIdx + 1}`
                    : "Ikuti Truk",
                icon: Truck
              },
              { id: "SIGNAL_HOLDS", label: "Juru Isyarat & Palka", icon: Eye },
              { id: "BRIDGE_DECK", label: "Anjungan & Vessel", icon: Anchor },
              { id: "TUGBOAT", label: "Tug Boat & Kru", icon: Ship }
            ] as const
          ).map((cam) => {
            const Icon = cam.icon;
            const active = cameraPreset === cam.id;
            return (
              <button
                key={cam.id}
                type="button"
                onClick={() => {
                  if (cam.id === "TRUCK" && cameraPreset === "TRUCK") {
                    setFollowTruckIdx((prev) => (prev + 1) % 3);
                  } else {
                    setCameraPreset(cam.id);
                  }
                }}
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

        {/* Top-Right Live Port Status HUD */}
        <div className="hidden sm:flex absolute top-4 right-4 z-10 flex-col gap-2 bg-slate-950/75 backdrop-blur-md p-3.5 rounded-2xl border border-slate-800/90 shadow-xl w-72 font-mono">
          <div className="flex items-center justify-between text-[10px] text-slate-400 uppercase font-bold border-b border-slate-800 pb-1.5">
            <span className="flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5 text-emerald-400" />
              Live Port Operations
            </span>
            <span className="text-emerald-400">NONSTOP LIVE</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="bg-slate-900/90 rounded-xl p-2 border border-slate-800/80">
              <span className="text-[9px] text-slate-400 block">ARMADA TRUK</span>
              <strong className="text-sky-300 text-xs">
                {telemetry.movingTrucks} Jalan | {telemetry.parkedTrucks} Parkir
              </strong>
            </div>
            <div className="bg-slate-900/90 rounded-xl p-2 border border-slate-800/80">
              <span className="text-[9px] text-slate-400 block">MASUK PALKA</span>
              <strong className="text-emerald-300 text-xs">
                {completedCount} Koli
              </strong>
            </div>
            <div className="col-span-2 bg-slate-900/90 rounded-xl p-2 border border-slate-800/80">
              <span className="text-[9px] text-slate-400 block">
                CRANE AKTIF ({telemetry.activeCranes}/4) | KOMANDO ISYARAT
              </span>
              <strong className="text-amber-300 text-[11px] block truncate">
                {telemetry.signalStatus}
              </strong>
            </div>
          </div>
        </div>

        {/* Mouse Interaction Hint */}
        <div className="hidden lg:flex absolute bottom-4 right-4 z-10 items-center gap-2 bg-slate-950/70 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-800 text-[10px] font-mono text-slate-400">
          <Box className="w-3.5 h-3.5 text-sky-400" />
          <span>Klik Kiri: Putar Bebas 360° | Scroll: Zoom | Klik Kanan: Geser</span>
        </div>
      </div>
    </div>
  );
}
