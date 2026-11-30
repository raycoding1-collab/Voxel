import * as THREE from 'three';

/** Museum-style wooden base the diorama sits on. */
export function createPlinth(W: number, D: number): THREE.Group {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x3b2a20, roughness: 0.55, metalness: 0.0 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xb08d5a, roughness: 0.4, metalness: 0.35 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, 0.5, D + 1.2), trim);
  top.position.set(W / 2, -0.25, D / 2);
  const base = new THREE.Mesh(new THREE.BoxGeometry(W + 5, 5, D + 5), dark);
  base.position.set(W / 2, -0.5 - 2.5, D / 2);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(W + 7, 1.2, D + 7), dark);
  foot.position.set(W / 2, -5.5 - 0.6, D / 2);
  for (const m of [top, base, foot]) {
    m.receiveShadow = true;
    m.castShadow = true;
    g.add(m);
  }
  return g;
}
