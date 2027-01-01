"use client";

import Link from "next/link";
import { Canvas, useFrame } from "@react-three/fiber";
import { ACESFilmicToneMapping, AdditiveBlending, BufferGeometry, DataTexture, DoubleSide, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, MathUtils, RepeatWrapping, SRGBColorSpace, InstancedMesh, Mesh, Object3D, IcosahedronGeometry, MeshStandardMaterial, Points, PointsMaterial, Vector2, Vector3, CatmullRomCurve3, Color, TextureLoader, type Texture, type PointLight } from "three";
import { Component, type ReactNode, Suspense, use, useEffect, useMemo, useRef, useState } from "react";

import limestone from "./cave/limestone.webp";
import relief from "./cave/relief.webp";
import damp from "./cave/damp.webp";
import grotto from "./cave/grotto.webp";
import { projectStone } from "./cave/stone";
import { EntrancePool } from "./cave/pool";

type ProgressRef = { current: number };

function hash01(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return value - Math.floor(value);
}

function hash3(x: number, y: number, z: number): number {
  const value = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return (value - Math.floor(value)) * 2 - 1;
}

function fadeNoise(value: number): number {
  return value * value * (3 - 2 * value);
}

function noise3(x: number, y: number, z: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const fx = fadeNoise(x - x0);
  const fy = fadeNoise(y - y0);
  const fz = fadeNoise(z - z0);
  const x00 = MathUtils.lerp(hash3(x0, y0, z0), hash3(x0 + 1, y0, z0), fx);
  const x10 = MathUtils.lerp(hash3(x0, y0 + 1, z0), hash3(x0 + 1, y0 + 1, z0), fx);
  const x01 = MathUtils.lerp(hash3(x0, y0, z0 + 1), hash3(x0 + 1, y0, z0 + 1), fx);
  const x11 = MathUtils.lerp(hash3(x0, y0 + 1, z0 + 1), hash3(x0 + 1, y0 + 1, z0 + 1), fx);
  return MathUtils.lerp(MathUtils.lerp(x00, x10, fy), MathUtils.lerp(x01, x11, fy), fz);
}

function caveCenter(t: number): [number, number] {
  // A wider, more deliberate route: bends are part of the rock volume, not
  // just a banking camera laid over a straight corridor.
  const p = MathUtils.clamp(t, 0, 1);
  return [
    Math.sin(p * Math.PI * 2.65) * 1.62
      + Math.sin(p * Math.PI * 5.15) * 0.44
      + Math.sin(p * Math.PI * 8.1) * 0.13,
    Math.sin(p * Math.PI * 1.9) * 0.48
      + Math.sin(p * Math.PI * 5.6) * 0.16,
  ];
}

function caveRadiusAt(t: number): number {
  const bell = (center: number, width: number) => {
    const d = (t - center) / width;
    return Math.exp(-d * d * 0.5);
  };
  // Broad rooms alternate with deliberately pinched rock gates. A radius
  // envelope like this creates visible changes in scale instead of one tube.
  return 2.58 + 1.28 * bell(-0.036, 0.047)
    + 1.12 * bell(0.205, 0.075)
    + 1.72 * bell(0.565, 0.092)
    + 0.82 * bell(0.805, 0.062)
    - 0.58 * bell(0.415, 0.043)
    - 0.39 * bell(0.704, 0.037);
}

function caveAlcoveAt(t: number, angle: number): number {
  // Localized side chambers are directional, not full rings around the passage.
  // Each tuple is [depth-position, angle, length spread, angular spread, depth].
  const pockets: Array<[number, number, number, number, number]> = [
    [0.105, 0.25, 0.052, 0.48, 0.72],
    [0.275, 2.35, 0.065, 0.58, 0.64],
    [0.405, 5.25, 0.043, 0.43, 0.58],
    [0.515, 1.05, 0.060, 0.64, 0.92],
    [0.655, 3.28, 0.064, 0.52, 0.76],
    [0.775, 4.80, 0.052, 0.47, 0.62],
  ];
  let depth = 0;
  for (const [centerT, centerAngle, spreadT, spreadAngle, strength] of pockets) {
    const dt = (t - centerT) / spreadT;
    const da = Math.atan2(Math.sin(angle - centerAngle), Math.cos(angle - centerAngle)) / spreadAngle;
    depth += strength * Math.exp(-0.5 * (dt * dt + da * da));
  }
  return depth;
}

function caveShelfAt(t: number, angle: number): number {
  // Broad, overlapping limestone shoulders break the tunnel silhouette.
  // These belong to the shell itself, not floating props or repeated rings.
  const shelves: Array<[number, number, number, number, number]> = [
    [0.145, 1.10, 0.070, 0.66, 0.48],
    [0.235, 4.95, 0.052, 0.58, 0.40],
    [0.355, 2.00, 0.060, 0.62, 0.43],
    [0.495, 5.72, 0.052, 0.52, 0.46],
    [0.585, 1.75, 0.074, 0.72, 0.56],
    [0.735, 3.82, 0.050, 0.60, 0.38],
    [0.855, 1.28, 0.060, 0.56, 0.42],
  ];
  let shelf = 0;
  for (const [centerT, centerAngle, spreadT, spreadAngle, height] of shelves) {
    const dt = (t - centerT) / spreadT;
    const da = Math.atan2(Math.sin(angle - centerAngle), Math.cos(angle - centerAngle)) / spreadAngle;
    const patch = Math.exp(-0.5 * (dt * dt + da * da));
    shelf += height * patch * (0.72 + 0.28 * Math.cos(Math.min(Math.PI, Math.abs(da)) * 0.5));
  }
  return shelf;
}

function caveOverhangAt(t: number, angle: number): number {
  // Heavy, uneven roof and wall masses distort the silhouette over several
  // metres instead of adding another repeated ring around the passage.
  const masses: Array<[number, number, number, number, number]> = [
    [0.185, 1.62, 0.082, 0.56, 0.54],
    [0.325, 1.18, 0.061, 0.48, 0.38],
    [0.455, 2.05, 0.088, 0.62, 0.62],
    [0.605, 1.42, 0.072, 0.52, 0.47],
    [0.705, 2.22, 0.066, 0.50, 0.43],
    [0.825, 1.02, 0.082, 0.57, 0.51],
    [0.915, 2.42, 0.047, 0.44, 0.34],
  ];
  let mass = 0;
  for (const [centerT, centerAngle, spreadT, spreadAngle, depth] of masses) {
    const dt = (t - centerT) / spreadT;
    const da = Math.atan2(Math.sin(angle - centerAngle), Math.cos(angle - centerAngle)) / spreadAngle;
    const patch = Math.exp(-0.5 * (dt * dt + da * da));
    // A small directional variation gives each lip a less uniform edge.
    const edge = 0.82 + 0.18 * Math.sin(da * 2.7 + dt * 1.8);
    mass += depth * patch * edge;
  }
  return mass;
}

function caveBeddingRelief(t: number, aroundX: number, aroundY: number, coarse: number, medium: number): number {
  // Broken bedding planes add shallow shelves that follow the cave's curve.
  // Their phase drifts with the local rock mass, avoiding clean repeating rings.
  const phaseWarp = noise3(aroundX * 2.2 + 4.7, aroundY * 2.2 - 6.1, t * 11.5);
  const phase = t * 28 + aroundY * 2.65 + coarse * 1.9 + medium * 0.5 + phaseWarp * 0.9;
  const bedWave = Math.sin(phase) * 0.055;
  const chippedEdge = Math.pow(Math.max(0, Math.cos(phase + phaseWarp * 0.45)), 8)
    * (0.085 + Math.abs(aroundX) * 0.065);
  const ledge = Math.sin(aroundY * 21 + t * 17 + phaseWarp * 2 + medium);
  return bedWave + chippedEdge + Math.tanh(ledge * 3) * 0.068;
}

// Sample the same surface for the shell, debris, formations and fork.
function limestoneAt(t: number, angle: number, cx: number, cy: number, radiusAt: number) {
  const aroundX = Math.cos(angle);
  const aroundY = Math.sin(angle);
  const coarse = noise3(aroundX * 1.7 + 8, aroundY * 1.7 - 4, t * 7.5);
  const medium = noise3(aroundX * 5.2 - 2, aroundY * 5.2 + 6, t * 23);
  const fine = noise3(aroundX * 15.5, aroundY * 15.5, t * 48);
  const micro = noise3(aroundX * 31 + 4.7, aroundY * 31 - 2.6, t * 91);
  const angularBreakup = noise3(aroundX * 3.1 + t * 1.2, aroundY * 3.1, t * 14);
  const beddingRelief = caveBeddingRelief(t, aroundX, aroundY, coarse, medium);
  const radius = radiusAt * (1 + coarse * 0.21 + medium * 0.095 + angularBreakup * 0.038)
    + caveAlcoveAt(t, angle) + caveShelfAt(t, angle) + caveOverhangAt(t, angle) + beddingRelief + fine * 0.095 + micro * 0.048;
  const floorRidge = Math.max(0, -aroundY) * (
      Math.sin(t * 31 + aroundX * 5.7 + coarse) * .105
      + Math.exp(-(((t - .22) / .039) ** 2)) * 1.42
    );
  const x = cx + aroundX * radius * (1.04 + medium * 0.075) + 9 * MathUtils.smoothstep(t, 1, 1.19);
  const y = cy + aroundY * radius * (aroundY >= 0 ? 1.08 : 0.73) + floorRidge;
  return { x, y, coarse, medium, fine, micro };
}

