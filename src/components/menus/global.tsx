import React, {useMemo} from 'react';
import styled from 'styled-components';
import {useLocation} from 'wouter';
import PANES from '../../utils/pane-config';
import {useAppSelector} from 'src/store/hooks';
import {
  getShowConsoleTab,
  getShowDesignTab,
  getShowFirmwareUpdateTab,
} from 'src/store/settingsSlice';
import {FontAwesomeIcon} from '@fortawesome/react-fontawesome';
import {CategoryMenuTooltip} from '../inputs/tooltip';
import {TabLink} from './tab-link';
import {ErrorLink, ErrorsPaneConfig} from '../panes/errors';
import {ExternalLinks} from './external-links';
import {useTranslation} from 'react-i18next';
import {LanguageSelect} from './language-select';

const Container = styled.div`
  width: 100vw;
  height: 25px;
  padding: 12px 0;
  border-bottom: 1px solid var(--border_color_cell);
  display: flex;
  align-items: center;
  justify-content: center;
`;

const {DEBUG_PROD, MODE, DEV} = import.meta.env;
const showDebugPane = MODE === 'development' || DEBUG_PROD === 'true' || DEV;

const GlobalContainer = styled(Container)`
  background: var(--bg_outside-accent);
  column-gap: 20px;
  [aria-disabled='true'][role='link'] {
    opacity: 0.4;
    cursor: not-allowed;
  }
`;

export const UnconnectedGlobalMenu = ({
  usbOnly = false,
  firmwareLocked = false,
}: {
  usbOnly?: boolean;
  firmwareLocked?: boolean;
}) => {
  const {t} = useTranslation();
  const showDesignTab = useAppSelector(getShowDesignTab);
  const showFirmwareUpdateTab = useAppSelector(getShowFirmwareUpdateTab);
  const showConsoleTab = useAppSelector(getShowConsoleTab);

  const [location] = useLocation();

  const Panes = useMemo(() => {
    return PANES.filter((pane) => pane.key !== ErrorsPaneConfig.key).map(
      (pane) => {
        if (usbOnly && !['firmware', 'settings'].includes(pane.key))
          return null;
        if (
          pane.key === 'firmware' &&
          !showFirmwareUpdateTab &&
          !firmwareLocked
        )
          return null;
        if (pane.key === 'design' && !showDesignTab) return null;
        if (pane.key === 'console' && !showConsoleTab) return null;
        if (pane.key === 'debug' && !showDebugPane) return null;
        return (
          <TabLink
            key={pane.key}
            path={pane.path}
            label={t(pane.title)}
            selected={pane.path === location}
            disabled={firmwareLocked && pane.key !== 'firmware'}
          >
            <FontAwesomeIcon size={'xl'} icon={pane.icon} />
            <CategoryMenuTooltip>{t(pane.title)}</CategoryMenuTooltip>
          </TabLink>
        );
      },
    );
  }, [
    location,
    firmwareLocked,
    showConsoleTab,
    showDesignTab,
    showFirmwareUpdateTab,
    usbOnly,
    t,
  ]);

  return (
    <React.Fragment>
      <GlobalContainer>
        <ErrorLink disabled={firmwareLocked} />
        {Panes}
        <LanguageSelect />
        <ExternalLinks />
      </GlobalContainer>
    </React.Fragment>
  );
};
