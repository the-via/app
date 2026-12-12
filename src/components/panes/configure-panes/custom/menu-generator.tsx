import {FontAwesomeIcon} from '@fortawesome/react-fontawesome';
import {
  faDisplay,
  faHeadphones,
  faLightbulb,
  faMicrochip,
} from '@fortawesome/free-solid-svg-icons';
import React, {useState} from 'react';
import styled from 'styled-components';
import {
  OverflowCell,
  SubmenuOverflowCell,
  SubmenuCell,
  SubmenuRow,
} from '../../grid';
import {CenterPane} from '../../pane';
import {title, component} from '../../../icons/lightbulb';
import {VIACustomItem} from './custom-control';
import {evalExpr} from '@the-via/pelpi';
import type {
  VIAMenu,
  VIASubmenu,
  VIASubmenuSlice,
  VIAItem,
  VIAItemSlice,
} from '@the-via/reader';
import {useAppDispatch, useAppSelector} from 'src/store/hooks';
import {getSelectedDefinition} from 'src/store/definitionsSlice';
import {
  getSelectedCustomMenuData,
  getCustomRangeControls,
  updateCustomMenuValue,
  updateCustomMenuRangeValue,
} from 'src/store/menusSlice';
import {useTranslation} from 'react-i18next';
import {isCustomMenuCommandContent} from 'src/utils/custom-menu';

type Category = {
  label: string;
  Menu: React.FC<any>;
  isHidden?: boolean;
};

const CustomPane = styled(CenterPane)`
  height: 100%;
  background: var(--color_dark_grey);
`;

const Container = styled.div`
  display: flex;
  align-items: center;
  flex-direction: column;
  padding: 0 12px;
`;

type Props = {
  viaMenu: VIAMenu;
};

function isItem(
  elem: VIAMenu | VIAItem | VIAItemSlice | VIASubmenu | VIASubmenuSlice,
): boolean {
  return 'type' in elem || typeof elem.content === 'string';
}

function isSlice(
  elem: VIAMenu | VIAItem | VIAItemSlice | VIASubmenu | VIASubmenuSlice,
): boolean {
  return !('label' in elem);
}

function categoryGenerator(props: any, t: (key: string) => string): Category[] {
  // Safety check:  return empty if data not loaded yet
  if (!props.selectedCustomMenuData) {
    return [];
  }

  // Check if the entire menu has a showIf condition
  if (
    'showIf' in props.viaMenu &&
    !evalExpr(props.viaMenu.showIf as string, props.selectedCustomMenuData)
  ) {
    return [];
  }

  return props.viaMenu.content.flatMap((menu: any) =>
    submenuGenerator(menu, props, t),
  );
}

function itemGenerator(
  elem: TagWithId<VIAItem, VIAItemSlice>,
  props: any,
): any {
  // Safety check:  return empty if data not loaded yet
  if (!props.selectedCustomMenuData) {
    return [];
  }

  if (
    'showIf' in elem &&
    !evalExpr(elem.showIf as string, props.selectedCustomMenuData)
  ) {
    return [];
  }
  if ('label' in elem) {
    return {...elem, key: elem._id};
  } else {
    return elem.content.flatMap((e) =>
      itemGenerator(e as TagWithId<VIAItem, VIAItemSlice>, props),
    );
  }
}

const MenuComponent = React.memo((props: any) => (
  <>
    {props.elem.content
      .flatMap((elem: any) => itemGenerator(elem, props))
      .map((itemProps: any) => (
        <VIACustomItem
          {...itemProps}
          updateValue={props.updateCustomMenuValue}
          updateRangeValue={props.updateCustomMenuRangeValue}
          rangeControls={props.rangeControls}
          menuData={props.selectedCustomMenuData}
          value={
            isCustomMenuCommandContent(itemProps.content)
              ? props.selectedCustomMenuData[itemProps.content[0]]
              : undefined
          }
        />
      ))}
  </>
));

const MenuBuilder = (elem: any) => (props: any) => (
  <MenuComponent {...props} key={elem._id} elem={elem} />
);

function submenuGenerator(
  elem: TagWithId<VIASubmenu, VIASubmenuSlice>,
  props: any,
  t: (key: string) => string,
): any {
  // Safety check: return empty if data not loaded yet
  if (!props.selectedCustomMenuData) {
    return [];
  }

  const isHidden =
    'showIf' in elem &&
    !evalExpr(elem.showIf as string, props.selectedCustomMenuData);

  if ('label' in elem) {
    return {
      label: elem.label,
      Menu: isHidden
        ? () => (
            <div
              style={{
                padding: '20px',
                textAlign: 'center',
                color: 'var(--color_label)',
              }}
            >
              {t('This feature is not available for this firmware version.')}
            </div>
          )
        : MenuBuilder(elem),
      isHidden,
    };
  } else {
    // For slices, filter out if hidden
    if (isHidden) {
      return [];
    }
    return elem.content.flatMap((e) =>
      submenuGenerator(e as TagWithId<VIASubmenu, VIASubmenuSlice>, props, t),
    );
  }
}

