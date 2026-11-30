import { Mesher } from './mesher';
import { CHUNK } from '../world/world';

const mesher = new Mesher(CHUNK);

self.onmessage = (e: MessageEvent<{ job: number; ci: number; version: number; vox: Uint8Array }>) => {
  const { job, ci, version, vox } = e.data;
  const m = mesher.mesh(vox);
  (self as unknown as Worker).postMessage(
    { job, ci, version, mesh: m, vox },
    [m.pos.buffer, m.nrm.buffer, m.col.buffer, m.dat.buffer, m.idx.buffer, m.wpos.buffer, m.wnrm.buffer, m.widx.buffer, vox.buffer],
  );
};