function caveSurfacePoint(t: number, angle: number): [number, number] {
  const [cx, cy] = caveCenter(t);
  const { x, y } = limestoneAt(t, angle, cx, cy, caveRadiusAt(t));
  return [x, y];
}

type RockMaps = { color: Texture; normal: Texture; roughness: Texture };

// Keep all maps in the same Three.js installation as the materials. A
// single promise survives Suspense retries and remounts after motion changes.
let stoneMaps: Promise<RockMaps> | undefined;

async function loadLimestone(): Promise<RockMaps> {
  const loader = new TextureLoader();
  const [color, normal, roughness] = await Promise.all([
    loader.loadAsync(limestone.src),
    loader.loadAsync(relief.src),
    loader.loadAsync(damp.src),
  ]);
  color.colorSpace = SRGBColorSpace;
  for (const texture of [color, normal, roughness]) {
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.anisotropy = 2;
    texture.needsUpdate = true;
  }
  return { color, normal, roughness };
}

function getLimestone() {
  return stoneMaps ??= loadLimestone();
}

function CaveRocks({ maps }: { maps: RockMaps }) {
  const geometry = useMemo(() => {
    const shape = new IcosahedronGeometry(1, 2);
    const vertices = shape.getAttribute("position");
    // Deform the instanced rubble mesh itself, so wall chips have broken,
    // asymmetrical facets instead of repeating smooth pebble silhouettes.
    for (let vertex = 0; vertex < vertices.count; vertex++) {
      const x = vertices.getX(vertex);
      const y = vertices.getY(vertex);
      const z = vertices.getZ(vertex);
      const broad = noise3(x * 3.4 + 8.2, y * 3.4 - 4.8, z * 3.4 + 1.4);
      const chipped = noise3(x * 8.6 - 2.1, y * 8.6 + 5.3, z * 8.6);
      const scale = 0.88 + broad * 0.15 + chipped * 0.085;
      vertices.setXYZ(vertex, x * scale, y * scale, z * scale);
    }
    vertices.needsUpdate = true;
    shape.computeVertexNormals();
    const uv = shape.getAttribute("uv");
    for (let index = 0; index < uv.count; index++) {
      uv.setXY(index, uv.getX(index) * 0.48, uv.getY(index) * 0.48);
    }
    uv.needsUpdate = true;
    return shape;
  }, []);
  const material = useMemo(() => new MeshStandardMaterial({
    color: "#c2aa8d",
    map: maps.color,
    normalMap: maps.normal,
    normalScale: new Vector2(0.48, 0.48),
    roughnessMap: maps.roughness,
    roughness: 0.99,
    metalness: 0,
    flatShading: false,
  }), [maps]);
  // Wall dressing should read as fractured limestone, not boulders floating
  // through the camera path. Use fewer, smaller pieces and sink them further.
  const rocks = useMemo(() => Array.from({ length: 400 }, (_, i) => {
    const t = 0.025 + hash01(i * 23.91 + 5.3) * 0.93;
    const angle = hash01(i * 61.17 + 1.7) * Math.PI * 2;
    const [cx, cy] = caveCenter(t);
    const [surfaceX, surfaceY] = caveSurfacePoint(t, angle);
    const z = 9 - t * 63;
    const portalT = 31 / 63;
    const angleToPortal = (value: number, center: number) => Math.atan2(Math.sin(value - center), Math.cos(value - center));
    const nearBranchMouth = Math.abs(t - portalT) < 0.055
      && (Math.abs(angleToPortal(angle, 0)) < 0.72 || Math.abs(angleToPortal(angle, Math.PI)) < 0.72);
    if (nearBranchMouth) return null;
    const size = 0.052 + Math.pow(hash01(i * 14.31 + 2.1), 1.55) * 0.158;
    // Anchor rubble to the actual noisy wall field and sink it slightly into
    // the rock so pieces do not float in the middle of the passage.
    const dx = surfaceX - cx;
    const dy = surfaceY - cy;
    const radialLength = Math.hypot(dx, dy) || 1;
    return {
      position: [surfaceX + (dx / radialLength) * size * 0.16, surfaceY + (dy / radialLength) * size * 0.16, z] as [number, number, number],
      scale: [
        size * (0.8 + hash01(i * 2.13) * 1.1),
        size * (0.65 + hash01(i * 7.31) * 0.95),
        size * (0.75 + hash01(i * 11.71) * 1.0),
      ] as [number, number, number],
      rotation: [
        hash01(i * 3.97) * Math.PI,
        hash01(i * 4.83) * Math.PI,
        hash01(i * 9.13) * Math.PI,
      ] as [number, number, number],
    };
  }).filter((rock): rock is NonNullable<typeof rock> => rock !== null), []);
  const rockMesh = useMemo(() => {
    const mesh = new InstancedMesh(geometry, material, rocks.length);
    const dummy = new Object3D();
    rocks.forEach((rock, index) => {
      dummy.position.set(...rock.position);
      dummy.rotation.set(...rock.rotation);
      dummy.scale.set(...rock.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      const tint = 0.72 + hash01(index * 17.13 + 3.6) * 0.32;
      mesh.setColorAt(index, new Color(tint, tint * (0.93 + hash01(index * 4.3) * 0.07), tint * (0.85 + hash01(index * 8.7) * 0.13)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  }, [geometry, material, rocks]);

  return <primitive object={rockMesh as unknown as Object3D} dispose={null} />;
}

function CaveFloorRubble({ maps }: { maps: RockMaps }) {
  const geometry = useMemo(() => {
    const shape = new IcosahedronGeometry(1, 1);
    const vertices = shape.getAttribute("position");
    // Low-poly chips keep their broken silhouette even when seen close to
    // the camera; the mesh is shared by every instanced stone.
    for (let vertex = 0; vertex < vertices.count; vertex++) {
      const x = vertices.getX(vertex);
      const y = vertices.getY(vertex);
      const z = vertices.getZ(vertex);
      const broad = noise3(x * 3.8 + 7.3, y * 3.8 - 3.1, z * 3.8 + 1.7);
      const chipped = noise3(x * 9.4 - 1.5, y * 9.4 + 4.2, z * 9.4);
      const scale = 0.86 + broad * 0.16 + chipped * 0.10;
      vertices.setXYZ(vertex, x * scale, y * scale, z * scale);
    }
    vertices.needsUpdate = true;
    shape.computeVertexNormals();
    const uv = shape.getAttribute("uv");
    for (let index = 0; index < uv.count; index++) {
      uv.setXY(index, uv.getX(index) * 2.8, uv.getY(index) * 2.8);
    }
    uv.needsUpdate = true;
    return shape;
  }, []);

  const material = useMemo(() => new MeshStandardMaterial({
    color: "#c1a98b",
    map: maps.color,
    normalMap: maps.normal,
    normalScale: new Vector2(0.42, 0.42),
    roughnessMap: maps.roughness,
    roughness: 0.99,
    metalness: 0,
    flatShading: true,
  }), [maps]);

  const stones = useMemo(() => Array.from({ length: 700 }, (_, i) => {
    const t = 0.028 + hash01(i * 31.71 + 2.6) * 0.944;
    // Keep the fragments around the lower shoulders of the floor. That adds
    // scale cues without filling the camera's central path with large rocks.
    const angle = Math.PI * 1.5 + (hash01(i * 7.13 + 9.2) - 0.5) * 0.92;
    const [surfaceX, surfaceY] = caveSurfacePoint(t, angle);
    const [cx, cy] = caveCenter(t);
    const dx = surfaceX - cx;
    const dy = surfaceY - cy;
    const radialLength = Math.hypot(dx, dy) || 1;
    const size = 0.018 + Math.pow(hash01(i * 19.17 + 4.3), 2.15) * 0.13;
    return {
      position: [
        surfaceX - (dx / radialLength) * size * 0.26,
        surfaceY - (dy / radialLength) * size * 0.26,
        9 - t * 63,
      ] as [number, number, number],
      scale: [
        size * (0.72 + hash01(i * 3.41 + 5.7) * 1.55),
        size * (0.28 + hash01(i * 11.23 + 8.1) * 0.46),
        size * (0.68 + hash01(i * 13.37 + 6.2) * 1.45),
      ] as [number, number, number],
      rotation: [
        (hash01(i * 17.19 + 3.2) - 0.5) * 0.34,
        hash01(i * 23.83 + 7.9) * Math.PI * 2,
        (hash01(i * 29.41 + 1.8) - 0.5) * 0.72,
      ] as [number, number, number],
    };
  }), []);

  const rubbleMesh = useMemo(() => {
    const mesh = new InstancedMesh(geometry, material, stones.length);
    const dummy = new Object3D();
    stones.forEach((stone, index) => {
      dummy.position.set(...stone.position);
      dummy.rotation.set(...stone.rotation);
      dummy.scale.set(...stone.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      const tint = 0.66 + hash01(index * 21.17 + 5.8) * 0.34;
      mesh.setColorAt(index, new Color(tint, tint * (0.94 + hash01(index * 3.8) * 0.06), tint * (0.87 + hash01(index * 9.1) * 0.12)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  }, [geometry, material, stones]);

  return <primitive object={rubbleMesh as unknown as Object3D} dispose={null} />;
}

function CaveShell({ maps }: { maps: RockMaps }) {
  const shell = useMemo(() => {
    // Continue the shell past both ends of the camera rail. The entrance
    // chamber and the passage share vertices, including their waterline.
    const highDetail = window.innerWidth >= 1280;
    const radialSegments = highDetail ? 224 : 136;
    const axialSegments = highDetail ? 690 : 420;
    const depthAt = (row: number) => (row / axialSegments * 83 - 8) / 63;
    const positions: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let row = 0; row <= axialSegments; row++) {
      const t = depthAt(row);
      const z = 9 - t * 63;
      const [cx, cy] = caveCenter(t);
      const radiusAt = caveRadiusAt(t);

      for (let segment = 0; segment <= radialSegments; segment++) {
        const u = segment / radialSegments;
        const angle = u * Math.PI * 2;
        const { x, y, coarse, medium, fine, micro } = limestoneAt(t, angle, cx, cy, radiusAt);
        positions.push(x, y, z);
        // The long axis follows the bedding. An integer number of wraps
        // around the arch prevents a discontinuity along the right wall.
        uvs.push(t * 16 + medium * .12, u * 5 + coarse * .18 + fine * .022);

        const mineral = Math.max(0, Math.sin(angle * 2 + coarse * 2.2 + t * 8.7)) * 0.5;
        const mineralVein = Math.max(0, Math.sin(angle * 5 + coarse * 4.1 + t * 19 + medium * 2.2));
        const cavity = Math.max(0, medium * .48 + fine * .36 + micro * .16);
        const wet = MathUtils.smoothstep(-y + medium * .35, .7, 1.6);
        const shade = (.93 - cavity * .78 - wet * .32) * (1 - MathUtils.smoothstep(t, 1, 1.12));
        colors.push(shade * (0.99 - mineralVein * 0.018), shade * (0.97 + mineral * 0.025 + mineralVein * 0.012), shade * (0.92 + mineral * 0.08 + mineralVein * 0.025));
      }
    }

    // Carve two real apertures into the shell where the story forks.
    // Omitting shell faces (rather than placing tubes against a closed wall)
    // lets the branch mouths read as openings into the surrounding rock.
    const portalT = 31 / 63; // the branch group is positioned at z = -22
    // The branch passage is a real side opening, not a pinhole. Its
    // axial width must cover the camera's gradual turn into the side tunnel.
    const portalTSpread = 0.030;
    const portalAngleSpread = 0.52;
    for (let row = 0; row < axialSegments; row++) {
      for (let segment = 0; segment < radialSegments; segment++) {
        const t = depthAt(row + 0.5);
        const angle = ((segment + 0.5) / radialSegments) * Math.PI * 2;
        const tDistance = (t - portalT) / portalTSpread;
        const rightAngleDistance = Math.atan2(Math.sin(angle), Math.cos(angle));
        const leftAngleDistance = Math.atan2(Math.sin(angle - Math.PI), Math.cos(angle - Math.PI));
        const insideRightPortal = tDistance * tDistance + (rightAngleDistance / portalAngleSpread) ** 2 < 1;
        const insideLeftPortal = tDistance * tDistance + (leftAngleDistance / portalAngleSpread) ** 2 < 1;
        if (insideRightPortal || insideLeftPortal) continue;

        const a = row * (radialSegments + 1) + segment;
        const b = a + radialSegments + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }, []);

  const material = useMemo(() => {
    const stone = new MeshStandardMaterial({
      color: "#e8e5df",
      map: maps.color,
      normalMap: maps.normal,
      normalScale: new Vector2(0.87, 0.87),
      roughnessMap: maps.roughness,
      vertexColors: true,
      roughness: 0.98,
      metalness: 0,
      side: DoubleSide,
    });
    stone.onBeforeCompile = projectStone;
    return stone;
  }, [maps]);
  const mesh = useMemo(() => new Mesh(shell, material), [shell, material]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return <primitive object={mesh as unknown as Object3D} dispose={null} />;
}

function CaveDust({ junctionX, junctionY }: { junctionX: number; junctionY: number }) {
  const elapsed = useRef(0);
  const dust = useMemo(() => {
    const mainCount = 1280;
    const branchCount = 192;
    const count = mainCount + branchCount * 2;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const leftCurve = makeBranchCurve(-1);
    const rightCurve = makeBranchCurve(1);

    for (let i = 0; i < count; i++) {
      const offset = i * 3;
      if (i < mainCount) {
        const t = 0.035 + hash01(i * 19.37 + 5.4) * 0.93;
        const angle = hash01(i * 43.71 + 3.8) * Math.PI * 2;
        const radial = 0.12 + hash01(i * 11.13 + 6.2) * 0.72;
        const [cx, cy] = caveCenter(t);
        const radius = caveRadiusAt(t);
        // Keep dust suspended within the walkable void, never on the rock skin.
        positions[offset] = cx + Math.cos(angle) * radius * radial;
        positions[offset + 1] = cy + Math.sin(angle) * radius * (Math.sin(angle) >= 0 ? 1.08 : 0.73) * radial;
        positions[offset + 2] = 9 - t * 63;
      } else {
        // Add motes to both selected arms as well as the main tunnel, sampling
        // the authored branch curves so the atmosphere follows either choice.
        const branchIndex = i - mainCount;
        const side = branchIndex < branchCount ? -1 : 1;
        const localIndex = branchIndex % branchCount;
        const branchT = 0.055 + hash01(localIndex * 37.19 + (side < 0 ? 2.2 : 9.1)) * 0.89;
        const curve = side < 0 ? leftCurve : rightCurve;
        const point = curve.getPointAt(branchT);
        const angle = hash01(localIndex * 17.83 + side * 5.7) * Math.PI * 2;
        const radial = 0.12 + hash01(localIndex * 7.93 + side * 3.1) * 0.75;
        positions[offset] = junctionX + point.x + Math.cos(angle) * 0.82 * radial;
        positions[offset + 1] = junctionY + point.y + Math.sin(angle) * 0.68 * radial;
        positions[offset + 2] = -22 + point.z;
      }
      phases[i] = hash01(i * 29.41 + 1.6) * Math.PI * 2;
      const brightness = 0.78 + hash01(i * 47.13 + 3.7) * 0.38;
      colors[offset] = brightness;
      colors[offset + 1] = brightness * (0.92 + hash01(i * 13.91 + 8.2) * 0.08);
      colors[offset + 2] = brightness * (0.80 + hash01(i * 7.27 + 4.6) * 0.18);
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));

    // A tiny radial-alpha sprite prevents square particles and gives the dust
    // a soft edge even against the cave's almost-black background.
    const spriteSize = 16;
    const spriteData = new Uint8Array(spriteSize * spriteSize * 4);
    for (let y = 0; y < spriteSize; y++) {
      for (let x = 0; x < spriteSize; x++) {
        const nx = (x + 0.5) / spriteSize * 2 - 1;
        const ny = (y + 0.5) / spriteSize * 2 - 1;
        const falloff = Math.max(0, 1 - Math.hypot(nx, ny));
        const index = (y * spriteSize + x) * 4;
        spriteData[index] = 255;
        spriteData[index + 1] = 255;
        spriteData[index + 2] = 255;
        spriteData[index + 3] = Math.round(255 * falloff * falloff);
      }
    }
    const sprite = new DataTexture(spriteData, spriteSize, spriteSize);
    sprite.magFilter = LinearFilter;
    sprite.minFilter = LinearFilter;
    sprite.generateMipmaps = false;
    sprite.needsUpdate = true;

    const material = new PointsMaterial({
      color: "#d8c29f",
      map: sprite,
      size: 0.045,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.17,
      vertexColors: true,
      depthWrite: false,
    });
    const object = new Points(geometry, material);
    object.frustumCulled = false;
    return { object, basePositions: positions.slice(), phases };
  }, [junctionX, junctionY]);

  useFrame((_, delta) => {
    elapsed.current += Math.min(delta, 0.05);
    const attribute = dust.object.geometry.getAttribute("position") as Float32BufferAttribute;
    const positions = attribute.array as Float32Array;
    for (let i = 0; i < dust.phases.length; i++) {
      const offset = i * 3;
      const phase = dust.phases[i] ?? 0;
      positions[offset] = (dust.basePositions[offset] ?? 0) + Math.cos(elapsed.current * 0.27 + phase) * 0.022;
      positions[offset + 1] = (dust.basePositions[offset + 1] ?? 0) + Math.sin(elapsed.current * 0.31 + phase) * 0.035;
      positions[offset + 2] = (dust.basePositions[offset + 2] ?? 0) + Math.sin(elapsed.current * 0.18 + phase) * 0.015;
    }
    attribute.needsUpdate = true;
  });

  return <primitive object={dust.object as unknown as Object3D} dispose={null} />;
}

function makeFormationGeometry(seed: number, length: number, hanging: boolean): BufferGeometry {
  // Higher radial and axial detail removes the brittle, low-poly shard look.
  const radialSegments = 16;
  const axialSegments = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const profile = [0.27, 0.33, 0.34, 0.31, 0.285, 0.255, 0.222, 0.19, 0.15, 0.115, 0.077, 0.045, 0.012];

  for (let row = 0; row <= axialSegments; row++) {
    const u = row / axialSegments;
    const base = profile[row] ?? 0.01;
    const taper = length * u;
    for (let segment = 0; segment <= radialSegments; segment++) {
      const angle = (segment / radialSegments) * Math.PI * 2;
      const irregular = 1
        + Math.sin(angle * 2 + seed * 1.7 + u * 2.7) * 0.105
        + Math.sin(angle * 5 - seed * 0.8 + u * 5.6) * 0.055
        + noise3(Math.cos(angle) * 2.2 + seed, Math.sin(angle) * 2.2, u * 4.2) * 0.09
        + noise3(Math.cos(angle) * 6.3 - seed, Math.sin(angle) * 6.3 + seed * 0.4, u * 10.5) * 0.035;
      const radius = Math.max(0.006, base * irregular * (0.94 + hash01(seed * 11 + row) * 0.12));
      const lean = Math.sin(u * Math.PI * 0.85 + seed) * u * 0.09;
      positions.push(
        Math.cos(angle) * radius + lean,
        hanging ? -taper : taper,
        Math.sin(angle) * radius * (0.91 + Math.sin(seed) * 0.045),
      );
      // Repeat the rock maps across the small formation so its surface has
      // the same limestone grain and damp response as the surrounding shell.
      uvs.push(segment / radialSegments, u * 0.43);
    }
  }

  for (let row = 0; row < axialSegments; row++) {
    for (let segment = 0; segment < radialSegments; segment++) {
      const a = row * (radialSegments + 1) + segment;
      const b = a + radialSegments + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function CaveFormations({ maps }: { maps: RockMaps }) {
  const geometry = useMemo(() => {
    // Bake individual irregular formations into one geometry. This gives each
    // one a unique silhouette but keeps the whole formation field to one draw call.
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const count = 160;

    for (let i = 0; i < count; i++) {
      const t = 0.05 + hash01(i * 17.31 + 8.1) * 0.90;
      const choice = hash01(i * 9.73 + 2.4);
      const hanging = choice < 0.64;
      const wall = choice >= 0.64 && choice < 0.83;
      const side = hash01(i * 13.61 + 4.2) > 0.5 ? 1 : -1;
      const angle = hanging
        ? 0.38 + hash01(i * 14.3 + 7.1) * (Math.PI - 0.76)
        : wall
          ? (side > 0 ? 0 : Math.PI) + (hash01(i * 3.77 + 2.1) - 0.5) * 0.16
          : Math.PI + 0.30 + hash01(i * 8.91 + 6.8) * (Math.PI - 0.60);
      const [surfaceX, surfaceY] = caveSurfacePoint(t, angle);
      const [cx, cy] = caveCenter(t);
      const dx = surfaceX - cx;
      const dy = surfaceY - cy;
      const radialLength = Math.hypot(dx, dy) || 1;
      const length = 0.28 + hash01(i * 23.71 + 3.3) * (hanging ? 0.84 : 0.54);
      const anchorInset = 0.16;
      const position: [number, number, number] = [
        surfaceX + (dx / radialLength) * anchorInset,
        surfaceY + (dy / radialLength) * anchorInset,
        9 - t * 63,
      ];
      const rotationX = wall ? (hash01(i * 5.7) - 0.5) * 0.18 : (hash01(i * 2.71) - 0.5) * 0.07;
      const rotationY = (hash01(i * 3.9) - 0.5) * 0.12;
      const rotationZ = (hanging ? angle - Math.PI / 2 : Math.PI / 2 + angle)
        + (hash01(i * 21.7) - 0.5) * 0.12;
      const scale: [number, number, number] = [
        0.24 + hash01(i * 4.2) * 0.36,
        0.64 + hash01(i * 12.5) * 0.40,
        0.22 + hash01(i * 8.6) * 0.32,
      ];

      const source = makeFormationGeometry(i * 1.73 + 0.4, length, hanging);
      const sourcePositions = source.getAttribute("position");
      const sourceUvs = source.getAttribute("uv");
      const sourceIndices = source.getIndex();
      const offset = positions.length / 3;
      const tint = 0.78 + hash01(i * 31.7 + 6.2) * 0.28;

      const sx = Math.sin(rotationX), cxr = Math.cos(rotationX);
      const sy = Math.sin(rotationY), cyr = Math.cos(rotationY);
      const sz = Math.sin(rotationZ), czr = Math.cos(rotationZ);
      for (let vertex = 0; vertex < sourcePositions.count; vertex++) {
        const x = sourcePositions.getX(vertex) * scale[0];
        const y = sourcePositions.getY(vertex) * scale[1];
        const z = sourcePositions.getZ(vertex) * scale[2];
        const y1 = y * cxr - z * sx;
        const z1 = y * sx + z * cxr;
        const x2 = x * cyr + z1 * sy;
        const z2 = -x * sy + z1 * cyr;
        const x3 = x2 * czr - y1 * sz;
        const y3 = x2 * sz + y1 * czr;
        positions.push(position[0] + x3, position[1] + y3, position[2] + z2);
        uvs.push(sourceUvs.getX(vertex), sourceUvs.getY(vertex));
        colors.push(tint, tint * (0.94 + hash01(i * 8.9) * 0.06), tint * (0.86 + hash01(i * 9.7) * 0.1));
      }
      if (sourceIndices) {
        for (let index = 0; index < sourceIndices.count; index++) indices.push(offset + sourceIndices.getX(index));
      }
      source.dispose();
    }

    const merged = new BufferGeometry();
    merged.setAttribute("position", new Float32BufferAttribute(positions, 3));
    merged.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    merged.setAttribute("color", new Float32BufferAttribute(colors, 3));
    merged.setIndex(indices);
    merged.computeVertexNormals();
    return merged;
  }, []);

  const material = useMemo(() => new MeshStandardMaterial({
    color: "#e9d8bd",
    map: maps.color,
    normalMap: maps.normal,
    normalScale: new Vector2(0.38, 0.38),
    roughnessMap: maps.roughness,
    roughness: 0.98,
    metalness: 0,
    vertexColors: true,
    side: DoubleSide,
  }), [maps]);
  const mesh = useMemo(() => new Mesh(geometry, material), [geometry, material]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  return <primitive object={mesh as unknown as Object3D} dispose={null} />;
}

const BRANCH_END_DEPTH = -46;

function makeBranchCurve(side: -1 | 1): CatmullRomCurve3 {
  const junctionT = 31 / 63;
  const [junctionX] = caveCenter(junctionT);
  // Match the branch mouth to the same noisy surface used by CaveShell.
  // Using the smooth base radius here displaced the tunnel mouth from the
  // actual wall by several decimetres, leaving a visible daylight gap.
  const wallSurfaceX = caveSurfacePoint(junctionT, side < 0 ? Math.PI : 0)[0];
  const wallRadius = Math.abs(wallSurfaceX - junctionX);
  return new CatmullRomCurve3([
    new Vector3(side * (wallRadius - 0.015), 0, 0),
    new Vector3(side * (wallRadius + 0.28), 0.03, -0.32),
    new Vector3(side * (wallRadius + 0.82), 0.08, -0.9),
    new Vector3(side * 5.05, 0.12, -1.9),
    new Vector3(side * 6.25, 0.12, -3.6),
    new Vector3(side * 7.25, 0.01, -5.5),
    new Vector3(side * 8.0, -0.09, -7.7),
    new Vector3(side * 8.5, -0.16, -10.8),
    new Vector3(side * 8.25, -0.19, -12.8),
    new Vector3(side * 7.54, -0.21, -16.2),
    new Vector3(side * 8.34, -0.24, -20.8),
    new Vector3(side * 9.8, -0.24, -24.5),
    new Vector3(side * 9.14, -0.25, -29.5),
    new Vector3(side * 7.44, -0.25, -36),
    new Vector3(side * 9.87, -0.26, -41),
    new Vector3(side * 14.2, -0.26, BRANCH_END_DEPTH),
  ], false, "centripetal");
}

// Pre-sample each branch once. The camera asks for three look-ahead points
// on every rendered frame; rebuilding a Catmull-Rom curve and evaluating 160
// samples for every query created avoidable CPU work exactly during turns.
const branchDepthSamples: Record<"-1" | "1", Vector3[]> = {
  "-1": makeBranchCurve(-1).getSpacedPoints(320),
  "1": makeBranchCurve(1).getSpacedPoints(320),
};

function branchPointAtDepth(side: -1 | 1, localZ: number): Vector3 {
  const samples = branchDepthSamples[String(side) as "-1" | "1"];
  const depth = MathUtils.clamp(localZ, BRANCH_END_DEPTH, 0);
  let best = samples[0] ?? new Vector3();
  let bestDistance = Math.abs(best.z - depth);
  for (let sample = 1; sample < samples.length; sample++) {
    const point = samples[sample];
    if (!point) continue;
    const distance = Math.abs(point.z - depth);
    if (distance < bestDistance) {
      best = point;
      bestDistance = distance;
    }
  }
  return best;
}

function CaveBranch({ side, material }: { side: -1 | 1; material: MeshStandardMaterial }) {
  const geometry = useMemo(() => {
    // Cross-sections use the same authored centreline as the cinematic camera.
    const curve = makeBranchCurve(side);
    const highDetail = typeof window !== "undefined" && window.innerWidth >= 1920;
    const tubularSegments = highDetail ? 512 : 384;
    const radialSegments = highDetail ? 96 : 72;
    const frames = curve.computeFrenetFrames(tubularSegments, false);
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let row = 0; row <= tubularSegments; row++) {
      const u = row / tubularSegments;
      const center = curve.getPointAt(u);
      const flare = u < 0.105 ? MathUtils.lerp(1.12, 1, u / 0.105) : 1 + Math.sin(u * 7.4 + side) * 0.018;
      for (let segment = 0; segment <= radialSegments; segment++) {
        const v = segment / radialSegments;
        const angle = v * Math.PI * 2;
        const nx = Math.cos(angle);
        const ny = Math.sin(angle);
        const broad = noise3(nx * 2.1 + side * 1.7, ny * 2.0 - 0.8, u * 7.5);
        const chipped = noise3(nx * 5.6 - 1.3, ny * 5.1 + 2.4, u * 20);
        const ridges = Math.sin(angle * 5 + u * 15 + side * 0.8) * 0.035
          + Math.sin(angle * 9 - u * 23) * 0.018;
        const uneven = MathUtils.clamp(1 + broad * 0.21 + chipped * 0.125 + ridges, 0.76, 1.23);
        const radiusX = 1.62 * flare * uneven * (1 + .17 * Math.sin(u * 23));
        const radiusY = 1.62 * 0.86 * flare * uneven * (1 + 0.035 * Math.sin(u * 9 + angle * 3));
        const point = center.clone()
          .addScaledVector(frames.normals[row]!, nx * radiusX)
          .addScaledVector(frames.binormals[row]!, ny * radiusY);
        positions.push(point.x, point.y, point.z);
        uvs.push(u * 15 + broad * .1, v * 3 + chipped * .07);
      }
    }

    for (let row = 0; row < tubularSegments; row++) {
      for (let segment = 0; segment < radialSegments; segment++) {
        const a = row * (radialSegments + 1) + segment;
        const b = a + radialSegments + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }

    const result = new BufferGeometry();
    result.setAttribute("position", new Float32BufferAttribute(positions, 3));
    result.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    result.setIndex(indices);
    result.computeVertexNormals();
    return result;
  }, [side]);
  const mesh = useMemo(() => new Mesh(geometry, material), [geometry, material]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return <primitive object={mesh as unknown as Object3D} dispose={null} />;
}

// A tapered volume built from parallel slices. The depth test occludes each
// slice independently behind the broken ceiling and rocks at the waterline.
function CaveLightShafts() {
  const volume = useMemo(() => {
    const vertices: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const layers = 12;
    for (let i = 0; i < layers; i++) {
      const z = (i / (layers - 1) - .5) * 1.55;
      const half = Math.sqrt(1 - z * z);
      const base = vertices.length / 3;
      vertices.push(-1.5 * half, -3, z, 1.5 * half, -3, z,
        .43 * half, 3, z * .44, -.43 * half, 3, z * .44);
      uvs.push(0,0, 1,0, 1,1, 0,1);
      indices.push(base,base+1,base+2, base,base+2,base+3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    return geometry;
  }, []);
  return (
    <mesh position={[1.25, .89, 7.55]} rotation={[0, 0, -.67]} renderOrder={2}>
      <primitive object={volume} attach="geometry" />
      <shaderMaterial
        transparent depthWrite={false} blending={AdditiveBlending}
        vertexShader={`
          varying vec2 vUv;
          varying float distanceToEye;
          void main() {
            vUv = uv;
            vec4 point = modelViewMatrix * vec4(position,1.);
            distanceToEye = -point.z;
            gl_Position = projectionMatrix * point;
          }`}
        fragmentShader={`
          varying vec2 vUv;
          varying float distanceToEye;
          void main() {
            float d = vUv.x - .5;
            float falloff = exp(-19. * d*d) * smoothstep(0., .24, vUv.y);
            float rays = .78 + .16*sin(d*44.) + .06*sin(d*105.);
            float light = falloff * rays * (.021 + .065*vUv.y*vUv.y);
            gl_FragColor = vec4(.48,.76,1.,light * smoothstep(.4,3.,distanceToEye));
          }`}
      />
    </mesh>
  );
}

function CaveEntranceMist() {
  const elapsed = useRef(0);
  const mist = useMemo(() => {
    const count = 280;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const offset = i * 3;
      // Mist stays low around the threshold; it is not spread uniformly
      // through the tunnel, where it would flatten the distant geology.
      positions[offset] = (hash01(i * 19.13 + 2.7) - 0.5) * 7.8;
      positions[offset + 1] = -1.15 + hash01(i * 31.7 + 5.2) * 1.35;
      positions[offset + 2] = 6.8 + hash01(i * 43.1 + 9.6) * 6.3;
      phases[i] = hash01(i * 53.9 + 1.8) * Math.PI * 2;
      const coolness = 0.78 + hash01(i * 61.2 + 4.4) * 0.22;
      colors[offset] = coolness * 0.80;
      colors[offset + 1] = coolness * 0.90;
      colors[offset + 2] = coolness;
    }

    const size = 32;
    const spriteData = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = ((x + 0.5) / size) * 2 - 1;
        const ny = ((y + 0.5) / size) * 2 - 1;
        const radiusSq = nx * nx + ny * ny;
        const alpha = Math.exp(-radiusSq * 3.9) * Math.max(0, 1 - radiusSq * 0.12);
        const offset = (y * size + x) * 4;
        spriteData[offset] = 255;
        spriteData[offset + 1] = 255;
        spriteData[offset + 2] = 255;
        spriteData[offset + 3] = Math.round(255 * alpha);
      }
    }
    const sprite = new DataTexture(spriteData, size, size);
    sprite.magFilter = LinearFilter;
    sprite.minFilter = LinearFilter;
    sprite.generateMipmaps = false;
    sprite.needsUpdate = true;

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    const material = new PointsMaterial({
      color: "#d5e1e8",
      map: sprite,
      size: 1.2,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.038,
      vertexColors: true,
      depthWrite: false,
    });
    const object = new Points(geometry, material);
    object.frustumCulled = false;
    object.renderOrder = 1;
    return { object, basePositions: positions.slice(), phases };
  }, []);

  useFrame((_, delta) => {
    elapsed.current += Math.min(delta, 0.04);
    const attribute = mist.object.geometry.getAttribute("position") as Float32BufferAttribute;
    const positions = attribute.array as Float32Array;
    for (let i = 0; i < mist.phases.length; i++) {
      const offset = i * 3;
      const phase = mist.phases[i] ?? 0;
      positions[offset] = (mist.basePositions[offset] ?? 0) + Math.sin(elapsed.current * 0.16 + phase) * 0.13;
      positions[offset + 1] = (mist.basePositions[offset + 1] ?? 0) + Math.sin(elapsed.current * 0.23 + phase * 0.7) * 0.045;
      positions[offset + 2] = (mist.basePositions[offset + 2] ?? 0) + Math.cos(elapsed.current * 0.12 + phase) * 0.035;
    }
    attribute.needsUpdate = true;
  });

  return <primitive object={mist.object as unknown as Object3D} dispose={null} />;
}

function CaveTunnel() {
  const branchMaps = use(getLimestone());
  const branchMaterial = useMemo(() => {
    const stone = new MeshStandardMaterial({
      color: "#d9d6ce",
      map: branchMaps.color,
      normalMap: branchMaps.normal,
      normalScale: new Vector2(0.85, 0.85),
      roughnessMap: branchMaps.roughness,
      roughness: 0.99,
      metalness: 0,
      side: DoubleSide,
    });
    stone.onBeforeCompile = projectStone;
    return stone;
  }, [branchMaps]);
  const [junctionX, junctionY] = caveCenter(31 / 63);
  return (
    <group>
      <Talus maps={branchMaps} />
      <CaveShell maps={branchMaps} />
      <EntrancePool normal={branchMaps.normal} />
      <CaveFormations maps={branchMaps} />
      <CaveRocks maps={branchMaps} />
      <CaveFloorRubble maps={branchMaps} />
      <CaveEntranceMist />
      <CaveLightShafts />
      <CaveDust junctionX={junctionX} junctionY={junctionY} />
      <group position={[junctionX, junctionY, -22]}>
        <CaveBranch side={-1} material={branchMaterial} />
        <CaveBranch side={1} material={branchMaterial} />
      </group>
    </group>
  );
}

function Talus({ maps }: { maps: RockMaps }) {
  const scree = useMemo(() => {
    // Fractured slabs collect at the banks, leaving a clear channel in the middle.
    const shape = new IcosahedronGeometry(1, 3);
    const attr = shape.getAttribute("position");
    for (let i = 0; i < attr.count; i++) {
      const x = attr.getX(i), y = attr.getY(i), z = attr.getZ(i);
      const r = .92 + noise3(x * 3, y * 3, z * 3) * .24;
      attr.setXYZ(i, x * r, Math.min(.54, y) * r + .14 * x, z * r);
    }
    shape.computeVertexNormals();
    const material = new MeshStandardMaterial({
      color: "#878786", map: maps.color, normalMap: maps.normal,
      roughnessMap: maps.roughness, roughness: .77,
    });
    const field = new InstancedMesh(shape, material, 280);
    const dummy = new Object3D();
    for (let i = 0; i < field.count; i++) {
      const side = i % 2 ? 1 : -1;
      const z = hash01(i * 7.6) * 15 - 2;
      const [cx] = caveCenter((9 - z) / 63);
      const offset = .55 + hash01(i * 17.3) * 2.85;
      const width = .06 + Math.pow(hash01(i * 4.7), 3) * (.14 + offset * .34);
      dummy.position.set(cx + side * offset, -1.57 + Math.max(0, offset - 1.7) * .19, z);
      dummy.rotation.set(hash01(i * 3.1) * .4, hash01(i * 9.3) * 6.28, side * .31);
      dummy.scale.set(width * 1.5, width, width * .87);
      dummy.updateMatrix();
      field.setMatrixAt(i, dummy.matrix);
    }
    field.castShadow = field.receiveShadow = true;
    return field;
  }, [maps]);
  return <primitive object={scree} />;
}

function World({ progressRef, branchChoice }: { progressRef: ProgressRef; branchChoice: { current: "left" | "right" | null } }) {
  const key = useRef<PointLight>(null);
  const rim = useRef<PointLight>(null);
  const [shadowSize] = useState(() => window.innerWidth >= 1920 ? 2048 : 1024);
  // Smooth the branch route itself, not only the lens direction. A choice
  // therefore becomes a gradual steering input rather than a one-frame jump.
  const branchBlend = useRef(0);
  // Keep the look target between frames so both translation and rotation ease.
  const smoothLookTarget = useRef(new Vector3(0, 0, 6.2));
  useFrame((state, delta) => {
    const step = Math.min(delta, 0.08);
    const progress = MathUtils.clamp(progressRef.current, 0, 1);
    const camera = state.camera;
    const targetZ = 14 - progress * 68;
    // Drive the camera from world depth, not the story-panel percentages.
    // This keeps the camera aligned with the actual shell and branch openings.
    camera.position.z = MathUtils.damp(camera.position.z, targetZ, 4.7, step);
    const routeT = MathUtils.clamp((9 - camera.position.z) / 63, 0, 1);
    const selectedBranch = branchChoice.current === "left" ? -1 : branchChoice.current === "right" ? 1 : 0;
    // Settle the route choice quickly so the camera does not lag halfway
    // through the side wall while the scroll-driven depth is already moving.
    branchBlend.current = MathUtils.damp(branchBlend.current, selectedBranch === 0 ? 0 : 1, 5.2, step);
    const branchOffset = selectedBranch;
    const junctionT = 31 / 63;
    const [junctionX] = caveCenter(junctionT);
    const routePoint = (atT: number): [number, number] => {
      const t = MathUtils.clamp(atT, 0, 1);
      const [x, y] = caveCenter(t);
      if (branchOffset === 0) return [x, y];

      // Stay in the main tunnel until the widened portal begins. Then move
      // through the opening on a smooth curve and join the exact branch
      // centreline. This avoids steering into intact limestone before the fork.
      const localDepth = MathUtils.clamp(31 - 63 * t, BRANCH_END_DEPTH, 0);
      const point = branchPointAtDepth(branchOffset as -1 | 1, localDepth);
      const entryBlend = MathUtils.smoothstep(t, junctionT - 0.045, junctionT + 0.050);
      const desiredX = MathUtils.lerp(x, junctionX + point.x, entryBlend);
      const desiredY = MathUtils.lerp(y, caveCenter(junctionT)[1] + point.y, entryBlend);
      return [
        MathUtils.lerp(x, desiredX, branchBlend.current),
        MathUtils.lerp(y, desiredY, branchBlend.current),
      ];
    };
    const [pathX, pathY] = routePoint(routeT);
    const [aheadX, aheadY] = routePoint(routeT + .062);
    const [farX, farY] = routePoint(routeT + .105);
    const bendStrength = MathUtils.clamp((aheadX - pathX) * .8, -.95, .95);
    // Depth is already damped. Sample the curve at that depth so a fast
    // scroll cannot send the camera sideways through the tunnel wall.
    const entry = MathUtils.smoothstep(camera.position.z, 6, 14);
    camera.position.x = pathX + .48 * entry;
    camera.position.y = pathY - .51 * entry;
    if (key.current && rim.current) {
      const [kx, ky] = routePoint(routeT + .11);
      const [rx, ry] = routePoint(routeT + .225);
      key.current.position.set(kx + .67, ky + .72, camera.position.z - 6.8);
      rim.current.position.set(rx - .65, ry - .18, camera.position.z - 14);
      const branch = selectedBranch === 0 ? 0 : MathUtils.smoothstep(routeT, .46, .55);
      key.current.intensity = (1 - entry) * (4.5 - branch * 1.2);
      rim.current.intensity = (1 - entry) * (4 + branch * 4);
    }
    // Ease the viewing direction as well as the camera position. This is
    // especially important when a player taps LEFT/RIGHT at the fork: the
    // destination changes immediately, but the lens glides toward it over
    // several frames instead of whipping around to the new passage.
    const desiredLookX = MathUtils.lerp(aheadX * .62 + farX * .38 + bendStrength * .45, -.65, entry);
    const desiredLookY = MathUtils.lerp(aheadY * .62 + farY * .38 + (aheadY - pathY) * .6, -.43, entry);
    const desiredLookZ = camera.position.z - 7.8;
    smoothLookTarget.current.x = MathUtils.damp(smoothLookTarget.current.x, desiredLookX, 2.7, step);
    smoothLookTarget.current.y = MathUtils.damp(smoothLookTarget.current.y, desiredLookY, 2.7, step);
    smoothLookTarget.current.z = desiredLookZ;
    // Numeric arguments avoid a duplicate-Three Vector3 type collision in
    // the workspace while retaining the same smoothed look-at target.
    camera.lookAt(smoothLookTarget.current.x, smoothLookTarget.current.y, smoothLookTarget.current.z);
    camera.rotateZ(-bendStrength * .025 * (1 - entry));
  });

  return (
    <>
      <color attach="background" args={["#132332"]} />
      <fogExp2 attach="fog" args={["#132332", .044]} />
      <hemisphereLight args={["#c2dfff", "#8a7e73", .36]} />
      <ambientLight intensity={.09} color="#bdd9ff" />
      {/* Cold skylight grazes the wet ledges. Only the entrance key casts
          shadows. Its frustum is concentrated on the first chamber. */}
      <spotLight
        onUpdate={(light) => {
          light.target.position.set(-.1, -1.56, 7.6);
          light.target.updateMatrixWorld();
        }}
        position={[2.25, 2.15, 7.35]} intensity={84} angle={.82}
        distance={12} decay={2} penumbra={.78} color="#aedaff"
        castShadow shadow-autoUpdate={false} shadow-needsUpdate={true}
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize} shadow-camera-near={.12}
        shadow-camera-far={13} shadow-normalBias={.018} shadow-bias={-.0002} />
      <pointLight position={[2.18, 1.8, 7.45]} intensity={16} distance={5} color="#9ad8ff" />
      <pointLight position={[-1.6, .4, 11]} intensity={3.1} distance={6} color="#b9cde1" />
      <pointLight position={[1.85, -.08, 1.7]} intensity={28} distance={10} color="#ffa55a" />
      <pointLight position={[-.5, 1.7, -9]} intensity={18} distance={12} color="#a3d6ff" />
      <pointLight position={[-1.1, -.3, -19]} intensity={14} distance={10} color="#fba468" />
      <pointLight position={[1.2, 1.6, -27]} intensity={17} distance={12} color="#a4d7ff" />
      <pointLight ref={key} color="#afdbff" distance={10} />
      <pointLight ref={rim} color="#ffad67" distance={13} />
      <CaveTunnel />
    </>
  );
}

const scenes = [
  // A non-overlapping timeline prevents two full-size headings from crossing
  // through each other on small screens. Their fades meet at chapter boundaries.
  { id: "opening", from: -0.035, to: 0.15 },
  { id: "identity", from: 0.15, to: 0.27 },
  { id: "approach", from: 0.27, to: 0.38 },
  { id: "code", from: 0.38, to: 0.49 },
  { id: "branch", from: 0.49, to: 0.56 },
  { id: "opticode", from: 0.56, to: 0.65 },
  { id: "learning", from: 0.65, to: 0.74 },
  { id: "marketplace", from: 0.74, to: 0.82 },
  { id: "robotics", from: 0.82, to: 0.92 },
  { id: "ending", from: 0.92, to: 1.04 },
] as const;

const chapterNumbers: Record<string, string> = {
  opening: "01",
  identity: "01",
  approach: "02",
  code: "03",
  branch: "04",
  opticode: "04",
  learning: "05",
  marketplace: "06",
  robotics: "07",
  ending: "08",
};

// A lost GPU context or a failed texture request must leave the story readable.
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() { return this.state.failed ? null : this.props.children; }
}

export function CinematicStory() {
  const scrollRootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLElement>(null);
  const sceneProgress = useRef(0);
  const branchChoice = useRef<"left" | "right" | null>(null);
  const [selectedBranch, setSelectedBranch] = useState<"left" | "right" | null>(null);
  // Read the preference before mounting Three.js. Otherwise a reduced-motion
  // browser briefly builds the full cave scene before the effect swaps to fallback.
  const [motionAllowed, setMotionAllowed] = useState(() => {
    if (typeof window === "undefined") return false;
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  const [lost, setLost] = useState(false);
  const [visible, setVisible] = useState(true);
  const [ultra] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("quality") === "8k");
  const [limit, setLimit] = useState(2048);
  const [renderDpr, setRenderDpr] = useState(1);
  // Keep the initial shadow configuration for the lifetime of this renderer.
  const [shadows] = useState(() => typeof window !== "undefined" && (ultra || window.innerWidth >= 1100));

  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setMotionAllowed(!reduceMotion.matches);
    const onVisibility = () => setVisible(!document.hidden);
    const onViewport = () => {
      const w = window.innerWidth, h = window.innerHeight;
      const longest = Math.max(w, h);
      // At 16:9 this allocates 7680 by 4320. Bound both the long edge and
      // total pixels for ultrawide, portrait and square windows.
      const device = Math.min(window.devicePixelRatio, w <= 760 ? 1.5 : 2);
      const pixels = ultra ? 7680 * 4320 : 3840 * 2160;
      setRenderDpr(Math.min(limit / longest, Math.sqrt(pixels / (w*h)), ultra ? 7680 / longest : device));
    };
    onMotion();
    onVisibility();
    onViewport();
    reduceMotion.addEventListener?.("change", onMotion);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("resize", onViewport, { passive: true });

    const storyScenes = Array.from(document.querySelectorAll<HTMLElement>("[data-story-scene]"));
    const hint = document.querySelector<HTMLElement>("[data-scroll-hint]");
    const branchPanel = document.querySelector<HTMLElement>(".cinema-branch-choice");
    const update = () => {
      const track = trackRef.current;
      if (!track) return;
      const scrollRoot = scrollRootRef.current;
      if (!scrollRoot) return;
      // A dedicated full-screen scroll surface keeps the sticky camera rail deterministic
      // across desktop browsers, mobile address-bar changes, and static GitHub Pages exports.
      const scrollable = Math.max(1, track.offsetHeight - scrollRoot.clientHeight);
      const progress = MathUtils.clamp(scrollRoot.scrollTop / scrollable, 0, 1);
      sceneProgress.current = progress;
      track.style.setProperty("--story-progress", progress.toFixed(4));
      // The passage choice is a deliberate pause, not another translucent chapter.
      const branchWindow = Math.min(
        MathUtils.clamp((progress - 0.49) / 0.025, 0, 1),
        1 - MathUtils.clamp((progress - 0.535) / 0.025, 0, 1),
      );
      storyScenes.forEach((panel) => {
        const from = Number(panel.dataset.from ?? 0);
        const to = Number(panel.dataset.to ?? 1);
        const fade = 0.038;
        const enter = MathUtils.clamp((progress - from) / fade, 0, 1);
        const leave = 1 - MathUtils.clamp((progress - (to - fade)) / fade, 0, 1);
        const chapterOpacity = Math.min(enter, leave);
        const opacity = chapterOpacity * (1 - branchWindow);
        panel.style.opacity = String(opacity);
        panel.style.transform = "translate3d(0,calc(-50% + " + ((1 - opacity) * 24) + "px),0) scale(" + (0.986 + opacity * 0.014) + ")";
        panel.style.pointerEvents = opacity > 0.55 ? "auto" : "none";
        panel.setAttribute("aria-hidden", opacity > 0.3 ? "false" : "true");
        panel.inert = opacity <= 0.3;
      });
      if (hint) {
        const hintOpacity = 1 - MathUtils.clamp(progress / 0.10, 0, 1);
        hint.style.opacity = String(hintOpacity);
      }
      if (branchPanel) {
        branchPanel.style.opacity = String(branchWindow);
        branchPanel.style.pointerEvents = branchWindow > 0.55 && !branchChoice.current ? "auto" : "none";
        branchPanel.setAttribute("aria-hidden", branchWindow > 0.3 ? "false" : "true");
        branchPanel.inert = branchWindow <= 0.3;
      }
      const activeId = scenes.find((scene) => progress >= scene.from && progress < scene.to)?.id ?? "ending";
      track.dataset.chapter = activeId;
      const chapterLabel = document.querySelector<HTMLElement>("[data-chapter-label]");
      if (chapterLabel) chapterLabel.textContent = chapterNumbers[activeId] ?? "01";
    };

    let raf = 0;
    const queueUpdate = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => { raf = 0; update(); });
    };
    update();
    const scrollRoot = scrollRootRef.current;
    scrollRoot?.addEventListener("scroll", queueUpdate, { passive: true });
    window.addEventListener("resize", queueUpdate, { passive: true });
    // Signal only after the scene's own scroll listener is ready. This avoids
    // losing the very first programmatic scroll when the scene hydrates lazily.
    document.documentElement.dataset.cinematicStoryReady = "true";
    return () => {
      delete document.documentElement.dataset.cinematicStoryReady;
      reduceMotion.removeEventListener?.("change", onMotion);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", onViewport);
      scrollRoot?.removeEventListener("scroll", queueUpdate);
      window.removeEventListener("resize", queueUpdate);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [ultra, limit]);

  const poster = "center / cover url(" + grotto.src + ")";
  return (
    <div ref={scrollRootRef} className="cinematic-story-scroll">
    <section ref={trackRef} className="cinematic-story-track" aria-label="Mahin Patel — a cinematic journey through code, systems, and robotics" data-chapter="opening">
      <div className="cinematic-story-stage" style={{ background: poster }}>
        {motionAllowed && !lost ? (
          <SceneBoundary>
            <Canvas
              shadows={shadows}
              dpr={renderDpr}
              camera={{ position: [0, 0, 14], fov: 62, near: 0.1, far: 100 }}
              gl={{ alpha: true, antialias: !ultra, powerPreference: "high-performance" }}
              onCreated={({ gl }) => {
                // Filmic shoulder keeps wet highlights from clipping to white,
                // while preserving shadow texture in the darker limestone.
                gl.domElement.addEventListener("webglcontextlost", () => setLost(true), { once: true });
                gl.toneMapping = ACESFilmicToneMapping;
                gl.toneMappingExposure = 1.23;
                const context = gl.getContext();
                const viewport = context.getParameter(context.MAX_VIEWPORT_DIMS) as Int32Array;
                setLimit(Math.min(7680, gl.capabilities.maxTextureSize,
                  context.getParameter(context.MAX_RENDERBUFFER_SIZE) as number, ...viewport));
                gl.outputColorSpace = SRGBColorSpace;
              }}
              frameloop={visible ? "always" : "never"}
            >
              <Suspense fallback={null}><World progressRef={sceneProgress} branchChoice={branchChoice} /></Suspense>
            </Canvas>
          </SceneBoundary>
        ) : (
          <div className="cinema-cave-fallback" aria-hidden="true">
            <div style={{ position: "absolute", inset: 0, background: poster }} />
          </div>
        )}
        <div className="cinema-vignette" aria-hidden="true" />
        <div className="cinema-atmosphere" style={{ background: "linear-gradient(90deg,#02080fc4,transparent 64%)", mixBlendMode: "normal" }} aria-hidden="true" />
        <div className="cinema-film-grain" aria-hidden="true" />
        <div className="cinema-frame-lines" aria-hidden="true" />

        <div className="cinema-scene-copy cinema-copy-opening" data-story-scene data-from="-0.035" data-to="0.15" aria-hidden="false">
          <span className="cinema-scene-kicker"><i /> AN INTERACTIVE FILM / 001</span>
          <h1>STEP INTO<br /><span>THE UNKNOWN.</span></h1>
          <p>A journey from curiosity to code — and from code to the physical world.</p>
          <span className="cinema-scene-micro">SCROLL TO DESCEND <b>↓</b></span>
        </div>

        <div className="cinema-scene-copy cinema-copy-identity" data-story-scene data-from="0.15" data-to="0.27" aria-hidden="true">
          <span className="cinema-scene-kicker"><i /> THE PERSON BEHIND THE BUILDS</span>
          <h2>MAHIN<br /><span>PATEL.</span></h2>
          <p>Student programmer. Independent builder. Future robotics and automation engineer.</p>
          <div className="cinema-chips"><span>AHMEDABAD, INDIA</span><span>LEARN / BUILD / REPEAT</span></div>
        </div>

        <div className="cinema-scene-copy cinema-copy-approach" data-story-scene data-from="0.27" data-to="0.38" aria-hidden="true">
          <span className="cinema-scene-kicker"><i /> CHAPTER 02 / THE APPROACH</span>
          <h2>CURIOSITY<br />BECOMES<br /><span>SOMETHING REAL.</span></h2>
          <p>Ask better questions. Build a rough version. Test what breaks. Improve what matters. Every project is another step from an idea to a working system.</p>
          <div className="cinema-wordline">OBSERVE <b>✳</b> EXPERIMENT <b>✳</b> REFINE</div>
        </div>

        <div className="cinema-scene-copy cinema-copy-code" data-story-scene data-from="0.38" data-to="0.49" aria-hidden="true">
          <span className="cinema-scene-kicker"><i /> CHAPTER 03 / THE DIGITAL FRONTIER</span>
          <h2>CODE IS<br />THE FIRST <span>DOOR.</span></h2>
          <p>Interfaces, applications and connected systems — the starting point for turning abstract ideas into something people can use.</p>
          <div className="cinema-chips"><span>HTML / CSS / JS</span><span>REACT</span><span>PYTHON / SYSTEMS</span></div>
        </div>

        <div className="cinema-project-reveal" data-story-scene data-from="0.56" data-to="0.65" aria-hidden="true">
          <span className="cinema-scene-kicker"><i /> PROJECT WORLD / 001</span>
          <span className="cinema-project-counter">01 — 03</span>
          <h2>OPTICODE<br /><span>STUDIO.</span></h2>
          <p>Moving information through light. Exploring optical file transfer, QR streams, frame reconstruction and offline-first communication.</p>
          <button className="cinema-world-enter" type="button" onClick={() => window.dispatchEvent(new CustomEvent("portfolio:enter-world", { detail: { id: "optical" } }))}>ENTER WORLD <span>↗</span></button><a className="cinema-repository-link" href="https://github.com/Mahin98250/OptiCode-Studio" target="_blank" rel="noreferrer">REPOSITORY ↗</a>
        </div>

        <div className="cinema-project-reveal cinema-project-reveal-right" data-story-scene data-from="0.65" data-to="0.74" aria-hidden="true">
          <span className="cinema-scene-kicker"><i /> PROJECT WORLD / 002</span>
          <span className="cinema-project-counter">02 — 03</span>
          <h2>LEARNER’S<br /><span>GUIDE.</span></h2>
          <p>A student-focused learning platform designed to make study resources and everyday learning workflows easier to navigate.</p>
          <button className="cinema-world-enter" type="button" onClick={() => window.dispatchEvent(new CustomEvent("portfolio:enter-world", { detail: { id: "learning" } }))}>ENTER WORLD <span>↗</span></button><a className="cinema-repository-link" href="https://github.com/Mahin98250/Final-Learner-s-Guide" target="_blank" rel="noreferrer">REPOSITORY ↗</a>
        </div>

        <div className="cinema-project-reveal" data-story-scene data-from="0.74" data-to="0.82" aria-hidden="true">
          <span className="cinema-scene-kicker"><i /> PROJECT WORLD / 003</span>
          <span className="cinema-project-counter">03 — 03</span>
          <h2>DUDHWALA<br /><span>MARKETPLACE.</span></h2>
          <p>Connecting customers with independent local milk sellers through a marketplace built around distinct journeys and useful everyday interactions.</p>
          <button className="cinema-world-enter" type="button" onClick={() => window.dispatchEvent(new CustomEvent("portfolio:enter-world", { detail: { id: "milk" } }))}>ENTER WORLD <span>↗</span></button><a className="cinema-repository-link" href="https://github.com/Mahin98250/Dudh-Wallah" target="_blank" rel="noreferrer">REPOSITORY ↗</a>
        </div>

        <div className="cinema-scene-copy cinema-copy-robotics" data-story-scene data-from="0.82" data-to="0.92" aria-hidden="true">
          <span className="cinema-scene-kicker"><i /> CHAPTER 05 / THE PHYSICAL WORLD</span>
          <h2>FROM<br />CODE TO<br /><span>MACHINES.</span></h2>
          <p>The long game: robotics, sensors, control systems and automation — where software starts interacting with the real world.</p>
          <div className="cinema-chips"><span>ENGINEERING</span><span>CONTROL</span><span>ROBOTICS</span></div>
        </div>

        <div className="cinema-scene-copy cinema-copy-ending" data-story-scene data-from="0.92" data-to="1.04" aria-hidden="true">
          <span className="cinema-scene-kicker"><i /> THE NEXT CHAPTER IS YOURS TO EXPLORE</span>
          <h2>BUILD WHAT’S<br /><span>NEXT.</span></h2>
          <p>Still learning. Still experimenting. Working toward a future in robotics and automation, one real project at a time.</p>
          <div className="cinema-ending-actions">
            <Link href="/projects">EXPLORE THE WORK <span>↗</span></Link>
            <Link href="/journey">FOLLOW THE JOURNEY <span>↗</span></Link>
            <Link href="/contact">GET IN TOUCH <span>↗</span></Link>
          </div>
          <span className="cinema-end-note">MAHIN PATEL / ALWAYS IN PROGRESS</span>
        </div>

        <div className="cinema-branch-choice" aria-live="polite">
          <span className="cinema-scene-kicker"><i /> THE PASSAGE DIVIDES</span>
          <h2>Which way<br />will you <em>explore?</em></h2>
          <p>Two paths. Two different chapters. Choose your direction.</p>
          <div className="cinema-branch-actions">
            <button type="button" onClick={() => { branchChoice.current = "left"; setSelectedBranch("left"); const root = scrollRootRef.current; const track = trackRef.current; if (root && track) root.scrollTo({ top: (track.offsetHeight - root.clientHeight) * 0.68, behavior: motionAllowed ? "smooth" : "auto" }); }}>← TAKE THE LEFT PASSAGE</button>
            <button type="button" onClick={() => { branchChoice.current = "right"; setSelectedBranch("right"); const root = scrollRootRef.current; const track = trackRef.current; if (root && track) root.scrollTo({ top: (track.offsetHeight - root.clientHeight) * 0.68, behavior: motionAllowed ? "smooth" : "auto" }); }}>TAKE THE RIGHT PASSAGE →</button>
          </div>
          {selectedBranch && <span className="cinema-branch-confirm">PATH SELECTED · {selectedBranch.toUpperCase()} · KEEP SCROLLING</span>}
        </div>

        <div className="cinema-hud-top"><span>MP<span className="hud-dot">●</span></span><span>AN ORIGINAL INTERACTIVE STORY</span><span>AHMEDABAD / IN</span></div>
        <div className="cinema-hud-bottom"><span data-scroll-hint>SCROLL TO TRAVEL <b>↓</b></span><span className="cinema-chapter-status">CINEMATIC MODE / <b data-chapter-label>01</b></span></div>
        <div className="cinema-progress-track"><span data-progress-bar /></div>
      </div>
    </section>
    </div>
  );
}
