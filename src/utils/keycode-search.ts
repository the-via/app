import type {IKeycode} from './key';

export type SearchEntry = {
  keycode: IKeycode;
  category: string;
  extra?: string;
};

export type SearchResult = SearchEntry & {score: number};

// Also shown in the hover description.
const SYNONYMS: Record<string, string> = {
  KC_NO: 'nothing none blank empty disabled',
  KC_TRNS: 'transparent trans pass through passthrough fallthrough',
  KC_ENT: 'return enter',
  KC_ESC: 'escape',
  KC_BSPC: 'back space backspace erase',
  KC_DEL: 'delete forward',
  KC_SPC: 'space bar spacebar',
  KC_TAB: 'tab',
  KC_GRV: 'grave backtick backquote tilde',
  KC_GESC: 'grave escape esc backtick',
  KC_LGUI: 'gui super windows win command cmd meta',
  KC_RGUI: 'gui super windows win command cmd meta',
  KC_LALT: 'alt option opt',
  KC_RALT: 'alt option opt altgr',
  KC_LCTL: 'control ctrl',
  KC_RCTL: 'control ctrl',
  KC_LSFT: 'shift',
  KC_RSFT: 'shift',
  KC_APP: 'application context menu',
  KC_CAPS: 'caps lock capslock',
  KC_PSCR: 'print screen printscreen prtsc snapshot',
  KC_SLCK: 'scroll lock scrolllock',
  KC_NLCK: 'num lock numlock',
  KC_INS: 'insert',
  KC_PGUP: 'page up pageup',
  KC_PGDN: 'page down pagedown',
  KC_MUTE: 'mute audio sound',
  KC_VOLU: 'volume up louder',
  KC_VOLD: 'volume down quieter',
  KC_MPLY: 'media play pause',
  KC_MNXT: 'next track skip',
  KC_MPRV: 'previous prev track',
  KC_BRIU: 'brightness up screen',
  KC_BRID: 'brightness down screen',
  KC_CALC: 'calculator',
  KC_MYCM: 'my computer explorer finder',
  RESET: 'bootloader boot flash dfu reset',
  QK_RBT: 'restart reboot',
  CW_TOGG: 'caps word capsword',
  QK_LLCK: 'layer lock',
  OU_BT: 'bluetooth wireless',
  OU_2P4G: 'wireless dongle 2.4ghz',
  OU_USB: 'usb wired cable',
};

const words = (value: string) =>
  value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

// Also splits letters from digits: "btn3" -> btn, 3.
const isHex = (word: string) => /^0x[0-9a-f]*$/.test(word);

// Hex values only match queries starting with 0x.
const scoreHex = (token: string, hexWords: string[]) => {
  if (!isHex(token)) return -1;
  if (hexWords.includes(token)) return 12;
  if (hexWords.some((word) => word.startsWith(token))) return 8;
  return -1;
};

const searchableWords = (value: string) =>
  words(value)
    .filter((word) => !isHex(word))
    .flatMap((word) => {
      const parts = word.match(/\p{N}+|[^\p{N}]+/gu) ?? [];
      return parts.length > 1 ? [word, ...parts] : [word];
    });

// One wrong or swapped letter; never for words with digits.
const isTypo = (token: string, word: string) => {
  if (word.length !== token.length || /\p{N}/u.test(token)) return false;
  const different = [...token].filter((letter, i) => letter !== word[i]);
  if (different.length === 1) return true;
  for (let i = 0; i + 1 < token.length; i++) {
    const swapped =
      token.slice(0, i) + token[i + 1] + token[i] + token.slice(i + 2);
    if (swapped === word) return true;
  }
  return false;
};

// "f1" must not match "f10".
const endsCleanly = (token: string, word: string, at: number) =>
  !/\p{N}$/u.test(token) || !/\p{N}/u.test(word[at + token.length] ?? '');

const scoreToken = (token: string, haystack: string[]) => {
  if (haystack.includes(token)) return 12;
  // Numbers match whole numbers only.
  if (/^\p{N}+$/u.test(token)) return -1;
  if (
    haystack.some(
      (word) => word.startsWith(token) && endsCleanly(token, word, 0),
    )
  )
    return 8;
  if (
    token.length >= 3 &&
    haystack.some((word) => {
      const at = word.indexOf(token);
      return at >= 0 && endsCleanly(token, word, at);
    })
  )
    return 4;
  if (token.length >= 4 && haystack.some((word) => isTypo(token, word)))
    return 2;
  return -1;
};

const scoreSynonym = (token: string, synonyms: string[]) => {
  if (synonyms.includes(token)) return 12;
  if (synonyms.some((word) => word.startsWith(token))) return 8;
  return -1;
};

export const getSynonyms = (keycode: IKeycode): string[] => {
  const visible = new Set(
    words([keycode.name, keycode.shortName, keycode.title].join(' ')),
  );
  return [...new Set(words(SYNONYMS[keycode.code] ?? ''))].filter(
    (word) => !visible.has(word),
  );
};

const labelLines = ({name, shortName}: IKeycode) =>
  [...name.split('\n'), shortName ?? '']
    .map((line) => line.trim().toLowerCase())
    .filter(Boolean);

// Returns -1 when the entry doesn't match.
export const scoreEntry = (query: string, entry: SearchEntry): number => {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return -1;
  const {keycode} = entry;
  const fullLabel = keycode.name.replace(/\n/g, ' ').trim().toLowerCase();
  const code = keycode.code.toLowerCase();

  if (fullLabel === trimmed || code === trimmed) return 100;

  const tokens = words(trimmed);
  if (!tokens.length) {
    return labelLines(keycode).includes(trimmed) ? 50 : -1;
  }

  const haystack = searchableWords(
    [
      keycode.name,
      keycode.shortName,
      keycode.title,
      keycode.code,
      entry.category,
      entry.extra,
    ]
      .filter(Boolean)
      .join(' '),
  );
  const synonyms = words(SYNONYMS[keycode.code] ?? '');
  const hexWords = words(entry.extra ?? '').filter(isHex);
  const bonus = labelLines(keycode).includes(trimmed) ? 20 : 0;

  let total = 0;
  for (const token of tokens) {
    const score = Math.max(
      scoreToken(token, haystack),
      scoreSynonym(token, synonyms),
      scoreHex(token, hexWords),
    );
    if (score < 0) return -1;
    total += score;
  }
  return total + bonus;
};

// Usable keys first, then by score, then tab order.
export const searchKeycodes = (
  query: string,
  entries: SearchEntry[],
  isAvailable: (code: string) => boolean = () => true,
): SearchResult[] => {
  const seen = new Set<string>();
  return entries
    .map((entry, index) => ({
      ...entry,
      score: scoreEntry(query, entry),
      index,
      available: isAvailable(entry.keycode.code),
    }))
    .filter(({score, keycode}) => {
      if (score < 0 || seen.has(keycode.code)) return false;
      seen.add(keycode.code);
      return true;
    })
    .sort(
      (a, b) =>
        Number(b.available) - Number(a.available) ||
        b.score - a.score ||
        a.index - b.index,
    )
    .map(({index, available, ...result}) => result);
};

export const looksLikeExpression = (query: string) =>
  /^[a-z_][a-z0-9_]*\s*\(.*\)$/i.test(query.trim());
