import {
  CSSProperties,
  FC,
  KeyboardEvent,
  useState,
  useEffect,
  useMemo,
} from 'react';
import styled from 'styled-components';
import {Button} from '../../inputs/button';
import {KeycodeModal} from '../../inputs/custom-keycode-modal';
import {title, component} from '../../icons/keyboard';
import * as EncoderPane from './encoder';
import {
  keycodeInMaster,
  getByteForCode,
  getKeycodes,
  getOtherMenu,
  IKeycode,
  IKeycodeMenu,
  categoriesForKeycodeModule,
  getQMKLightingKeycodes,
} from '../../../utils/key';
import {ErrorMessage} from '../../styled';
import {
  KeycodeType,
  getLightingDefinition,
  isVIADefinitionV3,
  isVIADefinitionV2,
  VIADefinitionV3,
} from '@the-via/reader';
import {OverflowCell, SubmenuOverflowCell, SubmenuRow} from '../grid';
import {useAppDispatch, useAppSelector} from 'src/store/hooks';
import {
  getBasicKeyToByte,
  getSelectedDefinition,
  getSelectedKeyDefinitions,
} from 'src/store/definitionsSlice';
import {getSelectedConnectedDevice} from 'src/store/devicesSlice';
import {
  getSelectedKey,
  getSelectedKeymap,
  updateKey as updateKeyAction,
  updateSelectedKey,
} from 'src/store/keymapSlice';
import {getMacroCount} from 'src/store/macrosSlice';
import {
  disableGlobalHotKeys,
  enableGlobalHotKeys,
  getDisableFastRemap,
  getHostKeyboardLayout,
} from 'src/store/settingsSlice';
import {keymapExtras} from 'src/utils/keymap-extras';
import {getNextKey} from 'src/utils/keyboard-rendering';
import {BASIC_LAYOUT} from 'src/utils/keycode-layouts';
import {KeycodeLayoutView} from './keycode-layout-view';
import {
  SearchEntry,
  getSynonyms,
  looksLikeExpression,
  searchKeycodes,
} from 'src/utils/keycode-search';
import {useTranslation} from 'react-i18next';
const KeycodeList = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, 56px);
  grid-auto-rows: 56px;
  justify-content: center;
  grid-gap: 8px;
`;

const MenuContainer = styled.div`
  padding: 15px 20px 20px 10px;
`;

const Keycode = styled(Button)<{disabled: boolean}>`
  width: 44px;
  height: 44px;
  line-height: 16px;
  border-radius: 64px;
  font-size: 13px;
  border: 4px solid var(--border_color_icon);
  background: var(--bg_control);
  color: var(--color_label-highlighted);
  margin: 0;
  box-shadow: none;
  position: relative;
  border-radius: 10px;
  &:hover {
    border-color: var(--color_accent);
    transform: translate3d(0, -2px, 0);
  }
  ${(props: any) => props.disabled && `cursor:not-allowed;filter:opacity(50%);`}
`;

const KeycodeContent = styled.div`
  text-overflow: ellipsis;
  overflow: hidden;
`;

const CustomKeycode = styled(Button)`
  width: 44px;
  height: 44px;
  line-height: 16px;
  border-radius: 10px;
  font-size: 13px;
  border: 4px solid var(--border_color_icon);
  background: var(--color_accent);
  border-color: var(--color_inside_accent);
  color: var(--color_inside_accent);
  margin: 0;
`;

const SearchBar = styled.div`
  display: flex;
  justify-content: flex-end;
  padding: 8px 12px 0;
`;

const SearchInput = styled.input`
  width: min(220px, 100%);
  box-sizing: border-box;
  padding: 4px 8px;
  font-family: inherit;
  font-weight: inherit;
  font-size: 14px;
  color: var(--color_label-highlighted);
  background: var(--bg_control);
  border: 1px solid var(--border_color_icon);
  border-radius: 6px;
  outline: none;
  &:focus {
    border-color: var(--color_accent);
  }
  &::placeholder {
    color: var(--color_label);
  }
`;

const NoResults = styled.div`
  padding: 12px;
  text-align: center;
  color: var(--color_label);
`;

const KeycodeContainer = styled.div`
  padding: 12px;
  padding-bottom: 30px;
