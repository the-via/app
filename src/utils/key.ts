import {
  advancedKeycodeToString,
  advancedStringToKeycode,
} from './advanced-keys';
import {
  BuiltInKeycodeModule,
  VIADefinitionV3,
  VIADefinitionV2,
  getLightingDefinition,
  KeycodeType,
} from '@the-via/reader';

export interface IKeycode {
  name: string;
  code: string;
  title?: string;
  shortName?: string;
  keys?: string;
  width?: number;
  type?: 'container' | 'text' | 'layer';
  layer?: number;
}

export interface IKeycodeMenu {
  id: string;
  label: string;
  keycodes: IKeycode[];
  width?: 'label';
  detailed?: string;
}

const qmkBacklightKeycodes: IKeycode[] = [
  {name: 'BL Toggle', code: 'BL_TOGG'},
  {name: 'BL On', code: 'BL_ON'},
  {name: 'BL Off', code: 'BL_OFF', shortName: 'BL Off'},
  {name: 'BL -', code: 'BL_DEC'},
  {name: 'BL +', code: 'BL_INC'},
  {name: 'BL Cycle', code: 'BL_STEP'},
  {name: 'BR Toggle', code: 'BL_BRTG'},
];

const legacyRGBKeycodes: IKeycode[] = [
  {name: 'RGB Toggle', code: 'RGB_TOG'},
  {name: 'RGB Mode -', code: 'RGB_RMOD'},
  {name: 'RGB Mode +', code: 'RGB_MOD'},
  {name: 'Hue -', code: 'RGB_HUD'},
  {name: 'Hue +', code: 'RGB_HUI'},
  {name: 'Sat -', code: 'RGB_SAD'},
  {name: 'Sat +', code: 'RGB_SAI'},
  {name: 'Bright -', code: 'RGB_VAD'},
  {name: 'Bright +', code: 'RGB_VAI'},
  {name: 'Effect Speed-', code: 'RGB_SPD'},
  {name: 'Effect Speed+', code: 'RGB_SPI'},
  {name: 'RGB Mode P', code: 'RGB_M_P', title: 'Plain'},
  {name: 'RGB Mode B', code: 'RGB_M_B', title: 'Breathe'},
  {name: 'RGB Mode R', code: 'RGB_M_R', title: 'Rainbow'},
  {name: 'RGB Mode SW', code: 'RGB_M_SW', title: 'Swirl'},
  {name: 'RGB Mode SN', code: 'RGB_M_SN', title: 'Snake'},
  {name: 'RGB Mode K', code: 'RGB_M_K', title: 'Knight'},
  {name: 'RGB Mode X', code: 'RGB_M_X', title: 'Xmas'},
  {name: 'RGB Mode G', code: 'RGB_M_G', title: 'Gradient'},
];

const qmkRGBLightKeycodes: IKeycode[] = [
  {name: 'UG Toggle', code: 'UG_TOGG'},
  {name: 'UG Mode +', code: 'UG_NEXT'},
  {name: 'UG Mode -', code: 'UG_PREV'},
  {name: 'UG Hue +', code: 'UG_HUEU'},
  {name: 'UG Hue -', code: 'UG_HUED'},
  {name: 'UG Sat +', code: 'UG_SATU'},
  {name: 'UG Sat -', code: 'UG_SATD'},
  {name: 'UG Bright +', code: 'UG_VALU'},
  {name: 'UG Bright -', code: 'UG_VALD'},
  {name: 'UG Speed +', code: 'UG_SPDU'},
  {name: 'UG Speed -', code: 'UG_SPDD'},
];

const qmkRGBMatrixKeycodes: IKeycode[] = [
  {name: 'RM Toggle', code: 'RM_TOGG'},
  {name: 'RM Mode +', code: 'RM_NEXT'},
  {name: 'RM Mode -', code: 'RM_PREV'},
  {name: 'RM Hue +', code: 'RM_HUEU'},
  {name: 'RM Hue -', code: 'RM_HUED'},
  {name: 'RM Sat +', code: 'RM_SATU'},
  {name: 'RM Sat -', code: 'RM_SATD'},
  {name: 'RM Bright +', code: 'RM_VALU'},
  {name: 'RM Bright -', code: 'RM_VALD'},
  {name: 'RM Speed +', code: 'RM_SPDU'},
  {name: 'RM Speed -', code: 'RM_SPDD'},
];

// Tests if label is an alpha (including Unicode letters)
export function isAlpha(label: string) {
  return label.length === 1 && /\p{L}/u.test(label);
}

