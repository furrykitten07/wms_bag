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
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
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
  Users,
  Eye
} from "lucide-react";

type CameraPreset =
  | "OVERVIEW"
  | "WAREHOUSE"
  | "TRUCK"
  | "HOLDS_CABIN"
  | "BRIDGE_DECK"
  | "TUGBOAT";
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
    label: "1. Side-Loading Kanopi Gudang Merak",
    shortLabel: "Muat Gudang",
    desc: "Truk berhenti lurus di bawah kanopi drive-through; forklift memuat peti dari samping.",
    range: [0, 0.13]
  },
  {
    id: 2,
    label: "2. Melaju di Jalur Oval Pelabuhan",
    shortLabel: "Transit Truk",
    desc: "Semi-trailer berbelok halus mengikuti tikungan radius lebar menuju dermaga kapal.",
    range: [0.13, 0.38]
  },
  {
    id: 3,
    label: "3. Operator Crane Menurunkan Spreader",
    shortLabel: "Kait Crane",
    desc: "Operator di dalam kabin kaca menurunkan spreader hook tepat mengait peti di atas trailer.",
    range: [0.38, 0.49]
  },
  {
    id: 4,
    label: "4. Hoisting Tegak & Swing ke Palka Terbuka",
    shortLabel: "Hoist & Swing",
    desc: "Peti diangkat melewati pagar kapal lalu diputar mulus ke atas ruang palka terbuka.",
    range: [0.49, 0.70]
  },
  {
    id: 5,
    label: "5. Masuk ke Dasar Ruang Palka Vessel",
    shortLabel: "Masuk Palka",
    desc: "Peti diturunkan jauh ke dalam ruang palka berlampu bersama tumpukan kargo kapal.",
    range: [0.70, 0.84]
  },
  {
    id: 6,
    label: "6. Sirkulasi Oval Kembali ke Gudang",
    shortLabel: "Loop Kembali",
    desc: "Semi-trailer memutari tikungan timur kembali lurus ke kanopi Gudang Merak tanpa putus.",
    range: [0.84, 1.0]
  }
];

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function smoother01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
}

