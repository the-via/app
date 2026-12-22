import v12BasicKeyToByte from './v12';
import {legacyAliases, qmkKeycodes, qmkMidiKeycodes} from './qmk-keycodes';

// Replaced below: RGB_* (by UG_*/RM_*), old MIDI values, OUT_AUTO/OUT_USB.
const removed = new Set([
  'RGB_TOG',
  'RGB_MOD',
  'RGB_RMOD',
  'RGB_HUI',
  'RGB_HUD',
  'RGB_SAI',
  'RGB_SAD',
  'RGB_VAI',
  'RGB_VAD',
  'RGB_SPI',
  'RGB_SPD',
  'RGB_M_P',
  'RGB_M_B',
  'RGB_M_R',
  'RGB_M_SW',
  'RGB_M_SN',
  'RGB_M_K',
  'RGB_M_X',
  'RGB_M_G',
  'RGB_MODE_RGBTEST',
  'OUT_AUTO',
  'OUT_USB',
]);

const modernBasicKeyToByte = Object.fromEntries(
  Object.entries(v12BasicKeyToByte).filter(
    ([name]) => !removed.has(name) && !name.startsWith('MI_'),
  ),
);

// Current names before legacy aliases: the first name for a value is shown.
export default {
  ...modernBasicKeyToByte,
  UG_TOGG: 0x7820,
  UG_NEXT: 0x7821,
  UG_PREV: 0x7822,
  UG_HUEU: 0x7823,
  UG_HUED: 0x7824,
  UG_SATU: 0x7825,
  UG_SATD: 0x7826,
  UG_VALU: 0x7827,
  UG_VALD: 0x7828,
  UG_SPDU: 0x7829,
  UG_SPDD: 0x782a,
  RM_TOGG: 0x7842,
  RM_NEXT: 0x7843,
  RM_PREV: 0x7844,
  RM_HUEU: 0x7845,
  RM_HUED: 0x7846,
  RM_SATU: 0x7847,
  RM_SATD: 0x7848,
  RM_VALU: 0x7849,
  RM_VALD: 0x784a,
  RM_SPDU: 0x784b,
  RM_SPDD: 0x784c,
  ...qmkKeycodes,
  ...qmkMidiKeycodes,
  ...legacyAliases,
} as Record<string, number>;
