import {UnconnectedGlobalMenu} from './components/menus/global';
import {Redirect, Route} from 'wouter';
import {FirmwareUpdate} from './components/panes/firmware-update';
import {FirmwareTabWarning} from './components/inputs/firmware-warning-dialog';
import PANES from './utils/pane-config';
import {Home} from './components/Home';
import {createGlobalStyle} from 'styled-components';
import {CanvasRouter as CanvasRouter3D} from './components/three-fiber/canvas-router';
import {CanvasRouter as CanvasRouter2D} from './components/two-string/canvas-router';
import {TestContext} from './components/panes/test';
import {useMemo, useState} from 'react';
import {OVERRIDE_HID_CHECK} from './utils/override';
import {useAppDispatch, useAppSelector} from './store/hooks';
import {
  getRenderMode,
  getShowConsoleTab,
  getShowFirmwareUpdateTab,
  setShowFirmwareUpdateTab,
} from './store/settingsSlice';
import {useLocation} from 'wouter';
import {HIDConsole} from './components/panes/hid-console';
import styled from 'styled-components';

const GlobalStyle = createGlobalStyle`
  *:focus:not(:focus-visible) {
    outline: none;
  }
  *:focus-visible {
    outline: 2px solid var(--color_accent, #6666ff);
    outline-offset: 2px;
  }
`;

const PersistentPane = styled.div<{$active: boolean}>`
  display: ${({$active}) => ($active ? 'flex' : 'none')};
  flex: 1;
  min-height: 0;
`;

export default () => {
  const hasHIDSupport = 'hid' in navigator || OVERRIDE_HID_CHECK;

  const renderMode = useAppSelector(getRenderMode);
  const showConsoleTab = useAppSelector(getShowConsoleTab);
  const showFirmwareUpdateTab = useAppSelector(getShowFirmwareUpdateTab);
  const [firmwareLocked, setFirmwareLocked] = useState(false);
  const hasUSBSupport = 'usb' in navigator;
  const [location, setLocation] = useLocation();
  const dispatch = useAppDispatch();
  const blockedRoute = firmwareLocked && location !== '/firmware';
  const firmwareActive =
    firmwareLocked || (showFirmwareUpdateTab && location === '/firmware');
  const consoleActive = !firmwareLocked && location === '/console';
  const RouteComponents = useMemo(
    () =>
      PANES.filter(
        (pane) => pane.key !== 'console' && pane.key !== 'firmware',
      ).map((pane) => {
        return (
          <Route component={pane.component} key={pane.key} path={pane.path} />
        );
      }),
    [],
  );

  const CanvasRouter = renderMode === '2D' ? CanvasRouter2D : CanvasRouter3D;
  const testContextState = useState({clearTestKeys: () => {}});
  return (
    <>
      <TestContext.Provider value={testContextState}>
        <GlobalStyle />
        {(hasHIDSupport || hasUSBSupport) && (
          <UnconnectedGlobalMenu
            usbOnly={!hasHIDSupport}
            firmwareLocked={firmwareLocked}
          />
        )}
        {blockedRoute ? <Redirect to="/firmware" replace /> : <CanvasRouter />}

        <Home
          hasHIDSupport={hasHIDSupport}
          allowWithoutHID={
            hasUSBSupport &&
            (firmwareActive ||
              location === '/settings' ||
              location === '/firmware')
          }
        >
          {!firmwareLocked && RouteComponents}
          {!firmwareLocked &&
            location === '/firmware' &&
            !showFirmwareUpdateTab && <Redirect to="/settings" />}
          {hasHIDSupport && showConsoleTab && (
            <PersistentPane $active={consoleActive}>
              <HIDConsole isActive={consoleActive} />
            </PersistentPane>
          )}
        </Home>
        {(showFirmwareUpdateTab || firmwareLocked) && (
          <PersistentPane
            $active={firmwareActive && (hasUSBSupport || hasHIDSupport)}
          >
            <FirmwareUpdate onNavigationLockChange={setFirmwareLocked} />
            {firmwareActive && !firmwareLocked && (
              <FirmwareTabWarning
                onCancel={() => {
                  dispatch(setShowFirmwareUpdateTab(false));
                  setLocation('/settings', {replace: true});
                }}
              />
            )}
          </PersistentPane>
        )}
      </TestContext.Provider>
    </>
  );
};
