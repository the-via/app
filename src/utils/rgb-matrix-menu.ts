import {commonMenus} from '@the-via/reader';

// Protocol 13 firmware is assumed to be built with every RGB Matrix effect QMK
// has, older firmware with the list in @the-via/reader.
const FULL_EFFECTS_PROTOCOL = 13;

const EFFECT_ID = 'id_qmk_rgb_matrix_effect';
const COLOR_ID = 'id_qmk_rgb_matrix_color';

// The index is the value sent to the firmware, so the order must match QMK's
// quantum/rgb_matrix/animations/rgb_matrix_effects.inc
export const rgbMatrixEffects = [
  'All Off',
  'Solid Color',
  'Alphas Mods',
  'Gradient Up/Down',
  'Gradient Left/Right',
  'Breathing',
  'Band Sat.',
  'Band Val.',
  'Pinwheel Sat.',
  'Pinwheel Val.',
  'Spiral Sat.',
  'Spiral Val.',
  'Cycle All',
  'Cycle Left/Right',
  'Cycle Up/Down',
  'Rainbow Moving Chevron',
  'Cycle Out/In',
  'Cycle Out/In Dual',
  'Cycle Pinwheel',
  'Cycle Spiral',
  'Dual Beacon',
  'Rainbow Beacon',
  'Rainbow Pinwheels',
  'Flower Blooming',
  'Raindrops',
  'Jellybean Raindrops',
  'Hue Breathing',
  'Hue Pendulum',
  'Hue Wave',
  'Pixel Rain',
  'Pixel Flow',
  'Pixel Fractal',
  'Typing Heatmap',
  'Digital Rain',
  'Solid Reactive Simple',
  'Solid Reactive',
  'Solid Reactive Wide',
  'Solid Reactive Multi Wide',
  'Solid Reactive Cross',
  'Solid Reactive Multi Cross',
  'Solid Reactive Nexus',
  'Solid Reactive Multi Nexus',
  'Splash',
  'Multi Splash',
  'Solid Splash',
  'Solid Multi Splash',
  'Starlight Smooth',
  'Starlight',
  'Starlight Dual Sat.',
  'Starlight Dual Hue',
  'Riverflow',
];

const effectsWithoutColor = [
  'All Off',
  'Jellybean Raindrops',
  'Pixel Rain',
  'Pixel Flow',
  'Digital Rain',
];

const colorShowIf = effectsWithoutColor
  .map((effect) => `{${EFFECT_ID}} != ${rgbMatrixEffects.indexOf(effect)}`)
  .join(' && ');

const withFullEffects = (item: any): any => {
  if (!Array.isArray(item.content)) {
    return item;
  }
  switch (item.content[0]) {
    case EFFECT_ID:
      return {...item, options: rgbMatrixEffects};
    case COLOR_ID:
      return {...item, showIf: colorShowIf};
    default:
      return 'type' in item
        ? item
        : {...item, content: item.content.map(withFullEffects)};
  }
};

const fullRGBMatrixMenu: typeof commonMenus.qmk_rgb_matrix =
  commonMenus.qmk_rgb_matrix.map(withFullEffects);

export const getCommonMenu = (id: string, protocol: number) =>
  id === 'qmk_rgb_matrix' && protocol >= FULL_EFFECTS_PROTOCOL
    ? fullRGBMatrixMenu
    : commonMenus[id as keyof typeof commonMenus];
