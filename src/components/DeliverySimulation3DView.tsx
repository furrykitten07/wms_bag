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
  Users
} from "lucide-react";

type CameraPreset =
  | "OVERVIEW"
  | "WAREHOUSE"
  | "TRUCK"
  | "CREW"
  | "CRANES"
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
    label: "1. Pemuatan Forklift di Gudang Merak",
    shortLabel: "Muat Gudang",
    desc: "Forklift memuat peti suku cadang ke semi-trailer, diawasi petugas loading gudang.",
    range: [0, 0.14]
  },
  {
    id: 2,
    label: "2. Konvoi Semi-Trailer ke Dermaga",
    shortLabel: "Transit Truk",
    desc: "Traktor 6x4 berbelok mulus dengan gandengan articulated fifth-wheel menuju dermaga.",
    range: [0.14, 0.38]
  },
  {
    id: 3,
    label: "3. Aba-Aba Signalman & Kait Crane",
    shortLabel: "Kait Crane",
    desc: "Petugas rigger & signalman mengarahkan penurunan spreader hook tepat ke atas peti.",
    range: [0.38, 0.50]
  },
  {
    id: 4,
    label: "4. Hoisting & Swing Berayun ke Palka",
    shortLabel: "Hoist & Swing",
    desc: "Lattice crane mengangkat peti menuju palka kapal sementara truk berangkat kembali.",
    range: [0.50, 0.68]
  },
  {
    id: 5,
    label: "5. Penurunan ke Palka & Pengawalan Kru",
    shortLabel: "Masuk Palka",
    desc: "Bosun dek kapal memantau penurunan peti ke dalam palka MV. Arimbi Baruna.",
    range: [0.68, 0.80]
  },
  {
    id: 6,
    label: "6. Sirkulasi Kontinu 2 Armada",
    shortLabel: "Loop Kontinu",
    desc: "Armada kembali mulus lewat jalur lingkar sementara armada berikutnya telah berjalan.",
    range: [0.80, 1.0]
  }
];

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

