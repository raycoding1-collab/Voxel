import { B, isOpaque } from '../world/blocks';

export interface Plot {
  id: number;
  /** World rect (inclusive). */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Direction from the plot toward its road: 0 +x, 1 +z, 2 −x, 3 −z. */
  front: number;
  /** Ground level (top voxel y) after levelling. */
  level: number;
  /** 0 (edge) … 1 (centre) development potential. */
  potential: number;
  ring: Ring;
  seg: number;
  kind: PlotKind;
  building: number;
  /** Sim time plot was zoned. */
  born: number;
  /** Road class in front (0 avenue). */
  roadCls: number;
  waterBack: boolean;
}

export type Ring = 'core' | 'mid' | 'suburb' | 'rural';
export type PlotKind = 'lot' | 'park' | 'farm' | 'industrial' | 'harbor' | 'plaza';

export interface BlueprintVoxel {
  x: number;
  y: number;
  z: number;
  b: number;
  /** Order key within a layer (construction sweep). */
  k: number;
}

export interface Emitter {
  x: number;
  y: number;
  z: number;
  /** 0 chimney (house), 1 smokestack (factory), 2 fountain */
  kind: number;
}

export interface Blueprint {
  voxels: BlueprintVoxel[];
  /** Ground prep: per-tile surface replacement (gardens, paths, fields). */
  ground: Array<{ x: number; z: number; b: number }>;
  saplings: Array<{ x: number; z: number; type: number; mature?: boolean }>;
  emitters: Emitter[];
  /** World-space footprint of the main structure (scaffolding wraps this). */
  foot: { x0: number; z0: number; x1: number; z1: number };
  baseY: number;
  topY: number;
  crane: boolean;
  residents: number;
  jobs: number;
  label: string;
  /** Archetype tag. */
  type: string;
  level: number;
}

/**
 * Plot-local building canvas. u runs along the street frontage, v runs from
 * the street (v = 0) to the back of the plot; y is relative to the plot level
 * (y = 0 is the first voxel above ground).
 */
export class Canvas {
  readonly fw: number;
  readonly fd: number;
  private cells = new Map<number, number>();
  ground: Array<{ u: number; v: number; b: number }> = [];
  saplings: Array<{ u: number; v: number; type: number; mature?: boolean }> = [];
  emitters: Array<{ u: number; y: number; v: number; kind: number }> = [];
  constructor(readonly plot: Plot) {
    const w = plot.x1 - plot.x0 + 1, d = plot.z1 - plot.z0 + 1;
    const alongX = plot.front === 1 || plot.front === 3;
    this.fw = alongX ? w : d;
    this.fd = alongX ? d : w;
  }

  private key(u: number, y: number, v: number) {
    return (y + 8) * 1048576 + (v + 64) * 1024 + (u + 64);
  }

  set(u: number, y: number, v: number, b: number) {
    this.cells.set(this.key(u, y, v), b);
  }
  get(u: number, y: number, v: number): number {
    return this.cells.get(this.key(u, y, v)) ?? B.AIR;
  }
  has(u: number, y: number, v: number) {
    const b = this.cells.get(this.key(u, y, v));
    return b !== undefined && b !== B.AIR;
  }
  del(u: number, y: number, v: number) {
    this.cells.delete(this.key(u, y, v));
  }
  box(u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, b: number) {
    for (let y = y0; y <= y1; y++) for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) this.set(u, y, v, b);
  }
  /** Is (u,v) on the outer ring of the rect? */
  static edge(u: number, v: number, u0: number, v0: number, u1: number, v1: number) {
    return u === u0 || u === u1 || v === v0 || v === v1;
  }
  setGround(u: number, v: number, b: number) {
    this.ground.push({ u, v, b });
  }
  plant(u: number, v: number, type: number, mature = false) {
    this.saplings.push({ u, v, type, mature });
  }

  /** Railing block that runs along local u (true) or local v (false). */
  railing(alongU: boolean): number {
    const uIsX = this.plot.front === 1 || this.plot.front === 3;
    return alongU === uIsX ? B.RAILING_X : B.RAILING_Z;
  }

  /** Plot-local → world. */
  toWorld(u: number, v: number): [number, number] {
    const p = this.plot;
    switch (p.front) {
      case 3: return [p.x0 + u, p.z0 + v]; // road at −z: v grows +z
      case 1: return [p.x1 - u, p.z1 - v]; // road at +z
      case 2: return [p.x0 + v, p.z1 - u]; // road at −x
      default: return [p.x1 - v, p.z0 + u]; // road at +x
    }
  }

  /** Bake to a world-space blueprint. Interior (fully enclosed) voxels get a sweep key so they build silently. */
  bake(meta: Omit<Blueprint, 'voxels' | 'ground' | 'saplings' | 'emitters' | 'foot' | 'baseY' | 'topY'> & { foot: [number, number, number, number] }): Blueprint {
    const p = this.plot;
    const base = p.level + 1;
    const voxels: BlueprintVoxel[] = [];
    let top = base;
    for (const [k, b] of this.cells) {
      if (b === B.AIR) continue;
      const y = Math.floor(k / 1048576) - 8;
      const v = Math.floor((k % 1048576) / 1024) - 64;
      const u = (k % 1024) - 64;
      const [x, z] = this.toWorld(u, v);
      // sweep: spiral-ish order around the footprint so layers fill in a pleasing wave
      const ang = Math.atan2(v - this.fd / 2, u - this.fw / 2);
      voxels.push({ x, y: base + y, z, b, k: ang + (this.isInterior(u, y, v) ? 100 : 0) });
      top = Math.max(top, base + y);
    }
    voxels.sort((a, b) => a.y - b.y || a.k - b.k);
    const [fu0, fv0, fu1, fv1] = meta.foot;
    const [ax, az] = this.toWorld(fu0, fv0);
    const [bx, bz] = this.toWorld(fu1, fv1);
    return {
      ...meta,
      voxels,
      ground: this.ground.map((g) => { const [x, z] = this.toWorld(g.u, g.v); return { x, z, b: g.b }; }),
      saplings: this.saplings.map((s) => { const [x, z] = this.toWorld(s.u, s.v); return { x, z, type: s.type, mature: s.mature }; }),
      emitters: this.emitters.map((e) => { const [x, z] = this.toWorld(e.u, e.v); return { x, y: base + e.y, z, kind: e.kind }; }),
      foot: { x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz) },
      baseY: base,
      topY: top,
    };
  }

  isInterior(u: number, y: number, v: number): boolean {
    const o = (uu: number, yy: number, vv: number) => isOpaque(this.get(uu, yy, vv));
    return o(u + 1, y, v) && o(u - 1, y, v) && o(u, y + 1, v) && o(u, y - 1, v) && o(u, y, v + 1) && o(u, y, v - 1);
  }
}
