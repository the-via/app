import {createSelector, createSlice, PayloadAction} from '@reduxjs/toolkit';
import {
  commonMenus,
  isVIADefinitionV2,
  isVIADefinitionV3,
  isVIAMenu,
  DisplayLabel,
  VIAMenu,
} from '@the-via/reader';
import {evalExpr, parseExpr} from '@the-via/pelpi';
import {
  makeCustomMenu,
  makeCustomMenus,
} from 'src/components/panes/configure-panes/custom/menu-generator';
import {
  KeyboardAPI,
  UISyncCustomMenuCommandTarget,
  UISyncRequest,
  UISyncRequestType,
} from 'src/utils/keyboard-api';
import {
  getFlashModeSupport,
  type FlashModeSupport,
  isCustomMenuCommandContent,
} from 'src/utils/custom-menu';
import {
  collectRangeControls,
  decodeRangeValue,
  encodeRangeCommand,
  encodeRangeValue,
  resolveRangeChange,
} from 'src/utils/range-constraints';
import type {CommonMenusMap, ConnectedDevice} from '../types/types';
import {getSelectedDefinition} from './definitionsSlice';
import {
  getIsSelectedDeviceReady,
  getSelectedConnectedDevice,
  getSelectedDevicePath,
  getSelectedKeyboardAPI,
  selectDevice,
} from './devicesSlice';
import type {AppThunk, RootState} from './index';
import {getSelectedFirmwareVersion} from './firmwareSlice';

type CustomMenuData = {
  [commandName: string]: number[] | number[][];
};
type CustomMenuDataMap = {[devicePath: string]: CustomMenuData};

type MenusState = {
  customMenuDataMap: CustomMenuDataMap;
  commonMenusMap: CommonMenusMap;
  showKeyPainter: boolean;
};

type PendingCustomMenuSync = {
  isSyncing: boolean;
  syncAll: boolean;
  ids: Set<string>;
};

const pendingCustomMenuSyncs: Record<string, PendingCustomMenuSync> = {};

const initialState: MenusState = {
  customMenuDataMap: {},
  commonMenusMap: {},
  showKeyPainter: false,
};

const menusSlice = createSlice({
  name: 'menus',
  initialState,
  reducers: {
    updateShowKeyPainter: (state, action: PayloadAction<boolean>) => {
      state.showKeyPainter = action.payload;
    },
    updateSelectedCustomMenuData: (
      state,
      action: PayloadAction<{menuData: CustomMenuData; devicePath: string}>,
    ) => {
      const {devicePath, menuData} = action.payload;
      state.customMenuDataMap[devicePath] = menuData;
    },
    updateCommonMenus: (
      state,
      action: PayloadAction<{commonMenuMap: CommonMenusMap}>,
    ) => {
      const {commonMenuMap} = action.payload;
      state.commonMenusMap = commonMenuMap;
    },
    updateCustomMenuData: (state, action: PayloadAction<CustomMenuDataMap>) => {
      state.customMenuDataMap = {...state.customMenuDataMap, ...action.payload};
    },
  },
  extraReducers: (builder) => {
    builder.addCase(selectDevice, (state, {payload}) => {
      if (payload) delete state.customMenuDataMap[payload.path];
    });
  },
});

export const {
  updateShowKeyPainter,
  updateSelectedCustomMenuData,
  updateCustomMenuData,
} = menusSlice.actions;

export default menusSlice.reducer;

const customMenuCommitTimeouts: Record<number, NodeJS.Timeout> = {};
export const updateCustomMenuValue =
  (command: string, ...rest: number[]): AppThunk =>
  async (dispatch, getState) => {
    const state = getState();
    const connectedDevice = getSelectedConnectedDevice(state);
    if (!connectedDevice) {
      return;
    }

    const menuData = getSelectedCustomMenuData(state);
    const commands = getCustomCommands(state);
    const data = {
      ...menuData,
      [command]: [...rest.slice(commands[command].length)],
    };
    const {path} = connectedDevice;
    dispatch(
      updateSelectedCustomMenuData({
        menuData: data,
        devicePath: path,
      }),
    );

    const api = getSelectedKeyboardAPI(state) as KeyboardAPI;
    api.setCustomMenuValue(...rest.slice(0));

    const channel = rest[0];
    
    // Delete any existing menu commit timeouts
    clearTimeout(customMenuCommitTimeouts[channel]);

    // Create and store timeout for commiting the custom menu
    const customMenuTimeoutMs: number = 250;
    customMenuCommitTimeouts[channel] = setTimeout(() => {
      api.commitCustomMenu(channel);
    }, customMenuTimeoutMs);
  };

