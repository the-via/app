import {evalAST, parseExpr} from '@the-via/pelpi';

export const isCustomMenuCommandContent = (
  content: unknown,
): content is [string, number, number, ...number[]] =>
  Array.isArray(content) &&
  content.length >= 3 &&
  typeof content[0] === 'string' &&
  content.slice(1).every((value) => typeof value === 'number');

type MenuData = Record<string, number[] | number[][]>;

function* flashButtons(
  menus: readonly unknown[],
  parents: string[] = [],
): Generator<{command: number[]; guards: string[]}> {
  for (const menu of menus) {
    if (!menu || typeof menu !== 'object' || !('content' in menu)) continue;
    const {content} = menu;
    if (!Array.isArray(content)) continue;
    if ('showIf' in menu && typeof menu.showIf !== 'string') continue;
    const guards =
      'showIf' in menu ? [...parents, menu.showIf as string] : parents;
    if (!('type' in menu)) {
      yield* flashButtons(content, guards);
      continue;
    }
    if (
      menu.type !== 'button' ||
      !isCustomMenuCommandContent(content) ||
      (content[0] !== 'id_flash_mode' &&
        !(
          'label' in menu &&
          typeof menu.label === 'string' &&
          /bootloader|flash/i.test(menu.label)
        ))
    )
      continue;
    const [, ...address] = content;
    const options = 'options' in menu ? menu.options : [1];
    if (!Array.isArray(options)) continue;
    const command = [...address, options[0]];
    if (command.every((b) => Number.isInteger(b) && b >= 0 && b <= 255))
      yield {command, guards};
  }
}

export type FlashModeSupport =
  | {kind: 'available'; command: number[]}
  | {kind: 'version'; condition: string}
  | {kind: 'unsupported' | 'hidden' | 'unread' | 'loading'};

export function getFlashModeSupport(
  menus: readonly unknown[],
  data: MenuData | undefined,
  version?: number,
): FlashModeSupport {
  const conditions = new Set<string>();
  let found = false;
  const values =
    data ?? (version === undefined ? {} : {id_firmware_version: [version]});
  for (const {command, guards} of flashButtons(menus)) {
    found = true;
    const requiredGuards: string[] = [];
    let blockedByVersion = false;
    let blockedByOther = false;
    let invalid = false;
    for (const guard of guards) {
      try {
        const {ast, state} = parseExpr(guard);
        const checksVersion = 'id_firmware_version' in state;
        const known = Object.keys(state).every(
          (key) => values[key]?.[state[key] || 0] !== undefined,
        );
        const passes = known && evalAST(ast, values);
        if (checksVersion || !passes) requiredGuards.push(guard);
        if (!passes) {
          if (checksVersion) blockedByVersion = true;
          else blockedByOther = true;
        }
      } catch {
        invalid = true;
        break;
      }
    }
    if (invalid) continue;
    if (!blockedByVersion) {
      if (data && !blockedByOther) return {kind: 'available', command};
    } else {
      conditions.add(
        requiredGuards.length === 1
          ? requiredGuards[0]
          : requiredGuards.map((g) => '(' + g + ')').join(' && '),
      );
    }
  }
  if (conditions.size) {
    const rules = [...conditions];
    return {
      kind: 'version',
      condition:
        rules.length === 1
          ? rules[0]
          : rules.map((g) => '(' + g + ')').join(' || '),
    };
  }
  if (!found) return {kind: 'unsupported'};
  return {kind: data ? 'hidden' : 'unread'};
}
