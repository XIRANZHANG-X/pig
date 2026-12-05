// 卡面插画（public/assets/cards 原图压缩后放在 public/cards）。泥巴、美美猪各有两种画。
const VARIANTS = { mud: ['mud', 'mud-2'], pretty: ['pretty', 'pretty-2'] };

/** 一次出牌用哪张画：3D 和屏幕播报用同一个规则，保证两边一致 */
export const playVariant = (e) => (e.player || 0) + (e.target?.pig || 0);

/** 某张牌的卡面地址；n 用来在有两种画的牌之间轮换。 */
export function artUrl(id, n = 0) {
  const v = VARIANTS[id];
  return `/cards/${v ? v[Math.abs(n) % v.length] : id}.jpg`;
}