export const updateCustomMenuRangeValue =
  (command: string, requestedValue: number): AppThunk =>
  async (dispatch, getState) => {
    const state = getState();
    const connectedDevice = getSelectedConnectedDevice(state);
    const api = getSelectedKeyboardAPI(state) as KeyboardAPI | undefined;
    const menuData = getSelectedCustomMenuData(state);
    const rangeControls = getCustomRangeControls(state);
    const control = rangeControls[command];

    if (!connectedDevice || !api || !menuData || !control) {
      return;
    }

    const logicalValues = Object.entries(rangeControls).reduce<
      Record<string, number>
    >((values, [id, range]) => {
      const rawValue = menuData[id];
      if (Array.isArray(rawValue) && typeof rawValue[0] === 'number') {
        values[id] = decodeRangeValue(rawValue as number[], range.options[1]);
      }
      return values;
    }, {});
    const resolvedValues = resolveRangeChange(
      command,
      requestedValue,
      rangeControls,
      logicalValues,
    );
    const updates = Object.entries(resolvedValues).filter(
      ([id, value]) => logicalValues[id] !== value && rangeControls[id],
    );

    if (!updates.length) {
      return;
    }

    const updatedMenuData = {...menuData};
    updates.forEach(([id, value]) => {
      updatedMenuData[id] = encodeRangeValue(
        value,
        rangeControls[id].options[1],
      );
    });
    dispatch(
      updateSelectedCustomMenuData({
        menuData: updatedMenuData,
        devicePath: connectedDevice.path,
      }),
    );

    const channels = new Set<number>();
    for (const [id, value] of updates) {
      const command = encodeRangeCommand(
        rangeControls[id].content,
        value,
        rangeControls[id].options[1],
      );
      const channel = command[0];
      await api.setCustomMenuValue(...command);
      channels.add(channel);
    }
    for (const channel of channels) {
      await api.commitCustomMenu(channel);
    }
  };

const readCustomMenuValues = async (
  api: KeyboardAPI,
  commands: Record<string, number[]>,
  ids?: string[],
): Promise<CustomMenuData> => {
  const idsToSync = (ids ?? Object.keys(commands)).filter((id) => commands[id]);
  const commandPromises = idsToSync.map((id) => ({
    id,
    promise: api.getCustomMenuValue(commands[id]),
  }));
  const results = await Promise.all(
    commandPromises.map(({promise}) => promise),
  );

  return commandPromises.reduce<CustomMenuData>(
    (res, {id}, idx) => ({
      ...res,
      [id]: results[idx].slice(1),
    }),
    {},
  );
};

const commandMatchesTarget = (
  command: number[],
  target: UISyncCustomMenuCommandTarget,
) => command[0] === target.channelId && command[1] === target.commandId;

const commandMatchesId = (command: number[], commandId: number) =>
  command[1] === commandId;

export const syncCustomMenuValues =
  (ids?: string[]): AppThunk =>
  async (dispatch, getState) => {
    const state = getState();
    const api = getSelectedKeyboardAPI(state) as KeyboardAPI | undefined;
    const connectedDevice = getSelectedConnectedDevice(state);
    const menuData = getSelectedCustomMenuData(state) || {};
    const commands = getCustomCommands(state) as Record<string, number[]>;

    if (!api || !connectedDevice || !commands) {
      return;
    }

    await api.waitForCommandQueueIdle();
    const syncedMenuData = await readCustomMenuValues(api, commands, ids);
    dispatch(
      updateSelectedCustomMenuData({
        devicePath: connectedDevice.path,
        menuData: {
          ...menuData,
          ...syncedMenuData,
        },
      }),
    );
  };

const enqueueCustomMenuSync = (devicePath: string, ids?: string[]) => {
  const pending = (pendingCustomMenuSyncs[devicePath] = pendingCustomMenuSyncs[
    devicePath
  ] || {
    isSyncing: false,
    syncAll: false,
    ids: new Set<string>(),
  });

  if (ids === undefined) {
    pending.syncAll = true;
    pending.ids.clear();
  } else if (!pending.syncAll) {
    ids.forEach((id) => pending.ids.add(id));
  }

  return pending;
};

