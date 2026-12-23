// Keycode names and positions in key units (never hex values).

export type LayoutKey = {
  code: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
};

export type KeycodeLayout = {
  keys: LayoutKey[];
  // Keys with x >= splitX move below the main block on narrow panes.
  splitX?: number;
};

const row = (codes: string[], x: number, y: number, step = 1): LayoutKey[] =>
  codes.map((code, i) => ({code, x: x + i * step, y}));

const fBlock = (first: number, y: number): LayoutKey[] =>
  [0, 1, 2].flatMap((group) =>
    row(
      [0, 1, 2, 3].map((i) => `KC_F${first + group * 4 + i}`),
      [2, 6.5, 11][group],
      y,
    ),
  );

export const BASIC_LAYOUT: KeycodeLayout = {
  splitX: 15.25,
  keys: [
    // Function rows
    {code: 'KC_ESC', x: 0, y: 0},
    ...fBlock(1, 0),
    ...fBlock(13, 1),

    // Number row
    ...row(
      [
        'KC_GRV',
        'KC_1',
        'KC_2',
        'KC_3',
        'KC_4',
        'KC_5',
        'KC_6',
        'KC_7',
        'KC_8',
        'KC_9',
        'KC_0',
        'KC_MINS',
        'KC_EQL',
      ],
      0,
      2.5,
    ),
    {code: 'KC_BSPC', x: 13, y: 2.5, w: 2},

    // Top letter row
    {code: 'KC_TAB', x: 0, y: 3.5, w: 1.5},
    ...row(
      [
        'KC_Q',
        'KC_W',
        'KC_E',
        'KC_R',
        'KC_T',
        'KC_Y',
        'KC_U',
        'KC_I',
        'KC_O',
        'KC_P',
        'KC_LBRC',
        'KC_RBRC',
      ],
      1.5,
      3.5,
    ),
    {code: 'KC_BSLS', x: 13.5, y: 3.5, w: 1.5},

    // Home row
    {code: 'KC_CAPS', x: 0, y: 4.5, w: 1.75},
    ...row(
      [
        'KC_A',
        'KC_S',
        'KC_D',
        'KC_F',
        'KC_G',
        'KC_H',
        'KC_J',
        'KC_K',
        'KC_L',
        'KC_SCLN',
        'KC_QUOT',
      ],
      1.75,
      4.5,
    ),
    {code: 'KC_ENT', x: 12.75, y: 4.5, w: 2.25},

    // Bottom letter row
    {code: 'KC_LSFT', x: 0, y: 5.5, w: 2.25},
    ...row(
      [
        'KC_Z',
        'KC_X',
        'KC_C',
        'KC_V',
        'KC_B',
        'KC_N',
        'KC_M',
        'KC_COMM',
        'KC_DOT',
        'KC_SLSH',
      ],
      2.25,
      5.5,
    ),
    {code: 'KC_RSFT', x: 12.25, y: 5.5, w: 2.75},

    // Modifier row
    {code: 'KC_LCTL', x: 0, y: 6.5, w: 1.25},
    {code: 'KC_LGUI', x: 1.25, y: 6.5, w: 1.25},
    {code: 'KC_LALT', x: 2.5, y: 6.5, w: 1.25},
    {code: 'KC_SPC', x: 3.75, y: 6.5, w: 6.25},
    {code: 'KC_RALT', x: 10, y: 6.5, w: 1.25},
    {code: 'KC_RGUI', x: 11.25, y: 6.5, w: 1.25},
    {code: 'KC_APP', x: 12.5, y: 6.5, w: 1.25},
    {code: 'KC_RCTL', x: 13.75, y: 6.5, w: 1.25},

    // Nav cluster
    ...row(['KC_PSCR', 'KC_SLCK', 'KC_PAUS'], 15.25, 0),
    ...row(['KC_INS', 'KC_HOME', 'KC_PGUP'], 15.25, 2.5),
    ...row(['KC_DEL', 'KC_END', 'KC_PGDN'], 15.25, 3.5),
    {code: 'KC_UP', x: 16.25, y: 5.5},
    ...row(['KC_LEFT', 'KC_DOWN', 'KC_RGHT'], 15.25, 6.5),

    // Extras above the numpad
    ...row(['KC_NO', 'KC_TRNS'], 18.5, 0),
    ...row(['KC_PEQL', 'KC_PCMM'], 18.5, 1),

    // Numpad
    ...row(['KC_NLCK', 'KC_PSLS', 'KC_PAST', 'KC_PMNS'], 18.5, 2.5),
    ...row(['KC_P7', 'KC_P8', 'KC_P9'], 18.5, 3.5),
    {code: 'KC_PPLS', x: 21.5, y: 3.5, h: 2},
    ...row(['KC_P4', 'KC_P5', 'KC_P6'], 18.5, 4.5),
    ...row(['KC_P1', 'KC_P2', 'KC_P3'], 18.5, 5.5),
    {code: 'KC_PENT', x: 21.5, y: 5.5, h: 2},
    {code: 'KC_P0', x: 18.5, y: 6.5, w: 2},
    {code: 'KC_PDOT', x: 20.5, y: 6.5},
  ],
};

export const getLayoutSize = (keys: LayoutKey[]) => ({
  width: Math.max(...keys.map(({x, w = 1}) => x + w)),
  height: Math.max(...keys.map(({y, h = 1}) => y + h)),
});

export const wrapLayout = (
  {keys, splitX}: KeycodeLayout,
  gap = 0.5,
): LayoutKey[] => {
  if (splitX === undefined) return keys;
  const main = keys.filter(({x}) => x < splitX);
  const mainHeight = getLayoutSize(main).height;
  return keys.map((key) =>
    key.x < splitX
      ? key
      : {...key, x: key.x - splitX, y: key.y + mainHeight + gap},
  );
};