function subProgress(p: number, start: number, end: number): number {
  if (p <= start) return 0;
  if (p >= end) return 1;
  return (p - start) / (end - start);
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

// ============================================================================
// EXACT ANALYTICAL STADIUM OVAL TRACK GEOMETRY
// ============================================================================
const OVAL_HALF_STRAIGHT = 28.0;
const OVAL_STRAIGHT_LEN = OVAL_HALF_STRAIGHT * 2; // 56.0 m
const OVAL_RADIUS = 14.5;
const OVAL_CENTER_Z = -8.5;
const OVAL_NORTH_Z = OVAL_CENTER_Z - OVAL_RADIUS; // -23.0
const OVAL_SOUTH_Z = OVAL_CENTER_Z + OVAL_RADIUS; // +6.0
const OVAL_ARC_LEN = Math.PI * OVAL_RADIUS; // 45.55309 m
const OVAL_TOTAL_LEN = OVAL_STRAIGHT_LEN * 2 + OVAL_ARC_LEN * 2; // 203.10618 m

const WAREHOUSE_TRACTOR_STOP_X = -2.25;
const OVAL_START_OFFSET = OVAL_HALF_STRAIGHT - WAREHOUSE_TRACTOR_STOP_X; // 30.25 m

function sampleOvalTrack(
  distFromWarehouseStop: number,
  outPos: THREE.Vector3,
  yLevel: number
): { yaw: number; curvature: number } {
  let d = (distFromWarehouseStop + OVAL_START_OFFSET) % OVAL_TOTAL_LEN;
  if (d < 0) d += OVAL_TOTAL_LEN;

  if (d < OVAL_STRAIGHT_LEN) {
    outPos.set(OVAL_HALF_STRAIGHT - d, yLevel, OVAL_NORTH_Z);
    return { yaw: -Math.PI / 2, curvature: 0 };
  }
  d -= OVAL_STRAIGHT_LEN;

  if (d < OVAL_ARC_LEN) {
    const frac = d / OVAL_ARC_LEN;
    const phi = -Math.PI / 2 - frac * Math.PI;
    outPos.set(
      -OVAL_HALF_STRAIGHT + OVAL_RADIUS * Math.cos(phi),
      yLevel,
      OVAL_CENTER_Z + OVAL_RADIUS * Math.sin(phi)
    );
    const vx = Math.sin(phi);
    const vz = -Math.cos(phi);
    const edgeSoft =
      Math.sin(Math.min(1, frac * 8) * Math.PI * 0.5) *
      Math.sin(Math.min(1, (1 - frac) * 8) * Math.PI * 0.5);
    return { yaw: Math.atan2(vx, vz), curvature: (1 / OVAL_RADIUS) * edgeSoft };
  }
  d -= OVAL_ARC_LEN;

  if (d < OVAL_STRAIGHT_LEN) {
    outPos.set(-OVAL_HALF_STRAIGHT + d, yLevel, OVAL_SOUTH_Z);
    return { yaw: Math.PI / 2, curvature: 0 };
  }
  d -= OVAL_STRAIGHT_LEN;

  const frac = d / OVAL_ARC_LEN;
  const phi = Math.PI / 2 - frac * Math.PI;
  outPos.set(
    OVAL_HALF_STRAIGHT + OVAL_RADIUS * Math.cos(phi),
    yLevel,
    OVAL_CENTER_Z + OVAL_RADIUS * Math.sin(phi)
  );
  const vx = Math.sin(phi);
  const vz = -Math.cos(phi);
  const edgeSoft =
    Math.sin(Math.min(1, frac * 8) * Math.PI * 0.5) *
    Math.sin(Math.min(1, (1 - frac) * 8) * Math.PI * 0.5);
  return { yaw: Math.atan2(vx, vz), curvature: (1 / OVAL_RADIUS) * edgeSoft };
}

// ============================================================================
// PROCEDURAL PBR TEXTURES & SEAMLESS SHADER NORMAL MAPS
// ============================================================================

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

function createConcreteApronTextures() {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#bcc6d0";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 6000; i++) {
    const rx = (i * 73) % size;
    const ry = (i * 139) % size;
    const shade = 170 + ((i * 29) % 38);
    ctx.fillStyle = `rgba(${shade},${shade + 3},${shade + 6},0.25)`;
    ctx.fillRect(rx, ry, 2, 2);
  }

  ctx.strokeStyle = "rgba(71,85,105,0.4)";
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

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(16, 8);

  const bump = new THREE.CanvasTexture(canvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(16, 8);

  return { map, bump };
}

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

function createOvalRoadRibbonGeometry(
  roadHalfWidth: number,
  yOffset: number,
  segments = 220
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const dist = (i / segments) * OVAL_TOTAL_LEN;
    const { yaw } = sampleOvalTrack(dist, p, yOffset);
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

function createRoadStripedTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#252e3d";
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 4500; i++) {
    const x = (i * 89) % w;
    const y = (i * 53) % h;
    const v = 30 + ((i * 23) % 30);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.fillStyle = "#eab308";
  ctx.fillRect(10, 0, 6, h);
  ctx.fillRect(w - 16, 0, 6, h);

  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(w / 2 - 3, 24, 6, h * 0.52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

// ============================================================================
// HIGH-DETAIL VESSEL HULL (OPEN CARGO-BAY TOP SO DEEP HOLDS ARE 100% VISIBLE!)
// ============================================================================
function createHighDetailVesselHullGeometry(): THREE.BufferGeometry {
  const numStations = 42;
  const halfProfilePts = 14;
  const ringCount = halfProfilePts * 2 + 1;

  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const stationXs: number[] = [];

  const cBottom = new THREE.Color("#6b1212");
  const cBoot = new THREE.Color("#b91c1c");
  const cPlimsoll = new THREE.Color("#f1f5f9");
  const cTopside = new THREE.Color("#0f1829");
  const cBulwark = new THREE.Color("#1e293b");
  const tmpCol = new THREE.Color();

  for (let i = 0; i < numStations; i++) {
    const t = i / (numStations - 1);
    const x = -40.0 + t * 88.0;
    stationXs.push(x);

    let deckBeam = 7.8;
    let wlBeam = 7.75;
    let keelBeam = 6.35;
    let yKeel = -2.8;
    let yDeck = 4.85;
    let flare = 0.15;

    if (t < 0.17) {
      const s = t / 0.17;
      const easeS = Math.sin(s * Math.PI * 0.5);
      deckBeam = 4.5 + (7.8 - 4.5) * Math.pow(easeS, 0.72);
      wlBeam = 1.6 + (7.75 - 1.6) * Math.pow(easeS, 0.95);
      keelBeam = 0.25 + (6.35 - 0.25) * Math.pow(s, 1.5);
      yKeel = THREE.MathUtils.lerp(0.95, -2.8, smooth01(Math.min(1, s * 1.35)));
      yDeck = 4.85 + Math.pow(1 - s, 2) * 0.55;
      flare = 0.35 * (1 - s);
    } else if (t > 0.68) {
      const b = (t - 0.68) / 0.32;
      const bowEntrance = Math.cos(b * Math.PI * 0.5);
      deckBeam = 7.8 * Math.pow(Math.max(0, bowEntrance), 0.68) + 0.06 * (1 - b);
      wlBeam = 7.75 * Math.pow(Math.max(0, bowEntrance), 1.32);
      keelBeam = 6.35 * Math.pow(Math.max(0, bowEntrance), 1.95);
      yDeck = 4.85 + Math.pow(b, 1.55) * 1.78;
      if (b > 0.86) {
        const tipT = (b - 0.86) / 0.14;
        yKeel = THREE.MathUtils.lerp(-2.5, 1.5, tipT * tipT);
      } else {
        yKeel = THREE.MathUtils.lerp(-2.8, -2.5, b);
      }
      flare = 0.25 + b * 0.85;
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
      uvs.push(t * 10, (j + halfProfilePts) / (ringCount - 1));

      if (py < -0.25) tmpCol.copy(cBottom);
      else if (py < 1.08) tmpCol.copy(cBoot);
      else if (py < 1.26) tmpCol.copy(cPlimsoll);
      else if (py > yDeck - 0.22) tmpCol.copy(cBulwark);
      else tmpCol.copy(cTopside);

      colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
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
  colors.push(cTopside.r, cTopside.g, cTopside.b);
  uvs.push(0, 0.5);
  for (let j = 0; j < ringCount - 1; j++) {
    indices.push(sternCenterIdx, j, j + 1);
  }

  // Cap ONLY Stern Poop Deck (x <= -18.5) and Raised Forecastle Bow Deck (x >= 26.8)
  // Leaving the central cargo bay (-18.5 .. +26.8) completely open so deep cargo holds are unobstructed!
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
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSmoothTugHullGeometry(): THREE.BufferGeometry {
  const numSt = 24;
  const halfPts = 10;
  const ringCount = halfPts * 2 + 1;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const cRed = new THREE.Color("#991b1b");
  const cWhite = new THREE.Color("#f8fafc");
  const cBlack = new THREE.Color("#0f172a");
  const tmp = new THREE.Color();

  for (let i = 0; i < numSt; i++) {
    const t = i / (numSt - 1);
    const z = -7.6 + t * 15.8;

    let halfBeam = 3.45;
    if (t < 0.22) {
      halfBeam =
        3.45 *
        Math.sin((t / 0.22) * Math.PI * 0.5 * 0.88 + 0.12 * Math.PI * 0.5);
    } else if (t > 0.65) {
      const bt = (t - 0.65) / 0.35;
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
      if (py < 0.35) tmp.copy(cRed);
      else if (py > yDeck - 0.22 && py < yDeck - 0.08) tmp.copy(cWhite);
      else tmp.copy(cBlack);
      colors.push(tmp.r, tmp.g, tmp.b);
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
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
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
    new THREE.CylinderGeometry(radius, radius, dist, 6),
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
  const bays = 11;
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

export default function DeliverySimulation3DView() {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState<number>(1);
  const [progress, setProgress] = useState<number>(0.02);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("OVERVIEW");
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>("DAY");
  const [craneSelection, setCraneSelection] = useState<CraneSelection>("AUTO");
  const [completedCount, setCompletedCount] = useState<number>(14);
  const [activeCraneIdx, setActiveCraneIdx] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [crewLoaded, setCrewLoaded] = useState<boolean>(false);
  const [telemetry, setTelemetry] = useState({
    truckSpeedKmh: 0,
    craneSlewDeg: 90,
    craneRadiusM: 6.5,
    hitchAngleDeg: 0
  });

  const simRef = useRef({
    isPlaying: true,
    speed: 1,
    progress: 0.02,
    cameraPreset: "OVERVIEW" as CameraPreset,
    presetJustChanged: true,
    timeOfDay: "DAY" as TimeOfDay,
    timeOfDayDirty: true,
    craneSelection: "AUTO" as CraneSelection,
    primaryCraneIdx: 1,
    secondaryCraneIdx: 3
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
    simRef.current.craneSelection = craneSelection;
    if (craneSelection !== "AUTO") {
      simRef.current.primaryCraneIdx = craneSelection;
      simRef.current.secondaryCraneIdx = (craneSelection + 2) % 4;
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
  // THREE.JS SCENE INITIALIZATION
  // ============================================================================
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 1100;
    const height = container.clientHeight || 640;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2("#cfe4f7", 0.002);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 1600);
    camera.position.set(-56, 38, 68);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance"
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.56;

    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.maxPolarAngle = Math.PI * 0.486;
    controls.minDistance = 5;
    controls.maxDistance = 220;
    controls.target.set(0, 5.5, 4);

    const onUserControlStart = () => {
      simRef.current.presetJustChanged = false;
    };
    controls.addEventListener("start", onUserControlStart);

    // Sky + PMREM Reflections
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
    const waterGeo = new THREE.PlaneGeometry(1400, 1400);
    const water = new Water(waterGeo, {
      textureWidth: 1024,
      textureHeight: 1024,
      waterNormals: oceanNormals,
      sunDirection: new THREE.Vector3(),
      sunColor: 0xffffff,
      waterColor: 0x003b5c,
      distortionScale: 2.4,
      fog: true
    });
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, 0, 140);
    if (water.material.uniforms.size) {
      water.material.uniforms.size.value = 2.4;
    }
    scene.add(water);

    // Lights
    const hemiLight = new THREE.HemisphereLight("#e0f2fe", "#334155", 0.85);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight("#fffbeb", 2.8);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 260;
    const dShadow = 82;
    sunLight.shadow.camera.left = -dShadow;
    sunLight.shadow.camera.right = dShadow;
    sunLight.shadow.camera.top = dShadow;
    sunLight.shadow.camera.bottom = -dShadow;
    sunLight.shadow.bias = -0.0004;
    scene.add(sunLight);

    const portNightLights: THREE.PointLight[] = [];
    const lampEmissiveMats: THREE.MeshStandardMaterial[] = [];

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
          nightGlow: 0
        },
        SUNSET: {
          elevation: 3.2,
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
          sunInt: 0.38,
          hemiInt: 0.32,
          waterColor: "#041626",
          fogColor: "#081224",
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

      const nextEnvRT = pmremGenerator.fromScene(envScene, 0.03);
      if (currentEnvRT) currentEnvRT.dispose();
      currentEnvRT = nextEnvRT;
      scene.environment = nextEnvRT.texture;
      scene.environmentIntensity = mode === "NIGHT" ? 0.5 : 0.92;

      if (mode === "NIGHT") {
        sunLight.position.set(-40, 62, 48);
      } else {
        sunLight.position.copy(sunVec).multiplyScalar(110);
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
    // SHARED MATERIALS & CRYSTAL-CLEAR TRANSPARENT CABIN/BRIDGE GLASS!
    // ==========================================================================
    const APRON_Y = 2.6;
    const QUAY_Z = 14.0;

    const concreteTex = createConcreteApronTextures();
    const roadStripeTex = createRoadStripedTexture();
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

    // True Transparent Architectural/Marine Glass (depthWrite: false so interior crew & consoles are 100% crisp!)
    const clearCabinGlassMat = new THREE.MeshStandardMaterial({
      color: "#bae6fd",
      roughness: 0.06,
      metalness: 0.18,
      transparent: true,
      opacity: 0.24,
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
    const bagTealBlueMat = new THREE.MeshStandardMaterial({
      color: "#0369a1",
      roughness: 0.32,
      metalness: 0.42
    });

    // ==========================================================================
    // PORT APRON, QUAY SEAWALL & STADIUM OVAL TRACK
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
      new THREE.BoxGeometry(175, 6.8, 84),
      concreteApronMat
    );
    mainSlab.position.set(0, APRON_Y - 3.4, QUAY_Z - 42);
    mainSlab.receiveShadow = true;
    landGroup.add(mainSlab);

    const copingMat = new THREE.MeshStandardMaterial({
      color: "#94a3b8",
      roughness: 0.68,
      metalness: 0.12
    });
    const coping = new THREE.Mesh(
      new THREE.BoxGeometry(175, 0.48, 1.5),
      copingMat
    );
    coping.position.set(0, APRON_Y + 0.08, QUAY_Z - 0.75);
    coping.receiveShadow = true;
    coping.castShadow = true;
    landGroup.add(coping);

    const quayStripe = new THREE.Mesh(
      new THREE.BoxGeometry(170, 0.06, 0.3),
      safetyYellowMat
    );
    quayStripe.position.set(0, APRON_Y + 0.33, QUAY_Z - 1.32);
    landGroup.add(quayStripe);

    for (let bx = -56; bx <= 56; bx += 8) {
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

    const ovalRoadGeo = createOvalRoadRibbonGeometry(4.1, APRON_Y + 0.03, 220);
    const ovalRoadMat = new THREE.MeshStandardMaterial({
      map: roadStripeTex,
      roughness: 0.86,
      metalness: 0.08,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1
    });
    const ovalRoadMesh = new THREE.Mesh(ovalRoadGeo, ovalRoadMat);
    ovalRoadMesh.receiveShadow = true;
    landGroup.add(ovalRoadMesh);

    // ==========================================================================
    // DRIVE-THROUGH WAREHOUSE MERAK + SIDE-LOADING FORKLIFT
    // ==========================================================================
    const whGroup = new THREE.Group();
    whGroup.position.set(0, APRON_Y, -39.0);
    scene.add(whGroup);
    addAODecal(whGroup, 0, 0, 2, 42, 24, 0.85);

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

    const whBody = new THREE.Mesh(
      new THREE.BoxGeometry(36, 9.6, 16),
      whCladdingMat
    );
    whBody.position.set(0, 4.8, 0);
    whBody.castShadow = true;
    whBody.receiveShadow = true;
    whGroup.add(whBody);

    const whFascia = new THREE.Mesh(
      new THREE.BoxGeometry(36.5, 1.45, 16.5),
      bagBlueMat
    );
    whFascia.position.set(0, 8.75, 0);
    whGroup.add(whFascia);

    const roofBack = new THREE.Mesh(
      new THREE.BoxGeometry(37.4, 0.32, 9.2),
      whRoofMat
    );
    roofBack.position.set(0, 10.55, -4.1);
    roofBack.rotation.x = 0.2;
    roofBack.castShadow = true;
    whGroup.add(roofBack);

    const roofFront = new THREE.Mesh(
      new THREE.BoxGeometry(37.4, 0.32, 9.2),
      whRoofMat
    );
    roofFront.position.set(0, 10.55, 4.1);
    roofFront.rotation.x = -0.2;
    roofFront.castShadow = true;
    whGroup.add(roofFront);

    const roofTurbines: THREE.Mesh[] = [];
    for (let tx = -12; tx <= 12; tx += 8) {
      const vent = new THREE.Mesh(
        new THREE.CylinderGeometry(0.52, 0.42, 0.65, 14),
        chromeMat
      );
      vent.position.set(tx, 11.75, 0);
      whGroup.add(vent);
      roofTurbines.push(vent);
    }

    const canopyRoof = new THREE.Mesh(
      new THREE.BoxGeometry(22.0, 0.36, 12.6),
      whRoofMat
    );
    canopyRoof.position.set(0, 6.65, 14.2);
    canopyRoof.castShadow = true;
    whGroup.add(canopyRoof);

    const canopyFascia = new THREE.Mesh(
      new THREE.BoxGeometry(22.2, 0.55, 12.8),
      bagBlueMat
    );
    canopyFascia.position.set(0, 6.72, 14.2);
    whGroup.add(canopyFascia);

    for (const cx of [-9.8, 9.8]) {
      const frontPillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.25, 6.6, 12),
        darkSteelMat
      );
      frontPillar.position.set(cx, 3.3, 20.2);
      frontPillar.castShadow = true;
      whGroup.add(frontPillar);

      const baseGuard = new THREE.Mesh(
        new THREE.CylinderGeometry(0.38, 0.42, 0.85, 12),
        safetyYellowMat
      );
      baseGuard.position.set(cx, 0.42, 20.2);
      whGroup.add(baseGuard);
    }

    const whSignTex = createSignTexture(
      "WAREHOUSE MERAK",
      "PT. PELAYARAN BAHTERA ADHIGUNA | DRIVE-THROUGH LOADING BAY",
      "#0f172a",
      "#38bdf8"
    );
    const whSign = new THREE.Mesh(
      new THREE.PlaneGeometry(17.5, 2.75),
      new THREE.MeshBasicMaterial({ map: whSignTex })
    );
    whSign.position.set(0, 8.2, 8.32);
    whGroup.add(whSign);

    const bayCavity = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 5.4, 1.2),
      new THREE.MeshStandardMaterial({
        color: "#1e293b",
        emissive: "#fef3c7",
        emissiveIntensity: 0.28,
        roughness: 0.9
      })
    );
    bayCavity.position.set(2.2, 2.7, 7.55);
    whGroup.add(bayCavity);

    const shutterDoor = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 5.1, 0.16),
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

    const forkliftGroup = new THREE.Group();
    forkliftGroup.position.set(2.2, APRON_Y, -32.2);
    scene.add(forkliftGroup);

    const flBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.42, 1.12, 2.15),
      safetyYellowMat
    );
    flBody.position.set(0, 0.8, -0.3);
    flBody.castShadow = true;
    forkliftGroup.add(flBody);

    const flCounterweight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 0.7, 1.02, 14),
      darkSteelMat
    );
    flCounterweight.position.set(0, 0.76, -1.22);
    forkliftGroup.add(flCounterweight);

    for (const cx of [-0.6, 0.6]) {
      for (const cz of [-0.92, 0.52]) {
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.042, 0.042, 1.32, 8),
          darkSteelMat
        );
        post.position.set(cx, 1.92, cz);
        forkliftGroup.add(post);
      }
    }
    const flRoof = new THREE.Mesh(
      new THREE.BoxGeometry(1.34, 0.08, 1.6),
      darkSteelMat
    );
    flRoof.position.set(0, 2.58, -0.2);
    forkliftGroup.add(flRoof);

    for (const mx of [-0.4, 0.4]) {
      const mast = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 2.75, 0.13),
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
        new THREE.BoxGeometry(0.13, 0.065, 1.35),
        darkSteelMat
      );
      tine.position.set(fx, 0, 0.62);
      forkCarriage.add(tine);
    }
    for (const wx of [-0.66, 0.66]) {
      for (const wz of [-1.0, 0.52]) {
        const fw = new THREE.Mesh(
          new THREE.CylinderGeometry(0.3, 0.3, 0.22, 14),
          rubberMat
        );
        fw.rotation.z = Math.PI / 2;
        fw.position.set(wx, 0.3, wz);
        forkliftGroup.add(fw);
      }
    }

    // Security Gatehouse
    const gateGroup = new THREE.Group();
    gateGroup.position.set(-23.5, APRON_Y, -17.2);
    scene.add(gateGroup);
    addAODecal(gateGroup, 0, 0, 0, 4.8, 4.8, 0.75);

    const booth = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 3.1, 3.0),
      whCladdingMat
    );
    booth.position.set(0, 1.55, 0);
    booth.castShadow = true;
    gateGroup.add(booth);
    const boothRoof = new THREE.Mesh(
      new THREE.BoxGeometry(3.5, 0.3, 3.5),
      bagBlueMat
    );
    boothRoof.position.set(0, 3.2, 0);
    gateGroup.add(boothRoof);

    // Flanking Containers & Light Towers
    const containerPalette = ["#0369a1", "#c2410c", "#047857", "#1d4ed8", "#b91c1c"];
    const flankStacks = [
      { x: -34, z: -38, tiers: 2 },
      { x: -48, z: -38, tiers: 3 },
      { x: 34, z: -38, tiers: 2 },
      { x: 48, z: -38, tiers: 3 },
      { x: -54, z: -12, tiers: 2 },
      { x: 54, z: -12, tiers: 2 }
    ];
    flankStacks.forEach((stack, sIdx) => {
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
      }
    });

    const towerCoords = [
      { x: -46, z: 11.8 },
      { x: 46, z: 11.8 },
      { x: -24, z: -29.0 },
      { x: 24, z: -29.0 }
    ];
    towerCoords.forEach((tc) => {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.34, 17.5, 12),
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

      const head = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.42, 0.95), lampMat);
      head.position.set(tc.x, APRON_Y + 17.6, tc.z);
      landGroup.add(head);

      const pLight = new THREE.PointLight("#fde68a", 0, 62, 1.5);
      pLight.position.set(tc.x, APRON_Y + 17.0, tc.z);
      scene.add(pLight);
      portNightLights.push(pLight);
    });

    // ==========================================================================
    // MV. ARIMBI BARUNA: DEEP OPEN CARGO HOLDS + TRANSPARENT BRIDGE + 4 CRANES
    // ==========================================================================
    const VESSEL_X = 2.0;
    const VESSEL_Z = 24.5;
    const DECK_H = 4.85;
    const HOLD_FLOOR_Y = 1.15; // Deep 3.7m below main deck (5.2m below coaming lip!)
    const CRANE_LOCAL_X = [-19.5, -7.5, 4.5, 16.5];
    const HOLD_LOCAL_X = [-13.5, -1.5, 10.5, 22.5];
    const HOLD_OPEN_W = 6.8; // X opening per hold
    const HOLD_OPEN_D = 8.8; // Z opening per hold
    const BOOM_LEN = 23.2;

    const vesselGroup = new THREE.Group();
    vesselGroup.position.set(VESSEL_X, 0, VESSEL_Z);
    scene.add(vesselGroup);

    const hullVertexMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      bumpMap: concreteTex.bump,
      bumpScale: 0.015,
      roughness: 0.36,
      metalness: 0.5,
      side: THREE.DoubleSide
    });
    const hullRedMat = new THREE.MeshStandardMaterial({
      color: "#881313",
      roughness: 0.46,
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
      roughness: 0.54,
      metalness: 0.32
    });
    const holdBulkheadMat = new THREE.MeshStandardMaterial({
      color: "#cbd5e1",
      bumpMap: corrugatedBump,
      bumpScale: 0.05,
      roughness: 0.58,
      metalness: 0.22
    });
    const holdFloorMat = new THREE.MeshStandardMaterial({
      color: "#334155",
      bumpMap: concreteTex.bump,
      bumpScale: 0.03,
      roughness: 0.78,
      metalness: 0.25
    });
    const superstructureMat = new THREE.MeshStandardMaterial({
      color: "#f8fafc",
      roughness: 0.34,
      metalness: 0.16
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
    const woodCrateMat = new THREE.MeshStandardMaterial({
      color: "#b45309",
      bumpMap: corrugatedBump,
      bumpScale: 0.03,
      roughness: 0.68
    });
    const blueDrumMat = new THREE.MeshStandardMaterial({
      color: "#0284c7",
      roughness: 0.35,
      metalness: 0.45
    });
    const greenDrumMat = new THREE.MeshStandardMaterial({
      color: "#059669",
      roughness: 0.35,
      metalness: 0.45
    });

    const shipHullGeo = createHighDetailVesselHullGeometry();
    const shipHullMesh = new THREE.Mesh(shipHullGeo, hullVertexMat);
    shipHullMesh.castShadow = true;
    shipHullMesh.receiveShadow = true;
    vesselGroup.add(shipHullMesh);

    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(1.5, 20, 16),
      hullRedMat
    );
    bulb.scale.set(2.9, 0.92, 0.82);
    bulb.position.set(46.2, -0.55, 0);
    vesselGroup.add(bulb);

    const rudder = new THREE.Mesh(
      new THREE.BoxGeometry(2.5, 3.2, 0.28),
      hullRedMat
    );
    rudder.position.set(-38.0, -1.0, 0);
    vesselGroup.add(rudder);

    const bronzeProp = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.22, 10, 16),
      craneYellowMat
    );
    bronzeProp.rotation.y = Math.PI / 2;
    bronzeProp.position.set(-36.0, -1.2, 0);
    vesselGroup.add(bronzeProp);

    // 1. CUTOUT GREEN WEATHER DECK AROUND THE 4 DEEP CARGO HOLDS (NO BLOCKING FLOOR!)
    // Port & Starboard Side Deck Walkways (z = -7.65..-4.4 and z = +4.4..+7.65)
    for (const side of [-1, 1]) {
      const sideWalk = new THREE.Mesh(
        new THREE.BoxGeometry(49.5, 0.18, 3.25),
        deckGreenMat
      );
      sideWalk.position.set(4.5, DECK_H, side * 6.02);
      sideWalk.receiveShadow = true;
      vesselGroup.add(sideWalk);
    }

    // Transverse Cross-Deck Strips between the 4 Cargo Hold Openings
    const crossDecks = [
      { x1: -24.0, x2: -16.9 }, // Aft of Hold 1 (Crane #1 foundation)
      { x1: -10.1, x2: -4.9 }, // Between Hold 1 & Hold 2 (Crane #2 foundation)
      { x1: 1.9, x2: 7.1 }, // Between Hold 2 & Hold 3 (Crane #3 foundation)
      { x1: 13.9, x2: 19.1 }, // Between Hold 3 & Hold 4 (Crane #4 foundation)
      { x1: 25.9, x2: 30.2 } // Forward of Hold 4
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

    // Deck Handrails & Pipelines
    for (const side of [-1, 1]) {
      const topRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 58, 8),
        superstructureMat
      );
      topRail.rotation.z = Math.PI / 2;
      topRail.position.set(0, DECK_H + 1.05, side * 7.55);
      vesselGroup.add(topRail);

      const midRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 58, 8),
        superstructureMat
      );
      midRail.rotation.z = Math.PI / 2;
      midRail.position.set(0, DECK_H + 0.58, side * 7.55);
      vesselGroup.add(midRail);

      for (let rx = -28; rx <= 28; rx += 3.5) {
        const stanchion = new THREE.Mesh(
          new THREE.CylinderGeometry(0.035, 0.035, 1.05, 6),
          superstructureMat
        );
        stanchion.position.set(rx, DECK_H + 0.54, side * 7.55);
        vesselGroup.add(stanchion);
      }

      const deckPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.1, 54, 10),
        side === 1 ? hullRedMat : deckGreenMat
      );
      deckPipe.rotation.z = Math.PI / 2;
      deckPipe.position.set(2, DECK_H + 0.22, side * 6.85);
      vesselGroup.add(deckPipe);
    }

    // Forecastle Anchor Windlasses & Mast
    for (const side of [-1, 1]) {
      const windlass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.55, 1.35, 12),
        darkSteelMat
      );
      windlass.rotation.x = Math.PI / 2;
      windlass.position.set(37.5, DECK_H + 1.2, side * 1.9);
      vesselGroup.add(windlass);

      const anchorFluke = new THREE.Mesh(
        new THREE.BoxGeometry(1.35, 1.55, 0.28),
        darkSteelMat
      );
      anchorFluke.position.set(42.2, 3.88, side * 3.22);
      anchorFluke.rotation.y = side * 0.42;
      anchorFluke.rotation.z = -0.35;
      vesselGroup.add(anchorFluke);
    }

    const foreMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.28, 9.2, 10),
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
      const h = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 6), ropeMat);
      orientCylinderBetween(h, p1, p2, 0.055);
      scene.add(h);
    };
    addHawser(
      new THREE.Vector3(VESSEL_X - 31, 5.08, VESSEL_Z - 7.1),
      new THREE.Vector3(-32, APRON_Y + 0.66, QUAY_Z - 0.7)
    );
    addHawser(
      new THREE.Vector3(VESSEL_X + 35, 5.58, VESSEL_Z - 4.9),
      new THREE.Vector3(40, APRON_Y + 0.66, QUAY_Z - 0.7)
    );

    // ==========================================================================
    // 2. 4 DEEP OPEN CARGO HOLDS WITH RICH VISIBLE INTERIOR CARGO & WORKLIGHTS!
    // ==========================================================================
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

      const wallH = DECK_H + 1.5 - HOLD_FLOOR_Y; // 5.2m deep vertical walls!
      const wallCenterY = HOLD_FLOOR_Y + wallH * 0.5;

      // Tank-top deep steel hold floor (y = 1.15)
      const tankTop = new THREE.Mesh(
        new THREE.BoxGeometry(HOLD_OPEN_W + 0.4, 0.2, HOLD_OPEN_D + 0.4),
        holdFloorMat
      );
      tankTop.position.set(0, HOLD_FLOOR_Y, 0);
      tankTop.receiveShadow = true;
      holdGroup.add(tankTop);

      // Yellow safety bay markings on hold floor
      const bayBorder = new THREE.Mesh(
        new THREE.RingGeometry(2.4, 2.55, 4),
        new THREE.MeshBasicMaterial({ color: "#facc15", side: THREE.DoubleSide })
      );
      bayBorder.rotation.x = -Math.PI / 2;
      bayBorder.rotation.z = Math.PI / 4;
      bayBorder.position.set(0, HOLD_FLOOR_Y + 0.12, 0);
      holdGroup.add(bayBorder);

      // 4 Bright Corrugated Interior Bulkhead Walls + Exterior Maroon Coaming Walls
      for (const side of [-1, 1]) {
        // Port/Starboard interior wall
        const sideWallIn = new THREE.Mesh(
          new THREE.BoxGeometry(HOLD_OPEN_W, wallH, 0.18),
          holdBulkheadMat
        );
        sideWallIn.position.set(0, wallCenterY, side * (HOLD_OPEN_D * 0.5));
        sideWallIn.receiveShadow = true;
        holdGroup.add(sideWallIn);

        // Exterior maroon coaming above deck
        const coamingSide = new THREE.Mesh(
          new THREE.BoxGeometry(HOLD_OPEN_W + 0.5, 1.55, 0.26),
          coamingRedMat
        );
        coamingSide.position.set(0, DECK_H + 0.76, side * (HOLD_OPEN_D * 0.5 + 0.14));
        coamingSide.castShadow = true;
        holdGroup.add(coamingSide);

        // Stiffener ribs along exterior coaming
        for (let sx = -2.8; sx <= 2.8; sx += 1.4) {
          const rib = new THREE.Mesh(
            new THREE.BoxGeometry(0.12, 1.45, 0.22),
            coamingRedMat
          );
          rib.position.set(sx, DECK_H + 0.72, side * (HOLD_OPEN_D * 0.5 + 0.28));
          holdGroup.add(rib);
        }

        // Fore/Aft interior bulkhead wall
        const endWallIn = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, wallH, HOLD_OPEN_D),
          holdBulkheadMat
        );
        endWallIn.position.set(side * (HOLD_OPEN_W * 0.5), wallCenterY, 0);
        endWallIn.receiveShadow = true;
        holdGroup.add(endWallIn);

        const coamingEnd = new THREE.Mesh(
          new THREE.BoxGeometry(0.26, 1.55, HOLD_OPEN_D + 0.55),
          coamingRedMat
        );
        coamingEnd.position.set(side * (HOLD_OPEN_W * 0.5 + 0.14), DECK_H + 0.76, 0);
        coamingEnd.castShadow = true;
        holdGroup.add(coamingEnd);
      }

      // Folded Accordion MacGregor Hatch Cover Stowed Upright at Aft Edge (keeps hold 100% open!)
      for (let f = 0; f < 2; f++) {
        const foldedLeaf = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 1.65, HOLD_OPEN_D + 0.2),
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

      // Yellow Vertical Hold Access Ladder descending aft bulkhead!
      for (const lz of [-0.28, 0.28]) {
        const rail = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.03, wallH - 0.2, 6),
          safetyYellowMat
        );
        rail.position.set(-HOLD_OPEN_W * 0.5 + 0.18, wallCenterY, -3.2 + lz);
        holdGroup.add(rail);
      }
      for (let ry = HOLD_FLOOR_Y + 0.4; ry < DECK_H + 1.3; ry += 0.42) {
        const rung = new THREE.Mesh(
          new THREE.CylinderGeometry(0.022, 0.022, 0.56, 6),
          safetyYellowMat
        );
        rung.rotation.x = Math.PI / 2;
        rung.position.set(-HOLD_OPEN_W * 0.5 + 0.18, ry, -3.2);
        holdGroup.add(rung);
      }

      // Dedicated Interior Hold Worklight so stowed cargo shines clearly!
      const holdLight = new THREE.PointLight("#fff7ed", 3.2, 14, 1.3);
      holdLight.position.set(0, DECK_H + 0.6, 0);
      holdGroup.add(holdLight);

      // RICH VISIBLE CARGO STOWED AT THE BOTTOM OF THE HOLD (y = 1.25+)!
      // A. Stacked Wooden PT. BAG Sparepart Crates (Port-Aft quadrant)
      const cratePositions = [
        { x: -1.7, y: HOLD_FLOOR_Y + 0.85, z: -2.1 },
        { x: -1.7, y: HOLD_FLOOR_Y + 2.42, z: -2.1 },
        { x: -1.7, y: HOLD_FLOOR_Y + 0.85, z: 0.2 }
      ];
      cratePositions.forEach((cp) => {
        const cMesh = new THREE.Mesh(
          new THREE.BoxGeometry(2.15, 1.5, 1.75),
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

      // B. Palletized Blue & Green Marine Lube/Chemical Drums (Starboard-Forward quadrant)
      const pallet = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.16, 2.1),
        woodCrateMat
      );
      pallet.position.set(1.75, HOLD_FLOOR_Y + 0.18, 2.1);
      holdGroup.add(pallet);

      for (const dx of [-0.52, 0.52]) {
        for (const dz of [-0.52, 0.52]) {
          const drum = new THREE.Mesh(
            new THREE.CylinderGeometry(0.42, 0.42, 1.22, 14),
            hIdx % 2 === 0 ? blueDrumMat : greenDrumMat
          );
          drum.position.set(1.75 + dx, HOLD_FLOOR_Y + 0.86, 2.1 + dz);
          drum.castShadow = true;
          holdGroup.add(drum);
        }
      }

      // C. Heavy Cylindrical Steel Coils / Engine Liners on Timber Cradles (Forward-Port)
      for (let sc = 0; sc < 2; sc++) {
        const coil = new THREE.Mesh(
          new THREE.TorusGeometry(0.68, 0.36, 12, 20),
          chromeMat
        );
        coil.rotation.y = Math.PI / 2;
        coil.position.set(1.75, HOLD_FLOOR_Y + 1.02, -2.2 + sc * 1.65);
        coil.castShadow = true;
        holdGroup.add(coil);
      }
    });

    // ==========================================================================
    // 3. WALK-IN TRANSPARENT NAVIGATION BRIDGE + CONSOLES ON MV. ARIMBI BARUNA!
    // ==========================================================================
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(-31.2, DECK_H, 0);
    vesselGroup.add(bridgeGroup);

    // Lower 4 Accommodation Tiers
    for (let tier = 0; tier < 4; tier++) {
      const blockW = 9.8 - tier * 1.15;
      const blockD = 12.8 - tier * 0.6;
      const yCenter = 1.25 + tier * 2.45;
      const xCenter = -tier * 0.45;

      const block = new THREE.Mesh(
        new THREE.BoxGeometry(blockW, 2.45, blockD),
        superstructureMat
      );
      block.position.set(xCenter, yCenter, 0);
      block.castShadow = true;
      block.receiveShadow = true;
      bridgeGroup.add(block);

      const walkLip = new THREE.Mesh(
        new THREE.BoxGeometry(blockW + 1.1, 0.16, blockD + 1.1),
        superstructureMat
      );
      walkLip.position.set(xCenter + 0.15, yCenter + 1.22, 0);
      bridgeGroup.add(walkLip);

      // Transparent porthole windows on accommodation tiers too!
      const winBand = new THREE.Mesh(
        new THREE.BoxGeometry(blockW + 0.06, 0.42, blockD + 0.06),
        darkSteelMat
      );
      winBand.position.set(xCenter, yCenter + 0.3, 0);
      bridgeGroup.add(winBand);
    }

    // Hollow See-Through Top Navigation Bridge (y = 9.85 to 12.35, center x = -1.2, widthZ = 16.4)
    const BRIDGE_FLOOR_Y = 9.85;
    const BRIDGE_ROOF_Y = 12.35;

    // Bridge Deck Floor (extends out to Port & Starboard Bridge Wings z = -8.4..+8.4!)
    const bridgeFloor = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 0.22, 17.2),
      new THREE.MeshStandardMaterial({ color: "#475569", roughness: 0.65 })
    );
    bridgeFloor.position.set(-1.2, BRIDGE_FLOOR_Y, 0);
    bridgeFloor.receiveShadow = true;
    bridgeGroup.add(bridgeFloor);

    // Bridge Wing Open Safety Railings (z = -8.5..+8.5)
    for (const side of [-1, 1]) {
      const wingWall = new THREE.Mesh(
        new THREE.BoxGeometry(5.8, 1.05, 0.14),
        superstructureMat
      );
      wingWall.position.set(-1.2, BRIDGE_FLOOR_Y + 0.55, side * 8.5);
      bridgeGroup.add(wingWall);
    }

    // Enclosed Wheelhouse Lower Waist Wall (height = 0.95m, z = -5.8..+5.8)
    const waistFront = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.95, 11.6),
      superstructureMat
    );
    waistFront.position.set(1.65, BRIDGE_FLOOR_Y + 0.52, 0);
    bridgeGroup.add(waistFront);

    for (const side of [-1, 1]) {
      const waistSide = new THREE.Mesh(
        new THREE.BoxGeometry(5.6, 0.95, 0.18),
        superstructureMat
      );
      waistSide.position.set(-1.15, BRIDGE_FLOOR_Y + 0.52, side * 5.8);
      bridgeGroup.add(waistSide);
    }

    // Solid Rear Chartroom Back Wall
    const bridgeBackWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 2.5, 11.6),
      superstructureMat
    );
    bridgeBackWall.position.set(-3.95, BRIDGE_FLOOR_Y + 1.25, 0);
    bridgeGroup.add(bridgeBackWall);

    // Bridge Roof + Sun Visor
    const bridgeRoof = new THREE.Mesh(
      new THREE.BoxGeometry(6.3, 0.28, 12.4),
      superstructureMat
    );
    bridgeRoof.position.set(-1.1, BRIDGE_ROOF_Y, 0);
    bridgeRoof.castShadow = true;
    bridgeGroup.add(bridgeRoof);

    // Thin Window Mullion Pillars around Wheelhouse
    for (let mz = -5.8; mz <= 5.81; mz += 1.933) {
      const mullion = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 1.5, 0.08),
        darkSteelMat
      );
      mullion.position.set(1.65, BRIDGE_FLOOR_Y + 1.72, mz);
      bridgeGroup.add(mullion);
    }

    // CRYSTAL-CLEAR TRANSPARENT BRIDGE WINDOWS (Front + Port + Starboard)!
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

    // Interior Integrated Bridge Navigation Console + Glowing Radar/ECDIS Screens + Helm!
    const navConsole = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.92, 7.6),
      darkSteelMat
    );
    navConsole.position.set(0.95, BRIDGE_FLOOR_Y + 0.5, 0);
    bridgeGroup.add(navConsole);

    for (let sc = -2.7; sc <= 2.75; sc += 1.8) {
      const monitor = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.42, 0.72),
        sc < 0 ? screenGlowGreenMat : screenGlowCyanMat
      );
      monitor.position.set(0.85, BRIDGE_FLOOR_Y + 1.12, sc);
      monitor.rotation.z = 0.35;
      bridgeGroup.add(monitor);
    }

    // Ship's Helm Wheel
    const shipHelm = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.035, 8, 16),
      chromeMat
    );
    shipHelm.rotation.y = Math.PI / 2;
    shipHelm.position.set(0.38, BRIDGE_FLOOR_Y + 1.15, 0);
    bridgeGroup.add(shipHelm);

    // Interior Bridge Warm Instrument Light (makes officers & console glow clearly through glass!)
    const bridgeIntLight = new THREE.PointLight("#e0f2fe", 2.4, 12, 1.2);
    bridgeIntLight.position.set(-0.6, BRIDGE_FLOOR_Y + 2.05, 0);
    bridgeGroup.add(bridgeIntLight);

    // Port Red & Starboard Green Navigation Lamps
    const portNavLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 10),
      new THREE.MeshBasicMaterial({ color: "#ff2a2a" })
    );
    portNavLight.position.set(-1.1, BRIDGE_FLOOR_Y + 1.2, -8.55);
    bridgeGroup.add(portNavLight);

    const stbdNavLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 10),
      new THREE.MeshBasicMaterial({ color: "#22ff66" })
    );
    stbdNavLight.position.set(-1.1, BRIDGE_FLOOR_Y + 1.2, 8.55);
    bridgeGroup.add(stbdNavLight);

    const lifeboatMat = new THREE.MeshStandardMaterial({
      color: "#ea580c",
      roughness: 0.28,
      metalness: 0.2
    });
    for (const side of [-1, 1]) {
      const boat = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.75, 2.9, 8, 14),
        lifeboatMat
      );
      boat.rotation.z = Math.PI / 2;
      boat.position.set(-1.4, 5.8, side * 6.95);
      boat.castShadow = true;
      bridgeGroup.add(boat);

      const radome = new THREE.Mesh(
        new THREE.SphereGeometry(0.68, 16, 14),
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
      new THREE.CylinderGeometry(1.25, 1.82, 5.5, 20),
      bagBlueMat
    );
    funnel.scale.set(1.35, 1, 0.85);
    funnel.castShadow = true;
    funnelGroup.add(funnel);

    const funnelBand = new THREE.Mesh(
      new THREE.CylinderGeometry(1.38, 1.5, 0.9, 20),
      craneYellowMat
    );
    funnelBand.scale.set(1.36, 1, 0.86);
    funnelBand.position.set(0, 0.8, 0);
    funnelGroup.add(funnelBand);

    const radarMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.34, 5.4, 10),
      superstructureMat
    );
    radarMast.position.set(-1.0, 15.0, 0);
    bridgeGroup.add(radarMast);

    const radarScanner = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.26, 3.4),
      craneYellowMat
    );
    radarScanner.position.set(-1.0, 17.55, 0);
    bridgeGroup.add(radarScanner);

    // ==========================================================================
    // 4. 4 OPEN-LATTICE CRANES WITH TRANSPARENT GLASS OPERATOR CABINS!
    // ==========================================================================
    interface CraneRig {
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

      const turret = new THREE.Group();
      turret.position.set(0, 4.45, 0);
      craneBaseGroup.add(turret);

      const house = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 3.25, 3.5),
        craneYellowMat
      );
      house.position.set(0, 1.62, -0.45);
      house.castShadow = true;
      turret.add(house);

      // SEE-THROUGH PANORAMIC GLASS OPERATOR CABIN (Mounted at x = +1.92 on Turret!)
      const cabInteriorGroup = new THREE.Group();
      cabInteriorGroup.position.set(1.92, 0.55, 0.75);
      turret.add(cabInteriorGroup);

      // Cab Floor, Roof & Rear Wall
      const cabFloor = new THREE.Mesh(
        new THREE.BoxGeometry(1.48, 0.12, 2.25),
        darkSteelMat
      );
      cabFloor.position.set(0, 0.06, 0);
      cabInteriorGroup.add(cabFloor);

      const cabRoof = new THREE.Mesh(
        new THREE.BoxGeometry(1.56, 0.14, 2.38),
        superstructureMat
      );
      cabRoof.position.set(0, 2.32, 0.04);
      cabRoof.castShadow = true;
      cabInteriorGroup.add(cabRoof);

      const cabBackWall = new THREE.Mesh(
        new THREE.BoxGeometry(1.48, 2.25, 0.12),
        superstructureMat
      );
      cabBackWall.position.set(0, 1.18, -1.08);
      cabInteriorGroup.add(cabBackWall);

      // Thin Corner Frame Mullions around Glass Cabin
      for (const mx of [-0.7, 0.7]) {
        for (const mz of [-1.05, 1.08]) {
          const post = new THREE.Mesh(
            new THREE.BoxGeometry(0.06, 2.24, 0.06),
            darkSteelMat
          );
          post.position.set(mx, 1.18, mz);
          cabInteriorGroup.add(post);
        }
      }

      // Transparent Glass Front + Outer Side + Inner Side Windows!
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

      // Ergonomic Operator Chair + Dual Joysticks + Glowing LMI Screen Inside Cab!
      const seatBase = new THREE.Mesh(
        new THREE.BoxGeometry(0.58, 0.46, 0.56),
        darkSteelMat
      );
      seatBase.position.set(0, 0.32, -0.22);
      cabInteriorGroup.add(seatBase);

      const seatBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.78, 0.12),
        rubberMat
      );
      seatBack.position.set(0, 0.88, -0.46);
      cabInteriorGroup.add(seatBack);

      for (const jx of [-0.4, 0.4]) {
        const pod = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 0.55, 0.48),
          darkSteelMat
        );
        pod.position.set(jx, 0.42, 0.12);
        cabInteriorGroup.add(pod);

        const stick = new THREE.Mesh(
          new THREE.CylinderGeometry(0.022, 0.028, 0.28, 8),
          safetyYellowMat
        );
        stick.rotation.x = 0.25;
        stick.position.set(jx, 0.8, 0.22);
        cabInteriorGroup.add(stick);
      }

      const lmiMonitor = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.28, 0.06),
        screenGlowGreenMat
      );
      lmiMonitor.position.set(0.32, 0.95, 0.72);
      lmiMonitor.rotation.y = -0.35;
      cabInteriorGroup.add(lmiMonitor);

      const cabLight = new THREE.PointLight("#fef3c7", 1.35, 4.5, 1.4);
      cabLight.position.set(0, 2.05, 0.2);
      cabInteriorGroup.add(cabLight);

      // Crane Number Badge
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
        new THREE.CylinderGeometry(0.56, 0.56, 0.95, 16),
        darkSteelMat
      );
      sheaveHead.rotation.z = Math.PI / 2;
      sheaveHead.position.set(0, 0, BOOM_LEN);
      boomPivot.add(sheaveHead);

      const boomTip = new THREE.Object3D();
      boomTip.position.set(0, 0, BOOM_LEN);
      boomPivot.add(boomTip);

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

      const hoistCable = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 8),
        wireSteelMat
      );
      scene.add(hoistCable);

      const hookGroup = new THREE.Group();
      scene.add(hookGroup);

      const hookBlock = new THREE.Mesh(
        new THREE.BoxGeometry(1.0, 0.82, 0.82),
        safetyYellowMat
      );
      hookBlock.castShadow = true;
      hookGroup.add(hookBlock);

      const spreaderBar = new THREE.Mesh(
        new THREE.BoxGeometry(2.55, 0.22, 1.88),
        craneYellowMat
      );
      spreaderBar.position.set(0, -0.58, 0);
      spreaderBar.castShadow = true;
      hookGroup.add(spreaderBar);

      const slingMeshes: THREE.Mesh[] = [];
      for (const sx of [-1.1, 1.1]) {
        for (const sz of [-0.78, 0.78]) {
          const sling = new THREE.Mesh(
            new THREE.CylinderGeometry(0.028, 0.028, 0.88, 6),
            wireSteelMat
          );
          sling.position.set(sx, -1.0, sz);
          hookGroup.add(sling);
          slingMeshes.push(sling);
        }
      }

      turret.rotation.y = Math.PI / 2;
      boomPivot.rotation.x = -1.15;

      craneRigs.push({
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
        worldX: VESSEL_X + cx
      });
    });

    // ==========================================================================
    // 5. ASD TUGBOAT: TB. BAHTERA PERKASA WITH 360° TRANSPARENT WHEELHOUSE!
    // ==========================================================================
    const TUG_BASE_X = VESSEL_X + 20.5;
    const TUG_BASE_Z = VESSEL_Z + 7.75 + 8.35;
    const tugGroup = new THREE.Group();
    tugGroup.position.set(TUG_BASE_X, 0, TUG_BASE_Z);
    tugGroup.rotation.y = Math.PI;
    scene.add(tugGroup);

    const tugHullGeo = createSmoothTugHullGeometry();
    const tugHullMesh = new THREE.Mesh(tugHullGeo, hullVertexMat);
    tugHullMesh.castShadow = true;
    tugHullMesh.receiveShadow = true;
    tugGroup.add(tugHullMesh);

    const tugDeckMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.2, 0.18, 22),
      coamingRedMat
    );
    tugDeckMesh.scale.set(1, 1, 2.25);
    tugDeckMesh.position.set(0, 2.22, 0.2);
    tugGroup.add(tugDeckMesh);

    const bowFender = new THREE.Mesh(
      new THREE.TorusGeometry(3.22, 0.52, 12, 24, Math.PI),
      rubberMat
    );
    bowFender.rotation.x = Math.PI / 2;
    bowFender.position.set(0, 1.85, 5.05);
    tugGroup.add(bowFender);

    for (const side of [-1, 1]) {
      for (let tz = -4.5; tz <= 3.0; tz += 2.5) {
        const tire = new THREE.Mesh(
          new THREE.TorusGeometry(0.54, 0.22, 10, 16),
          rubberMat
        );
        tire.rotation.y = Math.PI / 2;
        tire.position.set(side * 3.42, 1.45, tz);
        tugGroup.add(tire);
      }
    }

    // Aft H-Bitt Towing Winch on Tug Deck
    const tugWinch = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 1.4, 12),
      safetyYellowMat
    );
    tugWinch.rotation.z = Math.PI / 2;
    tugWinch.position.set(0, 2.65, -3.2);
    tugGroup.add(tugWinch);

    // Lower Deckhouse
    const tugHouse = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 2.15, 4.4),
      superstructureMat
    );
    tugHouse.position.set(0, 3.35, 0.85);
    tugHouse.castShadow = true;
    tugGroup.add(tugHouse);

    // HOLLOW 360° TRANSPARENT GLASS TUGBOAT WHEELHOUSE (y = 4.45 .. 6.75)!
    const tugCabMat = new THREE.MeshStandardMaterial({
      color: "#ea580c",
      roughness: 0.32,
      metalness: 0.25
    });
    const TUG_WH_FLOOR_Y = 4.45;

    const tugWhFloor = new THREE.Mesh(
      new THREE.BoxGeometry(3.75, 0.16, 3.95),
      darkSteelMat
    );
    tugWhFloor.position.set(0, TUG_WH_FLOOR_Y, 0.95);
    tugGroup.add(tugWhFloor);

    // Orange Waist Coaming around Wheelhouse
    for (const side of [-1, 1]) {
      const wZ = new THREE.Mesh(
        new THREE.BoxGeometry(3.6, 0.72, 0.14),
        tugCabMat
      );
      wZ.position.set(0, TUG_WH_FLOOR_Y + 0.38, 0.95 + side * 1.82);
      tugGroup.add(wZ);

      const wX = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.72, 3.64),
        tugCabMat
      );
      wX.position.set(side * 1.76, TUG_WH_FLOOR_Y + 0.38, 0.95);
      tugGroup.add(wX);
    }

    // Corner Window Mullions + Roof
    for (const mx of [-1.72, 1.72]) {
      for (const mz of [-0.84, 2.74]) {
        const post = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 1.52, 0.08),
          darkSteelMat
        );
        post.position.set(mx, TUG_WH_FLOOR_Y + 1.48, mz);
        tugGroup.add(post);
      }
    }

    const tugWhRoof = new THREE.Mesh(
      new THREE.BoxGeometry(4.05, 0.22, 4.25),
      tugCabMat
    );
    tugWhRoof.position.set(0, TUG_WH_FLOOR_Y + 2.28, 0.95);
    tugWhRoof.castShadow = true;
    tugGroup.add(tugWhRoof);

    // 4-Sided Clear 360° Transparent Tug Wheelhouse Glass!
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

    // Tugboat Azimuth Helm Console + Glowing Radar Inside Wheelhouse
    const tugConsole = new THREE.Mesh(
      new THREE.BoxGeometry(1.85, 0.88, 0.72),
      darkSteelMat
    );
    tugConsole.position.set(0, TUG_WH_FLOOR_Y + 0.48, 1.95);
    tugGroup.add(tugConsole);

    const tugRadarScreen = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.36, 0.06),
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
        new THREE.CylinderGeometry(0.28, 0.38, 3.2, 14),
        darkSteelMat
      );
      stack.rotation.x = -0.14;
      stack.position.set(sx, 5.4, -1.75);
      tugGroup.add(stack);
    }

    const tugMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.16, 3.2, 8),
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
    const puffGeo = new THREE.SphereGeometry(0.62, 10, 8);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: "#cbd5e1",
        roughness: 1.0,
        transparent: true,
        opacity: 0.22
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
    // ARTICULATED 2-TRUCK FLEET
    // ==========================================================================
    interface ArticulatedTruckRig {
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
      cargoCrate: THREE.Group;
      initialized: boolean;
    }

    const TRAILER_WHEELBASE = 6.2;
    const CRATE_TRAILER_LOCAL_Z = -3.1;

    const createArticulatedTruck = (
      cabMat: THREE.Material,
      crateTitle: string
    ): ArticulatedTruckRig => {
      const tractorGroup = new THREE.Group();
      scene.add(tractorGroup);
      addAODecal(tractorGroup, 0, 0, 0.3, 3.5, 6.6, 0.72);

      const tractorChassis = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.42, 5.6),
        darkSteelMat
      );
      tractorChassis.position.set(0, 0.76, 0.35);
      tractorChassis.castShadow = true;
      tractorGroup.add(tractorChassis);

      const fifthWheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.58, 0.62, 0.14, 16),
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

      const cabBody = new THREE.Mesh(
        new THREE.BoxGeometry(2.52, 2.38, 2.28),
        cabMat
      );
      cabBody.position.set(0, 1.18, 0);
      cabBody.castShadow = true;
      cabSuspensionGroup.add(cabBody);

      const roofFairing = new THREE.Mesh(
        new THREE.BoxGeometry(2.44, 0.52, 1.4),
        cabMat
      );
      roofFairing.position.set(0, 2.52, -0.35);
      roofFairing.rotation.x = 0.22;
      cabSuspensionGroup.add(roofFairing);

      const cabWindshield = new THREE.Mesh(
        new THREE.BoxGeometry(2.34, 0.9, 0.1),
        clearCabinGlassMat
      );
      cabWindshield.position.set(0, 1.56, 1.15);
      cabSuspensionGroup.add(cabWindshield);

      const grille = new THREE.Mesh(
        new THREE.BoxGeometry(2.0, 0.92, 0.08),
        darkSteelMat
      );
      grille.position.set(0, 0.56, 1.15);
      cabSuspensionGroup.add(grille);

      const bumper = new THREE.Mesh(
        new THREE.BoxGeometry(2.58, 0.45, 0.32),
        darkSteelMat
      );
      bumper.position.set(0, -0.12, 1.12);
      cabSuspensionGroup.add(bumper);

      const headlightMat = new THREE.MeshStandardMaterial({
        color: "#ffffff",
        emissive: "#fef08a",
        emissiveIntensity: 1.5
      });
      for (const hx of [-0.92, 0.92]) {
        const hl = new THREE.Mesh(
          new THREE.BoxGeometry(0.4, 0.2, 0.08),
          headlightMat
        );
        hl.position.set(hx, -0.08, 1.28);
        cabSuspensionGroup.add(hl);
      }

      for (const sx of [-1.12, 1.12]) {
        const exhaust = new THREE.Mesh(
          new THREE.CylinderGeometry(0.075, 0.085, 2.65, 10),
          chromeMat
        );
        exhaust.position.set(sx, 1.5, -1.25);
        cabSuspensionGroup.add(exhaust);

        const fuelTank = new THREE.Mesh(
          new THREE.CylinderGeometry(0.3, 0.3, 1.25, 14),
          chromeMat
        );
        fuelTank.rotation.x = Math.PI / 2;
        fuelTank.position.set(sx * 0.95, 0.76, 0.25);
        tractorGroup.add(fuelTank);

        const mirror = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.52, 0.22),
          darkSteelMat
        );
        mirror.position.set(sx * 1.22, 1.55, 0.82);
        cabSuspensionGroup.add(mirror);
      }

      const strobeMat = new THREE.MeshStandardMaterial({
        color: "#f59e0b",
        emissive: "#f59e0b",
        emissiveIntensity: 2.0
      });
      const strobe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.19, 0.22, 12),
        strobeMat
      );
      strobe.position.set(0, 2.84, -0.2);
      cabSuspensionGroup.add(strobe);

      const steerPivots: THREE.Group[] = [];
      const allWheelSpinners: THREE.Mesh[] = [];

      const makeWheel = () => {
        const tire = new THREE.Mesh(
          new THREE.CylinderGeometry(0.52, 0.52, 0.35, 20),
          rubberMat
        );
        tire.rotation.z = Math.PI / 2;
        tire.castShadow = true;
        const rim = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.28, 0.37, 12),
          chromeMat
        );
        rim.rotation.z = Math.PI / 2;
        tire.add(rim);
        const hubBar = new THREE.Mesh(
          new THREE.BoxGeometry(0.39, 0.09, 0.42),
          darkSteelMat
        );
        tire.add(hubBar);
        allWheelSpinners.push(tire);
        return tire;
      };

      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * 1.18, 0.52, 2.15);
        pivot.add(makeWheel());
        tractorGroup.add(pivot);
        steerPivots.push(pivot);
      }
      for (const wz of [-0.75, -1.95]) {
        for (const side of [-1, 1]) {
          const wWrap = new THREE.Group();
          wWrap.position.set(side * 1.22, 0.52, wz);
          wWrap.add(makeWheel());
          tractorGroup.add(wWrap);
        }
      }

      const trailerGroup = new THREE.Group();
      scene.add(trailerGroup);
      addAODecal(trailerGroup, 0, 0, -3.8, 3.6, 8.8, 0.68);

      const trailerDeck = new THREE.Mesh(
        new THREE.BoxGeometry(2.62, 0.26, 8.2),
        new THREE.MeshStandardMaterial({
          color: "#475569",
          bumpMap: corrugatedBump,
          bumpScale: 0.03,
          metalness: 0.55,
          roughness: 0.48
        })
      );
      trailerDeck.position.set(0, 1.25, -3.65);
      trailerDeck.castShadow = true;
      trailerDeck.receiveShadow = true;
      trailerGroup.add(trailerDeck);

      const trailerSpine = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.36, 7.6),
        darkSteelMat
      );
      trailerSpine.position.set(0, 0.96, -3.8);
      trailerGroup.add(trailerSpine);

      const headboard = new THREE.Mesh(
        new THREE.BoxGeometry(2.62, 1.25, 0.14),
        cabMat
      );
      headboard.position.set(0, 1.95, 0.38);
      trailerGroup.add(headboard);

      for (const wz of [-5.6, -6.8]) {
        for (const side of [-1, 1]) {
          const wWrap = new THREE.Group();
          wWrap.position.set(side * 1.22, 0.52, wz);
          wWrap.add(makeWheel());
          trailerGroup.add(wWrap);
        }
      }

      const rearBumper = new THREE.Mesh(
        new THREE.BoxGeometry(2.58, 0.22, 0.16),
        safetyYellowMat
      );
      rearBumper.position.set(0, 0.78, -7.72);
      trailerGroup.add(rearBumper);

      for (const hx of [-0.95, 0.95]) {
        const tail = new THREE.Mesh(
          new THREE.BoxGeometry(0.42, 0.18, 0.08),
          new THREE.MeshStandardMaterial({
            color: "#ef4444",
            emissive: "#ef4444",
            emissiveIntensity: 1.4
          })
        );
        tail.position.set(hx, 1.08, -7.75);
        trailerGroup.add(tail);
      }

      const cargoCrate = new THREE.Group();
      scene.add(cargoCrate);

      const cSign = createSignTexture(
        crateTitle,
        "PT. BAG | MARINE ENGINE OVERHAUL",
        "#78350f",
        "#fde047"
      );
      const cBox = new THREE.Mesh(
        new THREE.BoxGeometry(2.32, 1.62, 1.85),
        woodCrateMat
      );
      cBox.castShadow = true;
      cBox.receiveShadow = true;
      cargoCrate.add(cBox);

      for (const cy of [-0.74, 0.74]) {
        const band = new THREE.Mesh(
          new THREE.BoxGeometry(2.38, 0.12, 1.91),
          darkSteelMat
        );
        band.position.set(0, cy, 0);
        cargoCrate.add(band);
      }
      for (const side of [-1, 1]) {
        const lbl = new THREE.Mesh(
          new THREE.PlaneGeometry(2.0, 0.82),
          new THREE.MeshBasicMaterial({ map: cSign })
        );
        lbl.position.set(0, 0, side * 0.94);
        if (side === -1) lbl.rotation.y = Math.PI;
        cargoCrate.add(lbl);
      }

      return {
        tractorGroup,
        cabSuspensionGroup,
        steerPivots,
        allWheelSpinners,
        kingpinNode,
        trailerGroup,
        trailerAxlePos: new THREE.Vector3(5.3, APRON_Y, OVAL_NORTH_Z),
        prevTractorPos: new THREE.Vector3(
          WAREHOUSE_TRACTOR_STOP_X,
          APRON_Y,
          OVAL_NORTH_Z
        ),
        prevYaw: -Math.PI / 2,
        strobeMat,
        cargoCrate,
        initialized: false
      };
    };

    const fleet: [ArticulatedTruckRig, ArticulatedTruckRig] = [
      createArticulatedTruck(bagBlueMat, "SPAREPART #A1"),
      createArticulatedTruck(bagTealBlueMat, "SPAREPART #B2")
    ];

    // ==========================================================================
    // 6. 16 MOTION-CAPTURE PERSONNEL (4 CRANE OPERATORS + 6 VESSEL + 3 TUG + 3 PORT)
    // ==========================================================================
    interface CalmWorker {
      mode: "PATROL" | "STANDING" | "SEATED_OPERATOR";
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
      hipsBone: THREE.Object3D | null;
      leftUpLeg: THREE.Object3D | null;
      rightUpLeg: THREE.Object3D | null;
      leftLeg: THREE.Object3D | null;
      rightLeg: THREE.Object3D | null;
    }

    const calmWorkers: CalmWorker[] = [];
    let isDisposed = false;

    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
      "/models/Xbot.glb",
      (gltf) => {
        if (isDisposed) return;

        const tmpScale = new THREE.Vector3();

        const spawnPerson = (opts: {
          mode: CalmWorker["mode"];
          suitColor: string;
          jointColor: string;
          helmetColor: string | null;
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
            addAODecal(root, 0, 0, 0, 1.25, 1.25, 0.5);
          }

          const clonedModel = cloneSkeleton(gltf.scene);
          clonedModel.scale.setScalar(opts.scale ?? 1.04);
          root.add(clonedModel);

          const suitMat = new THREE.MeshStandardMaterial({
            color: opts.suitColor,
            roughness: 0.52,
            metalness: 0.1
          });
          const jointMat = new THREE.MeshStandardMaterial({
            color: opts.jointColor,
            roughness: 0.62,
            metalness: 0.2
          });

          let headBone: THREE.Object3D | null = null;
          let hipsBone: THREE.Object3D | null = null;
          let leftUpLeg: THREE.Object3D | null = null;
          let rightUpLeg: THREE.Object3D | null = null;
          let leftLeg: THREE.Object3D | null = null;
          let rightLeg: THREE.Object3D | null = null;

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
          });

          if (headBone && opts.helmetColor) {
            root.updateMatrixWorld(true);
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
              roughness: 0.25,
              metalness: 0.15
            });
            const dome = new THREE.Mesh(
              new THREE.SphereGeometry(
                0.135,
                14,
                10,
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
              new THREE.CylinderGeometry(0.155, 0.165, 0.018, 14),
              hMat
            );
            brim.position.set(0, 0.01, 0.02);
            helmetGroup.add(brim);

            (headBone as THREE.Object3D).add(helmetGroup);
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

          calmWorkers.push({
            mode: opts.mode,
            root,
            mixer,
            idleAction,
            walkAction,
            currentState: "IDLE",
            pointA: opts.pA,
            pointB: opts.pB ?? opts.pA.clone(),
            lookAtPoint: opts.look ?? opts.pA.clone(),
            cycleDuration: opts.cycle ?? 20,
            phaseOffset: opts.offset ?? 0,
            hipsBone,
            leftUpLeg,
            rightUpLeg,
            leftLeg,
            rightLeg
          });
        };

        // A. 4 SEATED CRANE OPERATORS INSIDE THE 4 TRANSPARENT CRANE CABINS!
        craneRigs.forEach((rig, cIdx) => {
          spawnPerson({
            mode: "SEATED_OPERATOR",
            suitColor: cIdx % 2 === 0 ? "#2563eb" : "#ea580c",
            jointColor: "#0f172a",
            helmetColor: "#facc15",
            parent: rig.cabInteriorGroup,
            pA: new THREE.Vector3(0, 0.1, -0.18),
            fixedYaw: 0, // Facing +Z out the transparent front crane windshield!
            scale: 0.96,
            offset: cIdx * 1.4,
            addShadow: false
          });
        });

        // B. 6 PERSONNEL ON & INSIDE MV. ARIMBI BARUNA!
        // 1. Ship Captain standing inside transparent Navigation Bridge at center console
        spawnPerson({
          mode: "STANDING",
          suitColor: "#f8fafc", // Crisp white Captain uniform
          jointColor: "#0f172a", // Navy officer trousers
          helmetColor: null,
          parent: bridgeGroup,
          pA: new THREE.Vector3(0.05, BRIDGE_FLOOR_Y + 0.12, -0.4),
          fixedYaw: Math.PI / 2, // Facing +X forward out the bridge windshield over the 4 cranes!
          scale: 1.0,
          offset: 1.2,
          addShadow: false
        });

        // 2. Navigator Officer standing at Starboard Radar Console inside Bridge
        spawnPerson({
          mode: "STANDING",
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

        // 3. Lookout Officer strolling across the open Port/Starboard Bridge Wings
        spawnPerson({
          mode: "PATROL",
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

        // 4. Port Deck Bosun walking along Port Walkway beside the 4 open Cargo Holds
        spawnPerson({
          mode: "PATROL",
          suitColor: "#ea580c",
          jointColor: "#1e293b",
          helmetColor: "#f8fafc",
          parent: vesselGroup,
          pA: new THREE.Vector3(-16.0, DECK_H + 0.1, -6.0),
          pB: new THREE.Vector3(14.0, DECK_H + 0.1, -6.0),
          look: new THREE.Vector3(-1.5, DECK_H + 0.1, 0),
          cycle: 34,
          offset: 0.0
        });

        // 5. Starboard Deck ABK walking along Starboard Walkway
        spawnPerson({
          mode: "PATROL",
          suitColor: "#f97316",
          jointColor: "#1e293b",
          helmetColor: "#facc15",
          parent: vesselGroup,
          pA: new THREE.Vector3(20.0, DECK_H + 0.1, 5.9),
          pB: new THREE.Vector3(-8.0, DECK_H + 0.1, 5.9),
          look: new THREE.Vector3(10.5, DECK_H + 0.1, 0),
          cycle: 32,
          offset: 9.0
        });

        // 6. Cargo Hold Watch Officer standing calmly at Hold #2 inspecting cargo inside hold!
        spawnPerson({
          mode: "STANDING",
          suitColor: "#84cc16",
          jointColor: "#1e293b",
          helmetColor: "#f8fafc",
          parent: vesselGroup,
          pA: new THREE.Vector3(-5.8, DECK_H + 0.1, -2.2),
          fixedYaw: Math.PI / 2, // Facing +X directly into open Hold #2!
          offset: 4.2
        });

        // C. 3 PERSONNEL ON & INSIDE TUGBOAT TB. BAHTERA PERKASA!
        // 1. Tugboat Captain inside transparent 360° Wheelhouse at Azimuth Helm
        spawnPerson({
          mode: "STANDING",
          suitColor: "#f8fafc",
          jointColor: "#0f172a",
          helmetColor: null,
          parent: tugGroup,
          pA: new THREE.Vector3(0, TUG_WH_FLOOR_Y + 0.08, 1.15),
          fixedYaw: 0, // Facing +Z local (towards MV. Arimbi Baruna!)
          scale: 0.98,
          offset: 2.5,
          addShadow: false
        });

        // 2. Tug Bow Deckhand standing watch at forward bow fender
        spawnPerson({
          mode: "STANDING",
          suitColor: "#ea580c",
          jointColor: "#1e293b",
          helmetColor: "#facc15",
          parent: tugGroup,
          pA: new THREE.Vector3(-1.35, 2.32, 3.35),
          fixedYaw: 0.25,
          scale: 1.0,
          offset: 5.1
        });

        // 3. Tug Aft Deckhand patrolling aft towing winch deck
        spawnPerson({
          mode: "PATROL",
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

        // D. 3 SHORE / PORT APRON PERSONNEL
        spawnPerson({
          mode: "PATROL",
          suitColor: "#2563eb",
          jointColor: "#0f172a",
          helmetColor: "#facc15",
          parent: scene,
          pA: new THREE.Vector3(-4.5, APRON_Y, -28.0),
          pB: new THREE.Vector3(-1.0, APRON_Y, -28.0),
          look: new THREE.Vector3(1.5, APRON_Y, -23.0),
          cycle: 18,
          offset: 0.0
        });

        spawnPerson({
          mode: "PATROL",
          suitColor: "#84cc16",
          jointColor: "#1e293b",
          helmetColor: "#f8fafc",
          parent: scene,
          pA: new THREE.Vector3(-9.5, APRON_Y, 11.2),
          pB: new THREE.Vector3(-4.5, APRON_Y, 11.2),
          look: new THREE.Vector3(-5.5, APRON_Y, 6.0),
          cycle: 19,
          offset: 3.0
        });

        spawnPerson({
          mode: "PATROL",
          suitColor: "#f97316",
          jointColor: "#1e293b",
          helmetColor: "#facc15",
          parent: scene,
          pA: new THREE.Vector3(14.0, APRON_Y, 11.2),
          pB: new THREE.Vector3(19.0, APRON_Y, 11.2),
          look: new THREE.Vector3(18.5, APRON_Y, 6.0),
          cycle: 21,
          offset: 7.5
        });

        setCrewLoaded(true);
      },
      undefined,
      () => {}
    );

    const setCalmWorkerState = (
      w: CalmWorker,
      state: "IDLE" | "WALK",
      walkRate = 1.0
    ) => {
      if (w.walkAction) w.walkAction.timeScale = walkRate;
      if (w.currentState === state) return;
      w.currentState = state;
      const from = state === "WALK" ? w.idleAction : w.walkAction;
      const to = state === "WALK" ? w.walkAction : w.idleAction;
      if (to) to.reset().fadeIn(0.38).play();
      if (from) from.fadeOut(0.38);
    };

    applyAtmosphere(simRef.current.timeOfDay);
    simRef.current.timeOfDayDirty = false;

    // ==========================================================================
    // MAIN SIMULATION LOOP
    // ==========================================================================
    const clock = new THREE.Clock();
    let animFrameId = 0;
    let prevProgress = simRef.current.progress;
    let lastTelemetryPush = 0;

    const vTipWorld = new THREE.Vector3();
    const vGantryWorld = new THREE.Vector3();
    const vRamBaseWorld = new THREE.Vector3();
    const vRamAttWorld = new THREE.Vector3();
    const vKingpinWorld = new THREE.Vector3();
    const vHitchDir = new THREE.Vector3();
    const vTruckPos = new THREE.Vector3();
    const vCrateWorld = new THREE.Vector3();
    const vCamGoalPos = new THREE.Vector3();
    const vCamGoalTarget = new THREE.Vector3();

    const QUAY_DIST = VESSEL_Z - OVAL_SOUTH_Z; // 18.5 m
    const ELEV_QUAY = Math.acos((QUAY_DIST - 0.35) / BOOM_LEN);
    const ELEV_HOLD = Math.acos((6.0 - 0.35) / BOOM_LEN);
    const SLEW_QUAY = Math.PI;
    const SLEW_HOLD = Math.PI / 2;

    const craneStopDistances = craneRigs.map((rig) => {
      const tractorStopX = rig.worldX + 4.45;
      const dOut =
        OVAL_STRAIGHT_LEN -
        OVAL_START_OFFSET +
        OVAL_ARC_LEN +
        (tractorStopX + OVAL_HALF_STRAIGHT);
      return {
        tractorStopX,
        dOut,
        dRet: OVAL_TOTAL_LEN - dOut
      };
    });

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
        tb.rotation.y = elapsed * 4.2;
      });
      vesselGroup.position.y = Math.sin(elapsed * 0.78) * 0.055;
      vesselGroup.rotation.z = Math.sin(elapsed * 0.58) * 0.004;
      radarScanner.rotation.y = elapsed * 2.0;
      bronzeProp.rotation.x = elapsed * 2.8;

      if (simRef.current.isPlaying) {
        const nextP = simRef.current.progress + (dt / 40) * simRef.current.speed;
        const prevHalf = Math.floor(simRef.current.progress * 2);
        const nextHalf = Math.floor(nextP * 2);
        if (nextHalf > prevHalf) {
          setCompletedCount((c) => c + 1);
        }
        if (nextP >= 1) {
          simRef.current.progress = nextP % 1;
          if (simRef.current.craneSelection === "AUTO") {
            const np = (simRef.current.primaryCraneIdx + 1) % 4;
            simRef.current.primaryCraneIdx = np;
            simRef.current.secondaryCraneIdx = (np + 2) % 4;
            setActiveCraneIdx(np);
          }
        } else {
          simRef.current.progress = nextP;
        }
      }

      const masterP = simRef.current.progress;
      const truckPhases: [number, number] = [masterP, (masterP + 0.5) % 1];
      const assignedCranes: [number, number] =
        simRef.current.craneSelection === "AUTO"
          ? [simRef.current.primaryCraneIdx, simRef.current.secondaryCraneIdx]
          : [
              simRef.current.craneSelection,
              (simRef.current.craneSelection + 2) % 4
            ];

      const craneTargets = craneRigs.map((_, idx) => ({
        slew: Math.PI / 2 + Math.sin(elapsed * 0.28 + idx * 1.7) * 0.1,
        elev: 1.12 + Math.cos(elapsed * 0.24 + idx) * 0.03,
        hookY: 16.5,
        carrying: false,
        latching: false,
        gentleSway: 0
      }));

      let warehouseDoorOpen = 0;
      let forkliftForward = 0;
      let forkliftForksHigh = false;
      let primarySpeedKmh = 0;
      let primaryHitchDeg = 0;

      fleet.forEach((rig, tIdx) => {
        const u = truckPhases[tIdx];
        const cIdx = assignedCranes[tIdx];
        const stopInfo = craneStopDistances[cIdx];

        rig.strobeMat.emissiveIntensity =
          0.6 + (Math.sin(elapsed * 9 + tIdx * 2.1) > 0 ? 2.0 : 0.1);

        if (u < 0.14) {
          warehouseDoorOpen = Math.max(
            warehouseDoorOpen,
            smoother01(subProgress(u, 0.0, 0.035)) *
              (1 - smoother01(subProgress(u, 0.11, 0.14)))
          );
          const fl =
            u < 0.08
              ? smoother01(subProgress(u, 0.015, 0.075))
              : 1 - smoother01(subProgress(u, 0.08, 0.125));
          if (fl > forkliftForward) {
            forkliftForward = fl;
            forkliftForksHigh = u < 0.076;
          }
        } else if (u > 0.96) {
          warehouseDoorOpen = Math.max(
            warehouseDoorOpen,
            smoother01(subProgress(u, 0.96, 0.995))
          );
        }

        let trackDist = 0;
        if (u < 0.13) {
          trackDist = 0;
        } else if (u < 0.38) {
          trackDist = smoother01(subProgress(u, 0.13, 0.38)) * stopInfo.dOut;
        } else if (u < 0.62) {
          trackDist = stopInfo.dOut;
        } else if (u < 0.97) {
          trackDist =
            stopInfo.dOut +
            smoother01(subProgress(u, 0.62, 0.97)) * stopInfo.dRet;
        } else {
          trackDist = OVAL_TOTAL_LEN;
        }

        rig.prevTractorPos.copy(rig.tractorGroup.position);
        const { yaw, curvature } = sampleOvalTrack(trackDist, vTruckPos, APRON_Y);
        rig.tractorGroup.position.copy(vTruckPos);
        rig.tractorGroup.rotation.y = yaw;

        const distMoved = rig.initialized
          ? rig.tractorGroup.position.distanceTo(rig.prevTractorPos)
          : 0;
        const steerAngle = distMoved > 0.0002 ? Math.atan(curvature * 3.6) : 0;
        rig.steerPivots.forEach((sp) => {
          sp.rotation.y = THREE.MathUtils.lerp(sp.rotation.y, steerAngle, 0.2);
        });

        const yawRate = shortestAngleDiff(rig.prevYaw, yaw);
        rig.prevYaw = yaw;
        const targetCabRoll = THREE.MathUtils.clamp(-yawRate * 1.4, -0.04, 0.04);
        rig.cabSuspensionGroup.rotation.z = THREE.MathUtils.lerp(
          rig.cabSuspensionGroup.rotation.z,
          targetCabRoll,
          0.12
        );

        rig.tractorGroup.updateMatrixWorld(true);
        rig.kingpinNode.getWorldPosition(vKingpinWorld);

        if (!rig.initialized || distMoved > 8.0) {
          rig.trailerAxlePos.set(
            vKingpinWorld.x - Math.sin(yaw) * TRAILER_WHEELBASE,
            APRON_Y,
            vKingpinWorld.z - Math.cos(yaw) * TRAILER_WHEELBASE
          );
          rig.initialized = true;
        } else {
          vHitchDir.set(
            vKingpinWorld.x - rig.trailerAxlePos.x,
            0,
            vKingpinWorld.z - rig.trailerAxlePos.z
          );
          if (vHitchDir.lengthSq() > 0.0001) {
            vHitchDir.normalize();
          } else {
            vHitchDir.set(Math.sin(yaw), 0, Math.cos(yaw));
          }
          rig.trailerAxlePos.set(
            vKingpinWorld.x - vHitchDir.x * TRAILER_WHEELBASE,
            APRON_Y,
            vKingpinWorld.z - vHitchDir.z * TRAILER_WHEELBASE
          );
        }

        const trailerYaw = Math.atan2(
          vKingpinWorld.x - rig.trailerAxlePos.x,
          vKingpinWorld.z - rig.trailerAxlePos.z
        );
        rig.trailerGroup.position.set(vKingpinWorld.x, APRON_Y, vKingpinWorld.z);
        rig.trailerGroup.rotation.y = trailerYaw;
        rig.trailerGroup.updateMatrixWorld(true);

        if (distMoved > 0.0001 && distMoved < 5.0) {
          rig.allWheelSpinners.forEach((w) => {
            w.rotation.x += distMoved / 0.52;
          });
        }

        if (tIdx === 0) {
          primarySpeedKmh =
            dt > 0 && distMoved < 5.0
              ? Math.min(42, Math.round((distMoved / dt) * 2.6))
              : 0;
          primaryHitchDeg = Math.round(
            Math.abs((shortestAngleDiff(yaw, trailerYaw) * 180) / Math.PI)
          );
        }

        const trailerCargoTopY = APRON_Y + 1.38 + 0.81;
        const LATCH_HOOK_Y = trailerCargoTopY + 1.1;
        // Deep Cargo Hold Lower Target: lowers hook right inside the open hold to y = 4.45 (crate at y = 2.60!)
        const DEEP_HOLD_HOOK_Y = 4.45;

        if (u >= 0.26 && u <= 0.88) {
          const ct = craneTargets[cIdx];
          if (u < 0.38) {
            const pre = smoother01(subProgress(u, 0.26, 0.38));
            ct.slew = THREE.MathUtils.lerp(SLEW_HOLD, SLEW_QUAY, pre);
            ct.elev = THREE.MathUtils.lerp(1.12, ELEV_QUAY, pre);
            ct.hookY = 16.5;
          } else if (u < 0.49) {
            const low = smoother01(subProgress(u, 0.39, 0.48));
            ct.slew = SLEW_QUAY;
            ct.elev = ELEV_QUAY;
            ct.hookY = THREE.MathUtils.lerp(16.5, LATCH_HOOK_Y, low);
            ct.latching = u >= 0.45;
          } else if (u < 0.57) {
            const lift = smoother01(subProgress(u, 0.49, 0.57));
            ct.slew = SLEW_QUAY;
            ct.elev = ELEV_QUAY;
            ct.hookY = THREE.MathUtils.lerp(LATCH_HOOK_Y, 17.0, lift);
            ct.carrying = true;
          } else if (u < 0.70) {
            const swing = smoother01(subProgress(u, 0.57, 0.70));
            ct.slew = THREE.MathUtils.lerp(SLEW_QUAY, SLEW_HOLD, swing);
            ct.elev = THREE.MathUtils.lerp(ELEV_QUAY, ELEV_HOLD, swing);
            ct.hookY = 17.0;
            ct.carrying = true;
            ct.gentleSway = Math.sin(swing * Math.PI) * 0.03;
          } else if (u < 0.84) {
            ct.slew = SLEW_HOLD;
            ct.elev = ELEV_HOLD;
            if (u < 0.79) {
              // Plunges smoothly deep into the lit Open Cargo Hold!
              const drop = smoother01(subProgress(u, 0.70, 0.79));
              ct.hookY = THREE.MathUtils.lerp(17.0, DEEP_HOLD_HOOK_Y, drop);
              ct.carrying = true;
            } else {
              const rise = smoother01(subProgress(u, 0.79, 0.84));
              ct.hookY = THREE.MathUtils.lerp(DEEP_HOLD_HOOK_Y, 16.5, rise);
              ct.carrying = false;
            }
          } else {
            const close = 1 - smoother01(subProgress(u, 0.84, 0.88));
            ct.slew = SLEW_HOLD;
            ct.elev = THREE.MathUtils.lerp(1.12, ELEV_HOLD, close);
            ct.hookY = 16.5;
          }
        }
      });

      shutterDoor.scale.y = Math.max(0.08, 1 - warehouseDoorOpen * 0.88);
      shutterDoor.position.y = 2.65 + (1 - shutterDoor.scale.y) * 2.55;
      forkliftGroup.position.set(
        2.2,
        APRON_Y,
        THREE.MathUtils.lerp(-32.4, -25.85, forkliftForward)
      );
      forkCarriage.position.y = forkliftForksHigh ? 1.42 : 0.85;

      // Apply Cranes
      vesselGroup.updateMatrixWorld(true);
      craneRigs.forEach((rig, idx) => {
        const ct = craneTargets[idx];
        rig.turret.rotation.y = ct.slew;
        rig.boomPivot.rotation.x = -ct.elev;
        rig.turret.updateMatrixWorld(true);

        rig.boomTip.getWorldPosition(vTipWorld);
        rig.gantryTop.getWorldPosition(vGantryWorld);
        orientCylinderBetween(rig.toppingWire, vGantryWorld, vTipWorld, 0.042);

        rig.ramBase.getWorldPosition(vRamBaseWorld);
        rig.ramAttach.getWorldPosition(vRamAttWorld);
        orientCylinderBetween(rig.luffingRam, vRamBaseWorld, vRamAttWorld, 0.11);

        rig.hookGroup.position.set(vTipWorld.x, ct.hookY, vTipWorld.z);
        rig.hookGroup.rotation.set(0, ct.slew, ct.gentleSway);

        const vHookTop = vGantryWorld.set(vTipWorld.x, ct.hookY + 0.4, vTipWorld.z);
        orientCylinderBetween(rig.hoistCable, vTipWorld, vHookTop, 0.048);

        rig.slingMeshes.forEach((s) => {
          s.visible = ct.carrying || ct.latching;
        });
      });

      // Position Cargo Crates
      fleet.forEach((rig, tIdx) => {
        const u = truckPhases[tIdx];
        const cIdx = assignedCranes[tIdx];
        const cRig = craneRigs[cIdx];
        const ct = craneTargets[cIdx];

        if (u < 0.08) {
          const loadT = smoother01(subProgress(u, 0.015, 0.075));
          rig.cargoCrate.visible = true;
          rig.cargoCrate.position.set(
            2.2,
            APRON_Y + 1.38 + 0.81,
            THREE.MathUtils.lerp(-30.5, OVAL_NORTH_Z, loadT)
          );
          rig.cargoCrate.rotation.set(0, -Math.PI / 2, 0);
        } else if (u < 0.49) {
          rig.cargoCrate.visible = true;
          vCrateWorld.set(0, 1.38 + 0.81, CRATE_TRAILER_LOCAL_Z);
          rig.trailerGroup.localToWorld(vCrateWorld);
          rig.cargoCrate.position.copy(vCrateWorld);
          rig.cargoCrate.rotation.set(0, rig.trailerGroup.rotation.y, 0);
        } else if (u < 0.79) {
          rig.cargoCrate.visible = true;
          rig.cargoCrate.position.set(
            cRig.hookGroup.position.x,
            cRig.hookGroup.position.y - 1.85,
            cRig.hookGroup.position.z
          );
          rig.cargoCrate.rotation.set(
            0,
            cRig.hookGroup.rotation.y + Math.PI / 2,
            ct.gentleSway
          );
        } else if (u < 0.83) {
          const settle = smoother01(subProgress(u, 0.79, 0.83));
          rig.cargoCrate.visible = settle < 0.98;
          rig.cargoCrate.position.set(
            VESSEL_X + HOLD_LOCAL_X[cIdx],
            THREE.MathUtils.lerp(2.6, HOLD_FLOOR_Y + 0.9 + vesselGroup.position.y, settle),
            VESSEL_Z
          );
        } else {
          rig.cargoCrate.visible = false;
        }
      });

      // ======================================================================
      // UPDATE ALL 16 PERSONNEL (SEATED OPERATORS + STANDING OFFICERS + PATROLS)
      // ======================================================================
      calmWorkers.forEach((w) => {
        if (w.mode === "SEATED_OPERATOR") {
          // Pure mocap breathing on torso/head/arms + anatomically verified seated knee bend!
          w.mixer.update(dt * 0.85);
          if (w.hipsBone) {
            w.hipsBone.position.y = 58;
          }
          if (w.leftUpLeg) w.leftUpLeg.rotation.set(-1.42, 0.08, 0);
          if (w.rightUpLeg) w.rightUpLeg.rotation.set(-1.42, -0.08, 0);
          if (w.leftLeg) w.leftLeg.rotation.set(1.42, 0, 0);
          if (w.rightLeg) w.rightLeg.rotation.set(1.42, 0, 0);
          return;
        }

        if (w.mode === "STANDING") {
          setCalmWorkerState(w, "IDLE");
          w.mixer.update(dt * 0.92);
          return;
        }

        // PATROL mode: smooth walk A -> idle -> walk B -> idle
        const cPhase =
          ((elapsed + w.phaseOffset) % w.cycleDuration) / w.cycleDuration;
        const segDist = w.pointA.distanceTo(w.pointB);
        const walkDurationSec = 0.32 * w.cycleDuration;
        const avgWalkSpeed = segDist / Math.max(0.1, walkDurationSec);

        let targetYaw = w.root.rotation.y;

        if (cPhase < 0.32) {
          const wt = smoother01(cPhase / 0.32);
          w.root.position.lerpVectors(w.pointA, w.pointB, wt);
          targetYaw = Math.atan2(
            w.pointB.x - w.pointA.x,
            w.pointB.z - w.pointA.z
          );
          setCalmWorkerState(
            w,
            "WALK",
            THREE.MathUtils.clamp(avgWalkSpeed / 1.45, 0.72, 1.15)
          );
        } else if (cPhase < 0.5) {
          w.root.position.copy(w.pointB);
          targetYaw = Math.atan2(
            w.lookAtPoint.x - w.root.position.x,
            w.lookAtPoint.z - w.root.position.z
          );
          setCalmWorkerState(w, "IDLE");
        } else if (cPhase < 0.82) {
          const wt = smoother01((cPhase - 0.5) / 0.32);
          w.root.position.lerpVectors(w.pointB, w.pointA, wt);
          targetYaw = Math.atan2(
            w.pointA.x - w.pointB.x,
            w.pointA.z - w.pointB.z
          );
          setCalmWorkerState(
            w,
            "WALK",
            THREE.MathUtils.clamp(avgWalkSpeed / 1.45, 0.72, 1.15)
          );
        } else {
          w.root.position.copy(w.pointA);
          targetYaw = Math.atan2(
            w.lookAtPoint.x - w.root.position.x,
            w.lookAtPoint.z - w.root.position.z
          );
          setCalmWorkerState(w, "IDLE");
        }

        const dyaw = shortestAngleDiff(w.root.rotation.y, targetYaw);
        w.root.rotation.y += dyaw * Math.min(1, dt * 6.0);
        w.mixer.update(dt);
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
          sp.mat.opacity = (1 - life) * 0.2;
        } else {
          sp.mesh.position.set(
            tugGroup.position.x + (sIdx % 2 === 0 ? -1.2 : 1.2),
            tugGroup.position.y + 7.1 + life * 4.0,
            tugGroup.position.z + 1.7 + life * 2.2
          );
          sp.mesh.scale.setScalar(0.4 + life * 1.5);
          sp.mat.opacity = (1 - life) * 0.16;
        }
      });

      // Camera Presets
      const quayFocusIdx =
        truckPhases[0] >= 0.30 && truckPhases[0] <= 0.80 ? 0 : 1;
      const quayCraneIdx = assignedCranes[quayFocusIdx];
      const quayCraneX = craneRigs[quayCraneIdx].worldX;
      const quayHoldWorldX = VESSEL_X + HOLD_LOCAL_X[quayCraneIdx];

      const preset = simRef.current.cameraPreset;
      const primaryTractor = fleet[0].tractorGroup.position;
      if (preset === "TRUCK") {
        vCamGoalTarget.set(
          primaryTractor.x,
          primaryTractor.y + 2.0,
          primaryTractor.z
        );
        vCamGoalPos.set(
          primaryTractor.x - 15,
          primaryTractor.y + 10.5,
          primaryTractor.z + 17
        );
        camera.position.lerp(vCamGoalPos, 0.055);
        controls.target.lerp(vCamGoalTarget, 0.08);
      } else if (simRef.current.presetJustChanged) {
        if (preset === "OVERVIEW") {
          vCamGoalPos.set(-56, 38, 68);
          vCamGoalTarget.set(0, 5.5, 4);
        } else if (preset === "WAREHOUSE") {
          vCamGoalPos.set(-18, 12.5, -6);
          vCamGoalTarget.set(0, 4.8, -26);
        } else if (preset === "HOLDS_CABIN") {
          // Close high-angle view looking straight down into the Open Cargo Hold & Transparent Crane Cabin!
          vCamGoalPos.set(quayCraneX - 9.5, 18.5, VESSEL_Z - 15.5);
          vCamGoalTarget.set(quayHoldWorldX - 1.5, 4.8, VESSEL_Z);
        } else if (preset === "BRIDGE_DECK") {
          // Close-up of the Transparent Navigation Bridge Officers & Walking Vessel Deck Crew!
          vCamGoalPos.set(VESSEL_X - 16.5, 19.2, VESSEL_Z - 14.5);
          vCamGoalTarget.set(VESSEL_X - 30.2, 15.2, VESSEL_Z);
        } else if (preset === "TUGBOAT") {
          // Close-up of Tugboat 360° Transparent Wheelhouse Captain & Deckhands!
          vCamGoalPos.set(TUG_BASE_X + 12.5, 9.2, TUG_BASE_Z - 8.5);
          vCamGoalTarget.set(TUG_BASE_X, 5.2, TUG_BASE_Z + 0.5);
        }
        camera.position.lerp(vCamGoalPos, 0.07);
        controls.target.lerp(vCamGoalTarget, 0.07);
        if (camera.position.distanceTo(vCamGoalPos) < 0.45) {
          simRef.current.presetJustChanged = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (
        elapsed - lastTelemetryPush > 0.08 ||
        Math.abs(masterP - prevProgress) > 0.02
      ) {
        lastTelemetryPush = elapsed;
        prevProgress = masterP;
        setProgress(masterP);
        const focusCt = craneTargets[quayCraneIdx];
        const slewDeg = Math.round((focusCt.slew * 180) / Math.PI);
        const radiusM = Number(
          (0.35 + BOOM_LEN * Math.cos(focusCt.elev)).toFixed(1)
        );
        setActiveCraneIdx(quayCraneIdx);
        setTelemetry({
          truckSpeedKmh: primarySpeedKmh,
          craneSlewDeg: slewDeg,
          craneRadiusM: radiusM,
          hitchAngleDeg: primaryHitchDeg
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
      calmWorkers.forEach((w) => w.mixer.stopAllAction());
      if (currentEnvRT) currentEnvRT.dispose();
      pmremGenerator.dispose();
      oceanNormals.dispose();
      concreteTex.map.dispose();
      concreteTex.bump.dispose();
      roadStripeTex.dispose();
      corrugatedBump.dispose();
      contactAOTex.dispose();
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
              Super Admin Exclusive | Open Holds &amp; Transparent Cabins
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <Users className="w-2.5 h-2.5" />
              {crewLoaded
                ? "16 Kru Aktif (4 Operator Crane + 6 Vessel + 3 Tug + 3 Dermaga)"
                : "Memuat Kru 3D..."}
            </span>
          </div>
          <h1 className="text-base sm:text-lg font-black tracking-tight uppercase font-mono text-white flex items-center gap-2">
            <Ship className="w-5 h-5 text-sky-400" />
            <span>Simulasi 3D Pengiriman Gudang ke Kapal</span>
          </h1>
          <p className="text-xs text-slate-400">
            Dilengkapi 4 ruang palka terbuka berisi kargo, kaca transparan pada ke-4 kabin crane, anjungan <strong className="text-amber-300">MV. Arimbi Baruna</strong> &amp; wheelhouse <strong className="text-orange-300">TB. Bahtera Perkasa</strong> beserta kru yang bertugas.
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
              { id: "WAREHOUSE", label: "Kanopi Gudang", icon: Warehouse },
              { id: "TRUCK", label: "Ikuti Truk", icon: Truck },
              { id: "HOLDS_CABIN", label: "Palka & Kabin Crane", icon: Eye },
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
            <span className="text-emerald-400">16 CREW LIVE</span>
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
              <span className="text-[9px] text-slate-400 block">TRUK | TEKUK</span>
              <strong className="text-sky-300 text-xs">
                {telemetry.truckSpeedKmh} km/j | {telemetry.hitchAngleDeg}°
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