const runPendingCustomMenuSyncs =
  (devicePath: string): AppThunk =>
  async (dispatch, getState) => {
    const pending = pendingCustomMenuSyncs[devicePath];
    if (!pending || pending.isSyncing) {
      return;
    }

    pending.isSyncing = true;
    try {
      while (pending.syncAll || pending.ids.size) {
        const ids = pending.syncAll ? undefined : Array.from(pending.ids);
        pending.syncAll = false;
        pending.ids.clear();

        await dispatch(syncCustomMenuValues(ids));

        const selectedDevice = getSelectedConnectedDevice(getState());
        if (!selectedDevice || selectedDevice.path !== devicePath) {
          pending.syncAll = false;
          pending.ids.clear();
          break;
        }
      }
    } finally {
      pending.isSyncing = false;
    }
  };

export const syncCustomMenuValuesFromRequest =
  (request: UISyncRequest): AppThunk =>
  async (dispatch, getState) => {
    const connectedDevice = getSelectedConnectedDevice(getState());
    if (!connectedDevice) {
      return;
    }

    if (request.type === UISyncRequestType.CUSTOM_MENU_ALL) {
      enqueueCustomMenuSync(connectedDevice.path);
      await dispatch(runPendingCustomMenuSyncs(connectedDevice.path));
      return;
    }

    const commands = getCustomCommands(getState()) as Record<string, number[]>;
    const ids =
      request.type === UISyncRequestType.CUSTOM_MENU_COMMANDS
        ? Object.entries(commands)
            .filter(([, command]) =>
              request.targets.some((target) =>
                commandMatchesTarget(command, target),
              ),
            )
            .map(([id]) => id)
        : Object.entries(commands)
            .filter(([, command]) =>
              request.commandIds.some((commandId) =>
                commandMatchesId(command, commandId),
              ),
            )
            .map(([id]) => id);

    if (ids.length) {
      enqueueCustomMenuSync(connectedDevice.path, ids);
      await dispatch(runPendingCustomMenuSyncs(connectedDevice.path));
    }
  };

// COMMON MENU IDENTIFIER RESOLVES INTO ACTUAL MODULE
type V3Menu = VIAMenu<DisplayLabel>;

const tryResolveCommonMenu = (id: V3Menu | string): V3Menu | V3Menu[] => {
  // Only convert to menu object if it is found in common menus, else return
  if (typeof id === 'string') {
    return commonMenus[id as keyof typeof commonMenus];
  }
  return id;
};

export const updateV3MenuData =
  (connectedDevice: ConnectedDevice): AppThunk =>
  async (dispatch, getState) => {
    const state = getState();
    if (connectedDevice.path !== getSelectedDevicePath(state)) return;
    const definition = getSelectedDefinition(state);
    const api = getSelectedKeyboardAPI(state) as KeyboardAPI;

    if (!isVIADefinitionV3(definition)) {
      throw new Error('V3 menus are only compatible with V3 VIA definitions.');
    }
    const menus = getV3Menus(state);
    const firmwareVersion = getSelectedFirmwareVersion(state);
    const commands = menus.flatMap((menu) =>
      extractCommands(menu, firmwareVersion),
    );
    const {protocol, path} = connectedDevice;

    if (protocol < 11) {
      return;
    }

    const props: CustomMenuData = Object.fromEntries(
      await Promise.all(
        commands.map(async ([name, ...command]) => {
          const value = await api.getCustomMenuValue(command);
          return [name, value.slice(1)];
        }),
      ),
    );

    const maxLedIndex = Math.max(
      ...definition.layouts.keys.map((key) => key.li ?? -1),
    );
    if (commands.length > 0 && maxLedIndex >= 0) {
      props.__perKeyRGB = await api.getPerKeyRGBMatrix(
        Array.from({length: maxLedIndex + 1}, (_, i) => i),
      );
    }

    if (firmwareVersion !== undefined) {
      props.id_firmware_version = [firmwareVersion];
    }
    dispatch(updateSelectedCustomMenuData({devicePath: path, menuData: props}));
  };

// Returns true if the showIf expression references only id_firmware_version
const isFirmwareOnlyExpr = (showIf: string): boolean => {
  try {
    const {state} = parseExpr(showIf);
    const keys = Object.keys(state);
    return (
      keys.length > 0 && keys.every((key) => key === 'id_firmware_version')
    );
  } catch {
    return false;
  }
};

