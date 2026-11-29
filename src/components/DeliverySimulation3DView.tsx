/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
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
  Compass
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
    label: "1. Pemuatan di Gudang Merak",
    shortLabel: "Muat Gudang",
    desc: "Pintu loading bay terbuka, peti suku cadang dimuat ke atas armada truk PT. BAG.",
    range: [0, 0.16]
  },
  {
    id: 2,
    label: "2. Transit Truk ke Dermaga",
    shortLabel: "Transit Truk",
    desc: "Truk melintasi gerbang pelabuhan menuju titik bongkar muat di sisi kapal.",
    range: [0.16, 0.40]
  },
  {
    id: 3,
    label: "3. Manuver Crane & Pengaitan",
    shortLabel: "Kait Crane",
    desc: "Deck crane kapal berputar ke arah dermaga dan menurunkan spreader hook ke bak truk.",
    range: [0.40, 0.55]
  },
  {
    id: 4,
    label: "4. Hoisting & Swing ke Kapal",
    shortLabel: "Hoist & Swing",
    desc: "Crane mengangkat kargo melewati lambung kapal menuju palka utama, dikawal Tug Boat.",
    range: [0.55, 0.77]
  },
  {
    id: 5,
    label: "5. Penurunan ke Palka Vessel",
    shortLabel: "Masuk Palka",
    desc: "Peti suku cadang diturunkan dengan presisi ke dalam palka MV. Arimbi Baruna.",
    range: [0.77, 0.89]
  },
  {
    id: 6,
    label: "6. Armada Kembali ke Gudang",
    shortLabel: "Kembali",
    desc: "Truk kembali melalui jalur lingkar pelabuhan menuju Gudang Merak untuk siklus berikutnya.",
    range: [0.89, 1.0]
  }
];

// Smoothstep helper
function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function subProgress(p: number, start: number, end: number): number {
  if (p <= start) return 0;
  if (p >= end) return 1;
  return (p - start) / (end - start);
}

// Helper to create crisp canvas text signage textures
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
      ctx.font = "700 20px sans-serif";
      ctx.fillText(subtitle, 42, height * 0.72);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Orient a unit-height Y-aligned cylinder between two 3D points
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