// Extra-silky quintic C2 smootherstep (zero acceleration jerk at start/stop!)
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

  ctx.fillStyle = "#b8c2cc";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 6500; i++) {
    const rx = (i * 73) % size;
    const ry = (i * 139) % size;
    const shade = 165 + ((i * 29) % 42);
    ctx.fillStyle = `rgba(${shade},${shade + 3},${shade + 6},0.28)`;
    ctx.fillRect(rx, ry, 2, 2);
  }

  ctx.strokeStyle = "rgba(51,65,85,0.46)";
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
  map.repeat.set(14, 7);

  const bump = new THREE.CanvasTexture(canvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(14, 7);

  return { map, bump };
}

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

  ctx.fillStyle = "rgba(248,250,252,0.55)";
  ctx.fillRect(0, 8, size, 4);
  ctx.fillRect(0, size - 12, size, 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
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

// ============================================================================
// HIGH-RESOLUTION PARAMETRIC NAVAL BULK CARRIER & ASD TUGBOAT HULLS
// ============================================================================

/**
 * Generates a sleek, smooth, vertex-colored Handymax Bulk Carrier hull
 * (`MV. Arimbi Baruna`) from x = -36 (cruiser transom stern) to x = +45 (clipper bow)
 * with curved bilges, flared forecastle sheer, skeg stern, and crisp waterline boot-top!
 */
function createHighDetailVesselHullGeometry(): THREE.BufferGeometry {
  const numStations = 40;
  const halfProfilePts = 14; // 29 points around full cross-section for silky curves
  const ringCount = halfProfilePts * 2 + 1;

  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cBottom = new THREE.Color("#6b1212"); // Deep anti-fouling red
  const cBoot = new THREE.Color("#b91c1c"); // Waterline boot-top red
  const cPlimsoll = new THREE.Color("#f1f5f9"); // Crisp white waterline stripe
  const cTopside = new THREE.Color("#0f1829"); // Marine charcoal-navy steel
  const cBulwark = new THREE.Color("#1e293b");
  const tmpCol = new THREE.Color();

  for (let i = 0; i < numStations; i++) {
    const t = i / (numStations - 1); // 0 = stern (-36), 1 = bow tip (+45)
    const x = -36.0 + t * 81.0;

    // Longitudinal half-beam envelope (parallel midbody from t=0.18..0.68)
    let deckBeam = 7.65;
    let wlBeam = 7.6;
    let keelBeam = 6.2;
    let yKeel = -2.8;
    let yDeck = 4.82;
    let flare = 0.15;

    if (t < 0.18) {
      // Cruiser stern overhang & skeg taper
      const s = t / 0.18; // 0 at stern transom, 1 at aft quarter
      const easeS = Math.sin(s * Math.PI * 0.5);
      deckBeam = 4.4 + (7.65 - 4.4) * Math.pow(easeS, 0.72);
      wlBeam = 1.6 + (7.6 - 1.6) * Math.pow(easeS, 0.95);
      keelBeam = 0.25 + (6.2 - 0.25) * Math.pow(s, 1.5);
      yKeel = THREE.MathUtils.lerp(0.95, -2.8, smooth01(Math.min(1, s * 1.35)));
      yDeck = 4.82 + Math.pow(1 - s, 2) * 0.55; // Stern sheer rise
      flare = 0.35 * (1 - s);
    } else if (t > 0.66) {
      // Sleek S-curved clipper bow entrance + raised forecastle sheer
      const b = (t - 0.66) / 0.34; // 0 at forward shoulder, 1 at stem tip
      const bowEntrance = Math.cos(b * Math.PI * 0.5);
      deckBeam = 7.65 * Math.pow(Math.max(0, bowEntrance), 0.68) + 0.06 * (1 - b);
      wlBeam = 7.6 * Math.pow(Math.max(0, bowEntrance), 1.32);
      keelBeam = 6.2 * Math.pow(Math.max(0, bowEntrance), 1.95);
      yDeck = 4.82 + Math.pow(b, 1.55) * 1.72; // Graceful forecastle sheer (+1.72m!)
      // Rake stem upward near extreme tip above bulbous bow
      if (b > 0.86) {
        const tipT = (b - 0.86) / 0.14;
        yKeel = THREE.MathUtils.lerp(-2.5, 1.45, tipT * tipT);
      } else {
        yKeel = THREE.MathUtils.lerp(-2.8, -2.5, b);
      }
      flare = 0.25 + b * 0.85;
    }

    // Build smooth cross-section from Port Gunwale (-Z) -> Keel (0) -> Starboard Gunwale (+Z)
    for (let j = -halfProfilePts; j <= halfProfilePts; j++) {
      const side = j < 0 ? -1 : j > 0 ? 1 : 0;
      const u = Math.abs(j) / halfProfilePts; // 0 at center keel, 1 at gunwale

      let py = yKeel;
      let halfZ = 0;

      if (u < 0.32) {
        // Flat bottom to bilge radius
        const bu = u / 0.32;
        halfZ = keelBeam * bu;
        py = yKeel + Math.pow(bu, 2.2) * 0.28;
      } else {
        // Rounded bilge turn -> vertical/flared topsides -> gunwale
        const su = (u - 0.32) / 0.68; // 0 at bilge, 1 at deck gunwale
        const bilgeCurve = Math.sin(su * Math.PI * 0.5);
        py = yKeel + 0.28 + (yDeck - (yKeel + 0.28)) * Math.pow(su, 0.92);
        const midZ = keelBeam + (wlBeam - keelBeam) * Math.pow(bilgeCurve, 0.55);
        const topFlare = Math.pow(Math.max(0, su - 0.45) / 0.55, 1.65) * flare;
        halfZ = THREE.MathUtils.lerp(midZ, deckBeam, Math.pow(su, 1.25)) + topFlare * 0.35;
      }

      const pz = side * halfZ;
      positions.push(x, py, pz);
      uvs.push(t * 10, (j + halfProfilePts) / (ringCount - 1));

      // Crisp vertex-painted marine livery along exact world Y waterline!
      if (py < -0.25) {
        tmpCol.copy(cBottom);
      } else if (py < 1.08) {
        tmpCol.copy(cBoot);
      } else if (py < 1.26) {
        tmpCol.copy(cPlimsoll);
      } else if (py > yDeck - 0.22) {
        tmpCol.copy(cBulwark);
      } else {
        tmpCol.copy(cTopside);
      }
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

  // Cap Transom Stern cleanly
  const sternCenterIdx = positions.length / 3;
  positions.push(-36.0, 3.2, 0);
  colors.push(cTopside.r, cTopside.g, cTopside.b);
  uvs.push(0, 0.5);
  for (let j = 0; j < ringCount - 1; j++) {
    indices.push(sternCenterIdx, j, j + 1);
  }

  // Cap Continuous Shaped Deck (Port gunwale `j=0` across to Starboard gunwale `j=ringCount-1`!)
  for (let i = 0; i < numStations - 1; i++) {
    const port0 = i * ringCount;
    const port1 = (i + 1) * ringCount;
    const stbd0 = i * ringCount + (ringCount - 1);
    const stbd1 = (i + 1) * ringCount + (ringCount - 1);
    indices.push(port0, stbd0, port1);
    indices.push(port1, stbd0, stbd1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a sleek Damen-style ASD Harbour Tugboat Hull along local Z (-7.5 stern to +8.2 bow)
 */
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
    const t = i / (numSt - 1); // 0 = stern (-7.6), 1 = bow (+8.2)
    const z = -7.6 + t * 15.8;

    // Stout wide beam with rounded spoon bow and rounded transom stern
    let halfBeam = 3.45;
    if (t < 0.22) {
      halfBeam = 3.45 * Math.sin((t / 0.22) * Math.PI * 0.5 * 0.88 + 0.12 * Math.PI * 0.5);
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
      const pz = z;
      const px = side * halfBeam * Math.sin(u * Math.PI * 0.5);

      positions.push(px, py, pz);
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

// Cylinder strut & Lattice Boom helpers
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
    craneRadiusM: 5.5,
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
    scene.fog = new THREE.FogExp2("#cfe4f7", 0.0021);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 1600);
    camera.position.set(-54, 34, 64);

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
    controls.minDistance = 8;
    controls.maxDistance = 210;
    controls.target.set(-3, 5.5, 10);

    const onUserControlStart = () => {
      simRef.current.presetJustChanged = false;
    };
    controls.addEventListener("start", onUserControlStart);

    // Physical Sky + PMREM Live HDRI Reflections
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

    // Planar Reflection Ocean (`Water.js`)
    const oceanNormals = createOceanNormalTexture(256);
    const waterGeo = new THREE.PlaneGeometry(1400, 1400);
    const water = new Water(waterGeo, {
      textureWidth: 1024,
      textureHeight: 1024,
      waterNormals: oceanNormals,
      sunDirection: new THREE.Vector3(),
      sunColor: 0xffffff,
      waterColor: 0x003b5c,
      distortionScale: 2.5,
      fog: true
    });
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, 0, 140);
    if (water.material.uniforms.size) {
      water.material.uniforms.size.value = 2.4;
    }
    scene.add(water);

    // Lights
    const hemiLight = new THREE.HemisphereLight("#e0f2fe", "#334155", 0.8);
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
          hemiInt: 0.3,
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
      scene.environmentIntensity = mode === "NIGHT" ? 0.48 : 0.92;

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
    // SHARED MATERIALS & CONTACT AO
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
    const bagTealBlueMat = new THREE.MeshStandardMaterial({
      color: "#0369a1",
      roughness: 0.32,
      metalness: 0.42
    });

    // ==========================================================================
    // PORT APRON, SEAWALL & SWEEPING CURVED ROAD NETWORK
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

    // Asphalt Road Network (with wide corner fillets for semi-trailer sweep!)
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

    addRoadStrip(-34, -4.5, 8.2, 24.5, "Z");
    addRoadStrip(0.5, 6.2, 77.5, 8.2, "X");
    addRoadStrip(35, -1.5, 8.2, 20.5, "Z");
    addRoadStrip(0.5, -9.8, 77.5, 7.2, "X");

    // ==========================================================================
    // WAREHOUSE MERAK - PT. BAG + FORKLIFT + CONTAINERS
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

    const bayCavity = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 5.5, 1.2),
      new THREE.MeshStandardMaterial({
        color: "#1e293b",
        emissive: "#fef3c7",
        emissiveIntensity: 0.24,
        roughness: 0.9
      })
    );
    bayCavity.position.set(4.0, 2.75, 8.55);
    whGroup.add(bayCavity);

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

    // Forklift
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

    // Security Gatehouse
    const gateGroup = new THREE.Group();
    gateGroup.position.set(-28.8, APRON_Y, -3.5);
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
    barrierPost.position.set(-1.55, 0.62, 1.1);
    gateGroup.add(barrierPost);

    const barrierPivot = new THREE.Group();
    barrierPivot.position.set(-1.55, 1.15, 1.1);
    gateGroup.add(barrierPivot);

    const barrierArm = new THREE.Mesh(
      new THREE.BoxGeometry(6.5, 0.14, 0.14),
      new THREE.MeshStandardMaterial({ color: "#ef4444", roughness: 0.4 })
    );
    barrierArm.position.set(-3.25, 0, 0);
    barrierPivot.add(barrierArm);

    // Corrugated ISO Containers & Light Towers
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

        const doorTrim = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 2.52, 2.38),
          chromeMat
        );
        doorTrim.position.set(stack.x + 5.71, APRON_Y + 1.3 + t * 2.62, stack.z);
        landGroup.add(doorTrim);
      }
    });

    const towerCoords = [
      { x: -25, z: 10.4 },
      { x: 0, z: 10.4 },
      { x: 25, z: 10.4 },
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
    // HIGH-DETAIL GEARED BULK CARRIER: MV. ARIMBI BARUNA (4 LATTICE CRANES)
    // ==========================================================================
    const VESSEL_X = 4.0;
    const VESSEL_Z = 23.5;
    const DECK_H = 4.82;
    const CRANE_LOCAL_X = [-19.5, -8.5, 2.5, 13.5];
    const HOLD_LOCAL_X = [-14.0, -3.0, 8.0, 19.0];
    const BOOM_LEN = 22.0;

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

    // 1. Smooth 40-station Vertex-Painted Naval Hull + Bulbous Bow + Rudder & Propeller
    const shipHullGeo = createHighDetailVesselHullGeometry();
    const shipHullMesh = new THREE.Mesh(shipHullGeo, hullVertexMat);
    shipHullMesh.castShadow = true;
    shipHullMesh.receiveShadow = true;
    vesselGroup.add(shipHullMesh);

    // Streamlined Underwater Bulbous Bow
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(1.45, 20, 16),
      hullRedMat
    );
    bulb.scale.set(2.8, 0.92, 0.82);
    bulb.position.set(43.2, -0.55, 0);
    vesselGroup.add(bulb);

    // Stern Rudder & Bronze Propeller
    const rudder = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 3.2, 0.28),
      hullRedMat
    );
    rudder.position.set(-34.2, -1.0, 0);
    vesselGroup.add(rudder);

    const bronzeProp = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.22, 10, 16),
      craneYellowMat
    );
    bronzeProp.rotation.y = Math.PI / 2;
    bronzeProp.position.set(-32.2, -1.2, 0);
    vesselGroup.add(bronzeProp);

    // Main Non-Skid Weather Deck Overlay + Port/Starboard Safety Bulwark & Handrails
    const mainDeckOverlay = new THREE.Mesh(
      new THREE.BoxGeometry(56, 0.14, 14.8),
      deckGreenMat
    );
    mainDeckOverlay.position.set(-2.5, DECK_H + 0.05, 0);
    mainDeckOverlay.receiveShadow = true;
    vesselGroup.add(mainDeckOverlay);

    // White Safety Pipe Stanchions & Top Handrails along Deck Edges
    for (const side of [-1, 1]) {
      const topRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 52, 8),
        superstructureMat
      );
      topRail.rotation.z = Math.PI / 2;
      topRail.position.set(-1, DECK_H + 1.05, side * 7.42);
      vesselGroup.add(topRail);

      const midRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 52, 8),
        superstructureMat
      );
      midRail.rotation.z = Math.PI / 2;
      midRail.position.set(-1, DECK_H + 0.58, side * 7.42);
      vesselGroup.add(midRail);

      for (let rx = -26; rx <= 25; rx += 3.2) {
        const stanchion = new THREE.Mesh(
          new THREE.CylinderGeometry(0.035, 0.035, 1.05, 6),
          superstructureMat
        );
        stanchion.position.set(rx, DECK_H + 0.54, side * 7.42);
        vesselGroup.add(stanchion);
      }

      // Starboard / Port Deck Fire-Main & Ballast Pipelines
      const deckPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 48, 10),
        side === 1 ? hullRedMat : deckGreenMat
      );
      deckPipe.rotation.z = Math.PI / 2;
      deckPipe.position.set(1, DECK_H + 0.24, side * 6.35);
      vesselGroup.add(deckPipe);
    }

    // Forecastle Anchor Windlasses, Recessed Stockless Anchors & Forward Signal Mast
    for (const side of [-1, 1]) {
      const windlass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.55, 1.35, 12),
        darkSteelMat
      );
      windlass.rotation.x = Math.PI / 2;
      windlass.position.set(34.5, DECK_H + 1.15, side * 1.9);
      vesselGroup.add(windlass);

      // Black Stockless Anchor stowed on bow flare
      const anchorFluke = new THREE.Mesh(
        new THREE.BoxGeometry(1.35, 1.55, 0.28),
        darkSteelMat
      );
      anchorFluke.position.set(39.4, 3.85, side * 3.18);
      anchorFluke.rotation.y = side * 0.42;
      anchorFluke.rotation.z = -0.35;
      vesselGroup.add(anchorFluke);
    }

    const foreMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.28, 9.2, 10),
      superstructureMat
    );
    foreMast.position.set(37.2, DECK_H + 5.4, 0);
    foreMast.rotation.z = 0.08;
    foreMast.castShadow = true;
    vesselGroup.add(foreMast);

    const foreYardarm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 4.4, 8),
      superstructureMat
    );
    foreYardarm.rotation.x = Math.PI / 2;
    foreYardarm.position.set(37.0, DECK_H + 8.4, 0);
    vesselGroup.add(foreYardarm);

    // Curved-Bow Nameplates & Draft Marks
    const shipSignTex = createSignTexture(
      "MV. ARIMBI BARUNA",
      "JAKARTA | IMO 9842108 | PT. BAG FLEET",
      "#0b1324",
      "#f59e0b"
    );
    for (const side of [-1, 1]) {
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(15.5, 2.15),
        new THREE.MeshBasicMaterial({ map: shipSignTex })
      );
      plate.position.set(5.5, 3.25, side * 7.68);
      if (side === -1) plate.rotation.y = Math.PI;
      vesselGroup.add(plate);
    }

    // Mooring Hawsers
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
      new THREE.Vector3(VESSEL_X - 28, 5.05, VESSEL_Z - 7.1),
      new THREE.Vector3(-30, APRON_Y + 0.66, QUAY_Z - 0.7)
    );
    addHawser(
      new THREE.Vector3(VESSEL_X + 33, 5.55, VESSEL_Z - 4.9),
      new THREE.Vector3(34, APRON_Y + 0.66, QUAY_Z - 0.7)
    );

    // 2. Sleek Sloped 5-Tier Aft Accommodation Superstructure + Exterior Gangways
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(-28.2, DECK_H, 0);
    vesselGroup.add(bridgeGroup);

    const bridgeGlassMat = new THREE.MeshStandardMaterial({
      color: "#0284c7",
      emissive: "#38bdf8",
      emissiveIntensity: 0.3,
      roughness: 0.08,
      metalness: 0.92
    });
    lampEmissiveMats.push(bridgeGlassMat);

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

      // Wrap-around exterior deck walkway lip + white railing
      const walkLip = new THREE.Mesh(
        new THREE.BoxGeometry(blockW + 1.1, 0.16, blockD + 1.1),
        superstructureMat
      );
      walkLip.position.set(xCenter + 0.15, yCenter + 1.22, 0);
      bridgeGroup.add(walkLip);

      // Cabin porthole strip
      const winBand = new THREE.Mesh(
        new THREE.BoxGeometry(blockW + 0.08, 0.42, blockD + 0.08),
        darkSteelMat
      );
      winBand.position.set(xCenter, yCenter + 0.3, 0);
      bridgeGroup.add(winBand);

      // Exterior inclined gangway stair on port side
      const stair = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 0.16, 0.65),
        darkSteelMat
      );
      stair.position.set(xCenter + 1.2, yCenter, -(blockD / 2 + 0.35));
      stair.rotation.z = 0.68;
      bridgeGroup.add(stair);
    }

    // Enclosed Navigation Bridge + Angled Forward Windows + Bridge Wings
    const bridgeHouse = new THREE.Mesh(
      new THREE.BoxGeometry(5.5, 2.4, 16.4),
      superstructureMat
    );
    bridgeHouse.position.set(-1.3, 11.05, 0);
    bridgeHouse.castShadow = true;
    bridgeGroup.add(bridgeHouse);

    const bridgeVisor = new THREE.Mesh(
      new THREE.BoxGeometry(6.1, 0.28, 16.8),
      superstructureMat
    );
    bridgeVisor.position.set(-1.1, 12.3, 0);
    bridgeGroup.add(bridgeVisor);

    const bridgeWindshield = new THREE.Mesh(
      new THREE.BoxGeometry(5.68, 0.98, 15.2),
      bridgeGlassMat
    );
    bridgeWindshield.position.set(-1.18, 11.3, 0);
    bridgeGroup.add(bridgeWindshield);

    const portNavLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 10),
      new THREE.MeshBasicMaterial({ color: "#ff2a2a" })
    );
    portNavLight.position.set(-1.1, 11.45, -8.25);
    bridgeGroup.add(portNavLight);

    const stbdNavLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 10),
      new THREE.MeshBasicMaterial({ color: "#22ff66" })
    );
    stbdNavLight.position.set(-1.1, 11.45, 8.25);
    bridgeGroup.add(stbdNavLight);

    // Davit Lifeboats + VSAT Radomes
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
      radome.position.set(-0.8, 13.0, side * 4.3);
      bridgeGroup.add(radome);
    }

    // Raked Aerodynamic Funnel Casing + Exhaust Pipes
    const funnelGroup = new THREE.Group();
    funnelGroup.position.set(-4.3, 12.6, 0);
    funnelGroup.rotation.z = 0.14; // Sleek aft rake!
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

    const funnelCap = new THREE.Mesh(
      new THREE.CylinderGeometry(1.28, 1.28, 0.45, 20),
      darkSteelMat
    );
    funnelCap.scale.set(1.35, 1, 0.85);
    funnelCap.position.set(0, 2.8, 0);
    funnelGroup.add(funnelCap);

    // Radar Mast
    const radarMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.34, 5.4, 10),
      superstructureMat
    );
    radarMast.position.set(-1.0, 14.9, 0);
    bridgeGroup.add(radarMast);

    const radarScanner = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.26, 3.4),
      craneYellowMat
    );
    radarScanner.position.set(-1.0, 17.45, 0);
    bridgeGroup.add(radarScanner);

    // 3. 4 Ribbed Cargo Hold Coamings & MacGregor Hatch Covers
    const woodCrateMat = new THREE.MeshStandardMaterial({
      color: "#b45309",
      bumpMap: corrugatedBump,
      bumpScale: 0.03,
      roughness: 0.68
    });
    const holdHatches: THREE.Mesh[] = [];
    HOLD_LOCAL_X.forEach((hx) => {
      addAODecal(vesselGroup, hx, DECK_H, 0, 9.2, 11.0, 0.65);

      const coaming = new THREE.Mesh(
        new THREE.BoxGeometry(7.6, 1.5, 9.6),
        coamingRedMat
      );
      coaming.position.set(hx, DECK_H + 0.75, 0);
      coaming.castShadow = true;
      coaming.receiveShadow = true;
      vesselGroup.add(coaming);

      // Vertical steel stiffener brackets along coaming walls
      for (let sx = -3.2; sx <= 3.2; sx += 1.6) {
        for (const sz of [-4.86, 4.86]) {
          const rib = new THREE.Mesh(
            new THREE.BoxGeometry(0.14, 1.42, 0.22),
            coamingRedMat
          );
          rib.position.set(hx + sx, DECK_H + 0.72, sz);
          vesselGroup.add(rib);
        }
      }

      const holdPit = new THREE.Mesh(
        new THREE.BoxGeometry(6.85, 0.22, 8.85),
        new THREE.MeshStandardMaterial({ color: "#090d16", roughness: 0.95 })
      );
      holdPit.position.set(hx, DECK_H + 1.42, 0);
      vesselGroup.add(holdPit);

      const stowed = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 1.35, 2.1),
        woodCrateMat
      );
      stowed.position.set(hx - 1.4, DECK_H + 1.7, -1.8);
      vesselGroup.add(stowed);

      const hatchCover = new THREE.Mesh(
        new THREE.BoxGeometry(3.55, 0.34, 9.25),
        new THREE.MeshStandardMaterial({
          color: "#475569",
          bumpMap: corrugatedBump,
          bumpScale: 0.04,
          metalness: 0.55,
          roughness: 0.42
        })
      );
      hatchCover.position.set(hx - 1.8, DECK_H + 1.6, 0);
      hatchCover.castShadow = true;
      vesselGroup.add(hatchCover);
      holdHatches.push(hatchCover);
    });

    // 4. 4 Geared Open-Lattice Cranes (#1 - #4)
    interface CraneRig {
      turret: THREE.Group;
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
      prevTipX: number;
      prevTipZ: number;
      swayX: number;
      swayZ: number;
      swayVelX: number;
      swayVelZ: number;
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
        new THREE.BoxGeometry(2.45, 3.25, 3.5),
        craneYellowMat
      );
      house.position.set(0, 1.62, -0.45);
      house.castShadow = true;
      turret.add(house);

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

      // Each crane gets its own independent Hoist Cable & Spreader Hook Block!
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
        worldX: VESSEL_X + cx,
        prevTipX: VESSEL_X + cx + 5.5,
        prevTipZ: VESSEL_Z,
        swayX: 0,
        swayZ: 0,
        swayVelX: 0,
        swayVelZ: 0
      });
    });

    // ==========================================================================
    // MODERN DAMEN-STYLE ASD HARBOUR TUGBOAT: TB. BAHTERA PERKASA
    // ==========================================================================
    const tugGroup = new THREE.Group();
    tugGroup.position.set(22, 0, 41);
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

    const tugCabMat = new THREE.MeshStandardMaterial({
      color: "#ea580c",
      roughness: 0.32,
      metalness: 0.25
    });
    const tugHouse = new THREE.Mesh(
      new THREE.CylinderGeometry(2.1, 2.45, 2.2, 16),
      superstructureMat
    );
    tugHouse.scale.set(1, 1, 1.25);
    tugHouse.position.set(0, 3.35, 0.9);
    tugHouse.castShadow = true;
    tugGroup.add(tugHouse);

    // 360-Visibility Sloped Wheelhouse
    const tugBridge = new THREE.Mesh(
      new THREE.CylinderGeometry(1.78, 2.02, 1.85, 16),
      tugCabMat
    );
    tugBridge.scale.set(1, 1, 1.2);
    tugBridge.position.set(0, 5.25, 1.05);
    tugGroup.add(tugBridge);

    const tugGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(1.84, 1.96, 0.92, 16),
      bridgeGlassMat
    );
    tugGlass.scale.set(1, 1, 1.2);
    tugGlass.position.set(0, 5.4, 1.05);
    tugGroup.add(tugGlass);

    for (const sx of [-1.15, 1.15]) {
      const stack = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.38, 3.1, 14),
        darkSteelMat
      );
      stack.rotation.x = -0.14;
      stack.position.set(sx, 5.3, -1.65);
      tugGroup.add(stack);
    }

    const tugMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.16, 3.4, 8),
      superstructureMat
    );
    tugMast.position.set(0, 7.6, 1.0);
    tugGroup.add(tugMast);

    const wakeTex = createContactAOTexture();
    const wakeMat = new THREE.MeshBasicMaterial({
      color: "#e0f2fe",
      alphaMap: wakeTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false
    });
    const tugWake = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 14.5), wakeMat);
    tugWake.rotation.x = -Math.PI / 2;
    tugWake.position.set(0, 0.14, -12.6);
    tugGroup.add(tugWake);

    // Volumetric Exhaust Smoke Puffs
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
        opacity: 0.25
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
    // ARTICULATED 2-TRUCK FLEET (TRACTOR + FIFTH-WHEEL SEMI-TRAILER + STEERING!)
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

    const TRAILER_WHEELBASE = 6.2; // Distance from kingpin hitch to trailer rear bogie center
    const CRATE_TRAILER_LOCAL_Z = -3.1; // Center of cargo crate in trailerGroup local space (relative to kingpin at z=0!)

    const createArticulatedTruck = (
      cabMat: THREE.Material,
      crateTitle: string
    ): ArticulatedTruckRig => {
      // 1. Prime Mover 6x4 Tractor (origin at chassis midpoint, facing +Z)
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

      // Fifth-wheel turntable coupler plate at local z = -1.35
      const fifthWheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.58, 0.62, 0.14, 16),
        darkSteelMat
      );
      fifthWheel.position.set(0, 1.05, -1.35);
      tractorGroup.add(fifthWheel);

      const kingpinNode = new THREE.Object3D();
      kingpinNode.position.set(0, 1.12, -1.35);
      tractorGroup.add(kingpinNode);

      // Suspended Cab Group (leans naturally on turns & braking!)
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
        bridgeGlassMat
      );
      cabWindshield.position.set(0, 1.56, 1.12);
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
        // Lug nut bar so wheel spin is clearly visible!
        const hubBar = new THREE.Mesh(
          new THREE.BoxGeometry(0.39, 0.09, 0.42),
          darkSteelMat
        );
        tire.add(hubBar);
        allWheelSpinners.push(tire);
        return tire;
      };

      // Front Steerable Axle (z = +2.15)
      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * 1.18, 0.52, 2.15);
        pivot.add(makeWheel());
        tractorGroup.add(pivot);
        steerPivots.push(pivot);
      }
      // Rear Tandem Drive Axles (z = -0.75, -1.95)
      for (const wz of [-0.75, -1.95]) {
        for (const side of [-1, 1]) {
          const wWrap = new THREE.Group();
          wWrap.position.set(side * 1.22, 0.52, wz);
          wWrap.add(makeWheel());
          tractorGroup.add(wWrap);
        }
      }

      // 2. Independent 40ft Semi-Trailer (Origin at Kingpin (0,0,0), extends backward to z = -8.2!)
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

      // Trailer Rear Bogie Axles (around z = -5.65 & -6.85 -> average -6.25 = TRAILER_WHEELBASE!)
      for (const wz of [-5.6, -6.8]) {
        for (const side of [-1, 1]) {
          const wWrap = new THREE.Group();
          wWrap.position.set(side * 1.22, 0.52, wz);
          wWrap.add(makeWheel());
          trailerGroup.add(wWrap);
        }
      }

      // Trailer LED Tail Lights & Rear Underrun Bumper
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

      // 3. Dedicated Cargo Crate for this Truck Cycle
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
        trailerAxlePos: new THREE.Vector3(-34, APRON_Y, -21),
        prevTractorPos: new THREE.Vector3(-34, APRON_Y, -12.5),
        prevYaw: 0,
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
    // SKELETAL RIGGED HUMAN PORT & SHIP CREW (`Xbot.glb` + AnimationMixer)
    // ==========================================================================
    interface RiggedWorker {
      role: "SIGNALMAN" | "RIGGER" | "WAREHOUSE" | "DECKHAND" | "INSPECTOR";
      root: THREE.Group;
      mixer: THREE.AnimationMixer;
      idleAction: THREE.AnimationAction | null;
      walkAction: THREE.AnimationAction | null;
      agreeAction: THREE.AnimationAction | null;
      currentState: "IDLE" | "WALK";
      headBone: THREE.Object3D | null;
      neckBone: THREE.Object3D | null;
      rightArmBone: THREE.Object3D | null;
      rightForeArmBone: THREE.Object3D | null;
      leftArmBone: THREE.Object3D | null;
      spineBone: THREE.Object3D | null;
      smoothLookYaw: number;
      smoothLookPitch: number;
      waveBlend: number;
    }

    const riggedWorkers: RiggedWorker[] = [];
    let isDisposed = false;

    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
      "/models/Xbot.glb",
      (gltf) => {
        if (isDisposed) return;

        const workerConfigs: Array<{
          role: RiggedWorker["role"];
          suitColor: string;
          jointColor: string;
          helmetColor: string;
          parent: THREE.Object3D;
          initPos: [number, number, number];
        }> = [
          {
            role: "SIGNALMAN",
            suitColor: "#84cc16", // High-vis lime vest
            jointColor: "#1e293b",
            helmetColor: "#f8fafc", // White supervisor helmet
            parent: scene,
            initPos: [-2.0, APRON_Y, 10.1]
          },
          {
            role: "RIGGER",
            suitColor: "#f97316", // Safety orange coverall
            jointColor: "#1e293b",
            helmetColor: "#facc15", // Yellow hardhat
            parent: scene,
            initPos: [-7.5, APRON_Y, 9.6]
          },
          {
            role: "WAREHOUSE",
            suitColor: "#2563eb", // PT. BAG blue uniform
            jointColor: "#0f172a",
            helmetColor: "#facc15",
            parent: scene,
            initPos: [-38.2, APRON_Y, -14.5]
          },
          {
            role: "DECKHAND",
            suitColor: "#ea580c", // Marine deck orange coverall
            jointColor: "#1e293b",
            helmetColor: "#f8fafc",
            parent: vesselGroup,
            initPos: [-7.5, DECK_H + 0.12, -5.8]
          },
          {
            role: "INSPECTOR",
            suitColor: "#eab308", // High-vis yellow jacket
            jointColor: "#1e3a8a",
            helmetColor: "#f8fafc",
            parent: scene,
            initPos: [-8.0, APRON_Y, -5.8]
          }
        ];

        const tmpScale = new THREE.Vector3();

        workerConfigs.forEach((cfg) => {
          const root = new THREE.Group();
          root.position.set(cfg.initPos[0], cfg.initPos[1], cfg.initPos[2]);
          cfg.parent.add(root);

          addAODecal(root, 0, 0, 0, 1.35, 1.35, 0.55);

          const clonedModel = cloneSkeleton(gltf.scene);
          clonedModel.scale.setScalar(1.08); // ~1.94m clear industrial visibility
          root.add(clonedModel);

          const suitMat = new THREE.MeshStandardMaterial({
            color: cfg.suitColor,
            roughness: 0.55,
            metalness: 0.1
          });
          const jointMat = new THREE.MeshStandardMaterial({
            color: cfg.jointColor,
            roughness: 0.65,
            metalness: 0.2
          });

          let headBone: THREE.Object3D | null = null;
          let neckBone: THREE.Object3D | null = null;
          let rightArmBone: THREE.Object3D | null = null;
          let rightForeArmBone: THREE.Object3D | null = null;
          let leftArmBone: THREE.Object3D | null = null;
          let spineBone: THREE.Object3D | null = null;

          clonedModel.traverse((node) => {
            if ((node as THREE.Mesh).isMesh) {
              const m = node as THREE.Mesh;
              m.castShadow = true;
              m.receiveShadow = true;
              const oldMat = Array.isArray(m.material)
                ? m.material[0]
                : m.material;
              if (oldMat && /Joints/i.test(oldMat.name)) {
                m.material = jointMat;
              } else {
                m.material = suitMat;
              }
            }
            const nm = node.name || "";
            if (/Head$/i.test(nm) && !/HeadTop/i.test(nm)) headBone = node;
            else if (/Neck$/i.test(nm)) neckBone = node;
            else if (/RightArm$/i.test(nm)) rightArmBone = node;
            else if (/RightForeArm$/i.test(nm)) rightForeArmBone = node;
            else if (/LeftArm$/i.test(nm)) leftArmBone = node;
            else if (/Spine1$/i.test(nm)) spineBone = node;
          });

          // Attach 3D Industrial Safety Hardhat directly onto `headBone`!
          if (headBone) {
            root.updateMatrixWorld(true);
            (headBone as THREE.Object3D).getWorldScale(tmpScale);
            const invBoneScale = 1 / Math.max(0.0001, tmpScale.y);

            const helmetGroup = new THREE.Group();
            helmetGroup.scale.setScalar(invBoneScale);
            helmetGroup.position.set(0, 14.5 * (tmpScale.y < 0.1 ? 1 : 0.01) / (tmpScale.y < 0.1 ? 1 : invBoneScale), 0);
            // Position cleanly on crown in centimeter or meter bone space:
            helmetGroup.position.set(0, 0.145 * invBoneScale, 0.01 * invBoneScale);

            const hMat = new THREE.MeshStandardMaterial({
              color: cfg.helmetColor,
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
          const findClip = (name: string) =>
            gltf.animations.find(
              (a) => a.name.toLowerCase() === name.toLowerCase()
            );

          const idleClip = findClip("idle");
          const walkClip = findClip("walk");
          const agreeClip = findClip("agree");

          const idleAction = idleClip ? mixer.clipAction(idleClip) : null;
          const walkAction = walkClip ? mixer.clipAction(walkClip) : null;
          const agreeAction = agreeClip ? mixer.clipAction(agreeClip) : null;

          if (idleAction) {
            idleAction.play();
          }

          riggedWorkers.push({
            role: cfg.role,
            root,
            mixer,
            idleAction,
            walkAction,
            agreeAction,
            currentState: "IDLE",
            headBone,
            neckBone,
            rightArmBone,
            rightForeArmBone,
            leftArmBone,
            spineBone,
            smoothLookYaw: 0,
            smoothLookPitch: 0,
            waveBlend: 0
          });
        });

        setCrewLoaded(true);
      },
      undefined,
      () => {
        // Ignore gracefully if offline
      }
    );

    // Helper to cross-fade worker between IDLE and WALK smoothly
    const setWorkerLocomotion = (
      w: RiggedWorker,
      targetState: "IDLE" | "WALK",
      walkTimeScale = 1.0
    ) => {
      if (w.walkAction) w.walkAction.timeScale = walkTimeScale;
      if (w.currentState === targetState) return;
      w.currentState = targetState;
      const from = targetState === "WALK" ? w.idleAction : w.walkAction;
      const to = targetState === "WALK" ? w.walkAction : w.idleAction;
      if (to) {
        to.reset().fadeIn(0.32).play();
      }
      if (from) {
        from.fadeOut(0.32);
      }
    };

    // Apply initial atmosphere
    applyAtmosphere(simRef.current.timeOfDay);
    simRef.current.timeOfDayDirty = false;

    // ==========================================================================
    // CONTINUOUS 2-TRUCK SPLINE BUILDER & SIMULATION LOOP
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
    const vTruckAhead = new THREE.Vector3();
    const vTruckTan = new THREE.Vector3();
    const vAheadTan = new THREE.Vector3();
    const vCrateWorld = new THREE.Vector3();
    const vPrimaryCrateFocus = new THREE.Vector3();
    const vCamGoalPos = new THREE.Vector3();
    const vCamGoalTarget = new THREE.Vector3();

    // Per-crane smooth sweeping road curves (wide corner radii so trailer turns gracefully!)
    const craneCurves = craneRigs.map((rig) => {
      //Tractor fifth-wheel is at local z = -1.35, and crate on trailer is at local z = -3.1 behind kingpin
      // So when straight along +X (yaw = pi/2), crate worldX = tractorX - 1.35 - 3.1 = tractorX - 4.45!
      const tractorStopX = rig.worldX + 4.45;

      const outbound = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(-34.0, APRON_Y, -12.2),
          new THREE.Vector3(-34.0, APRON_Y, -5.0),
          new THREE.Vector3(-33.8, APRON_Y, 0.2),
          new THREE.Vector3(-30.6, APRON_Y, 4.6),
          new THREE.Vector3(-25.0, APRON_Y, 6.2),
          new THREE.Vector3((tractorStopX - 25.0) * 0.5 - 25.0, APRON_Y, 6.2),
          new THREE.Vector3(tractorStopX, APRON_Y, 6.2)
        ],
        false,
        "centripetal",
        0.5
      );

      const ret = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(tractorStopX, APRON_Y, 6.2),
          new THREE.Vector3(Math.max(tractorStopX + 7.5, 29.5), APRON_Y, 6.2),
          new THREE.Vector3(34.8, APRON_Y, 3.2),
          new THREE.Vector3(35.2, APRON_Y, -4.5),
          new THREE.Vector3(31.2, APRON_Y, -9.8),
          new THREE.Vector3(4.0, APRON_Y, -9.8),
          new THREE.Vector3(-26.5, APRON_Y, -9.8),
          new THREE.Vector3(-32.8, APRON_Y, -10.4),
          new THREE.Vector3(-34.0, APRON_Y, -12.2)
        ],
        false,
        "centripetal",
        0.5
      );

      return { outbound, ret, tractorStopX };
    });

    // Quay truck Z = 6.2 -> horizontal distance from crane pedestal (z = 23.5) = 17.3m!
    const QUAY_DIST = VESSEL_Z - 6.2; // 17.3m
    const ELEV_QUAY = Math.acos((QUAY_DIST - 0.35) / BOOM_LEN);
    const ELEV_HOLD = Math.acos((5.5 - 0.35) / BOOM_LEN);
    const SLEW_QUAY = Math.PI;
    const SLEW_HOLD = Math.PI / 2;

    const animate = () => {
      animFrameId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      if (simRef.current.timeOfDayDirty) {
        applyAtmosphere(simRef.current.timeOfDay);
        simRef.current.timeOfDayDirty = false;
      }

      // Ocean waves & Sky clouds
      water.material.uniforms.time.value += dt * 0.65;
      if (sky.material.uniforms.time) {
        sky.material.uniforms.time.value = elapsed;
      }

      roofTurbines.forEach((tb) => {
        tb.rotation.y = elapsed * 4.5;
      });
      vesselGroup.position.y = Math.sin(elapsed * 0.82) * 0.065;
      vesselGroup.rotation.z = Math.sin(elapsed * 0.62) * 0.005;
      radarScanner.rotation.y = elapsed * 2.1;
      bronzeProp.rotation.x = elapsed * 3.0;

      // Advance Master Continuous Cycle (34s per cycle at 1x)
      if (simRef.current.isPlaying) {
        const nextP = simRef.current.progress + (dt / 34) * simRef.current.speed;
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

      // Determine active crane pose map (default standby)
      const craneTargets = craneRigs.map((_, idx) => ({
        active: false,
        slew: Math.PI / 2 + Math.sin(elapsed * 0.32 + idx * 1.7) * 0.16,
        elev: 1.1 + Math.cos(elapsed * 0.28 + idx) * 0.04,
        hookY: 16.0,
        carrying: false,
        latching: false,
        holdOpen: 0
      }));

      let warehouseDoorOpen = 0;
      let gateArmOpen = 0;
      let forkliftForward = 0;
      let forkliftForksHigh = false;
      let primarySpeedKmh = 0;
      let primaryHitchDeg = 0;

      // ======================================================================
      // UPDATE BOTH ARTICULATED TRUCKS & THEIR ASSIGNED CRANES SEAMLESSLY
      // ======================================================================
      fleet.forEach((rig, tIdx) => {
        const u = truckPhases[tIdx];
        const cIdx = assignedCranes[tIdx];
        const pathData = craneCurves[cIdx];

        rig.strobeMat.emissiveIntensity =
          0.6 + (Math.sin(elapsed * 10 + tIdx * 2.1) > 0 ? 2.1 : 0.1);

        // 1. Warehouse door & Forklift trigger when EITHER truck is in [0..0.14] or arriving [0.95..1.0]
        if (u < 0.16) {
          warehouseDoorOpen = Math.max(
            warehouseDoorOpen,
            smoother01(subProgress(u, 0.0, 0.04)) *
              (1 - smoother01(subProgress(u, 0.13, 0.16)))
          );
          const fl =
            u < 0.095
              ? smoother01(subProgress(u, 0.015, 0.085))
              : 1 - smoother01(subProgress(u, 0.095, 0.14));
          if (fl > forkliftForward) {
            forkliftForward = fl;
            forkliftForksHigh = u < 0.09;
          }
        } else if (u > 0.94) {
          warehouseDoorOpen = Math.max(
            warehouseDoorOpen,
            smoother01(subProgress(u, 0.94, 0.99))
          );
        }

        // Security gate opens smoothly for outbound (0.12..0.25) & return (0.89..0.97)
        if (u >= 0.12 && u <= 0.26) {
          gateArmOpen = Math.max(
            gateArmOpen,
            smoother01(subProgress(u, 0.12, 0.155)) *
              (1 - smoother01(subProgress(u, 0.22, 0.26)))
          );
        }
        if (u >= 0.89 && u <= 0.97) {
          gateArmOpen = Math.max(
            gateArmOpen,
            smoother01(subProgress(u, 0.89, 0.92)) *
              (1 - smoother01(subProgress(u, 0.945, 0.97)))
          );
        }

        // 2. Tractor Position, Yaw & Look-Ahead Ackermann Steering Angle
        rig.prevTractorPos.copy(rig.tractorGroup.position);
        let targetYaw = 0;
        let steerTarget = 0;

        if (u < 0.14) {
          // Parked straight at Warehouse Loading Bay
          rig.tractorGroup.position.set(-34.0, APRON_Y, -12.2);
          targetYaw = 0;
          steerTarget = 0;
        } else if (u < 0.38) {
          // Smooth S-curve acceleration & braking along Outbound Spline
          const s = smoother01(subProgress(u, 0.14, 0.38));
          pathData.outbound.getPointAt(s, vTruckPos);
          pathData.outbound.getTangentAt(s, vTruckTan);
          const sAhead = Math.min(1, s + 0.035);
          pathData.outbound.getTangentAt(sAhead, vAheadTan);

          rig.tractorGroup.position.copy(vTruckPos);
          targetYaw = Math.atan2(vTruckTan.x, vTruckTan.z);
          const yawAhead = Math.atan2(vAheadTan.x, vAheadTan.z);
          steerTarget = THREE.MathUtils.clamp(
            shortestAngleDiff(targetYaw, yawAhead) * 2.4,
            -0.52,
            0.52
          );
        } else if (u < 0.60) {
          // Parked at Quay alongside Crane while cargo is hooked & lifted clear!
          rig.tractorGroup.position.set(pathData.tractorStopX, APRON_Y, 6.2);
          targetYaw = Math.PI / 2;
          steerTarget = 0;
        } else if (u < 0.96) {
          // Smooth departure along Return Loop while crane finishes swinging crate into hold!
          const s = smoother01(subProgress(u, 0.60, 0.96));
          pathData.ret.getPointAt(s, vTruckPos);
          pathData.ret.getTangentAt(s, vTruckTan);
          const sAhead = Math.min(1, s + 0.035);
          pathData.ret.getTangentAt(sAhead, vAheadTan);

          rig.tractorGroup.position.copy(vTruckPos);
          targetYaw = Math.atan2(vTruckTan.x, vTruckTan.z);
          const yawAhead = Math.atan2(vAheadTan.x, vAheadTan.z);
          steerTarget = THREE.MathUtils.clamp(
            shortestAngleDiff(targetYaw, yawAhead) * 2.4,
            -0.52,
            0.52
          );
        } else {
          // Settled at Warehouse Dock
          rig.tractorGroup.position.set(-34.0, APRON_Y, -12.2);
          targetYaw = 0;
          steerTarget = 0;
        }

        rig.tractorGroup.rotation.y = targetYaw;

        // Smooth front wheel steering + cab suspension roll/pitch!
        rig.steerPivots.forEach((sp) => {
          sp.rotation.y = THREE.MathUtils.lerp(sp.rotation.y, steerTarget, 0.18);
        });

        const distMoved = rig.initialized
          ? rig.tractorGroup.position.distanceTo(rig.prevTractorPos)
          : 0;
        const yawRate = shortestAngleDiff(rig.prevYaw, targetYaw);
        rig.prevYaw = targetYaw;

        const targetCabRoll = THREE.MathUtils.clamp(-yawRate * 1.8, -0.055, 0.055);
        rig.cabSuspensionGroup.rotation.z = THREE.MathUtils.lerp(
          rig.cabSuspensionGroup.rotation.z,
          targetCabRoll,
          0.12
        );

        // 3. TRUE FIFTH-WHEEL ARTICULATED TRAILER KINEMATICS!
        rig.tractorGroup.updateMatrixWorld(true);
        rig.kingpinNode.getWorldPosition(vKingpinWorld);

        if (!rig.initialized || distMoved > 8.0) {
          // Initialize trailer straight behind tractor
          rig.trailerAxlePos.set(
            vKingpinWorld.x - Math.sin(targetYaw) * TRAILER_WHEELBASE,
            APRON_Y,
            vKingpinWorld.z - Math.cos(targetYaw) * TRAILER_WHEELBASE
          );
          rig.initialized = true;
        } else {
          // Tractrix hitch integration: rear bogie is pulled smoothly toward kingpin!
          vHitchDir.set(
            vKingpinWorld.x - rig.trailerAxlePos.x,
            0,
            vKingpinWorld.z - rig.trailerAxlePos.z
          );
          if (vHitchDir.lengthSq() > 0.0001) {
            vHitchDir.normalize();
          } else {
            vHitchDir.set(Math.sin(targetYaw), 0, Math.cos(targetYaw));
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

        // Spin all 10 wheels
        if (distMoved > 0.0001 && distMoved < 5.0) {
          rig.allWheelSpinners.forEach((w) => {
            w.rotation.x += distMoved / 0.52;
          });
        }

        if (tIdx === 0) {
          primarySpeedKmh =
            dt > 0 && distMoved < 5.0
              ? Math.min(44, Math.round((distMoved / dt) * 2.5))
              : 0;
          primaryHitchDeg = Math.round(
            Math.abs((shortestAngleDiff(targetYaw, trailerYaw) * 180) / Math.PI)
          );
        }

        // 4. Assigned Crane Operation for this Truck (`u in 0.28 .. 0.86`)
        const trailerCargoTopY = APRON_Y + 1.38 + 0.81; // ~4.79m
        const LATCH_HOOK_Y = trailerCargoTopY + 1.1; // ~5.89m

        if (u >= 0.26 && u <= 0.86) {
          const ct = craneTargets[cIdx];
          ct.active = true;

          if (u < 0.38) {
            // Pre-slew smoothly toward quay as truck approaches
            const pre = smoother01(subProgress(u, 0.26, 0.38));
            ct.slew = THREE.MathUtils.lerp(SLEW_HOLD, SLEW_QUAY, pre);
            ct.elev = THREE.MathUtils.lerp(1.1, ELEV_QUAY, pre);
            ct.hookY = 16.0;
          } else if (u < 0.50) {
            // Lower spreader hook onto parked semi-trailer crate
            const low = smoother01(subProgress(u, 0.39, 0.49));
            ct.slew = SLEW_QUAY;
            ct.elev = ELEV_QUAY;
            ct.hookY = THREE.MathUtils.lerp(16.0, LATCH_HOOK_Y, low);
            ct.latching = u >= 0.45;
          } else if (u < 0.68) {
            // Hoist crate clear of trailer (0.50..0.58) & swing smoothly to Cargo Hold (0.55..0.68)
            const lift = smoother01(subProgress(u, 0.50, 0.58));
            const swing = smoother01(subProgress(u, 0.55, 0.68));
            ct.slew = THREE.MathUtils.lerp(SLEW_QUAY, SLEW_HOLD, swing);
            ct.elev = THREE.MathUtils.lerp(ELEV_QUAY, ELEV_HOLD, swing);
            ct.hookY = THREE.MathUtils.lerp(LATCH_HOOK_Y, 16.8, lift);
            ct.carrying = true;
            ct.holdOpen = smoother01(subProgress(u, 0.50, 0.57));
          } else if (u < 0.80) {
            // Lower crate into open Cargo Hold (0.68..0.76), release & rise (0.76..0.80)
            ct.slew = SLEW_HOLD;
            ct.elev = ELEV_HOLD;
            ct.holdOpen = 1.0;
            if (u < 0.76) {
              const drop = smoother01(subProgress(u, 0.68, 0.76));
              ct.hookY = THREE.MathUtils.lerp(16.8, 7.5, drop);
              ct.carrying = true;
            } else {
              const rise = smoother01(subProgress(u, 0.76, 0.80));
              ct.hookY = THREE.MathUtils.lerp(7.5, 16.0, rise);
              ct.carrying = false;
            }
          } else {
            // Close hatch & settle crane to standby
            const close = 1 - smoother01(subProgress(u, 0.80, 0.86));
            ct.slew = SLEW_HOLD;
            ct.elev = THREE.MathUtils.lerp(1.1, ELEV_HOLD, close);
            ct.hookY = 16.0;
            ct.holdOpen = close;
          }
        }
      });

      // Apply Warehouse Door, Forklift & Gate Barrier
      shutterDoor.scale.y = Math.max(0.08, 1 - warehouseDoorOpen * 0.88);
      shutterDoor.position.y = 2.7 + (1 - shutterDoor.scale.y) * 2.6;
      forkliftGroup.position.set(
        -34.0,
        APRON_Y,
        THREE.MathUtils.lerp(-20.2, -16.8, forkliftForward)
      );
      forkCarriage.position.y = forkliftForksHigh ? 1.42 : 0.85;
      barrierPivot.rotation.z = -Math.min(1, gateArmOpen) * (Math.PI * 0.44);

      // Apply Hold Hatches & All 4 Cranes + Damped Pendulum Sway Physics!
      vesselGroup.updateMatrixWorld(true);
      craneRigs.forEach((rig, idx) => {
        const ct = craneTargets[idx];

        const baseHx = HOLD_LOCAL_X[idx] - 1.8;
        holdHatches[idx].position.x = THREE.MathUtils.lerp(
          holdHatches[idx].position.x,
          baseHx + ct.holdOpen * 3.45,
          0.16
        );

        rig.turret.rotation.y = ct.slew;
        rig.boomPivot.rotation.x = -ct.elev;
        rig.turret.updateMatrixWorld(true);

        rig.boomTip.getWorldPosition(vTipWorld);
        rig.gantryTop.getWorldPosition(vGantryWorld);
        orientCylinderBetween(rig.toppingWire, vGantryWorld, vTipWorld, 0.042);

        rig.ramBase.getWorldPosition(vRamBaseWorld);
        rig.ramAttach.getWorldPosition(vRamAttWorld);
        orientCylinderBetween(rig.luffingRam, vRamBaseWorld, vRamAttWorld, 0.11);

        // 2D Damped Pendulum Cargo Sway driven by tip horizontal acceleration!
        const tipVx = dt > 0 ? (vTipWorld.x - rig.prevTipX) / dt : 0;
        const tipVz = dt > 0 ? (vTipWorld.z - rig.prevTipZ) / dt : 0;
        rig.prevTipX = vTipWorld.x;
        rig.prevTipZ = vTipWorld.z;

        if (Math.abs(tipVx) < 40 && Math.abs(tipVz) < 40) {
          rig.swayVelX += (-tipVx * 0.025 - rig.swayX * 7.5 - rig.swayVelX * 2.6) * dt;
          rig.swayVelZ += (-tipVz * 0.025 - rig.swayZ * 7.5 - rig.swayVelZ * 2.6) * dt;
          rig.swayX = THREE.MathUtils.clamp(rig.swayX + rig.swayVelX * dt, -0.16, 0.16);
          rig.swayZ = THREE.MathUtils.clamp(rig.swayZ + rig.swayVelZ * dt, -0.16, 0.16);
        }

        const cableLen = Math.max(1.2, vTipWorld.y - ct.hookY);
        const hookWorldX = vTipWorld.x + Math.sin(rig.swayX) * cableLen * 0.45;
        const hookWorldZ = vTipWorld.z + Math.sin(rig.swayZ) * cableLen * 0.45;

        rig.hookGroup.position.set(hookWorldX, ct.hookY, hookWorldZ);
        rig.hookGroup.rotation.set(rig.swayZ, ct.slew, -rig.swayX);

        const vHookTop = vGantryWorld.set(hookWorldX, ct.hookY + 0.4, hookWorldZ);
        orientCylinderBetween(rig.hoistCable, vTipWorld, vHookTop, 0.048);

        rig.slingMeshes.forEach((s) => {
          s.visible = ct.carrying || ct.latching;
        });
      });

      // Position Both Cargo Crates (Forklift -> Trailer -> Crane Spreader -> Hold)
      fleet.forEach((rig, tIdx) => {
        const u = truckPhases[tIdx];
        const cIdx = assignedCranes[tIdx];
        const cRig = craneRigs[cIdx];

        if (u < 0.095) {
          // Carried out of Warehouse by Forklift onto Trailer
          const loadT = smoother01(subProgress(u, 0.015, 0.088));
          rig.cargoCrate.visible = true;
          rig.cargoCrate.position.set(
            -34.0,
            APRON_Y + 1.38 + 0.81,
            THREE.MathUtils.lerp(-18.8, -12.2 - 1.35 + CRATE_TRAILER_LOCAL_Z, loadT)
          );
          rig.cargoCrate.rotation.set(0, 0, 0);
        } else if (u < 0.50) {
          // Riding firmly on Articulated Semi-Trailer Deck!
          rig.cargoCrate.visible = true;
          vCrateWorld.set(0, 1.38 + 0.81, CRATE_TRAILER_LOCAL_Z);
          rig.trailerGroup.localToWorld(vCrateWorld);
          rig.cargoCrate.position.copy(vCrateWorld);
          rig.cargoCrate.rotation.set(0, rig.trailerGroup.rotation.y, 0);
        } else if (u < 0.76) {
          // Suspended under Crane Spreader Hook with natural pendulum sway!
          rig.cargoCrate.visible = true;
          rig.cargoCrate.position.set(
            cRig.hookGroup.position.x,
            cRig.hookGroup.position.y - 1.85,
            cRig.hookGroup.position.z
          );
          rig.cargoCrate.rotation.set(
            cRig.swayZ * 0.85,
            cRig.hookGroup.rotation.y + Math.PI / 2,
            -cRig.swayX * 0.85
          );
        } else if (u < 0.81) {
          const settle = smoother01(subProgress(u, 0.76, 0.81));
          rig.cargoCrate.visible = settle < 0.98;
          rig.cargoCrate.position.set(
            VESSEL_X + HOLD_LOCAL_X[cIdx],
            THREE.MathUtils.lerp(5.65, 4.9, settle),
            VESSEL_Z
          );
        } else {
          rig.cargoCrate.visible = false;
        }

        if (tIdx === 0) {
          vPrimaryCrateFocus.copy(rig.cargoCrate.position);
        }
      });

      // ======================================================================
      // UPDATE 5 FLUID SKELETAL RIGGED WORKERS (WALK + CROSSFADE + HEAD/ARM IK)
      // ======================================================================
      // Determine which truck/crane is currently most active at the quay
      const quayFocusIdx =
        truckPhases[0] >= 0.30 && truckPhases[0] <= 0.76 ? 0 : 1;
      const quayCraneIdx = assignedCranes[quayFocusIdx];
      const quayCraneX = craneRigs[quayCraneIdx].worldX;
      const quayPhase = truckPhases[quayFocusIdx];
      const activeCargoPos = fleet[quayFocusIdx].cargoCrate.position;

      riggedWorkers.forEach((w) => {
        let desiredX = w.root.position.x;
        let desiredZ = w.root.position.z;
        let faceX = desiredX;
        let faceZ = desiredZ + 1;
        let shouldWave = false;
        let lookTargetY = w.root.position.y + 1.6;

        if (w.role === "SIGNALMAN") {
          // Walks smoothly along quay safety walkway (z = 10.1) to guide the active crane!
          desiredX = quayCraneX - 3.2;
          desiredZ = 10.1;
          faceX = activeCargoPos.x;
          faceZ = activeCargoPos.z;
          lookTargetY = activeCargoPos.y;
          shouldWave = quayPhase >= 0.36 && quayPhase <= 0.74;
        } else if (w.role === "RIGGER") {
          // Approaches trailer when parked (0.38..0.48), steps back to safe zone (z = 9.4) during lift!
          const nearTruck =
            quayPhase >= 0.38 && quayPhase <= 0.48 ? 1 : 0;
          desiredX = quayCraneX + 2.6;
          desiredZ = nearTruck ? 8.15 : 9.65;
          faceX = quayCraneX;
          faceZ = 6.2;
          lookTargetY = activeCargoPos.y;
          shouldWave = quayPhase >= 0.44 && quayPhase <= 0.56;
        } else if (w.role === "WAREHOUSE") {
          // Patrols smoothly beside Warehouse Merak Loading Bay & waves departing trucks!
          const patrolCycle = Math.sin(elapsed * 0.55);
          const truckAtDock =
            truckPhases[0] < 0.16 || truckPhases[1] < 0.16;
          desiredX = -38.4;
          desiredZ = truckAtDock ? -13.2 : -15.2 + patrolCycle * 3.2;
          faceX = -34.0;
          faceZ = -12.8;
          shouldWave =
            (truckPhases[0] > 0.11 && truckPhases[0] < 0.20) ||
            (truckPhases[1] > 0.11 && truckPhases[1] < 0.20);
        } else if (w.role === "DECKHAND") {
          // Walks along MV. Arimbi Baruna's port deck walkway beside the active cargo hold!
          const targetHoldLocalX = HOLD_LOCAL_X[quayCraneIdx];
          desiredX = targetHoldLocalX - 4.5;
          desiredZ = -5.75;
          faceX = targetHoldLocalX;
          faceZ = 0;
          lookTargetY = Math.max(DECK_H + 1.8, activeCargoPos.y);
          shouldWave = quayPhase >= 0.58 && quayPhase <= 0.78;
        } else if (w.role === "INSPECTOR") {
          // Natural inspection patrol along container yard walkway with smooth end pauses
          const s = Math.sin(elapsed * 0.26);
          desiredX = 2.0 + s * 14.0;
          desiredZ = -5.6;
          faceX = desiredX + Math.cos(elapsed * 0.26) * 4.0;
          faceZ = -5.6;
        }

        // Smooth human walking locomotion toward desired spot
        const dx = desiredX - w.root.position.x;
        const dz = desiredZ - w.root.position.z;
        const dist = Math.hypot(dx, dz);
        const walkSpeed = 1.95; // Natural human brisk walk m/s

        if (dist > 0.18) {
          const step = Math.min(dist, walkSpeed * dt);
          w.root.position.x += (dx / dist) * step;
          w.root.position.z += (dz / dist) * step;
          const moveYaw = Math.atan2(dx, dz);
          const yawDelta = shortestAngleDiff(w.root.rotation.y, moveYaw);
          w.root.rotation.y += yawDelta * Math.min(1, dt * 7.5);
          setWorkerLocomotion(w, "WALK", THREE.MathUtils.clamp(dist * 0.7, 0.85, 1.15));
        } else {
          const standYaw = Math.atan2(
            faceX - w.root.position.x,
            faceZ - w.root.position.z
          );
          const yawDelta = shortestAngleDiff(w.root.rotation.y, standYaw);
          w.root.rotation.y += yawDelta * Math.min(1, dt * 5.5);
          setWorkerLocomotion(w, "IDLE", 1.0);
        }

        // Advance skeletal AnimationMixer first
        w.mixer.update(dt);

        // Layer smooth spring-damped procedural Head Tracking & Crane Marshaling Arm Signals!
        const targetPitch = shouldWave
          ? THREE.MathUtils.clamp(-(lookTargetY - (w.root.position.y + 1.65)) * 0.045, -0.45, 0.2)
          : Math.sin(elapsed * 0.9) * 0.04;
        const targetLookYaw = Math.sin(elapsed * 0.75 + w.root.position.x) * 0.16;

        w.smoothLookPitch = THREE.MathUtils.lerp(w.smoothLookPitch, targetPitch, dt * 5.0);
        w.smoothLookYaw = THREE.MathUtils.lerp(w.smoothLookYaw, targetLookYaw, dt * 4.0);
        w.waveBlend = THREE.MathUtils.lerp(
          w.waveBlend,
          shouldWave && dist <= 0.35 ? 1.0 : 0.0,
          dt * 4.5
        );

        if (w.headBone) {
          w.headBone.rotation.x += w.smoothLookPitch;
          w.headBone.rotation.y += w.smoothLookYaw;
        }
        if (w.spineBone && w.waveBlend > 0.01) {
          w.spineBone.rotation.x -= 0.08 * w.waveBlend;
        }
        if (w.rightArmBone && w.waveBlend > 0.01) {
          // Natural overhead crane-marshal hand wave!
          w.rightArmBone.rotation.z = THREE.MathUtils.lerp(
            w.rightArmBone.rotation.z,
            -0.35 + Math.sin(elapsed * 5.2) * 0.28,
            w.waveBlend
          );
          w.rightArmBone.rotation.x = THREE.MathUtils.lerp(
            w.rightArmBone.rotation.x,
            -1.35 + Math.cos(elapsed * 5.2) * 0.22,
            w.waveBlend
          );
        }
        if (w.rightForeArmBone && w.waveBlend > 0.01) {
          w.rightForeArmBone.rotation.z = THREE.MathUtils.lerp(
            w.rightForeArmBone.rotation.z,
            -0.55 + Math.sin(elapsed * 5.2 + 0.7) * 0.35,
            w.waveBlend
          );
        }
      });

      // Tug Boat Smooth Patrol & Wave Motion
      const tugOrbit = elapsed * 0.26;
      const assistPull =
        quayPhase >= 0.42 && quayPhase <= 0.78
          ? smoother01(subProgress(quayPhase, 0.42, 0.54)) *
            (1 - smoother01(subProgress(quayPhase, 0.70, 0.78)))
          : 0;
      const tugX = 16 + Math.sin(tugOrbit) * 14 * (1 - assistPull * 0.6);
      const tugZ =
        THREE.MathUtils.lerp(43.5, 36.5, assistPull) + Math.cos(tugOrbit) * 2.2;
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

      // Smoke Puffs
      smokePuffs.forEach((sp, sIdx) => {
        sp.age += dt;
        if (sp.age > 3.6) sp.age = 0;
        const life = sp.age / 3.6;
        if (sp.source === "SHIP") {
          sp.mesh.position.set(
            VESSEL_X - 32.8 - life * 4.5,
            DECK_H + 15.6 + life * 6.5 + vesselGroup.position.y,
            VESSEL_Z + Math.sin(elapsed + sIdx) * 0.45 * life
          );
          sp.mesh.scale.setScalar(0.75 + life * 2.5);
          sp.mat.opacity = (1 - life) * 0.22;
        } else {
          sp.mesh.position.set(
            tugGroup.position.x + (sIdx % 2 === 0 ? -0.9 : 0.9) - life * 2.2,
            tugGroup.position.y + 7.1 + life * 4.2,
            tugGroup.position.z - 1.5 + Math.cos(elapsed + sIdx) * 0.35 * life
          );
          sp.mesh.scale.setScalar(0.4 + life * 1.6);
          sp.mat.opacity = (1 - life) * 0.18;
        }
      });

      // Camera Presets
      const preset = simRef.current.cameraPreset;
      const primaryTractor = fleet[0].tractorGroup.position;
      if (preset === "TRUCK") {
        vCamGoalTarget.set(
          primaryTractor.x,
          primaryTractor.y + 2.0,
          primaryTractor.z
        );
        vCamGoalPos.set(
          primaryTractor.x - 14,
          primaryTractor.y + 9.5,
          primaryTractor.z + 15
        );
        camera.position.lerp(vCamGoalPos, 0.055);
        controls.target.lerp(vCamGoalTarget, 0.08);
      } else if (preset === "CREW") {
        // Close-up camera showcasing the Quay Signalman, Rigger & Articulated Semi-Trailer!
        vCamGoalTarget.set(quayCraneX - 0.5, APRON_Y + 2.2, 8.2);
        vCamGoalPos.set(quayCraneX - 9.5, APRON_Y + 4.8, 16.2);
        camera.position.lerp(vCamGoalPos, 0.06);
        controls.target.lerp(vCamGoalTarget, 0.08);
      } else if (simRef.current.presetJustChanged) {
        if (preset === "OVERVIEW") {
          vCamGoalPos.set(-54, 34, 64);
          vCamGoalTarget.set(-2, 5.5, 10);
        } else if (preset === "WAREHOUSE") {
          vCamGoalPos.set(-18, 12.5, 0);
          vCamGoalTarget.set(-35, 5.0, -16);
        } else if (preset === "CRANES") {
          vCamGoalPos.set(quayCraneX - 22, 22, 46);
          vCamGoalTarget.set(quayCraneX + 2, 11, 16);
        } else if (preset === "TUGBOAT") {
          vCamGoalPos.set(
            tugGroup.position.x + 19,
            9.5,
            tugGroup.position.z + 19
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
      renderer.render(scene, camera);

      // Throttled HUD Telemetry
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
      riggedWorkers.forEach((w) => w.mixer.stopAllAction());
      if (currentEnvRT) currentEnvRT.dispose();
      pmremGenerator.dispose();
      oceanNormals.dispose();
      concreteTex.map.dispose();
      concreteTex.bump.dispose();
      asphaltMap.dispose();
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
              Super Admin Exclusive | Continuous Port Digital Twin
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <Sparkles className="w-2.5 h-2.5" />
              2 Articulated Trucks + {crewLoaded ? "5 Rigged Crew Active" : "Loading Crew..."}
            </span>
          </div>
          <h1 className="text-base sm:text-lg font-black tracking-tight uppercase font-mono text-white flex items-center gap-2">
            <Ship className="w-5 h-5 text-sky-400" />
            <span>Simulasi 3D Pengiriman Gudang ke Kapal</span>
          </h1>
          <p className="text-xs text-slate-400">
            Alur kontinu 2 semi-trailer gandengan (*fifth-wheel steering*), petugas pelabuhan ber-skeleton luwes, <strong className="text-amber-300">MV. Arimbi Baruna (4 Lattice Crane)</strong> &amp; <strong className="text-orange-300">TB. Bahtera Perkasa</strong>.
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
              { id: "WAREHOUSE", label: "Gudang", icon: Warehouse },
              { id: "TRUCK", label: "Ikuti Truk", icon: Truck },
              { id: "CREW", label: "Kru & Dermaga", icon: Users },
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
            <span className="text-emerald-400">2 FLEET LOOP</span>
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