// TODO: properly type the input and add proper type guards
const extractCommands = (
  menuOrControls: any,
  firmwareVersion?: number,
): any[] => {
  if (typeof menuOrControls === 'string') {
    return [];
  }
  // Prune firmware-gated branches early when firmware version is known
  if (
    firmwareVersion !== undefined &&
    'showIf' in menuOrControls &&
    typeof menuOrControls.showIf === 'string' &&
    isFirmwareOnlyExpr(menuOrControls.showIf) &&
    !evalExpr(menuOrControls.showIf, {id_firmware_version: [firmwareVersion]})
  ) {
    return [];
  }
  return 'type' in menuOrControls
    ? isCustomMenuCommandContent(menuOrControls.content)
      ? [menuOrControls.content]
      : []
    : 'content' in menuOrControls && typeof menuOrControls.content !== 'string'
      ? menuOrControls.content.flatMap((item: any) =>
          extractCommands(item, firmwareVersion),
        )
      : [];
};

export const getCommonMenusDataMap = (state: RootState) =>
  state.menus.commonMenusMap;

export const getShowKeyPainter = (state: RootState) =>
  state.menus.showKeyPainter;

export const getCustomMenuDataMap = (state: RootState) =>
  state.menus.customMenuDataMap;

export const getSelectedCustomMenuData = createSelector(
  getCustomMenuDataMap,
  getSelectedDevicePath,
  (map, path) => path && map[path],
);

export const getV3Menus = createSelector(
  getSelectedDefinition,
  (definition) => {
    if (!definition || !isVIADefinitionV3(definition)) {
      return [];
    }

    // TODO: handle Common menus (built ins in here too?)
    return (definition.menus || [])
      .flatMap(tryResolveCommonMenu)
      .map((menu, idx) =>
        isVIAMenu(menu) ? compileMenu('custom_menu', 3, menu, idx) : menu,
      );
  },
);

export const getSelectedFlashModeSupport = createSelector(
  getV3Menus,
  getSelectedCustomMenuData,
  getSelectedFirmwareVersion,
  getIsSelectedDeviceReady,
  (menus, menuData, version, ready): FlashModeSupport => {
    if (!ready) return {kind: 'loading'};
    const data = menuData && menuData.id_firmware_version?.[0] === version ? menuData : undefined;
    return getFlashModeSupport(menus, data, version);
  },
);

export const getSelectedFlashModeCommand = createSelector(
  getSelectedFlashModeSupport,
  support => support.kind === 'available' ? support.command : undefined,
);

export const getV3MenuComponents = createSelector(
  getSelectedDefinition,
  (definition) => {
    if (!definition || !isVIADefinitionV3(definition)) {
      return [];
    }

    // TODO: handle Common menus (built ins in here too?)
    return (definition.menus || [])
      .flatMap(tryResolveCommonMenu)
      .map((menu: any, idx) =>
        isVIAMenu(menu)
          ? makeCustomMenu(compileMenu('custom_menu', 3, menu, idx), idx)
          : menu,
      ) as ReturnType<typeof makeCustomMenus>;
  },
);

export const getCustomCommands = createSelector(
  getSelectedDefinition,
  getV3Menus,
  getSelectedFirmwareVersion,
  (definition, v3Menus, firmwareVersion) => {
    if (!definition) {
      return [];
    }
    const menus = isVIADefinitionV2(definition)
      ? definition.customMenus
      : v3Menus;

    if (menus === undefined) {
      return [];
    }

    return menus
      .flatMap((menu: any) => extractCommands(menu, firmwareVersion))
      .reduce((p, n) => {
        return {
          ...p,
          [n[0]]: n.slice(1),
        };
      }, {});
  },
);

export const getCustomRangeControls = createSelector(
  getSelectedDefinition,
  getV3Menus,
  (definition, v3Menus) => {
    if (!definition) {
      return {};
    }
    const menus = isVIADefinitionV2(definition)
      ? definition.customMenus || []
      : v3Menus;
    return collectRangeControls(menus);
  },
);

const compileMenu = (partial: string, depth = 0, val: any, idx: number) => {
  return depth === 0
    ? val
    : {
        ...val,
        _id: `${partial}_${idx}`,
        content:
          val.label !== undefined
            ? typeof val.content === 'string'
              ? val.content
              : val.content.map((contentVal: any, contentIdx: number) =>
                  compileMenu(
                    `${partial}_${contentIdx}`,
                    depth - 1,
                    contentVal,
                    idx,
                  ),
                )
            : val.content.map((contentVal: any, contentIdx: number) =>
                compileMenu(`${partial}_${contentIdx}`, depth, contentVal, idx),
              ),
      };
};