export default function DeliverySimulation3DView() {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);

  // React UI state
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState<number>(1);
  const [progress, setProgress] = useState<number>(0.02);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("OVERVIEW");
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>("DAY");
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

  // Mutable refs read inside requestAnimationFrame without re-creating WebGL scene
  const simRef = useRef({
    isPlaying: true,
    speed: 1,
    progress: 0.02,
    manualScrub: false,
    cameraPreset: "OVERVIEW" as CameraPreset,
    presetJustChanged: true,
    timeOfDay: "DAY" as TimeOfDay,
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
  }, [timeOfDay]);

  useEffect(() => {
    simRef.current.craneSelection = craneSelection;
    if (craneSelection !== "AUTO") {
      simRef.current.autoCraneIdx = craneSelection;
      setActiveCraneIdx(craneSelection);
    }
  }, [craneSelection]);

  // Fullscreen listener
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

  // Current active stage
  const currentStage =
    SIMULATION_STAGES.find(
      (s) => progress >= s.range[0] && progress <= s.range[1]
    ) || SIMULATION_STAGES[0];

  // ============================================================================
  // THREE.JS DIGITAL TWIN SCENE INITIALIZATION
  // ============================================================================
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 1100;
    const height = container.clientHeight || 640;

    // 1. Scene, Camera, Renderer
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#dbeafe");
    scene.fog = new THREE.FogExp2("#dbeafe", 0.0042);

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.5, 650);
    camera.position.set(-54, 42, 68);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance"
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.482;
    controls.minDistance = 12;
    controls.maxDistance = 185;
    controls.target.set(-4, 6, 8);

    // Cancel camera auto-lock if user manually drags/rotates
    const onUserControlStart = () => {
      simRef.current.presetJustChanged = false;
    };
    controls.addEventListener("start", onUserControlStart);

    // 2. Lighting Rig (Dynamic Day / Sunset / Night)
    const hemiLight = new THREE.HemisphereLight("#f0f9ff", "#334155", 0.95);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight("#fffbeb", 2.1);
    sunLight.position.set(55, 78, 42);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 220;
    const dShadow = 72;
    sunLight.shadow.camera.left = -dShadow;
    sunLight.shadow.camera.right = dShadow;
    sunLight.shadow.camera.top = dShadow;
    sunLight.shadow.camera.bottom = -dShadow;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight("#93c5fd", 0.55);
    fillLight.position.set(-60, 35, -40);
    scene.add(fillLight);

    // Night/Sunset port floodlights
    const portNightLights: THREE.PointLight[] = [];
    const lampEmissiveMats: THREE.MeshStandardMaterial[] = [];

    // 3. Ocean Water Mesh (Animated Waves)
    const waterGeo = new THREE.PlaneGeometry(420, 320, 96, 72);
    waterGeo.rotateX(-Math.PI / 2);
    const waterBasePos = Float32Array.from(
      (waterGeo.attributes.position as THREE.BufferAttribute).array
    );
    const waterMat = new THREE.MeshStandardMaterial({
      color: "#0284c7",
      roughness: 0.22,
      metalness: 0.55,
      flatShading: false
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(0, 0, 120);
    waterMesh.receiveShadow = true;
    scene.add(waterMesh);

    // 4. Port Concrete Apron & Quay Wall (Top surface y = 2.6, Quay edge z = 12)
    const APRON_Y = 2.6;
    const QUAY_Z = 12.0;

    const landGroup = new THREE.Group();
    scene.add(landGroup);

    // Main concrete terminal slab
    const slabMat = new THREE.MeshStandardMaterial({
      color: "#cbd5e1",
      roughness: 0.88,
      metalness: 0.05
    });
    const mainSlab = new THREE.Mesh(new THREE.BoxGeometry(150, 6.6, 74), slabMat);
    mainSlab.position.set(-2, APRON_Y - 3.3, QUAY_Z - 37);
    mainSlab.receiveShadow = true;
    landGroup.add(mainSlab);

    // Concrete quay coping edge + yellow/black hazard curb
    const copingMat = new THREE.MeshStandardMaterial({
      color: "#94a3b8",
      roughness: 0.75
    });
    const coping = new THREE.Mesh(new THREE.BoxGeometry(150, 0.45, 1.4), copingMat);
    coping.position.set(-2, APRON_Y + 0.08, QUAY_Z - 0.7);
    coping.receiveShadow = true;
    coping.castShadow = true;
    landGroup.add(coping);

    // Hazard yellow strip along quay
    const yellowMat = new THREE.MeshStandardMaterial({
      color: "#facc15",
      roughness: 0.5
    });
    const darkRubberMat = new THREE.MeshStandardMaterial({
      color: "#1e293b",
      roughness: 0.85
    });
    const quayStripe = new THREE.Mesh(new THREE.BoxGeometry(146, 0.08, 0.28), yellowMat);
    quayStripe.position.set(-2, APRON_Y + 0.32, QUAY_Z - 1.25);
    landGroup.add(quayStripe);

    // Rubber Quay Fenders & Mooring Bollards along z = 12
    for (let bx = -52; bx <= 48; bx += 8) {
      // Rubber arch fender on seawall
      const fender = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 1.9, 0.65),
        darkRubberMat
      );
      fender.position.set(bx, 1.35, QUAY_Z + 0.3);
      fender.castShadow = true;
      landGroup.add(fender);

      // Yellow marine mooring bollard
      const bollardBase = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.18, 0.6),
        darkRubberMat
      );
      bollardBase.position.set(bx, APRON_Y + 0.35, QUAY_Z - 0.65);
      landGroup.add(bollardBase);

      const bollardPost = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.22, 0.62, 14),
        yellowMat
      );
      bollardPost.position.set(bx, APRON_Y + 0.68, QUAY_Z - 0.65);
      bollardPost.castShadow = true;
      landGroup.add(bollardPost);
    }

    // 5. Asphalt Port Road Network
    const roadMat = new THREE.MeshStandardMaterial({
      color: "#334155",
      roughness: 0.92
    });
    const lineWhiteMat = new THREE.MeshBasicMaterial({ color: "#f8fafc" });

    const addRoadStrip = (
      x: number,
      z: number,
      w: number,
      d: number,
      dashAxis: "X" | "Z" | "NONE" = "NONE"
    ) => {
      const road = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), roadMat);
      road.position.set(x, APRON_Y + 0.03, z);
      road.receiveShadow = true;
      landGroup.add(road);

      if (dashAxis === "X") {
        for (let dx = -w / 2 + 2.5; dx < w / 2 - 2; dx += 4.2) {
          const dash = new THREE.Mesh(
            new THREE.PlaneGeometry(2.0, 0.16),
            lineWhiteMat
          );
          dash.rotation.x = -Math.PI / 2;
          dash.position.set(x + dx, APRON_Y + 0.07, z);
          landGroup.add(dash);
        }
      } else if (dashAxis === "Z") {
        for (let dz = -d / 2 + 2.5; dz < d / 2 - 2; dz += 4.2) {
          const dash = new THREE.Mesh(
            new THREE.PlaneGeometry(0.16, 2.0),
            lineWhiteMat
          );
          dash.rotation.x = -Math.PI / 2;
          dash.position.set(x, APRON_Y + 0.07, z + dz);
          landGroup.add(dash);
        }
      }
    };

    // West exit road from Warehouse dock (x = -34, z = -16..+6.5)
    addRoadStrip(-34, -4.5, 7.2, 23.5, "Z");
    // Main Quay Apron Road (z = 6.5, x = -37.6..+38.6)
    addRoadStrip(0.5, 6.5, 76.2, 7.2, "X");
    // East Loop Return Road (x = 35, z = -9.5..+6.5)
    addRoadStrip(35, -1.5, 7.2, 19.5, "Z");
    // North Yard Return Road (z = -9.5, x = -34..+35)
    addRoadStrip(0.5, -9.5, 76.2, 6.4, "X");

    // 6. WAREHOUSE MERAK - PT. BAG (x = -38, z = -26)
    const whGroup = new THREE.Group();
    whGroup.position.set(-38, APRON_Y, -26);
    scene.add(whGroup);

    const whWallMat = new THREE.MeshStandardMaterial({
      color: "#f1f5f9",
      roughness: 0.65,
      metalness: 0.15
    });
    const whBlueMat = new THREE.MeshStandardMaterial({
      color: "#1d4ed8",
      roughness: 0.45,
      metalness: 0.25
    });
    const whRoofMat = new THREE.MeshStandardMaterial({
      color: "#475569",
      roughness: 0.55,
      metalness: 0.35
    });
    const whDarkInteriorMat = new THREE.MeshStandardMaterial({
      color: "#0f172a",
      roughness: 0.9
    });

    // Main Warehouse Building Body (28m W x 9.2m H x 18m D)
    const whBody = new THREE.Mesh(new THREE.BoxGeometry(28, 9.2, 18), whWallMat);
    whBody.position.set(0, 4.6, 0);
    whBody.castShadow = true;
    whBody.receiveShadow = true;
    whGroup.add(whBody);

    // Corporate Royal Blue Stripe around top fascia
    const whStripe = new THREE.Mesh(new THREE.BoxGeometry(28.3, 1.35, 18.3), whBlueMat);
    whStripe.position.set(0, 8.4, 0);
    whGroup.add(whStripe);

    // Dual-slope Industrial Roof
    const roofLeft = new THREE.Mesh(new THREE.BoxGeometry(29.2, 0.35, 10.2), whRoofMat);
    roofLeft.position.set(0, 10.3, -4.6);
    roofLeft.rotation.x = 0.22;
    roofLeft.castShadow = true;
    whGroup.add(roofLeft);

    const roofRight = new THREE.Mesh(new THREE.BoxGeometry(29.2, 0.35, 10.2), whRoofMat);
    roofRight.position.set(0, 10.3, 4.6);
    roofRight.rotation.x = -0.22;
    roofRight.castShadow = true;
    whGroup.add(roofRight);

    // Warehouse Signboard facing +Z (front)
    const whSignTex = createSignTexture(
      "WAREHOUSE MERAK",
      "PT. PELAYARAN BAHTERA ADHIGUNA • LOGISTICS HUB",
      "#0f172a",
      "#38bdf8"
    );
    const whSign = new THREE.Mesh(
      new THREE.PlaneGeometry(14.5, 2.8),
      new THREE.MeshBasicMaterial({ map: whSignTex })
    );
    whSign.position.set(-2.5, 6.6, 9.18);
    whGroup.add(whSign);

    // Loading Bay Recess at world x = -34 -> local x = +4, front face z = +9
    const bayRecess = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 5.4, 0.5),
      whDarkInteriorMat
    );
    bayRecess.position.set(4.0, 2.7, 8.85);
    whGroup.add(bayRecess);

    // Loading Bay Yellow Safety Portal Frame
    const bayFrameTop = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.45, 0.6), yellowMat);
    bayFrameTop.position.set(4.0, 5.5, 9.05);
    whGroup.add(bayFrameTop);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.5, 0.6), yellowMat);
      pillar.position.set(4.0 + side * 3.2, 2.75, 9.05);
      whGroup.add(pillar);
    }

    // Animated Rollup Shutter Door
    const shutterDoorMat = new THREE.MeshStandardMaterial({
      color: "#94a3b8",
      roughness: 0.4,
      metalness: 0.6
    });
    const shutterDoor = new THREE.Mesh(
      new THREE.BoxGeometry(5.9, 5.1, 0.18),
      shutterDoorMat
    );
    shutterDoor.position.set(4.0, 2.65, 9.02);
    whGroup.add(shutterDoor);

    // Pallets & Sparepart Crates staged outside Warehouse Dock
    const woodCrateMat = new THREE.MeshStandardMaterial({
      color: "#d97706",
      roughness: 0.72
    });
    for (let cx = -11; cx <= -3; cx += 4) {
      const stagedCrate = new THREE.Mesh(
        new THREE.BoxGeometry(2.3, 1.7, 2.0),
        woodCrateMat
      );
      stagedCrate.position.set(cx, 0.85, 10.6);
      stagedCrate.castShadow = true;
      stagedCrate.receiveShadow = true;
      whGroup.add(stagedCrate);
    }

    // Security Gatehouse & Barrier Arm at (-30, APRON_Y, -3.5)
    const gateGroup = new THREE.Group();
    gateGroup.position.set(-29.2, APRON_Y, -3.5);
    scene.add(gateGroup);

    const booth = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.1, 2.8), whWallMat);
    booth.position.set(0, 1.55, 0);
    booth.castShadow = true;
    gateGroup.add(booth);
    const boothRoof = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.3, 3.3), whBlueMat);
    boothRoof.position.set(0, 3.2, 0);
    gateGroup.add(boothRoof);

    const barrierPost = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 1.25, 0.45),
      yellowMat
    );
    barrierPost.position.set(-1.6, 0.62, 1.1);
    gateGroup.add(barrierPost);

    const barrierPivot = new THREE.Group();
    barrierPivot.position.set(-1.6, 1.15, 1.1);
    gateGroup.add(barrierPivot);

    const barrierArmMat = new THREE.MeshStandardMaterial({ color: "#ef4444" });
    const barrierArm = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 0.14, 0.14),
      barrierArmMat
    );
    barrierArm.position.set(-3.1, 0, 0);
    barrierPivot.add(barrierArm);

    // 7. Port Logistics Yard Containers & High-Mast Floodlight Towers
    const containerPalette = ["#0284c7", "#ea580c", "#059669", "#2563eb", "#dc2626"];
    const yardPlacements = [
      { x: -16, z: -22, tiers: 2, rot: 0 },
      { x: -2, z: -22, tiers: 3, rot: 0 },
      { x: 12, z: -22, tiers: 2, rot: 0 },
      { x: 26, z: -22, tiers: 2, rot: 0 },
      { x: -12, z: -2.2, tiers: 1, rot: 0 },
      { x: 4, z: -2.2, tiers: 2, rot: 0 },
      { x: 18, z: -2.2, tiers: 1, rot: 0 }
    ];
    yardPlacements.forEach((stack, sIdx) => {
      for (let t = 0; t < stack.tiers; t++) {
        const cMat = new THREE.MeshStandardMaterial({
          color: containerPalette[(sIdx + t) % containerPalette.length],
          roughness: 0.55,
          metalness: 0.25
        });
        const cont = new THREE.Mesh(new THREE.BoxGeometry(11.2, 2.6, 2.45), cMat);
        cont.position.set(stack.x, APRON_Y + 1.3 + t * 2.62, stack.z);
        cont.rotation.y = stack.rot;
        cont.castShadow = true;
        cont.receiveShadow = true;
        landGroup.add(cont);
      }
    });

    // High-Mast Port Light Towers
    const poleMat = new THREE.MeshStandardMaterial({
      color: "#64748b",
      metalness: 0.7,
      roughness: 0.35
    });
    const towerCoords = [
      { x: -25, z: 10.2 },
      { x: 0, z: 10.2 },
      { x: 25, z: 10.2 },
      { x: -24, z: -13.5 }
    ];
    towerCoords.forEach((tc) => {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.32, 16, 10),
        poleMat
      );
      pole.position.set(tc.x, APRON_Y + 8, tc.z);
      pole.castShadow = true;
      landGroup.add(pole);

      const lampMat = new THREE.MeshStandardMaterial({
        color: "#fef08a",
        emissive: "#fde047",
        emissiveIntensity: 0.15
      });
      lampEmissiveMats.push(lampMat);

      const head = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.4, 0.9), lampMat);
      head.position.set(tc.x, APRON_Y + 16.1, tc.z);
      landGroup.add(head);

      const pLight = new THREE.PointLight("#fde68a", 0, 48, 1.6);
      pLight.position.set(tc.x, APRON_Y + 15.5, tc.z);
      scene.add(pLight);
      portNightLights.push(pLight);
    });

    // ==========================================================================
    // 8. VESSEL: MV. ARIMBI BARUNA (4 GEARED DECK CRANES + 4 CARGO HOLDS)
    // ==========================================================================
    const VESSEL_X = 4.0;
    const VESSEL_Z = 23.5;
    const DECK_H = 4.8; // Main deck world Y when heave = 0
    const CRANE_LOCAL_X = [-19.5, -8.5, 2.5, 13.5];
    const HOLD_LOCAL_X = [-14.0, -3.0, 8.0, 19.0];
    const BOOM_LEN = 21.8;

    const vesselGroup = new THREE.Group();
    vesselGroup.position.set(VESSEL_X, 0, VESSEL_Z);
    scene.add(vesselGroup);

    const hullNavyMat = new THREE.MeshStandardMaterial({
      color: "#0f172a",
      roughness: 0.48,
      metalness: 0.35
    });
    const hullBootRedMat = new THREE.MeshStandardMaterial({
      color: "#991b1b",
      roughness: 0.55,
      metalness: 0.2
    });
    const deckGreenMat = new THREE.MeshStandardMaterial({
      color: "#1e3a34",
      roughness: 0.78
    });
    const coamingRedMat = new THREE.MeshStandardMaterial({
      color: "#7f1d1d",
      roughness: 0.65
    });
    const superstructureMat = new THREE.MeshStandardMaterial({
      color: "#f8fafc",
      roughness: 0.4,
      metalness: 0.1
    });
    const craneOrangeMat = new THREE.MeshStandardMaterial({
      color: "#f59e0b",
      roughness: 0.38,
      metalness: 0.35
    });

    // Main Midbody Hull (-34 to +28 = 62m) + Tapered Bow (+28 to +43 = 15m)
    const midHull = new THREE.Mesh(
      new THREE.BoxGeometry(62, 5.2, 15.0),
      hullNavyMat
    );
    midHull.position.set(-3, 2.2, 0);
    midHull.castShadow = true;
    midHull.receiveShadow = true;
    vesselGroup.add(midHull);

    // Red Boot-Top Waterline Belt
    const bootBelt = new THREE.Mesh(
      new THREE.BoxGeometry(62.2, 1.5, 15.18),
      hullBootRedMat
    );
    bootBelt.position.set(-3, 0.35, 0);
    vesselGroup.add(bootBelt);

    // Sculpted Raked Bow Prism (ExtrudeGeometry)
    const bowShape = new THREE.Shape();
    bowShape.moveTo(0, -7.5);
    bowShape.lineTo(15.5, 0);
    bowShape.lineTo(0, 7.5);
    bowShape.closePath();
    const bowGeo = new THREE.ExtrudeGeometry(bowShape, {
      depth: 5.5,
      bevelEnabled: false
    });
    bowGeo.rotateX(-Math.PI / 2);
    const bowMesh = new THREE.Mesh(bowGeo, hullNavyMat);
    bowMesh.position.set(28, -0.4, 0);
    bowMesh.castShadow = true;
    vesselGroup.add(bowMesh);

    // Forecastle Raised Bow Deck
    const forecastle = new THREE.Mesh(bowGeo.clone(), deckGreenMat);
    forecastle.scale.set(0.96, 0.18, 0.96);
    forecastle.position.set(28.1, 5.05, 0);
    vesselGroup.add(forecastle);

    // Main Weather Deck Surface
    const weatherDeck = new THREE.Mesh(
      new THREE.BoxGeometry(62, 0.25, 14.6),
      deckGreenMat
    );
    weatherDeck.position.set(-3, DECK_H, 0);
    weatherDeck.receiveShadow = true;
    vesselGroup.add(weatherDeck);

    // Port & Starboard Bulwark Railings
    for (const side of [-1, 1]) {
      const bulwark = new THREE.Mesh(
        new THREE.BoxGeometry(60, 0.85, 0.22),
        hullNavyMat
      );
      bulwark.position.set(-2, DECK_H + 0.45, side * 7.38);
      vesselGroup.add(bulwark);
    }

    // Vessel Hull Nameplates (Port & Starboard)
    const shipSignTex = createSignTexture(
      "MV. ARIMBI BARUNA",
      "JAKARTA • IMO 9842108 • PT. BAG FLEET",
      "#0f172a",
      "#f59e0b"
    );
    for (const side of [-1, 1]) {
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(16, 2.3),
        new THREE.MeshBasicMaterial({ map: shipSignTex })
      );
      plate.position.set(6, 3.25, side * 7.56);
      if (side === -1) plate.rotation.y = Math.PI;
      vesselGroup.add(plate);
    }

    // Mooring Hawsers tying Vessel to Quay Bollards
    const ropeMat = new THREE.MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.8 });
    const createHawser = (p1: THREE.Vector3, p2: THREE.Vector3) => {
      const hawser = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 6),
        ropeMat
      );
      orientCylinderBetween(hawser, p1, p2, 0.06);
      scene.add(hawser);
    };
    createHawser(
      new THREE.Vector3(VESSEL_X - 28, 4.9, VESSEL_Z - 7.4),
      new THREE.Vector3(-28, APRON_Y + 0.7, QUAY_Z - 0.65)
    );
    createHawser(
      new THREE.Vector3(VESSEL_X + 30, 5.1, VESSEL_Z - 6.2),
      new THREE.Vector3(36, APRON_Y + 0.7, QUAY_Z - 0.65)
    );

    // Stern 5-Tier Accommodation & Navigation Bridge Superstructure (local x = -28)
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(-28.5, DECK_H, 0);
    vesselGroup.add(bridgeGroup);

    for (let tier = 0; tier < 4; tier++) {
      const blockW = 9.5 - tier * 1.1;
      const blockD = 12.8 - tier * 0.7;
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(blockW, 2.5, blockD),
        superstructureMat
      );
      block.position.set(-tier * 0.35, 1.25 + tier * 2.5, 0);
      block.castShadow = true;
      block.receiveShadow = true;
      bridgeGroup.add(block);
    }

    // Navigation Wheelhouse + Bridge Wings
    const bridgeHouse = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 2.4, 15.8),
      superstructureMat
    );
    bridgeHouse.position.set(-1.0, 11.2, 0);
    bridgeHouse.castShadow = true;
    bridgeGroup.add(bridgeHouse);

    const bridgeGlassMat = new THREE.MeshStandardMaterial({
      color: "#0ea5e9",
      emissive: "#38bdf8",
      emissiveIntensity: 0.25,
      roughness: 0.15,
      metalness: 0.8
    });
    lampEmissiveMats.push(bridgeGlassMat);

    const bridgeWindshield = new THREE.Mesh(
      new THREE.BoxGeometry(5.75, 1.0, 14.6),
      bridgeGlassMat
    );
    bridgeWindshield.position.set(-0.9, 11.45, 0);
    bridgeGroup.add(bridgeWindshield);

    // Funnel / Smokestack in PT. BAG Blue & Gold
    const funnel = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.75, 5.2, 16),
      whBlueMat
    );
    funnel.position.set(-3.8, 12.8, 0);
    funnel.castShadow = true;
    bridgeGroup.add(funnel);

    const funnelBand = new THREE.Mesh(
      new THREE.CylinderGeometry(1.46, 1.54, 0.9, 16),
      craneOrangeMat
    );
    funnelBand.position.set(-3.8, 13.5, 0);
    bridgeGroup.add(funnelBand);

    // Radar Mast + Spinning Marine Radar Scanner
    const radarMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.35, 5.2, 10),
      superstructureMat
    );
    radarMast.position.set(-0.8, 14.8, 0);
    bridgeGroup.add(radarMast);

    const radarScanner = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 0.28, 3.2),
      craneOrangeMat
    );
    radarScanner.position.set(-0.8, 17.3, 0);
    bridgeGroup.add(radarScanner);

    // 4 Cargo Holds with Open Hatch Interiors & Stowed Crates
    const holdHatches: THREE.Mesh[] = [];
    HOLD_LOCAL_X.forEach((hx) => {
      // Coaming walls
      const coaming = new THREE.Mesh(
        new THREE.BoxGeometry(7.6, 1.45, 9.8),
        coamingRedMat
      );
      coaming.position.set(hx, DECK_H + 0.72, 0);
      coaming.castShadow = true;
      coaming.receiveShadow = true;
      vesselGroup.add(coaming);

      // Dark hold pit visual on top
      const holdInterior = new THREE.Mesh(
        new THREE.BoxGeometry(6.8, 0.2, 9.0),
        whDarkInteriorMat
      );
      holdInterior.position.set(hx, DECK_H + 1.38, 0);
      vesselGroup.add(holdInterior);

      // Existing cargo inside hold
      const stowed = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 1.3, 2.2),
        woodCrateMat
      );
      stowed.position.set(hx - 1.4, DECK_H + 1.65, -1.8);
      vesselGroup.add(stowed);

      // Sliding steel hatch cover (retracts when active)
      const hatchCover = new THREE.Mesh(
        new THREE.BoxGeometry(3.5, 0.32, 9.4),
        copingMat
      );
      hatchCover.position.set(hx - 1.8, DECK_H + 1.56, 0);
      hatchCover.castShadow = true;
      vesselGroup.add(hatchCover);
      holdHatches.push(hatchCover);
    });

    // 4 Geared Marine Pedestal Deck Cranes (#1, #2, #3, #4)
    interface CraneRig {
      turret: THREE.Group;
      boomPivot: THREE.Group;
      boomTip: THREE.Object3D;
      gantryTop: THREE.Object3D;
      toppingWire: THREE.Mesh;
      worldX: number;
    }

    const craneRigs: CraneRig[] = [];
    const wireSteelMat = new THREE.MeshStandardMaterial({
      color: "#334155",
      metalness: 0.85,
      roughness: 0.25
    });

    CRANE_LOCAL_X.forEach((cx, idx) => {
      const craneBaseGroup = new THREE.Group();
      craneBaseGroup.position.set(cx, DECK_H, 0);
      vesselGroup.add(craneBaseGroup);

      // High cylindrical pedestal column (height = 4.2m)
      const pedestal = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.38, 4.2, 18),
        superstructureMat
      );
      pedestal.position.set(0, 2.1, 0);
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;
      craneBaseGroup.add(pedestal);

      // Slewing bearing ring
      const slewRing = new THREE.Mesh(
        new THREE.CylinderGeometry(1.32, 1.32, 0.42, 18),
        darkRubberMat
      );
      slewRing.position.set(0, 4.25, 0);
      craneBaseGroup.add(slewRing);

      // Rotating Turret Group (origin at y = 4.45 above deck -> world y = 9.25)
      const turret = new THREE.Group();
      turret.position.set(0, 4.45, 0);
      craneBaseGroup.add(turret);

      // Machinery house
      const house = new THREE.Mesh(
        new THREE.BoxGeometry(2.5, 3.2, 3.4),
        craneOrangeMat
      );
      house.position.set(0, 1.6, -0.4);
      house.castShadow = true;
      turret.add(house);

      // Side Operator Cabin with glass window
      const opCab = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 2.0, 1.7),
        superstructureMat
      );
      opCab.position.set(1.55, 1.5, 0.65);
      opCab.castShadow = true;
      turret.add(opCab);

      const opWindow = new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 1.1, 1.25),
        bridgeGlassMat
      );
      opWindow.position.set(1.56, 1.65, 0.8);
      turret.add(opWindow);

      // Crane Number Badge on machinery house
      const numTex = createSignTexture(
        `CRANE #${idx + 1}`,
        "SWL 35 TON",
        "#0f172a",
        "#f59e0b",
        "#ffffff",
        256,
        96
      );
      for (const s of [-1, 1]) {
        const badge = new THREE.Mesh(
          new THREE.PlaneGeometry(2.2, 0.8),
          new THREE.MeshBasicMaterial({ map: numTex })
        );
        badge.position.set(s * 1.28, 2.2, -0.5);
        badge.rotation.y = s === 1 ? Math.PI / 2 : -Math.PI / 2;
        turret.add(badge);
      }

      // Top A-frame Gantry for Luffing Wire
      const gantryFrame = new THREE.Mesh(
        new THREE.BoxGeometry(2.0, 2.6, 0.55),
        craneOrangeMat
      );
      gantryFrame.position.set(0, 4.2, -0.9);
      turret.add(gantryFrame);

      const gantryTop = new THREE.Object3D();
      gantryTop.position.set(0, 5.35, -0.9);
      turret.add(gantryTop);

      // Boom Pivot at (0, 1.1, 0.35) inside turret
      const boomPivot = new THREE.Group();
      boomPivot.position.set(0, 1.1, 0.35);
      turret.add(boomPivot);

      // Tapered Box-Lattice Marine Crane Boom along local +Z (length = BOOM_LEN)
      const boomMain = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.95, BOOM_LEN),
        craneOrangeMat
      );
      boomMain.position.set(0, 0, BOOM_LEN / 2);
      boomMain.castShadow = true;
      boomPivot.add(boomMain);

      // Boom tip sheave head
      const sheaveHead = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.55, 1.15, 14),
        darkRubberMat
      );
      sheaveHead.rotation.z = Math.PI / 2;
      sheaveHead.position.set(0, 0, BOOM_LEN);
      boomPivot.add(sheaveHead);

      const boomTip = new THREE.Object3D();
      boomTip.position.set(0, 0, BOOM_LEN);
      boomPivot.add(boomTip);

      // Topping Lift Wire Cylinder in world space
      const toppingWire = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 8),
        wireSteelMat
      );
      scene.add(toppingWire);

      // Initial idle pose
      turret.rotation.y = Math.PI / 2;
      boomPivot.rotation.x = -1.15;

      craneRigs.push({
        turret,
        boomPivot,
        boomTip,
        gantryTop,
        toppingWire,
        worldX: VESSEL_X + cx
      });
    });

    // Active Hoist Wire Rope & Spreader Hook Block (World Space for true vertical gravity)
    const hoistCable = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 8),
      wireSteelMat
    );
    scene.add(hoistCable);

    const hookGroup = new THREE.Group();
    scene.add(hookGroup);

    const hookBlock = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.85, 0.85),
      yellowMat
    );
    hookBlock.castShadow = true;
    hookGroup.add(hookBlock);

    const spreaderBar = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.24, 1.9),
      craneOrangeMat
    );
    spreaderBar.position.set(0, -0.62, 0);
    spreaderBar.castShadow = true;
    hookGroup.add(spreaderBar);

    // 4 Corner sling cables under spreader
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

    // Idle hoist cables on the non-active cranes so all 4 cranes look rigged
    const idleCables: THREE.Mesh[] = craneRigs.map(() => {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 6.5, 6),
        wireSteelMat
      );
      scene.add(m);
      return m;
    });

    // ==========================================================================
    // 9. TUG BOAT: TB. BAHTERA PERKASA (Harbour Assist Tug with Tire Fenders)
    // ==========================================================================
    const tugGroup = new THREE.Group();
    tugGroup.position.set(22, 0, 41);
    scene.add(tugGroup);

    // Rounded stout tugboat hull (local +Z = bow, length 16m, beam 6.8m)
    const tugHullMat = new THREE.MeshStandardMaterial({
      color: "#111827",
      roughness: 0.5,
      metalness: 0.3
    });
    const tugDeckRedMat = new THREE.MeshStandardMaterial({
      color: "#b91c1c",
      roughness: 0.65
    });
    const tugCabMat = new THREE.MeshStandardMaterial({
      color: "#f97316",
      roughness: 0.4
    });

    const tugHullBody = new THREE.Mesh(
      new THREE.BoxGeometry(6.6, 2.6, 11.5),
      tugHullMat
    );
    tugHullBody.position.set(0, 0.9, -0.8);
    tugHullBody.castShadow = true;
    tugGroup.add(tugHullBody);

    const tugBowCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(3.3, 3.1, 2.6, 18),
      tugHullMat
    );
    tugBowCyl.position.set(0, 0.9, 4.9);
    tugBowCyl.castShadow = true;
    tugGroup.add(tugBowCyl);

    const tugSternCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(3.3, 3.0, 2.5, 18),
      tugHullMat
    );
    tugSternCyl.position.set(0, 0.85, -6.5);
    tugGroup.add(tugSternCyl);

    // Heavy Bow Pushing Rubber Fender
    const bowFender = new THREE.Mesh(
      new THREE.TorusGeometry(3.38, 0.48, 12, 22, Math.PI),
      darkRubberMat
    );
    bowFender.rotation.x = Math.PI / 2;
    bowFender.position.set(0, 1.55, 4.9);
    tugGroup.add(bowFender);

    // Side Hanging Rubber Tire Fenders
    for (const side of [-1, 1]) {
      for (let tz = -4.5; tz <= 3.0; tz += 2.5) {
        const tire = new THREE.Mesh(
          new THREE.TorusGeometry(0.55, 0.22, 10, 16),
          darkRubberMat
        );
        tire.rotation.y = Math.PI / 2;
        tire.position.set(side * 3.42, 1.35, tz);
        tugGroup.add(tire);
      }
    }

    // Tug Deck & Wheelhouse
    const tugDeck = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 0.22, 11.2),
      tugDeckRedMat
    );
    tugDeck.position.set(0, 2.25, -0.8);
    tugGroup.add(tugDeck);

    const tugHouse = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 2.3, 4.6),
      superstructureMat
    );
    tugHouse.position.set(0, 3.4, 0.8);
    tugHouse.castShadow = true;
    tugGroup.add(tugHouse);

    const tugBridge = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 1.8, 3.4),
      tugCabMat
    );
    tugBridge.position.set(0, 5.3, 1.1);
    tugBridge.castShadow = true;
    tugGroup.add(tugBridge);

    const tugGlass = new THREE.Mesh(
      new THREE.BoxGeometry(3.72, 0.85, 3.52),
      bridgeGlassMat
    );
    tugGlass.position.set(0, 5.45, 1.1);
    tugGroup.add(tugGlass);

    // Twin Tug Exhaust Stacks
    for (const sx of [-1.1, 1.1]) {
      const stack = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.38, 2.8, 12),
        darkRubberMat
      );
      stack.position.set(sx, 5.2, -1.5);
      tugGroup.add(stack);
    }

    // Churning White Wake Foam behind Tug Boat
    const wakeMat = new THREE.MeshBasicMaterial({
      color: "#f0f9ff",
      transparent: true,
      opacity: 0.55
    });
    const tugWake = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 9.5), wakeMat);
    tugWake.rotation.x = -Math.PI / 2;
    tugWake.position.set(0, 0.16, -12.2);
    tugGroup.add(tugWake);

    // ==========================================================================
    // 10. LOGISTICS FLATBED TRUCK + DETACHABLE SPAREPART CARGO CRATE
    // ==========================================================================
    // Built with Cab at local +Z, flatbed cargo centered at (0, 1.45, -1.1)
    const truckGroup = new THREE.Group();
    truckGroup.position.set(-34, APRON_Y, -13.5);
    scene.add(truckGroup);

    // Chassis frame
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 0.45, 8.2),
      darkRubberMat
    );
    chassis.position.set(0, 0.78, 0);
    chassis.castShadow = true;
    truckGroup.add(chassis);

    // Flatbed wooden/steel deck (top at y = 1.32)
    const flatbed = new THREE.Mesh(
      new THREE.BoxGeometry(2.65, 0.28, 5.6),
      copingMat
    );
    flatbed.position.set(0, 1.18, -1.15);
    flatbed.castShadow = true;
    flatbed.receiveShadow = true;
    truckGroup.add(flatbed);

    // Front headboard behind cab
    const headboard = new THREE.Mesh(
      new THREE.BoxGeometry(2.65, 1.25, 0.16),
      whBlueMat
    );
    headboard.position.set(0, 1.9, 1.58);
    truckGroup.add(headboard);

    // Truck Cab (local z = +2.85)
    const cabBody = new THREE.Mesh(
      new THREE.BoxGeometry(2.55, 2.25, 2.25),
      whBlueMat
    );
    cabBody.position.set(0, 2.05, 2.85);
    cabBody.castShadow = true;
    truckGroup.add(cabBody);

    const cabWindshield = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 0.88, 0.12),
      bridgeGlassMat
    );
    cabWindshield.position.set(0, 2.42, 3.96);
    truckGroup.add(cabWindshield);

    // Headlights + Amber Roof Strobe Beacon
    const headlightMat = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      emissive: "#fef08a",
      emissiveIntensity: 0.9
    });
    for (const hx of [-0.9, 0.9]) {
      const hl = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.24, 0.1),
        headlightMat
      );
      hl.position.set(hx, 1.18, 3.98);
      truckGroup.add(hl);
    }

    const strobeMat = new THREE.MeshStandardMaterial({
      color: "#f59e0b",
      emissive: "#f59e0b",
      emissiveIntensity: 1.5
    });
    const roofStrobe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.22, 0.26, 12),
      strobeMat
    );
    roofStrobe.position.set(0, 3.3, 2.9);
    truckGroup.add(roofStrobe);

    // 6 Rotating Truck Wheels
    const truckWheels: THREE.Group[] = [];
    const wheelZPositions = [2.85, -1.25, -2.85];
    wheelZPositions.forEach((wz) => {
      for (const side of [-1, 1]) {
        const wGroup = new THREE.Group();
        wGroup.position.set(side * 1.26, 0.54, wz);
        const tire = new THREE.Mesh(
          new THREE.CylinderGeometry(0.54, 0.54, 0.36, 18),
          darkRubberMat
        );
        tire.rotation.z = Math.PI / 2;
        tire.castShadow = true;
        wGroup.add(tire);

        const rim = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.28, 0.38, 10),
          whWallMat
        );
        rim.rotation.z = Math.PI / 2;
        wGroup.add(rim);

        truckGroup.add(wGroup);
        truckWheels.push(wGroup);
      }
    });

    // Detachable Marine Sparepart Crate (Moves in World Space smoothly!)
    const cargoCrateGroup = new THREE.Group();
    scene.add(cargoCrateGroup);

    const crateSignTex = createSignTexture(
      "MARINE SPARE PART",
      "PT. BAG • ENGINE OVERHAUL KIT",
      "#92400e",
      "#fde047"
    );
    const mainCrateBox = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 1.65, 1.85),
      woodCrateMat
    );
    mainCrateBox.castShadow = true;
    mainCrateBox.receiveShadow = true;
    cargoCrateGroup.add(mainCrateBox);

    // Steel corner frame reinforcement
    const crateFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.41, 0.16, 1.91),
      darkRubberMat
    );
    crateFrame.position.set(0, 0.76, 0);
    cargoCrateGroup.add(crateFrame);

    for (const side of [-1, 1]) {
      const labelPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(2.05, 0.85),
        new THREE.MeshBasicMaterial({ map: crateSignTex })
      );
      labelPlane.position.set(0, 0, side * 0.94);
      if (side === -1) labelPlane.rotation.y = Math.PI;
      cargoCrateGroup.add(labelPlane);
    }

    // ==========================================================================
    // 11. ANIMATION LOOP & PRECISION KINEMATICS
    // ==========================================================================
    const clock = new THREE.Clock();
    let animFrameId = 0;
    let prevProgress = simRef.current.progress;
    let lastTelemetryPush = 0;

    // Reusable vectors to avoid GC allocations per frame
    const vTipWorld = new THREE.Vector3();
    const vGantryWorld = new THREE.Vector3();
    const vIdleTip = new THREE.Vector3();
    const vTruckPos = new THREE.Vector3();
    const vTruckPrev = new THREE.Vector3(-34, APRON_Y, -13.5);
    const vTruckTan = new THREE.Vector3();
    const vCargoBedWorld = new THREE.Vector3();
    const vCamGoalPos = new THREE.Vector3();
    const vCamGoalTarget = new THREE.Vector3();

    // Helper: build dynamic outbound & return curves for whichever crane (0..3) is active
    let cachedCurveCraneIdx = -1;
    let outboundCurve: THREE.CatmullRomCurve3 | null = null;
    let returnCurve: THREE.CatmullRomCurve3 | null = null;

    const ensureTruckCurves = (cIdx: number) => {
      if (cachedCurveCraneIdx === cIdx && outboundCurve && returnCurve) return;
      cachedCurveCraneIdx = cIdx;
      const targetCraneX = craneRigs[cIdx].worldX;
      // Cargo center on truck is at local z = -1.15 -> when facing +X, cargo X = truckX - 1.15
      const truckStopX = targetCraneX + 1.15;

      outboundCurve = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(-34.0, APRON_Y, -13.5),
          new THREE.Vector3(-34.0, APRON_Y, -5.5),
          new THREE.Vector3(-34.0, APRON_Y, 1.8),
          new THREE.Vector3(-30.5, APRON_Y, 5.8),
          new THREE.Vector3(-25.0, APRON_Y, 6.5),
          new THREE.Vector3((truckStopX - 25.0) * 0.5 - 25.0, APRON_Y, 6.5),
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

    const skyColors = {
      DAY: {
        bg: new THREE.Color("#dbeafe"),
        sun: new THREE.Color("#fffbeb"),
        sunInt: 2.15,
        hemiInt: 0.95,
        water: new THREE.Color("#0284c7"),
        nightGlow: 0
      },
      SUNSET: {
        bg: new THREE.Color("#fed7aa"),
        sun: new THREE.Color("#fb923c"),
        sunInt: 1.75,
        hemiInt: 0.65,
        water: new THREE.Color("#0369a1"),
        nightGlow: 0.65
      },
      NIGHT: {
        bg: new THREE.Color("#091122"),
        sun: new THREE.Color("#60a5fa"),
        sunInt: 0.32,
        hemiInt: 0.28,
        water: new THREE.Color("#082f49"),
        nightGlow: 1.85
      }
    };

    const animate = () => {
      animFrameId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      // A. Advance Cycle Progress (1 full cycle ~ 28s at 1x)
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

      // B. Atmosphere Interpolation (Day / Sunset / Night)
      const atm = skyColors[simRef.current.timeOfDay];
      (scene.background as THREE.Color).lerp(atm.bg, 0.06);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.lerp(atm.bg, 0.06);
      }
      sunLight.color.lerp(atm.sun, 0.06);
      sunLight.intensity = THREE.MathUtils.lerp(sunLight.intensity, atm.sunInt, 0.06);
      hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, atm.hemiInt, 0.06);
      waterMat.color.lerp(atm.water, 0.06);

      portNightLights.forEach((pl) => {
        pl.intensity = THREE.MathUtils.lerp(pl.intensity, atm.nightGlow * 2.2, 0.08);
      });
      lampEmissiveMats.forEach((lm) => {
        lm.emissiveIntensity = THREE.MathUtils.lerp(
          lm.emissiveIntensity,
          0.2 + atm.nightGlow * 0.9,
          0.08
        );
      });

      // C. Ocean Wave Vertex Animation
      const posAttr = waterGeo.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const bx = waterBasePos[i];
        const bz = waterBasePos[i + 2];
        arr[i + 1] =
          Math.sin(bx * 0.09 + elapsed * 1.45) * 0.22 +
          Math.cos(bz * 0.11 + elapsed * 1.15) * 0.18;
      }
      posAttr.needsUpdate = true;

      // Subtle Vessel Swell & Radar Spin
      vesselGroup.position.y = Math.sin(elapsed * 0.85) * 0.06;
      vesselGroup.rotation.z = Math.sin(elapsed * 0.65) * 0.005;
      radarScanner.rotation.y = elapsed * 2.1;

      // Blinking Truck Strobe
      strobeMat.emissiveIntensity = 0.6 + (Math.sin(elapsed * 10) > 0 ? 1.8 : 0.1);

      // D. Active Crane Index & Curves
      const cIdx =
        simRef.current.craneSelection === "AUTO"
          ? simRef.current.autoCraneIdx
          : simRef.current.craneSelection;
      ensureTruckCurves(cIdx);
      const activeRig = craneRigs[cIdx];
      const targetCraneX = activeRig.worldX;
      const truckStopX = targetCraneX + 1.15;

      // E. Warehouse Door & Security Gate Barrier
      // Door opens during Stage 1 & Stage 6 arrival
      const doorOpenFactor =
        p < 0.22
          ? smooth01(subProgress(p, 0.0, 0.06)) * (1 - smooth01(subProgress(p, 0.18, 0.22)))
          : p > 0.94
          ? smooth01(subProgress(p, 0.94, 0.99))
          : 0;
      shutterDoor.scale.y = Math.max(0.08, 1 - doorOpenFactor * 0.88);
      shutterDoor.position.y = 2.65 + (1 - shutterDoor.scale.y) * 2.55;

      // Gate opens when truck passes outbound (0.15..0.30) or inbound (0.91..0.98)
      const gateOpen =
        (p >= 0.14 && p <= 0.30
          ? smooth01(subProgress(p, 0.14, 0.18)) * (1 - smooth01(subProgress(p, 0.26, 0.30)))
          : 0) +
        (p >= 0.91 && p <= 0.99
          ? smooth01(subProgress(p, 0.91, 0.94)) * (1 - smooth01(subProgress(p, 0.97, 0.99)))
          : 0);
      barrierPivot.rotation.z = -Math.min(1, gateOpen) * (Math.PI * 0.44);

      // F. Truck Position & Heading along Curves
      vTruckPrev.copy(truckGroup.position);
      if (p < 0.16) {
        // Stage 1: Parked at Warehouse Loading Dock
        truckGroup.position.set(-34.0, APRON_Y, -13.5);
        truckGroup.rotation.y = 0;
      } else if (p < 0.40 && outboundCurve) {
        // Stage 2: Driving Warehouse -> Quay Crane Stop
        const u = smooth01(subProgress(p, 0.16, 0.40));
        outboundCurve.getPointAt(u, vTruckPos);
        outboundCurve.getTangentAt(u, vTruckTan);
        truckGroup.position.copy(vTruckPos);
        truckGroup.rotation.y = Math.atan2(vTruckTan.x, vTruckTan.z);
      } else if (p < 0.89) {
        // Stage 3-5: Parked at Quay alongside Active Crane
        truckGroup.position.set(truckStopX, APRON_Y, 6.5);
        truckGroup.rotation.y = Math.PI / 2;
      } else if (returnCurve) {
        // Stage 6: Returning Quay -> Warehouse Loading Dock
        const u = smooth01(subProgress(p, 0.89, 1.0));
        returnCurve.getPointAt(u, vTruckPos);
        returnCurve.getTangentAt(u, vTruckTan);
        truckGroup.position.copy(vTruckPos);
        truckGroup.rotation.y = Math.atan2(vTruckTan.x, vTruckTan.z);
      }

      // Spin truck wheels based on linear movement
      const movedDist = truckGroup.position.distanceTo(vTruckPrev);
      if (movedDist > 0.0001) {
        truckWheels.forEach((wg) => {
          wg.rotation.x += movedDist / 0.54;
        });
      }

      // G. Active Cargo Hold Hatch Slides Open during Hoist/Lower (0.50..0.90)
      holdHatches.forEach((hatch, hIdx) => {
        const baseHx = HOLD_LOCAL_X[hIdx] - 1.8;
        if (hIdx === cIdx && p >= 0.48 && p <= 0.92) {
          const openAmt =
            smooth01(subProgress(p, 0.48, 0.56)) *
            (1 - smooth01(subProgress(p, 0.87, 0.92)));
          hatch.position.x = baseHx + openAmt * 3.4;
        } else {
          hatch.position.x = THREE.MathUtils.lerp(hatch.position.x, baseHx, 0.1);
        }
      });

      // H. Exact Crane Kinematics (Slew + Luffing + Vertical Hoist Hook)
      // Quay truck cargo distance from crane pedestal = 23.5 - 6.5 = 17.0m -> (17.0 - 0.35)/21.8
      const ELEV_QUAY = Math.acos(16.65 / BOOM_LEN); // ~0.7016 rad (R = 17.0m)
      // Cargo hold center distance from crane pedestal = +5.5m -> (5.5 - 0.35)/21.8
      const ELEV_HOLD = Math.acos(5.15 / BOOM_LEN); // ~1.3323 rad (R = 5.5m)
      const SLEW_QUAY = Math.PI; // Points -Z toward Quay
      const SLEW_HOLD = Math.PI / 2; // Points +X toward Hold

      let activeSlew = SLEW_HOLD;
      let activeElev = 1.05;
      let hookY = 15.5;

      const truckCargoTopY = APRON_Y + 1.32 + 0.83; // ~4.75m (center of crate = 4.14m)
      const HOOK_LATCH_Y = truckCargoTopY + 1.15; // Spreader latches cleanly on top of crate

      if (p < 0.36) {
        // Standby over deck, starts slewing toward quay as truck approaches
        const preSlew = smooth01(subProgress(p, 0.28, 0.36));
        activeSlew = THREE.MathUtils.lerp(SLEW_HOLD, SLEW_QUAY, preSlew * 0.65);
        activeElev = THREE.MathUtils.lerp(1.12, ELEV_QUAY, preSlew * 0.65);
        hookY = 15.8;
      } else if (p < 0.55) {
        // Stage 3: Slew completely over truck & lower hook to latch crate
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
        // Stage 4: Hoist crate up, then slew 90 deg + luff up to Cargo Hold
        const liftT = smooth01(subProgress(p, 0.55, 0.63));
        const swingT = smooth01(subProgress(p, 0.61, 0.77));
        activeSlew = THREE.MathUtils.lerp(SLEW_QUAY, SLEW_HOLD, swingT);
        activeElev = THREE.MathUtils.lerp(ELEV_QUAY, ELEV_HOLD, swingT);
        hookY = THREE.MathUtils.lerp(HOOK_LATCH_Y, 16.5, liftT);
      } else if (p < 0.89) {
        // Stage 5: Lower crate into open Cargo Hold (0.77..0.85), release & retract hook (0.85..0.89)
        activeSlew = SLEW_HOLD;
        activeElev = ELEV_HOLD;
        if (p < 0.85) {
          const dropT = smooth01(subProgress(p, 0.77, 0.85));
          hookY = THREE.MathUtils.lerp(16.5, 7.6, dropT);
        } else {
          const riseT = smooth01(subProgress(p, 0.85, 0.89));
          hookY = THREE.MathUtils.lerp(7.6, 15.8, riseT);
        }
      } else {
        // Stage 6: Return crane to neat standby posture
        activeSlew = SLEW_HOLD;
        activeElev = THREE.MathUtils.lerp(
          ELEV_HOLD,
          1.12,
          smooth01(subProgress(p, 0.89, 0.96))
        );
        hookY = 15.8;
      }

      // Apply pose to all 4 cranes + update their topping-lift wires
      vesselGroup.updateMatrixWorld(true);
      craneRigs.forEach((rig, idx) => {
        if (idx === cIdx) {
          rig.turret.rotation.y = activeSlew;
          rig.boomPivot.rotation.x = -activeElev;
          idleCables[idx].visible = false;
        } else {
          // Gentle ambient standby motion on the other 3 cranes
          rig.turret.rotation.y =
            Math.PI / 2 + Math.sin(elapsed * 0.32 + idx * 1.7) * 0.18;
          rig.boomPivot.rotation.x =
            -1.08 + Math.cos(elapsed * 0.28 + idx) * 0.05;
          rig.boomPivot.updateMatrixWorld(true);
          rig.boomTip.getWorldPosition(vIdleTip);
          idleCables[idx].visible = true;
          idleCables[idx].position.set(vIdleTip.x, vIdleTip.y - 3.25, vIdleTip.z);
        }

        rig.turret.updateMatrixWorld(true);
        rig.boomTip.getWorldPosition(vTipWorld);
        rig.gantryTop.getWorldPosition(vGantryWorld);
        orientCylinderBetween(rig.toppingWire, vGantryWorld, vTipWorld, 0.045);
      });

      // Position active Hook & Vertical Hoist Wire directly under Active Boom Tip
      activeRig.boomTip.getWorldPosition(vTipWorld);
      hookGroup.position.set(vTipWorld.x, hookY, vTipWorld.z);
      hookGroup.rotation.y = activeSlew;

      const vHookTop = vGantryWorld.set(vTipWorld.x, hookY + 0.42, vTipWorld.z);
      orientCylinderBetween(hoistCable, vTipWorld, vHookTop, 0.055);

      // Show sling wires taut when carrying crate
      const isCarryingCrate = p >= 0.54 && p < 0.85;
      slingMeshes.forEach((s) => {
        s.visible = isCarryingCrate || (p >= 0.48 && p < 0.54);
      });

      // I. Cargo Crate World Position across All 6 Stages
      if (p < 0.16) {
        // Stage 1: Slides from Warehouse Loading Bay onto parked Truck flatbed
        const loadT = smooth01(subProgress(p, 0.03, 0.14));
        cargoCrateGroup.visible = true;
        cargoCrateGroup.position.set(
          -34.0,
          APRON_Y + 1.32 + 0.83,
          THREE.MathUtils.lerp(-18.2, -13.5 - 1.15, loadT)
        );
        cargoCrateGroup.rotation.set(0, 0, 0);
      } else if (p < 0.54) {
        // Stage 2 & 3: Riding on the Truck's flatbed (local offset z = -1.15)
        cargoCrateGroup.visible = true;
        vCargoBedWorld.set(0, 1.32 + 0.83, -1.15);
        truckGroup.localToWorld(vCargoBedWorld);
        cargoCrateGroup.position.copy(vCargoBedWorld);
        cargoCrateGroup.rotation.set(0, truckGroup.rotation.y, 0);
      } else if (p < 0.85) {
        // Stage 4 & 5a: Suspended underneath Crane Spreader Hook
        cargoCrateGroup.visible = true;
        cargoCrateGroup.position.set(vTipWorld.x, hookY - 1.92, vTipWorld.z);
        cargoCrateGroup.rotation.set(
          Math.sin(elapsed * 2.2) * 0.02,
          activeSlew + Math.PI / 2,
          Math.cos(elapsed * 1.9) * 0.02
        );
      } else if (p < 0.90) {
        // Stage 5b: Lowered inside Cargo Hold & settling onto ship deck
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

      // J. Tug Boat Harbour Assist Patrol & Escort Motion
      const tugOrbit = elapsed * 0.28;
      const assistPull =
        p >= 0.45 && p <= 0.85
          ? smooth01(subProgress(p, 0.45, 0.58)) *
            (1 - smooth01(subProgress(p, 0.78, 0.85)))
          : 0;
      const tugX = 16 + Math.sin(tugOrbit) * 14 * (1 - assistPull * 0.65);
      const tugZ = THREE.MathUtils.lerp(43.5, 36.2, assistPull) + Math.cos(tugOrbit) * 2.2;
      tugGroup.position.set(
        tugX,
        Math.sin(elapsed * 1.6 + 1.1) * 0.14,
        tugZ
      );
      // Point bow slightly toward vessel during assist, otherwise along patrol tangent
      const patrolYaw = Math.atan2(
        Math.cos(tugOrbit) * 14,
        -Math.sin(tugOrbit) * 2.2
      );
      tugGroup.rotation.y = THREE.MathUtils.lerp(patrolYaw, Math.PI, assistPull * 0.78);
      tugGroup.rotation.z = Math.sin(elapsed * 1.4) * 0.035;
      tugGroup.rotation.x = Math.cos(elapsed * 1.2) * 0.025;
      wakeMat.opacity = 0.35 + Math.sin(elapsed * 4.5) * 0.12;

      // K. Camera Preset Tracking / Smooth Transitions
      const preset = simRef.current.cameraPreset;
      if (preset === "TRUCK") {
        // Dynamic follow camera tracking the truck continuously
        vCamGoalTarget.set(
          truckGroup.position.x,
          truckGroup.position.y + 2.2,
          truckGroup.position.z
        );
        vCamGoalPos.set(
          truckGroup.position.x - 16,
          truckGroup.position.y + 12.5,
          truckGroup.position.z + 18
        );
        camera.position.lerp(vCamGoalPos, 0.055);
        controls.target.lerp(vCamGoalTarget, 0.08);
      } else if (simRef.current.presetJustChanged) {
        if (preset === "OVERVIEW") {
          vCamGoalPos.set(-54, 42, 68);
          vCamGoalTarget.set(-2, 6, 10);
        } else if (preset === "WAREHOUSE") {
          vCamGoalPos.set(-16, 16, 4);
          vCamGoalTarget.set(-35, 6, -20);
        } else if (preset === "CRANES") {
          vCamGoalPos.set(targetCraneX - 22, 25, 48);
          vCamGoalTarget.set(targetCraneX + 2, 11, 16);
        } else if (preset === "TUGBOAT") {
          vCamGoalPos.set(tugGroup.position.x + 20, 12, tugGroup.position.z + 20);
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

      // L. Throttled React HUD Telemetry Sync (~12 fps to keep React ultra-light)
      if (
        elapsed - lastTelemetryPush > 0.08 ||
        Math.abs(p - prevProgress) > 0.02
      ) {
        lastTelemetryPush = elapsed;
        prevProgress = p;
        setProgress(p);
        const speedKmh = dt > 0 ? Math.min(42, Math.round((movedDist / dt) * 2.4)) : 0;
        const slewDeg = Math.round((activeSlew * 180) / Math.PI);
        const radiusM = Number((0.35 + BOOM_LEN * Math.cos(activeElev)).toFixed(1));
        setTelemetry({
          truckSpeedKmh: speedKmh,
          craneSlewDeg: slewDeg,
          craneRadiusM: radiusM,
          hookHeightM: Number(hookY.toFixed(1))
        });
      }
    };

    animate();

    // Responsive ResizeObserver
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

    // Full WebGL Cleanup on Unmount
    return () => {
      cancelAnimationFrame(animFrameId);
      resizeObserver.disconnect();
      controls.removeEventListener("start", onUserControlStart);
      controls.dispose();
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
              Super Admin Exclusive | Standalone 3D Digital Twin
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <Sparkles className="w-2.5 h-2.5" />
              4 Geared Cranes + Tug Boat Assist
            </span>
          </div>
          <h1 className="text-base sm:text-lg font-black tracking-tight uppercase font-mono text-white flex items-center gap-2">
            <Ship className="w-5 h-5 text-sky-400" />
            <span>Simulasi 3D Pengiriman Gudang ke Kapal (Port Digital Twin)</span>
          </h1>
          <p className="text-xs text-slate-400">
            Visualisasi interaktif mandiri alur logistik dari <strong className="text-slate-200">Warehouse Merak</strong> dengan armada truk menuju <strong className="text-amber-300">MV. Arimbi Baruna (4 Crane)</strong> &amp; <strong className="text-orange-300">TB. Bahtera Perkasa</strong>.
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
        {/* Three.js WebGL Mount */}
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
            <span className="text-emerald-400">● AKTIF</span>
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
              <span className="text-[9px] text-slate-400 block">SLEW / RADIUS</span>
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

      {/* Bottom Control Deck: Play/Pause, Scrubber, Stages, Speed & Crane Picker */}
      <div className="shrink-0 bg-slate-900/95 border border-slate-800 rounded-2xl p-4 shadow-lg space-y-3">
        {/* Timeline Scrubber & Stage Pills */}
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

        {/* Playback, Speed & Target Crane Controls */}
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

          {/* Speed Selector */}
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

            {/* Target Crane Picker (Auto or Crane #1-#4) */}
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
