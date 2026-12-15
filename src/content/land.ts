import { LAND_COLS, LAND_HEX, LAND_ROWS, LAND_STEP } from './landmask';

/** The land mask decoded once: row-major, one byte per 1.5 degree cell, 1 for land. */
export const LAND: Uint8Array = (() => {
  const out = new Uint8Array(LAND_COLS * LAND_ROWS);
  for (let i = 0; i < LAND_HEX.length; i++) {
    const v = parseInt(LAND_HEX[i] ?? '0', 16);
    for (let b = 0; b < 4; b++) out[i * 4 + b] = (v >> (3 - b)) & 1;
  }
  return out;
})();

export { LAND_COLS, LAND_ROWS, LAND_STEP };
