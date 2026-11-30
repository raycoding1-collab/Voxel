import * as THREE from 'three';

function plaqueTexture(name: string, sub: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#d9b874'); grad.addColorStop(0.5, '#b8924f'); grad.addColorStop(1, '#8c6a32');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 256);
  g.strokeStyle = 'rgba(60,40,15,0.55)';
  g.lineWidth = 6;
  g.strokeRect(14, 14, 996, 228);
  g.fillStyle = '#3a2810';
  g.textAlign = 'center';
  g.font = '600 92px Georgia, \'Times New Roman\', serif';
  g.fillText(name.toUpperCase(), 512, 140);
  g.font = 'italic 40px Georgia, serif';
  g.fillStyle = 'rgba(58,40,16,0.85)';
  g.fillText(sub, 512, 205);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Museum-style wooden base the diorama sits on, with a brass nameplate. */
export function createPlinth(W: number, D: number, name = '', sub = ''): THREE.Group {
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
  if (name) {
    const ph = 4.2, pw = ph * 4;
    const plaque = new THREE.Mesh(
      new THREE.PlaneGeometry(pw, ph),
      new THREE.MeshStandardMaterial({ map: plaqueTexture(name, sub), roughness: 0.35, metalness: 0.55 }),
    );
    plaque.position.set(W / 2, -3.05, D + 2.53);
    g.add(plaque);
  }
  return g;
}