export const Pane: React.FC<Props> = (props: any) => {
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const selectedDefinition = useAppSelector(getSelectedDefinition);
  const selectedCustomMenuData = useAppSelector(getSelectedCustomMenuData);
  const rangeControls = useAppSelector(getCustomRangeControls);

  const childProps = {
    ...props,
    selectedDefinition,
    selectedCustomMenuData,
    rangeControls,
    updateCustomMenuValue: (command: string, ...rest: number[]) =>
      dispatch(updateCustomMenuValue(command, ...rest)),
    updateCustomMenuRangeValue: (command: string, value: number) =>
      dispatch(updateCustomMenuRangeValue(command, value)),
  };

  const menus = categoryGenerator(childProps, t);

  const [selectedCategory, setSelectedCategory] = useState(
    menus[0] || {label: '', Menu: () => <div />},
  );
  const SelectedMenu = selectedCategory.Menu;

  if (!selectedDefinition || !selectedCustomMenuData) {
    return null;
  }

  // Handle case where all menus are hidden
  if (menus.length === 0) {
    return (
      <OverflowCell>
        <CustomPane>
          <Container>
            <div
              style={{
                padding: '20px',
                textAlign: 'center',
                color: 'var(--color_label)',
              }}
            >
              {t('No features available for this firmware version.')}
            </div>
          </Container>
        </CustomPane>
      </OverflowCell>
    );
  }

  return (
    <>
      <SubmenuOverflowCell>
        <MenuContainer>
          {menus.map((menu) => (
            <SubmenuRow
              $selected={selectedCategory.label === menu.label}
              onClick={() => !menu.isHidden && setSelectedCategory(menu)}
              key={menu.label}
              style={{
                opacity: menu.isHidden ? 0.5 : 1,
                cursor: menu.isHidden ? 'not-allowed' : 'pointer',
              }}
            >
              {t(menu.label)}
            </SubmenuRow>
          ))}
        </MenuContainer>
      </SubmenuOverflowCell>
      <OverflowCell>
        <CustomPane>
          <Container>{SelectedMenu(childProps)}</Container>
        </CustomPane>
      </OverflowCell>
    </>
  );
};

export const Icon = component;
export const Title = title;

export type IdTag = {_id: string};
export type MapIntoArr<A, C> = A extends (infer B)[] ? (C & B)[] : any;
export type IntersectKey<A, B extends keyof A, C> = A & {
  [K in B]: MapIntoArr<A[B], C>;
};
export type TagWithId<A, B extends {content: any}> =
  (IdTag & A) | IntersectKey<B, 'content', IdTag>;

export const MenuContainer = styled.div`
  padding: 15px 10px 20px 10px;
`;

export type LabelProps = {
  _type?: 'slice' | 'submenu' | 'menu';
  _id?: string;
  _renderIf?: (props: any) => boolean;
  content: any;
};

export function elemLabeler(elem: any, prefix: string = ''): any {
  if (isItem(elem)) {
    return {
      ...elem,
      ...(elem.showIf
        ? {_renderIf: (props: any) => evalExpr(elem.showIf, props)}
        : {}),
      _id: prefix,
      _type: 'item',
    };
  } else if (isSlice(elem)) {
    return {
      ...elem,
      ...(elem.showIf
        ? {_renderIf: (props: any) => evalExpr(elem.showIf, props)}
        : {}),
      _id: prefix,
      _type: 'slice',
      content: menuLabeler(elem.content, prefix),
    };
  } else {
    return {
      ...elem,
      ...(elem.showIf
        ? {_renderIf: (props: any) => evalExpr(elem.showIf, props)}
        : {}),
      _id: prefix,
      _type: 'menu',
      content: menuLabeler(elem.content, prefix),
    };
  }
}

export function menuLabeler(menus: any, prefix: string = ''): any {
  return menus.map((menu: any, idx: number) =>
    elemLabeler(menu, `${prefix}-${idx}`),
  );
}

const iconKeywords = [
  {
    icon: faLightbulb,
    keywords: ['light', 'rgb'],
  },
  {
    icon: faHeadphones,
    keywords: ['audio', 'sound'],
  },
  {
    icon: faDisplay,
    keywords: ['display', 'oled', 'lcd'],
  },
];

const getIconFromLabel = (menu: VIAMenu) => {
  const label = menu.label.toLowerCase();
  const defaultIcon = {icon: faMicrochip};
  return (
    iconKeywords.find((icon) =>
      icon.keywords.some((keyword) => label.includes(keyword)),
    ) || defaultIcon
  ).icon;
};

export const makeCustomMenu = (menu: VIAMenu, idx: number) => {
  return {
    Title: menu.label,
    // Allow icon to be configurable
    Icon: () => <FontAwesomeIcon icon={getIconFromLabel(menu)} />,
    Pane: (props: any) => (
      <Pane {...props} key={`${menu.label}-${idx}`} viaMenu={menu} />
    ),
  };
};
export const makeCustomMenus = (menus: VIAMenu[]) => menus.map(makeCustomMenu);