`;

const KeycodeDesc = styled.div`
  position: fixed;
  bottom: 0;
  background: var(--bg_control);
  color: var(--color_label-highlighted);
  box-sizing: border-box;
  transition: opacity 0.4s ease-out;
  height: 25px;
  width: 100%;
  line-height: 14px;
  padding: 5px;
  font-size: 14px;
  opacity: 1;
  pointer-events: none;
  &:empty {
    opacity: 0;
  }
`;

const generateKeycodeCategories = (
  basicKeyToByte: Record<string, number>,
  numMacros: number = 16,
) => getKeycodes(numMacros).concat(getOtherMenu(basicKeyToByte));

const maybeFilter = <M extends Function>(maybe: boolean, filter: M) =>
  maybe ? () => true : filter;

export const Pane: FC = () => {
  const selectedKey = useAppSelector(getSelectedKey);
  const dispatch = useAppDispatch();
  const keys = useAppSelector(getSelectedKeyDefinitions);
  useEffect(
    () => () => {
      dispatch(updateSelectedKey(null));
    },
    [],
  ); // componentWillUnmount equiv

  if (selectedKey !== null && keys[selectedKey].ei !== undefined) {
    return <EncoderPane.Pane />;
  }
  return <KeycodePane />;
};

export const KeycodePane: FC = () => {
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const macros = useAppSelector((state: any) => state.macros);
  const selectedDefinition = useAppSelector(getSelectedDefinition);
  const selectedDevice = useAppSelector(getSelectedConnectedDevice);
  const matrixKeycodes = useAppSelector(getSelectedKeymap);
  const selectedKey = useAppSelector(getSelectedKey);
  const disableFastRemap = useAppSelector(getDisableFastRemap);
  const selectedKeyDefinitions = useAppSelector(getSelectedKeyDefinitions);
  const {basicKeyToByte} = useAppSelector(getBasicKeyToByte);
  const macroCount = useAppSelector(getMacroCount);
  const hostKeyboardLayout = useAppSelector(getHostKeyboardLayout);
  const keycodeLUT = keymapExtras[hostKeyboardLayout]?.keycodeLUT;

  const KeycodeCategories = useMemo(
    () =>
      generateKeycodeCategories(basicKeyToByte, macroCount).map((category) =>
        category.id === 'qmk_lighting' && selectedDefinition && selectedDevice
          ? {
              ...category,
              keycodes: getQMKLightingKeycodes(
                selectedDefinition,
                selectedDevice.protocol,
              ),
            }
          : category,
      ),
    [basicKeyToByte, macroCount, selectedDefinition, selectedDevice],
  );

  // TODO: improve typing so we can get rid of this
  if (!selectedDefinition || !selectedDevice || !matrixKeycodes) {
    return null;
  }

  const [selectedCategory, setSelectedCategory] = useState(
    KeycodeCategories[0].id,
  );
  const [mouseOverDesc, setMouseOverDesc] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showKeyTextInputModal, setShowKeyTextInputModal] = useState(false);

  const getEnabledMenus = (): IKeycodeMenu[] => {
    if (isVIADefinitionV3(selectedDefinition)) {
      return getEnabledMenusV3(selectedDefinition);
    }
    const {lighting, customKeycodes} = selectedDefinition;
    const {keycodes} = getLightingDefinition(lighting);
    return KeycodeCategories.filter(
      maybeFilter(
        keycodes === KeycodeType.QMK,
        ({id}) => id !== 'qmk_lighting',
      ),
    )
      .filter(
        maybeFilter(keycodes === KeycodeType.WT, ({id}) => id !== 'lighting'),
      )
      .filter(
        maybeFilter(
          typeof customKeycodes !== 'undefined',
          ({id}) => id !== 'custom',
        ),
      );
  };
  const getEnabledMenusV3 = (definition: VIADefinitionV3): IKeycodeMenu[] => {
    const keycodes = ['default' as const, ...(definition.keycodes || [])];
    const allowedKeycodes = keycodes.flatMap((keycodeName) =>
      categoriesForKeycodeModule(keycodeName),
    );
    if ((selectedDefinition.customKeycodes || []).length !== 0) {
      allowedKeycodes.push('custom');
    }
    return KeycodeCategories.filter((category) =>
      allowedKeycodes.includes(category.id),
    );
  };

  const renderMacroError = () => {
    return (
      <ErrorMessage>
        {t(
          'Your current firmware does not support macros. Install the latest firmware for your device.',
        )}
      </ErrorMessage>
    );
  };

  const renderCategories = () => {
    const {t} = useTranslation();
    return (
      <MenuContainer>
        {getEnabledMenus().map(({id, label}) => (
          <SubmenuRow
            $selected={!searchQuery.trim() && id === selectedCategory}
            onClick={() => {
              setSelectedCategory(id);
              setSearchQuery('');
            }}
            key={id}
          >
            {t(label)}
          </SubmenuRow>
        ))}
      </MenuContainer>
    );
  };

  const renderKeyInputModal = () => {
    dispatch(disableGlobalHotKeys());

    return (
      <KeycodeModal
        defaultValue={
          selectedKey !== null ? matrixKeycodes[selectedKey] : undefined
        }
        onExit={() => {
          dispatch(enableGlobalHotKeys());
          setShowKeyTextInputModal(false);
        }}
        onConfirm={(keycode) => {
          dispatch(enableGlobalHotKeys());
          updateKey(keycode);
          setShowKeyTextInputModal(false);
        }}
      />
    );
  };

  const updateKey = (value: number) => {
    if (selectedKey !== null) {
      dispatch(updateKeyAction(selectedKey, value));
      dispatch(
        updateSelectedKey(
          disableFastRemap || !selectedKeyDefinitions
            ? null
            : getNextKey(selectedKey, selectedKeyDefinitions),
        ),
      );
    }
  };

  const handleClick = (code: string, i: number) => {
    if (code == 'text') {
      setShowKeyTextInputModal(true);
    } else {
      return (
        keycodeInMaster(code, basicKeyToByte) &&
        updateKey(getByteForCode(code, basicKeyToByte))
      );
    }
  };

  const renderKeycode = (
    keycode: IKeycode,
    index: number,
    board?: {style: CSSProperties; unit: number; width: number},
  ) => {
    const {code} = keycode;
    const lutEntry = keycodeLUT && code ? keycodeLUT[code] : undefined;
    const useShortName =
      board !== undefined &&
      board.width < 1.5 &&
      keycode.shortName !== undefined &&
      !keycode.name.includes('\n') &&
      keycode.name.length > 5;
    const name = lutEntry
      ? lutEntry.name
      : useShortName
        ? keycode.shortName!
        : keycode.name;
    const title = lutEntry?.title ?? keycode.title;
    return (
      <Keycode
        key={code}
        style={
          board && {
            ...board.style,
            fontSize: Math.round(Math.min(13, Math.max(10, board.unit * 0.26))),
            lineHeight: 1.15,
            borderWidth: board.unit < 48 ? 3 : 4,
          }
        }
        disabled={!keycodeInMaster(code, basicKeyToByte) && code != 'text'}
        onClick={() => handleClick(code, index)}
        onMouseOver={() => {
          const synonyms = getSynonyms({...keycode, name, title});
          setMouseOverDesc(
            (title ? `${code}: ${title}` : code) +
              (synonyms.length
                ? ` · ${t('also')}: ${synonyms.join(', ')}`
                : ''),
          );
        }}
        onMouseOut={() => setMouseOverDesc(null)}
      >
        <KeycodeContent>{name}</KeycodeContent>
      </Keycode>
    );
  };

  const renderCustomKeycode = () => {
    return (
      <CustomKeycode
        key="customKeycode"
        onClick={() => selectedKey !== null && handleClick('text', 0)}
        onMouseOver={() => setMouseOverDesc(t('Enter any QMK Keycode'))}
        onMouseOut={() => setMouseOverDesc(null)}
      >
        {t('Any')}
      </CustomKeycode>
    );
  };

  const renderSelectedCategory = (
    keycodes: IKeycode[],
    selectedCategory: string,
  ) => {
    const keycodeListItems = keycodes.map((keycode, i) =>
      renderKeycode(keycode, i),
    );
    switch (selectedCategory) {
      case 'basic': {
        const keycodesByCode = new Map(
          keycodes.map((keycode) => [keycode.code, keycode]),
        );
        return (
          <KeycodeLayoutView
            layout={BASIC_LAYOUT}
            fallback={<KeycodeList>{keycodeListItems}</KeycodeList>}
            renderKey={(key, {style, unit}) => {
              const keycode = keycodesByCode.get(key.code);
              return keycode
                ? renderKeycode(keycode, 0, {style, unit, width: key.w ?? 1})
                : null;
            }}
          />
        );
      }
      case 'macro': {
        return !macros.isFeatureSupported ? (
          renderMacroError()
        ) : (
          <KeycodeList>{keycodeListItems}</KeycodeList>
        );
      }
      case 'special': {
        return (
          <KeycodeList>
            {keycodeListItems.concat(renderCustomKeycode())}
          </KeycodeList>
        );
      }
      case 'custom': {
        if (
          (!isVIADefinitionV2(selectedDefinition) &&
            !isVIADefinitionV3(selectedDefinition)) ||
          !selectedDefinition.customKeycodes
        ) {
          return null;
        }
        return (
          <KeycodeList>
            {selectedDefinition.customKeycodes.map((keycode, idx) => {
              return renderKeycode(
                {
                  ...keycode,
                  title: keycode.title && t(keycode.title),
                  code: `CUSTOM(${idx})`,
                },
                idx,
              );
            })}
          </KeycodeList>
        );
      }
      default: {
        return <KeycodeList>{keycodeListItems}</KeycodeList>;
      }
    }
  };

  const getSearchExtra = (code: string) => {
    const parts: string[] = [];
    const lutEntry = keycodeLUT?.[code];
    if (lutEntry) parts.push(lutEntry.name, lutEntry.title ?? '');
    if (keycodeInMaster(code, basicKeyToByte)) {
      try {
        const value = getByteForCode(code, basicKeyToByte);
        parts.push(`0x${value.toString(16).padStart(4, '0')}`);
      } catch {}
    }
    return parts.join(' ');
  };

  const getSearchEntries = (): SearchEntry[] =>
    getEnabledMenus().flatMap(({id, label, keycodes}) => {
      if (id === 'macro' && !macros.isFeatureSupported) return [];
      const menuKeycodes: IKeycode[] =
        id === 'custom'
          ? (selectedDefinition.customKeycodes ?? []).map((keycode, idx) => ({
              ...keycode,
              title: keycode.title && t(keycode.title),
              code: `CUSTOM(${idx})`,
            }))
          : keycodes;
      return menuKeycodes.map((keycode) => ({
        keycode,
        category: t(label),
        extra: getSearchExtra(keycode.code),
      }));
    });

  const getSearchResults = (): IKeycode[] => {
    const query = searchQuery.trim();
    const results = searchKeycodes(query, getSearchEntries(), (code) =>
      keycodeInMaster(code, basicKeyToByte),
    ).map(({keycode}) => keycode);
    const expression = query.toUpperCase().replace(/\s+/g, '');
    if (
      looksLikeExpression(query) &&
      keycodeInMaster(expression, basicKeyToByte) &&
      !results.some(({code}) => code.toUpperCase() === expression)
    ) {
      return [{name: expression, code: expression}, ...results];
    }
    return results;
  };

  const renderSearchResults = () => {
    const results = getSearchResults();
    return (
      <>
        {!results.length && <NoResults>{t('No matching keycodes')}</NoResults>}
        <KeycodeList>
          {results
            .map((keycode, i) => renderKeycode(keycode, i))
            .concat(renderCustomKeycode())}
        </KeycodeList>
      </>
    );
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && searchQuery.trim()) {
      event.preventDefault();
      const first = getSearchResults().find(({code}) =>
        keycodeInMaster(code, basicKeyToByte),
      );
      if (first) handleClick(first.code, 0);
    } else if (event.key === 'Escape') {
      setSearchQuery('');
    }
  };

  const selectedCategoryKeycodes = KeycodeCategories.find(
    ({id}) => id === selectedCategory,
  )?.keycodes as IKeycode[];

  return (
    <>
      <SubmenuOverflowCell>{renderCategories()}</SubmenuOverflowCell>
      <OverflowCell>
        <SearchBar>
          <SearchInput
            type="search"
            value={searchQuery}
            placeholder={t('Search keycodes')}
            aria-label={t('Search keycodes')}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
          />
        </SearchBar>
        <KeycodeContainer>
          {searchQuery.trim()
            ? renderSearchResults()
            : renderSelectedCategory(
                selectedCategoryKeycodes,
                selectedCategory,
              )}
        </KeycodeContainer>
        <KeycodeDesc>{mouseOverDesc}</KeycodeDesc>
        {showKeyTextInputModal && renderKeyInputModal()}
      </OverflowCell>
    </>
  );
};

export const Icon = component;
export const Title = title;
