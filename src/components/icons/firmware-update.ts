import type {IconDefinition} from '@fortawesome/fontawesome-svg-core';

export const firmwareUpdateIcon: IconDefinition = {
  prefix: 'fas',
  iconName: 'microchip',
  icon: [
    32,
    32,
    [],
    '',
    [
      // Open the top edge of the package where the arrow enters.
      'M11 7H8a3 3 0 0 0-3 3v14a3 3 0 0 0 3 3h16a3 3 0 0 0 3-3V10a3 3 0 0 0-3-3h-3v3h3v14H8V10h3z',
      'M7 4h3v3H7z M22 4h3v3h-3z',
      'M1 11h4v3H1z M1 16h4v3H1z M1 21h4v3H1z',
      'M27 11h4v3h-4z M27 16h4v3h-4z M27 21h4v3h-4z',
      'M8 27h3v4H8z M14.5 27h3v4h-3z M21 27h3v4h-3z',
      'M14 1h4v13l3-3 2 2-7 7-7-7 2-2 3 3z',
    ].join(' '),
  ],
};