// Test if label is a numpad number
export function isNumpadNumber(label: string) {
  return /['0-9]/.test(label) && label.length === 1;
}

export function isArrowKey(label: string) {
  return /[🠗🠕🠖🠔←↑→↓]$/.test(label);
}

export function isNumpadSymbol(label: string) {
  const centeredSymbol = '-+.÷×'.split('');
  return label.length === 1 && centeredSymbol.includes(label[0]);
}

// Test if label contains two explicitly separated legends, e.g. "!\n1".
export function isMultiLegend(label: string) {
  return /^[^\n]+\n[^\n]+$/.test(label);
}

// Tests if label is a number
export function isNumericOrShiftedSymbol(label: string) {
  const numbersTop = '!@#$%^&*()_+|~{}:"<>?1234567890'.split('');
  return label.length === 1 && numbersTop.includes(label[0]);
}

// Tests if label is a number
export function isNumericSymbol(label: string) {
  const numbersTop = '!@#$%^&*()_+|~{}:"<>?'.split('');
  return label.length !== 1 && numbersTop.includes(label[0]);
}

// Maps the byte value to the keycode
export function getByteForCode(
  code: string,
  basicKeyToByte: Record<string, number>,
) {
  const byte: number | undefined = basicKeyToByte[code];
  if (byte !== undefined) {
    return byte;
  } else if (isHexCode(code)) {
    return Number(code)
  } else if (isLayerCode(code)) {
    return getByteForLayerCode(code, basicKeyToByte);
  } else if (advancedStringToKeycode(code, basicKeyToByte) !== null) {
    return advancedStringToKeycode(code, basicKeyToByte);
  }
  throw `Could not find byte for ${code}`;
}

function isHexCode(code: string) {
  return code.startsWith('0x')
}

function isLayerCode(code: string) {
  return /([A-Za-z]+)\((\d+)\)/.test(code);
}

function getByteForLayerCode(
  keycode: string,
  basicKeyToByte: Record<string, number>,
): number {
  const keycodeMatch = keycode.match(/([A-Za-z]+)\((\d+)\)/);
  if (keycodeMatch) {
    const [, code, layer] = keycodeMatch;
    const numLayer = parseInt(layer);
    switch (code) {
      case 'TO': {
        return Math.min(
          basicKeyToByte._QK_TO + numLayer,
          basicKeyToByte._QK_TO_MAX,
        );
      }
      case 'MO': {
        return Math.min(
          basicKeyToByte._QK_MOMENTARY + numLayer,
          basicKeyToByte._QK_MOMENTARY_MAX,
        );
      }
      case 'DF': {
        return Math.min(
          basicKeyToByte._QK_DEF_LAYER + numLayer,
          basicKeyToByte._QK_DEF_LAYER_MAX,
        );
      }
      case 'TG': {
        return Math.min(
          basicKeyToByte._QK_TOGGLE_LAYER + numLayer,
          basicKeyToByte._QK_TOGGLE_LAYER_MAX,
        );
      }
      case 'OSL': {
        return Math.min(
          basicKeyToByte._QK_ONE_SHOT_LAYER + numLayer,
          basicKeyToByte._QK_ONE_SHOT_LAYER_MAX,
        );
      }
      case 'TT': {
        return Math.min(
          basicKeyToByte._QK_LAYER_TAP_TOGGLE + numLayer,
          basicKeyToByte._QK_LAYER_TAP_TOGGLE_MAX,
        );
      }
      case 'CUSTOM': {
        return Math.min(
          basicKeyToByte._QK_KB + numLayer,
          basicKeyToByte._QK_KB_MAX,
        );
      }
      case 'MACRO': {
        return Math.min(
          basicKeyToByte._QK_MACRO + numLayer,
          basicKeyToByte._QK_MACRO_MAX,
        );
      }
      default: {
        throw new Error('Incorrect code');
      }
    }
  }
  throw new Error('No match found');
}

function getCodeForLayerByte(
  byte: number,
  basicKeyToByte: Record<string, number>,
) {
  if (basicKeyToByte._QK_TO <= byte && basicKeyToByte._QK_TO_MAX >= byte) {
    const layer = byte - basicKeyToByte._QK_TO;
    return `TO(${layer})`;
  } else if (
    basicKeyToByte._QK_MOMENTARY <= byte &&
    basicKeyToByte._QK_MOMENTARY_MAX >= byte
  ) {
    const layer = byte - basicKeyToByte._QK_MOMENTARY;
    return `MO(${layer})`;
  } else if (
    basicKeyToByte._QK_DEF_LAYER <= byte &&
    basicKeyToByte._QK_DEF_LAYER_MAX >= byte
  ) {
    const layer = byte - basicKeyToByte._QK_DEF_LAYER;
    return `DF(${layer})`;
  } else if (
    basicKeyToByte._QK_TOGGLE_LAYER <= byte &&
    basicKeyToByte._QK_TOGGLE_LAYER_MAX >= byte
  ) {
    const layer = byte - basicKeyToByte._QK_TOGGLE_LAYER;
    return `TG(${layer})`;
  } else if (
    basicKeyToByte._QK_ONE_SHOT_LAYER <= byte &&
    basicKeyToByte._QK_ONE_SHOT_LAYER_MAX >= byte
  ) {
    const layer = byte - basicKeyToByte._QK_ONE_SHOT_LAYER;
    return `OSL(${layer})`;
  } else if (
    basicKeyToByte._QK_LAYER_TAP_TOGGLE <= byte &&
    basicKeyToByte._QK_LAYER_TAP_TOGGLE_MAX >= byte
  ) {
    const layer = byte - basicKeyToByte._QK_LAYER_TAP_TOGGLE;
    return `TT(${layer})`;
  } else if (
    basicKeyToByte._QK_KB <= byte &&
    basicKeyToByte._QK_KB_MAX >= byte
  ) {
    const n = byte - basicKeyToByte._QK_KB;
    return `CUSTOM(${n})`;
  } else if (
    basicKeyToByte._QK_MACRO <= byte &&
    basicKeyToByte._QK_MACRO_MAX >= byte
  ) {
    const n = byte - basicKeyToByte._QK_MACRO;
    return `MACRO(${n})`;
  }
}

export const keycodesList = getKeycodes().reduce<IKeycode[]>(
  (p, n) => p.concat(n.keycodes),
  [],
);

export const getByteToKey = (basicKeyToByte: Record<string, number>) =>
  Object.keys(basicKeyToByte).reduce(
    (p, n) => {
      const key = basicKeyToByte[n];
      if (key in p) {
        const basicKeycode = keycodesList.find(({code}) => code === n);
        if (basicKeycode) {
          return {...p, [key]: basicKeycode.code};
        }
        return p;
      }
      return {...p, [key]: n};
    },
    {} as {[key: number]: string},
  );

function isLayerKey(byte: number, basicKeyToByte: Record<string, number>) {
  return [
    [basicKeyToByte._QK_TO, basicKeyToByte._QK_TO_MAX],
    [basicKeyToByte._QK_MOMENTARY, basicKeyToByte._QK_MOMENTARY_MAX],
    [basicKeyToByte._QK_DEF_LAYER, basicKeyToByte._QK_DEF_LAYER_MAX],
    [basicKeyToByte._QK_TOGGLE_LAYER, basicKeyToByte._QK_TOGGLE_LAYER_MAX],
    [basicKeyToByte._QK_ONE_SHOT_LAYER, basicKeyToByte._QK_ONE_SHOT_LAYER_MAX],
    [
      basicKeyToByte._QK_LAYER_TAP_TOGGLE,
      basicKeyToByte._QK_LAYER_TAP_TOGGLE_MAX,
    ],
    [basicKeyToByte._QK_KB, basicKeyToByte._QK_KB_MAX],
    [basicKeyToByte._QK_MACRO, basicKeyToByte._QK_MACRO_MAX],
  ].some((code) => byte >= code[0] && byte <= code[1]);
}

export function getCodeForByte(
  byte: number,
  basicKeyToByte: Record<string, number>,
  byteToKey: Record<number, string>,
) {
  const keycode = byteToKey[byte];
  if (keycode && !keycode.startsWith('_QK')) {
    return keycode;
  } else if (isLayerKey(byte, basicKeyToByte)) {
    return getCodeForLayerByte(byte, basicKeyToByte);
  } else if (
    advancedKeycodeToString(byte, basicKeyToByte, byteToKey) !== null
  ) {
    return advancedKeycodeToString(byte, basicKeyToByte, byteToKey);
  } else {
    return '0x' + Number(byte).toString(16);
  }
}

export function keycodeInMaster(
  keycode: string,
  basicKeyToByte: Record<string, number>,
) {
  return (
    keycode in basicKeyToByte ||
    isLayerCode(keycode) ||
    // returns 0, not null, on failure
    advancedStringToKeycode(keycode, basicKeyToByte) !== 0
  );
}

function shorten(str: string) {
  return str
    .split(' ')
    .map((word) => word.slice(0, 1) + word.slice(1).replace(/[aeiou ]/gi, ''))
    .join('');
}

export function isCustomKeycodeByte(
  byte: number,
  basicKeyToByte: Record<string, number>,
) {
  return byte >= basicKeyToByte._QK_KB && byte <= basicKeyToByte._QK_KB_MAX;
}

export function getCustomKeycodeIndex(
  byte: number,
  basicKeyToByte: Record<string, number>,
) {
  return byte - basicKeyToByte._QK_KB;
}

export function isMacroKeycodeByte(
  byte: number,
  basicKeyToByte: Record<string, number>,
) {
  return (
    byte >= basicKeyToByte._QK_MACRO && byte <= basicKeyToByte._QK_MACRO_MAX
  );
}

export function getMacroKeycodeIndex(
  byte: number,
  basicKeyToByte: Record<string, number>,
) {
  return byte - basicKeyToByte._QK_MACRO;
}

export function getLabelForByte(
  byte: number,
  size = 100,
  basicKeyToByte: Record<string, number>,
  byteToKey: Record<number, string>,
  keycodeLUT?: Record<string, {name: string; title?: string}>,
) {
  const keycode = getCodeForByte(byte, basicKeyToByte, byteToKey);
  if (keycodeLUT && keycode && keycodeLUT[keycode]) {
    const lutEntry = keycodeLUT[keycode];
    return getShortNameForKeycode(
      {code: keycode, name: lutEntry.name, title: lutEntry.title},
      size,
    );
  }
  const basicKeycode = keycodesList.find(({code}) => code === keycode);
  if (!basicKeycode) {
    return keycode;
  }
  return getShortNameForKeycode(basicKeycode, size);
}

export function getShortNameForKeycode(keycode: IKeycode, size = 100) {
  const {code, name, shortName} = keycode;
  if (size <= 150 && shortName) {
    return shortName;
  }
  if (size === 100 && name.length > 5) {
    const shortenedName = shorten(name);
    if (!!code) {
      const shortCode = code.replace('KC_', '').replace('_', ' ');
      return shortenedName.length > 4 && shortCode.length < shortenedName.length
        ? shortCode
        : shortenedName;
    }
    return shortenedName;
  }
  return name;
}

export function getOtherMenu(
  basicKeyToByte: Record<string, number>,
): IKeycodeMenu {
  const keycodes = Object.keys(basicKeyToByte)
    .filter((key) => !key.startsWith('_QK'))
    .filter((key) => !keycodesList.map(({code}) => code).includes(key))
    .map((code) => ({
      name: code.replace('KC_', '').replace(/_/g, ' '),
      code: code,
    }));

  return {
    id: 'other',
    label: 'Other',
    keycodes,
  };
}

function buildLayerMenu(): IKeycodeMenu {
  const hardCodedKeycodes: IKeycode[] = [
    {
      name: 'Fn1\n(Fn3)',
      code: 'FN_MO13',
      title: 'Hold = Layer 1, Hold with Fn2 = Layer 3',
      shortName: 'Fn1(3)',
    },
    {
      name: 'Fn2\n(Fn3)',
      code: 'FN_MO23',
      title: 'Hold = Layer 2, Hold with Fn1 = Layer 3',
      shortName: 'Fn2(3)',
    },
    {
      name: 'Space Fn1',
      code: 'LT(1,KC_SPC)',
      title: 'Hold = Layer 1, Tap = Space',
      shortName: 'Spc Fn1',
    },
    {
      name: 'Space Fn2',
      code: 'LT(2,KC_SPC)',
      title: 'Hold = Layer 2, Tap = Space',
      shortName: 'Spc Fn2',
    },
    {
      name: 'Space Fn3',
      code: 'LT(3,KC_SPC)',
      title: 'Hold = Layer 3, Tap = Space',
      shortName: 'Spc Fn3',
    },
  ];

  const menu: IKeycodeMenu = {
    id: 'layers',
    label: 'Layers',
    width: 'label',
    keycodes: [
      {
        name: 'MO',
        code: 'MO(layer)',
        type: 'layer',
        layer: 0,
        title: 'Momentary turn layer on',
      },
      {
        name: 'TG',
        code: 'TG(layer)',
        type: 'layer',
        layer: 0,
        title: 'Toggle layer on/off',
      },
      {
        name: 'TT',
        code: 'TT(layer)',
        type: 'layer',
        layer: 0,
        title:
          "Normally acts like MO unless it's tapped multple times which toggles layer on",
      },
      {
        name: 'OSL',
        code: 'OSL(layer)',
        type: 'layer',
        layer: 0,
        title: 'Switch to layer for one keypress',
      },
      {
        name: 'TO',
        code: 'TO(layer)',
        type: 'layer',
        layer: 0,
        title: 'Turn on layer when pressed',
      },
      {
        name: 'DF',
        code: 'DF(layer)',
        type: 'layer',
        layer: 0,
        title: 'Sets the default layer',
      },
    ],
  };

  // Statically generate layer codes from 0-9 instead of making it an input
  return {
    ...menu,
    keycodes: [
      ...hardCodedKeycodes,
      ...menu.keycodes.flatMap((keycode) => {
        let res: IKeycode[] = [];
        for (let idx = 0; idx < 10; idx++) {
          const newTitle = (keycode.title || '').replace(
            'layer',
            `layer ${idx}`,
          );
          const newCode = keycode.code.replace('layer', `${idx}`);
          const newName = keycode.name + `(${idx})`;
          res = [
            ...res,
            {...keycode, name: newName, title: newTitle, code: newCode},
          ];
        }
        return res;
      }),
    ],
  };
}

function generateMacros(numMacros: number = 16): IKeycode[] {
  let res: IKeycode[] = [];
  for (let idx = 0; idx < numMacros; idx++) {
    const newName = `M${idx}`;
    const newCode = `MACRO(${idx})`;
    const newTitle = `Macro ${idx}`;
    res = [...res, {name: newName, title: newTitle, code: newCode}];
  }
  return res;
}

export function getKeycodes(numMacros = 16): IKeycodeMenu[] {
  return [
    {
      id: 'basic',
      label: 'Basic',
      keycodes: [
        {name: '', code: 'KC_NO', title: 'Nothing'},
        {name: '▽', code: 'KC_TRNS', title: 'Pass-through'},
        // TODO: remove "shortName" when multiline keycap labels are working
        {name: 'Esc', code: 'KC_ESC', keys: 'esc'},
        {name: 'A', code: 'KC_A', keys: 'a'},
        {name: 'B', code: 'KC_B', keys: 'b'},
        {name: 'C', code: 'KC_C', keys: 'c'},
        {name: 'D', code: 'KC_D', keys: 'd'},
        {name: 'E', code: 'KC_E', keys: 'e'},
        {name: 'F', code: 'KC_F', keys: 'f'},
        {name: 'G', code: 'KC_G', keys: 'g'},
        {name: 'H', code: 'KC_H', keys: 'h'},
        {name: 'I', code: 'KC_I', keys: 'i'},
        {name: 'J', code: 'KC_J', keys: 'j'},
        {name: 'K', code: 'KC_K', keys: 'k'},
        {name: 'L', code: 'KC_L', keys: 'l'},
        {name: 'M', code: 'KC_M', keys: 'm'},
        {name: 'N', code: 'KC_N', keys: 'n'},
        {name: 'O', code: 'KC_O', keys: 'o'},
        {name: 'P', code: 'KC_P', keys: 'p'},
        {name: 'Q', code: 'KC_Q', keys: 'q'},
        {name: 'R', code: 'KC_R', keys: 'r'},
        {name: 'S', code: 'KC_S', keys: 's'},
        {name: 'T', code: 'KC_T', keys: 't'},
        {name: 'U', code: 'KC_U', keys: 'u'},
        {name: 'V', code: 'KC_V', keys: 'v'},
        {name: 'W', code: 'KC_W', keys: 'w'},
        {name: 'X', code: 'KC_X', keys: 'x'},
        {name: 'Y', code: 'KC_Y', keys: 'y'},
        {name: 'Z', code: 'KC_Z', keys: 'z'},
        {name: '!\n1', code: 'KC_1', keys: '1'},
        {name: '@\n2', code: 'KC_2', keys: '2'},
        {name: '#\n3', code: 'KC_3', keys: '3'},
        {name: '$\n4', code: 'KC_4', keys: '4'},
        {name: '%\n5', code: 'KC_5', keys: '5'},
        {name: '^\n6', code: 'KC_6', keys: '6'},
        {name: '&\n7', code: 'KC_7', keys: '7'},
        {name: '*\n8', code: 'KC_8', keys: '8'},
        {name: '(\n9', code: 'KC_9', keys: '9'},
        {name: ')\n0', code: 'KC_0', keys: '0'},
        {name: '_\n-', code: 'KC_MINS', keys: '-'},
        {name: '+\n=', code: 'KC_EQL', keys: '='},
        {name: '~\n`', code: 'KC_GRV', keys: '`'},
        {name: '{\n[', code: 'KC_LBRC', keys: '['},
        {name: '}\n]', code: 'KC_RBRC', keys: ']'},
        {name: '|\n\\', code: 'KC_BSLS', keys: '\\', width: 1500},
        {name: ':\n;', code: 'KC_SCLN', keys: ';'},
        {name: '"\n\'', code: 'KC_QUOT', keys: "'"},
        {name: '<\n,', code: 'KC_COMM', keys: ','},
        {name: '>\n.', code: 'KC_DOT', keys: '.'},
        {name: '?\n/', code: 'KC_SLSH', keys: '/'},
        {name: '=', code: 'KC_PEQL', title: 'Keypad ='},
        {name: ',', code: 'KC_PCMM', title: 'Keypad ,'},
        {name: 'F1', code: 'KC_F1'},
        {name: 'F2', code: 'KC_F2'},
        {name: 'F3', code: 'KC_F3'},
        {name: 'F4', code: 'KC_F4'},
        {name: 'F5', code: 'KC_F5'},
        {name: 'F6', code: 'KC_F6'},
        {name: 'F7', code: 'KC_F7'},
        {name: 'F8', code: 'KC_F8'},
        {name: 'F9', code: 'KC_F9'},
        {name: 'F10', code: 'KC_F10'},
        {name: 'F11', code: 'KC_F11'},
        {name: 'F12', code: 'KC_F12'},
        {name: 'F13', code: 'KC_F13'},
        {name: 'F14', code: 'KC_F14'},
        {name: 'F15', code: 'KC_F15'},
        {name: 'F16', code: 'KC_F16'},
        {name: 'F17', code: 'KC_F17'},
        {name: 'F18', code: 'KC_F18'},
        {name: 'F19', code: 'KC_F19'},
        {name: 'F20', code: 'KC_F20'},
        {name: 'F21', code: 'KC_F21'},
        {name: 'F22', code: 'KC_F22'},
        {name: 'F23', code: 'KC_F23'},
        {name: 'F24', code: 'KC_F24'},
        {name: 'Print Screen', code: 'KC_PSCR', shortName: 'Print'},
        {name: 'Scroll Lock', code: 'KC_SLCK', shortName: 'Scroll'},
        {name: 'Pause', code: 'KC_PAUS'},
        {name: 'Tab', code: 'KC_TAB', keys: 'tab', width: 1500},
        {
          name: 'Backspace',
          code: 'KC_BSPC',
          keys: 'backspace',
          width: 2000,
          shortName: 'Bksp',
        },
        {name: 'Insert', code: 'KC_INS', keys: 'insert', shortName: 'Ins'},
        {name: 'Del', code: 'KC_DEL', keys: 'delete'},
        {name: 'Home', code: 'KC_HOME', keys: 'home'},
        {name: 'End', code: 'KC_END', keys: 'end'},
        {name: 'Page Up', code: 'KC_PGUP', keys: 'pageup', shortName: 'PgUp'},
        {
          name: 'Page Down',
          code: 'KC_PGDN',
          keys: 'pagedown',
          shortName: 'PgDn',
        },
        {name: 'Num\nLock', code: 'KC_NLCK', keys: 'num', shortName: 'N.Lck'},
        {name: 'Caps Lock', code: 'KC_CAPS', keys: 'caps_lock', width: 1750},
        {name: 'Enter', code: 'KC_ENT', keys: 'enter', width: 2250},
        {name: '1', code: 'KC_P1', keys: 'num_1', title: 'Numpad 1'},
        {name: '2', code: 'KC_P2', keys: 'num_2', title: 'Numpad 2'},
        {name: '3', code: 'KC_P3', keys: 'num_3', title: 'Numpad 3'},
        {name: '4', code: 'KC_P4', keys: 'num_4', title: 'Numpad 4'},
        {name: '5', code: 'KC_P5', keys: 'num_5', title: 'Numpad 5'},
        {name: '6', code: 'KC_P6', keys: 'num_6', title: 'Numpad 6'},
        {name: '7', code: 'KC_P7', keys: 'num_7', title: 'Numpad 7'},
        {name: '8', code: 'KC_P8', keys: 'num_8', title: 'Numpad 8'},
        {name: '9', code: 'KC_P9', keys: 'num_9', title: 'Numpad 9'},
        {
          name: '0',
          code: 'KC_P0',
          width: 2000,
          keys: 'num_0',
          title: 'Numpad 0',
        },
        {name: '÷', code: 'KC_PSLS', keys: 'num_divide', title: 'Numpad ÷'},
        {name: '×', code: 'KC_PAST', keys: 'num_multiply', title: 'Numpad ×'},
        {name: '-', code: 'KC_PMNS', keys: 'num_subtract', title: 'Numpad -'},
        {name: '+', code: 'KC_PPLS', keys: 'num_add', title: 'Numpad +'},
        {name: '.', code: 'KC_PDOT', keys: 'num_decimal', title: 'Numpad .'},
        {
          name: 'Num\nEnter',
          code: 'KC_PENT',
          shortName: 'N.Ent',
          title: 'Numpad Enter',
        },
        {
          name: 'Left Shift',
          code: 'KC_LSFT',
          keys: 'shift',
          width: 2250,
          shortName: 'LShft',
        },
        {name: 'Right Shift', code: 'KC_RSFT', width: 2750, shortName: 'RShft'},
        {
          name: 'Left Ctrl',
          code: 'KC_LCTL',
          keys: 'ctrl',
          width: 1250,
          shortName: 'LCtl',
        },
        {name: 'Right Ctrl', code: 'KC_RCTL', width: 1250, shortName: 'RCtl'},
        {
          name: 'Left Win',
          code: 'KC_LGUI',
          keys: 'cmd',
          width: 1250,
          shortName: 'LWin',
        },
        {name: 'Right Win', code: 'KC_RGUI', width: 1250, shortName: 'RWin'},
        {
          name: 'Left Alt',
          code: 'KC_LALT',
          keys: 'alt',
          width: 1250,
          shortName: 'LAlt',
        },
        {name: 'Right Alt', code: 'KC_RALT', width: 1250, shortName: 'RAlt'},
        {name: 'Space', code: 'KC_SPC', keys: 'space', width: 6250},
        {name: 'Menu', code: 'KC_APP', width: 1250, shortName: 'RApp'},
        {name: 'Left', code: 'KC_LEFT', keys: 'left', shortName: '←'},
        {name: 'Down', code: 'KC_DOWN', keys: 'down', shortName: '↓'},
        {name: 'Up', code: 'KC_UP', keys: 'up', shortName: '↑'},
        {name: 'Right', code: 'KC_RGHT', keys: 'right', shortName: '→'},
      ],
    },
    {
      id: 'iso_jis',
      label: 'ISO/JIS',
      width: 'label',
      keycodes: [
        {name: 'NUHS', code: 'KC_NUHS', title: 'Non-US # and ~'},
        {name: 'NUBS', code: 'KC_NUBS', title: 'Non-US \\ and |'},
        {name: 'Ro', code: 'KC_RO', title: 'JIS \\ and |'},
        {name: '¥', code: 'KC_JYEN', title: 'JPN Yen'},
        {name: '無変換', code: 'KC_MHEN', title: 'JIS Muhenkan'},
        {name: '漢字', code: 'KC_HANJ', title: 'Hanja'},
        {name: '한영', code: 'KC_HAEN', title: 'HanYeong'},
        {name: '変換', code: 'KC_HENK', title: 'JIS Henkan'},
        {name: 'かな', code: 'KC_KANA', title: 'JIS Katakana/Hiragana'},
      ],
    },
    {
      id: 'modifiers',
      label: 'Modifiers',
      width: 'label',
      keycodes: [
        {name: '~', code: 'S(KC_GRV)', keys: '`', title: 'Shift + `'},
        {name: '!', code: 'S(KC_1)', keys: '!', title: 'Shift + 1'},
        {name: '@', code: 'S(KC_2)', keys: '@', title: 'Shift + 2'},
        {name: '#', code: 'S(KC_3)', keys: '#', title: 'Shift + 3'},
        {name: '$', code: 'S(KC_4)', keys: '$', title: 'Shift + 4'},
        {name: '%', code: 'S(KC_5)', keys: '%', title: 'Shift + 5'},
        {name: '^', code: 'S(KC_6)', keys: '^', title: 'Shift + 6'},
        {name: '&', code: 'S(KC_7)', keys: '&', title: 'Shift + 7'},
        {name: '*', code: 'S(KC_8)', keys: '*', title: 'Shift + 8'},
        {name: '(', code: 'S(KC_9)', keys: '(', title: 'Shift + 9'},
        {name: ')', code: 'S(KC_0)', keys: ')', title: 'Shift + 0'},
        {name: '_', code: 'S(KC_MINS)', keys: '_', title: 'Shift + -'},
        {name: '+', code: 'S(KC_EQL)', keys: '+', title: 'Shift + ='},
        {name: '{', code: 'S(KC_LBRC)', keys: '{', title: 'Shift + ['},
        {name: '}', code: 'S(KC_RBRC)', keys: '}', title: 'Shift + ]'},
        {name: '|', code: 'S(KC_BSLS)', keys: '|', title: 'Shift + \\'},
        {name: ':', code: 'S(KC_SCLN)', keys: ':', title: 'Shift + /'},
        {name: '"', code: 'S(KC_QUOT)', keys: '"', title: "Shift + '"},
        {name: '<', code: 'S(KC_COMM)', keys: '<', title: 'Shift + ,'},
        {name: '>', code: 'S(KC_DOT)', keys: '>', title: 'Shift + .'},
        {name: '?', code: 'S(KC_SLSH)', keys: '?', title: 'Shift + /'},
        {
          name: 'Esc `',
          code: 'KC_GESC',
          title: 'Esc normally, but ` when Shift or Win is pressed',
        },
        {
          name: 'LS (',
          code: 'KC_LSPO',
          title: 'Left Shift when held, ( when tapped',
        },
        {
          name: 'RS )',
          code: 'KC_RSPC',
          title: 'Right Shift when held, ) when tapped',
        },
        {
          name: 'LC (',
          code: 'KC_LCPO',
          title: 'Left Control when held, ( when tapped',
        },
        {
          name: 'RC )',
          code: 'KC_RCPC',
          title: 'Right Control when held, ) when tapped',
        },
        {
          name: 'LA (',
          code: 'KC_LAPO',
          title: 'Left Alt when held, ( when tapped',
        },
        {
          name: 'RA )',
          code: 'KC_RAPC',
          title: 'Right Alt when held, ) when tapped',
        },
        {
          name: 'SftEnt',
          code: 'KC_SFTENT',
          title: 'Right Shift when held, Enter when tapped',
        },
        {
          name: 'Toggle NKRO',
          code: 'MAGIC_TOGGLE_NKRO',
          shortName: 'NKRO',
          title: 'Toggle NKRO',
        },
        {
          name: 'Swap Ctrl GUI',
          code: 'MAGIC_SWAP_CTL_GUI',
          shortName: 'CG Swap',
          title: 'Swap Ctrl and GUI',
        },
        {
          name: 'Unswap Ctrl GUI',
          code: 'MAGIC_UNSWAP_CTL_GUI',
          shortName: 'CG Unswap',
          title: 'Unswap Ctrl and GUI',
        },
        {
          name: 'Toggle Ctrl GUI',
          code: 'MAGIC_TOGGLE_CTL_GUI',
          shortName: 'CG Togg',
          title: 'Toggle Ctrl and GUI swapped/unswapped',
        },
        {
          name: 'Swap Alt GUI',
          code: 'MAGIC_SWAP_ALT_GUI',
          shortName: 'AG Swap',
          title: 'Swap Alt and GUI',
        },
        {
          name: 'Unswap Alt GUI',
          code: 'MAGIC_UNSWAP_ALT_GUI',
          shortName: 'AG Unswap',
          title: 'Unswap Alt and GUI',
        },
        {
          name: 'Toggle Alt GUI',
          code: 'MAGIC_TOGGLE_ALT_GUI',
          shortName: 'AG Togg',
          title: 'Toggle Alt and GUI swapped/unswapped',
        },
        {
          name: 'Enable GUI',
          code: 'MAGIC_GUI_ON',
          shortName: 'GUI On',
          title: 'Enable GUI keys',
        },
        {
          name: 'Disable GUI',
          code: 'MAGIC_GUI_OFF',
          shortName: 'GUI Off',
          title: 'Disable GUI keys',
        },
        {
          name: 'Toggle GUI',
          code: 'MAGIC_TOGGLE_GUI',
          shortName: 'GUI Togg',
          title: 'Toggle GUI keys enabled/disabled',
        },
        {name: 'Locking Num Lock', code: 'KC_LNUM'},
        {name: 'Locking Caps Lock', code: 'KC_LCAP'},
        {name: 'Locking Scroll Lock', code: 'KC_LSCR'},
        {name: 'NKRO On', code: 'NK_ON', title: 'Enable NKRO'},
        {name: 'NKRO Off', code: 'NK_OFF', title: 'Disable NKRO'},
        {
          name: 'Swap Caps Ctrl',
          code: 'CL_SWAP',
          shortName: 'CL Swap',
          title: 'Swap Caps Lock and Left Ctrl',
        },
        {
          name: 'Unswap Caps Ctrl',
          code: 'CL_NORM',
          shortName: 'CL Norm',
          title: 'Unswap Caps Lock and Left Ctrl',
        },
        {
          name: 'Toggle Caps Ctrl',
          code: 'CL_TOGG',
          shortName: 'CL Togg',
          title: 'Toggle Caps Lock and Left Ctrl swap',
        },
        {
          name: 'Caps as Ctrl',
          code: 'CL_CTRL',
          shortName: 'Caps Ctl',
          title: 'Treat Caps Lock as Ctrl',
        },
        {
          name: 'Caps as Caps',
          code: 'CL_CAPS',
          shortName: 'Caps Cap',
          title: 'Stop treating Caps Lock as Ctrl',
        },
        {
          name: 'Swap Esc Caps',
          code: 'EC_SWAP',
          shortName: 'EC Swap',
          title: 'Swap Esc and Caps Lock',
        },
        {
          name: 'Unswap Esc Caps',
          code: 'EC_NORM',
          shortName: 'EC Norm',
          title: 'Unswap Esc and Caps Lock',
        },
        {
          name: 'Toggle Esc Caps',
          code: 'EC_TOGG',
          shortName: 'EC Togg',
          title: 'Toggle Esc and Caps Lock swap',
        },
        {
          name: 'Swap Grave Esc',
          code: 'GE_SWAP',
          shortName: 'GE Swap',
          title: 'Swap ` and Esc',
        },
        {
          name: 'Unswap Grave Esc',
          code: 'GE_NORM',
          shortName: 'GE Norm',
          title: 'Unswap ` and Esc',
        },
        {
          name: 'Swap \\ Bksp',
          code: 'BS_SWAP',
          shortName: 'BS Swap',
          title: 'Swap \\ and Backspace',
        },
        {
          name: 'Unswap \\ Bksp',
          code: 'BS_NORM',
          shortName: 'BS Norm',
          title: 'Unswap \\ and Backspace',
        },
        {
          name: 'Toggle \\ Bksp',
          code: 'BS_TOGG',
          shortName: 'BS Togg',
          title: 'Toggle \\ and Backspace swap',
        },
      ],
    },
    {
      id: 'media',
      label: 'Media',
      width: 'label',
      keycodes: [
        {name: 'Vol -', code: 'KC_VOLD', title: 'Volume Down'},
        {name: 'Vol +', code: 'KC_VOLU', title: 'Volume Up'},
        {name: 'Mute', code: 'KC_MUTE', title: 'Mute Audio'},
        {name: 'Play', code: 'KC_MPLY', title: 'Play/Pause'},
        {name: 'Media Stop', code: 'KC_MSTP', title: 'Media Stop'},
        {name: 'Previous', code: 'KC_MPRV', title: 'Media Previous'},
        {name: 'Next', code: 'KC_MNXT', title: 'Media Next'},
        {name: 'Rewind', code: 'KC_MRWD', title: 'Rewind'},
        {name: 'Fast Forward', code: 'KC_MFFD', title: 'Fast Forward'},
        {name: 'Select', code: 'KC_MSEL', title: 'Media Select'},
        {name: 'Eject', code: 'KC_EJCT', title: 'Media Eject'},
        {name: 'Calc', code: 'KC_CALC'},
        {name: 'Mail', code: 'KC_MAIL'},
        {name: 'Help', code: 'KC_HELP'},
        {name: 'Stop', code: 'KC_STOP'},
        {name: 'Alt Erase', code: 'KC_ERAS'},
        {name: 'Again', code: 'KC_AGAIN'},
        {name: 'Menu', code: 'KC_MENU'},
        {name: 'Undo', code: 'KC_UNDO'},
        {name: 'Select', code: 'KC_SELECT'},
        {name: 'Exec', code: 'KC_EXECUTE'},
        {name: 'Cut', code: 'KC_CUT'},
        {name: 'Copy', code: 'KC_COPY'},
        {name: 'Paste', code: 'KC_PASTE'},
        {name: 'Find', code: 'KC_FIND'},
        {name: 'My Comp', code: 'KC_MYCM'},
        {name: 'Home', code: 'KC_WWW_HOME'},
        {name: 'Back', code: 'KC_WWW_BACK'},
        {name: 'Forward', code: 'KC_WWW_FORWARD'},
        {name: 'Stop', code: 'KC_WWW_STOP'},
        {name: 'Refresh', code: 'KC_WWW_REFRESH'},
        {name: 'Favorites', code: 'KC_WWW_FAVORITES'},
        {name: 'Search', code: 'KC_WWW_SEARCH'},
        {
          name: 'Screen +',
          code: 'KC_BRIU',
          shortName: 'Scr +',
          title: 'Screen Brightness Up',
        },
        {
          name: 'Screen -',
          code: 'KC_BRID',
          shortName: 'Scr -',
          title: 'Screen Brightness Down',
        },
        {
          name: 'Mission Control',
          code: 'KC_MCTL',
          shortName: 'Mctl',
          title: 'Open Mission Control (macOS)',
        },
        {
          name: 'Launchpad',
          code: 'KC_LPAD',
          shortName: 'Lpad',
          title: 'Open Launchpad (macOS)',
        },
        {
          name: 'Control Panel',
          code: 'KC_CPNL',
          shortName: 'CPanel',
          title: 'Open Control Panel',
        },
        {
          name: 'Assistant',
          code: 'KC_ASST',
          shortName: 'Asst',
          title: 'Open the voice assistant',
        },
        {
          name: 'KB Mute',
          code: 'KC_KB_MUTE',
          title: 'Mute (keyboard usage page)',
        },
        {
          name: 'KB Vol +',
          code: 'KC_KB_VOLUME_UP',
          title: 'Volume Up (keyboard usage page)',
        },
        {
          name: 'KB Vol -',
          code: 'KC_KB_VOLUME_DOWN',
          title: 'Volume Down (keyboard usage page)',
        },
        {
          name: 'HID Return',
          code: 'KC_RETN',
          title: 'HID Return, separate from Enter',
        },
        {
          name: 'Separator',
          code: 'KC_SEPR',
          shortName: 'Sep',
          title: 'Separator',
        },
      ],
    },
    {
      id: 'mouse',
      label: 'Mouse',
      width: 'label',
      keycodes: [
        {name: 'Mouse ↑', code: 'KC_MS_UP'},
        {name: 'Mouse ↓', code: 'KC_MS_DOWN'},
        {name: 'Mouse ←', code: 'KC_MS_LEFT'},
        {name: 'Mouse →', code: 'KC_MS_RIGHT'},
        {name: 'Mouse Btn1', code: 'KC_MS_BTN1'},
        {name: 'Mouse Btn2', code: 'KC_MS_BTN2'},
        {name: 'Mouse Btn3', code: 'KC_MS_BTN3'},
        {name: 'Mouse Btn4', code: 'KC_MS_BTN4'},
        {name: 'Mouse Btn5', code: 'KC_MS_BTN5'},
        {name: 'Mouse Btn6', code: 'KC_MS_BTN6'},
        {name: 'Mouse Btn7', code: 'KC_MS_BTN7'},
        {name: 'Mouse Btn8', code: 'KC_MS_BTN8'},
        {name: 'Mouse Wh ↑', code: 'KC_MS_WH_UP'},
        {name: 'Mouse Wh ↓', code: 'KC_MS_WH_DOWN'},
        {name: 'Mouse Wh ←', code: 'KC_MS_WH_LEFT'},
        {name: 'Mouse Wh →', code: 'KC_MS_WH_RIGHT'},
        {name: 'Mouse Acc0', code: 'KC_MS_ACCEL0'},
        {name: 'Mouse Acc1', code: 'KC_MS_ACCEL1'},
        {name: 'Mouse Acc2', code: 'KC_MS_ACCEL2'},
      ],
    },
    {
      id: 'wt_lighting',
      label: 'Lighting',
      width: 'label',
      keycodes: [
        {
          name: 'Bright -',
          code: 'BR_DEC',
          title: 'Brightness -',
          shortName: 'BR -',
        },
        {
          name: 'Bright +',
          code: 'BR_INC',
          title: 'Brightness +',
          shortName: 'BR +',
        },
        {
          name: 'Effect -',
          code: 'EF_DEC',
          title: 'Effect -',
          shortName: 'EF -',
        },
        {
          name: 'Effect +',
          code: 'EF_INC',
          title: 'Effect +',
          shortName: 'EF +',
        },
        {
          name: 'Effect Speed -',
          code: 'ES_DEC',
          title: 'Effect Speed -',
          shortName: 'ES -',
        },
        {
          name: 'Effect Speed +',
          code: 'ES_INC',
          title: 'Effect Speed +',
          shortName: 'ES +',
        },
        {
          name: 'Color1 Hue -',
          code: 'H1_DEC',
          title: 'Color1 Hue -',
          shortName: 'H1 -',
        },
        {
          name: 'Color1 Hue +',
          code: 'H1_INC',
          title: 'Color1 Hue +',
          shortName: 'H1 +',
        },
        {
          name: 'Color2 Hue -',
          code: 'H2_DEC',
          title: 'Color2 Hue -',
          shortName: 'H2 -',
        },
        {
          name: 'Color2 Hue +',
          code: 'H2_INC',
          title: 'Color2 Hue +',
          shortName: 'H2 +',
        },
        {
          name: 'Color1 Sat -',
          code: 'S1_DEC',
          title: 'Color1 Sat -',
          shortName: 'S1 -',
        },
        {
          name: 'Color1 Sat +',
          code: 'S1_INC',
          title: 'Color1 Sat +',
          shortName: 'S1 +',
        },
        {
          name: 'Color2 Sat -',
          code: 'S2_DEC',
          title: 'Color2 Sat -',
          shortName: 'S2 -',
        },
        {
          name: 'Color2 Sat +',
          code: 'S2_INC',
          title: 'Color2 Sat +',
          shortName: 'S2 +',
        },
      ],
    },
    /* These are for controlling the original backlighting and bottom RGB. */
    {
      id: 'qmk_lighting',
      label: 'Lighting',
      width: 'label',
      keycodes: [
        ...qmkBacklightKeycodes,
        ...legacyRGBKeycodes,
        ...qmkRGBLightKeycodes,
        ...qmkRGBMatrixKeycodes,
      ],
    },
    {
      id: 'macro',
      label: 'Macro',
      width: 'label',
      keycodes: generateMacros(numMacros),
    },
    buildLayerMenu(),
    {
      id: 'special',
      label: 'Special',
      width: 'label',
      keycodes: [
        {name: 'Reset', code: 'RESET', title: 'Reset the keyboard'},
        {name: 'Debug', code: 'DEBUG', title: 'Toggle debug mode'},
        {name: 'Power', code: 'KC_PWR'},
        {name: 'Power OSX', code: 'KC_POWER'},
        {name: 'Sleep', code: 'KC_SLEP'},
        {name: 'Wake', code: 'KC_WAKE'},
        {name: 'Audio On', code: 'AU_ON'},
        {name: 'Audio Off', code: 'AU_OFF'},
        {name: 'Audio Toggle', code: 'AU_TOG'},
        {name: 'Clicky Toggle', code: 'CLICKY_TOGGLE'},
        {name: 'Clicky Enable', code: 'CLICKY_ENABLE'},
        {name: 'Clicky Disable', code: 'CLICKY_DISABLE'},
        {name: 'Clicky Up', code: 'CLICKY_UP'},
        {name: 'Clicky Down', code: 'CLICKY_DOWN'},
        {name: 'Clicky Reset', code: 'CLICKY_RESET'},
        {name: 'Music On', code: 'MU_ON'},
        {name: 'Music Off', code: 'MU_OFF'},
        {name: 'Music Toggle', code: 'MU_TOG'},
        {name: 'Music Mode', code: 'MU_MOD'},
        {name: 'Audio Next', code: 'AU_NEXT', title: 'Next audio voice'},
        {name: 'Audio Prev', code: 'AU_PREV', title: 'Previous audio voice'},
        {name: 'Reboot', code: 'QK_RBT', title: 'Reboot the keyboard'},
        {
          name: 'Make',
          code: 'QK_MAKE',
          title: 'Type the qmk compile command for this keyboard',
        },
        {
          name: 'Caps Word',
          code: 'CW_TOGG',
          shortName: 'CapsWrd',
          title: 'Toggle Caps Word',
        },
        {name: 'Repeat', code: 'QK_REP', title: 'Repeat the last key'},
        {
          name: 'Alt Repeat',
          code: 'QK_AREP',
          shortName: 'AltRep',
          title: 'Alternate repeat of the last key',
        },
        {
          name: 'Layer Lock',
          code: 'QK_LLCK',
          shortName: 'LyrLock',
          title: 'Lock the current layer',
        },
        {name: 'Leader', code: 'QK_LEAD', title: 'Start a leader sequence'},
        {
          name: 'Key Lock',
          code: 'QK_LOCK',
          shortName: 'KeyLock',
          title: 'Hold down the next key pressed',
        },
        {
          name: 'One Shot On',
          code: 'OS_ON',
          shortName: 'OS On',
          title: 'Enable one shot keys',
        },
        {
          name: 'One Shot Off',
          code: 'OS_OFF',
          shortName: 'OS Off',
          title: 'Disable one shot keys',
        },
        {
          name: 'One Shot Toggle',
          code: 'OS_TOGG',
          shortName: 'OS Togg',
          title: 'Toggle one shot keys',
        },
        {
          name: 'Key Override On',
          code: 'KO_ON',
          shortName: 'KO On',
          title: 'Enable key overrides',
        },
        {
          name: 'Key Override Off',
          code: 'KO_OFF',
          shortName: 'KO Off',
          title: 'Disable key overrides',
        },
        {
          name: 'Key Override Toggle',
          code: 'KO_TOGG',
          shortName: 'KO Togg',
          title: 'Toggle key overrides',
        },
        {
          name: 'Autocorrect On',
          code: 'AC_ON',
          shortName: 'AC On',
          title: 'Enable autocorrect',
        },
        {
          name: 'Autocorrect Off',
          code: 'AC_OFF',
          shortName: 'AC Off',
          title: 'Disable autocorrect',
        },
        {
          name: 'Autocorrect Toggle',
          code: 'AC_TOGG',
          shortName: 'AC Togg',
          title: 'Toggle autocorrect',
        },
        {
          name: 'Secure Lock',
          code: 'SE_LOCK',
          shortName: 'SecLock',
          title: 'Lock the keyboard secure state',
        },
        {
          name: 'Secure Unlock',
          code: 'SE_UNLK',
          shortName: 'SecUnlk',
          title: 'Start the secure unlock sequence',
        },
        {
          name: 'Secure Toggle',
          code: 'SE_TOGG',
          shortName: 'SecTogg',
          title: 'Toggle the secure state',
        },
        {
          name: 'Secure Request',
          code: 'SE_REQ',
          shortName: 'SecReq',
          title: 'Request the secure unlock sequence',
        },
        {
          name: 'Tap Term Print',
          code: 'DT_PRNT',
          shortName: 'DT Prnt',
          title: 'Type the current tapping term',
        },
        {
          name: 'Tap Term +',
          code: 'DT_UP',
          shortName: 'DT +',
          title: 'Increase the tapping term by 5ms',
        },
        {
          name: 'Tap Term -',
          code: 'DT_DOWN',
          shortName: 'DT -',
          title: 'Decrease the tapping term by 5ms',
        },
        {
          name: 'Unicode Next',
          code: 'UC_NEXT',
          shortName: 'UC Next',
          title: 'Cycle to the next Unicode input mode',
        },
        {
          name: 'Unicode Prev',
          code: 'UC_PREV',
          shortName: 'UC Prev',
          title: 'Cycle to the previous Unicode input mode',
        },
        {
          name: 'Unicode macOS',
          code: 'UC_MAC',
          shortName: 'UC Mac',
          title: 'Unicode input mode: macOS',
        },
        {
          name: 'Unicode Linux',
          code: 'UC_LINX',
          shortName: 'UC Linx',
          title: 'Unicode input mode: Linux',
        },
        {
          name: 'Unicode Windows',
          code: 'UC_WIN',
          shortName: 'UC Win',
          title: 'Unicode input mode: Windows',
        },
        {
          name: 'Unicode BSD',
          code: 'UC_BSD',
          shortName: 'UC BSD',
          title: 'Unicode input mode: BSD',
        },
        {
          name: 'Unicode WinCompose',
          code: 'UC_WINC',
          shortName: 'UC WinC',
          title: 'Unicode input mode: WinCompose',
        },
        {
          name: 'Unicode Emacs',
          code: 'UC_EMAC',
          shortName: 'UC Emac',
          title: 'Unicode input mode: Emacs',
        },
        {
          name: 'Swap Hands Toggle',
          code: 'SH_TOGG',
          shortName: 'SH Togg',
          title: 'Toggle swap hands',
        },
        {
          name: 'Swap Hands Tap Toggle',
          code: 'SH_TT',
          shortName: 'SH TT',
          title: 'Momentary swap when held, toggle when tapped',
        },
        {
          name: 'Swap Hands Hold On',
          code: 'SH_MON',
          shortName: 'SH MOn',
          title: 'Swap hands while held',
        },
        {
          name: 'Swap Hands Hold Off',
          code: 'SH_MOFF',
          shortName: 'SH MOff',
          title: 'Unswap hands while held',
        },
        {
          name: 'Swap Hands On',
          code: 'SH_ON',
          shortName: 'SH On',
          title: 'Turn swap hands on',
        },
        {
          name: 'Swap Hands Off',
          code: 'SH_OFF',
          shortName: 'SH Off',
          title: 'Turn swap hands off',
        },
        {
          name: 'Swap Hands One Shot',
          code: 'SH_OS',
          shortName: 'SH OS',
          title: 'Swap hands for the next key',
        },
        {
          name: 'Output Auto',
          code: 'OU_AUTO',
          shortName: 'OU Auto',
          title: 'Select the output automatically',
        },
        {
          name: 'Output Next',
          code: 'OU_NEXT',
          shortName: 'OU Next',
          title: 'Cycle to the next output',
        },
        {
          name: 'Output Prev',
          code: 'OU_PREV',
          shortName: 'OU Prev',
          title: 'Cycle to the previous output',
        },
        {
          name: 'Output None',
          code: 'OU_NONE',
          shortName: 'OU None',
          title: 'Disable all outputs',
        },
        {
          name: 'Output USB',
          code: 'OU_USB',
          shortName: 'OU USB',
          title: 'Output over USB',
        },
        {
          name: 'Output 2.4GHz',
          code: 'OU_2P4G',
          shortName: 'OU 2.4G',
          title: 'Output over 2.4GHz',
        },
        {
          name: 'Output Bluetooth',
          code: 'OU_BT',
          shortName: 'OU BT',
          title: 'Output over Bluetooth',
        },
        {name: 'BT Next', code: 'BT_NEXT', title: 'Next Bluetooth profile'},
        {name: 'BT Prev', code: 'BT_PREV', title: 'Previous Bluetooth profile'},
        {
          name: 'BT Unpair',
          code: 'BT_UNPR',
          title: 'Unpair the current Bluetooth profile',
        },
        {
          name: 'BT Profile 1',
          code: 'BT_PRF1',
          shortName: 'BT Prf1',
          title: 'Bluetooth profile 1',
        },
        {
          name: 'BT Profile 2',
          code: 'BT_PRF2',
          shortName: 'BT Prf2',
          title: 'Bluetooth profile 2',
        },
        {
          name: 'BT Profile 3',
          code: 'BT_PRF3',
          shortName: 'BT Prf3',
          title: 'Bluetooth profile 3',
        },
        {
          name: 'BT Profile 4',
          code: 'BT_PRF4',
          shortName: 'BT Prf4',
          title: 'Bluetooth profile 4',
        },
        {
          name: 'BT Profile 5',
          code: 'BT_PRF5',
          shortName: 'BT Prf5',
          title: 'Bluetooth profile 5',
        },
      ],
    },
    /*
     These custom keycodes always exist and should be filtered out if necessary
     Name and Title should be replaced with the correct ones from the keyboard json
    */
    {
      id: 'custom',
      label: 'Custom',
      width: 'label',
      keycodes: [
        {name: 'CUSTOM(0)', code: 'CUSTOM(0)', title: 'Custom Keycode 0'},
        {name: 'CUSTOM(1)', code: 'CUSTOM(1)', title: 'Custom Keycode 1'},
        {name: 'CUSTOM(2)', code: 'CUSTOM(2)', title: 'Custom Keycode 2'},
        {name: 'CUSTOM(3)', code: 'CUSTOM(3)', title: 'Custom Keycode 3'},
        {name: 'CUSTOM(4)', code: 'CUSTOM(4)', title: 'Custom Keycode 4'},
        {name: 'CUSTOM(5)', code: 'CUSTOM(5)', title: 'Custom Keycode 5'},
        {name: 'CUSTOM(6)', code: 'CUSTOM(6)', title: 'Custom Keycode 6'},
        {name: 'CUSTOM(7)', code: 'CUSTOM(7)', title: 'Custom Keycode 7'},
        {name: 'CUSTOM(8)', code: 'CUSTOM(8)', title: 'Custom Keycode 8'},
        {name: 'CUSTOM(9)', code: 'CUSTOM(9)', title: 'Custom Keycode 9'},
        {name: 'CUSTOM(10)', code: 'CUSTOM(10)', title: 'Custom Keycode 10'},
        {name: 'CUSTOM(11)', code: 'CUSTOM(11)', title: 'Custom Keycode 11'},
        {name: 'CUSTOM(12)', code: 'CUSTOM(12)', title: 'Custom Keycode 12'},
        {name: 'CUSTOM(13)', code: 'CUSTOM(13)', title: 'Custom Keycode 13'},
        {name: 'CUSTOM(14)', code: 'CUSTOM(14)', title: 'Custom Keycode 14'},
        {name: 'CUSTOM(15)', code: 'CUSTOM(15)', title: 'Custom Keycode 15'},
      ],
    },
  ];
}

export const categoriesForKeycodeModule = (
  keycodeModule: BuiltInKeycodeModule | 'default',
) =>
  ({
    default: [
      'basic',
      'iso_jis',
      'modifiers',
      'media',
      'mouse',
      'macro',
      'layers',
      'special',
    ],
    [BuiltInKeycodeModule.WTLighting]: ['wt_lighting'],
    [BuiltInKeycodeModule.QMKLighting]: ['qmk_lighting'],
    [BuiltInKeycodeModule.QMKBacklightKeycodes]: ['qmk_lighting'],
    [BuiltInKeycodeModule.QMKRGBLightKeycodes]: ['qmk_lighting'],
    [BuiltInKeycodeModule.QMKRGBMatrixKeycodes]: ['qmk_lighting'],
    [BuiltInKeycodeModule.QMKBacklightRGBLightKeycodes]: ['qmk_lighting'],
  })[keycodeModule];

export const getQMKLightingKeycodes = (
  definition: VIADefinitionV3 | VIADefinitionV2,
  protocol: number,
): IKeycode[] => {
  if ('lighting' in definition) {
    return [...qmkBacklightKeycodes, ...legacyRGBKeycodes];
  }

  const modules = definition.keycodes ?? [];
  const hasCompatibilityModule = modules.includes(
    BuiltInKeycodeModule.QMKLighting,
  );
  const hasExplicitBacklightRGBLight = modules.includes(
    BuiltInKeycodeModule.QMKBacklightRGBLightKeycodes,
  );
  const hasExplicitBacklight =
    hasExplicitBacklightRGBLight ||
    modules.includes(BuiltInKeycodeModule.QMKBacklightKeycodes);
  const hasExplicitRGBLight =
    hasExplicitBacklightRGBLight ||
    modules.includes(BuiltInKeycodeModule.QMKRGBLightKeycodes);
  const hasExplicitRGBMatrix = modules.includes(
    BuiltInKeycodeModule.QMKRGBMatrixKeycodes,
  );
  const hasExplicitLighting =
    hasExplicitBacklight || hasExplicitRGBLight || hasExplicitRGBMatrix;

  if (protocol <= 12) {
    return [
      ...(hasCompatibilityModule || hasExplicitBacklight
        ? qmkBacklightKeycodes
        : []),
      ...(hasCompatibilityModule ||
      hasExplicitRGBLight ||
      hasExplicitRGBMatrix
        ? legacyRGBKeycodes
        : []),
    ];
  }

  if (hasExplicitLighting) {
    return [
      ...(hasExplicitBacklight ? qmkBacklightKeycodes : []),
      ...(hasExplicitRGBLight ? qmkRGBLightKeycodes : []),
      ...(hasExplicitRGBMatrix ? qmkRGBMatrixKeycodes : []),
    ];
  }

  // qmk_lighting is a compatibility fallback. Only standardized menu IDs are
  // a reliable feature signal; arbitrary custom menus must not be interpreted.
  const menuIds = definition.menus.filter(
    (menu): menu is string => typeof menu === 'string',
  );
  const hasBacklightRGBLightMenu = menuIds.includes('qmk_backlight_rgblight');
  const hasRGBLightMenu =
    hasBacklightRGBLightMenu || menuIds.includes('qmk_rgblight');
  const hasRGBMatrixMenu = menuIds.includes('qmk_rgb_matrix');
  const hasBacklightMenu =
    hasBacklightRGBLightMenu || menuIds.includes('qmk_backlight');
  const hasKnownLightingMenu =
    hasRGBLightMenu || hasRGBMatrixMenu || hasBacklightMenu;

  return [
    ...(hasBacklightMenu ? qmkBacklightKeycodes : []),
    ...(!hasKnownLightingMenu || hasRGBLightMenu ? qmkRGBLightKeycodes : []),
    ...(!hasKnownLightingMenu || hasRGBMatrixMenu ? qmkRGBMatrixKeycodes : []),
  ];
};

export const getKeycodesForKeyboard = (
  definition: VIADefinitionV3 | VIADefinitionV2,
  protocol: number,
) => {
  // v2
  let includeList: string[] = [];
  if ('lighting' in definition) {
    const {keycodes} = getLightingDefinition(definition.lighting);
    includeList = categoriesForKeycodeModule('default').concat(
      keycodes === KeycodeType.None
        ? []
        : keycodes === KeycodeType.QMK
          ? categoriesForKeycodeModule(BuiltInKeycodeModule.QMKLighting)
          : categoriesForKeycodeModule(BuiltInKeycodeModule.WTLighting),
    );
  } else {
    const {keycodes} = definition;
    includeList = keycodes.flatMap(categoriesForKeycodeModule);
  }
  return getKeycodes()
    .flatMap((keycodeMenu) =>
      includeList.includes(keycodeMenu.id)
        ? keycodeMenu.id === 'qmk_lighting'
          ? getQMKLightingKeycodes(definition, protocol)
          : keycodeMenu.keycodes
        : [],
    )
    .sort((a, b) => {
      if (a.code <= b.code) {
        return -1;
      } else {
        return 1;
      }
    });
};
