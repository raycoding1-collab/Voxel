import { Rng } from '../core/rng';
import { WaterFeature } from '../gen/terrain';

const PRE = ['Ash', 'Bel', 'Bram', 'Cor', 'Dun', 'Elm', 'Fair', 'Glen', 'Hart', 'Iver', 'Kings', 'Lark', 'Mar', 'North', 'Oak', 'Pen', 'Quill', 'Ros', 'Sand', 'Thorn', 'Wil', 'Alder', 'Ever', 'Hollow', 'Linden', 'Stone', 'Wren', 'Briar', 'Calder', 'Fen'];
const RIVER = ['ford', 'bridge', 'brook', 'wick', 'mere', 'field', 'stead', 'dale', 'bury'];
const COAST = ['port', 'haven', 'mouth', 'sea', 'cove', 'holm', 'by', 'strand'];

export function cityName(seed: string, feature: WaterFeature): string {
  const r = new Rng(seed, 'name');
  const pre = r.pick(PRE);
  const suf = feature === 'river' ? r.pick(RIVER) : feature === 'coast' ? r.pick(COAST) : r.pick([...RIVER, ...COAST]);
  let name = pre + suf;
  if (r.chance(0.12)) name = r.pick(['Port ', 'Upper ', 'New ', 'Old ']) + name;
  return name.replace(/(.)\1\1/g, '$1$1');
}
