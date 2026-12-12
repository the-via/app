import {
  faBrush,
  faBug,
  faTerminal,
  faGear,
  faKeyboard,
  faStethoscope,
} from '@fortawesome/free-solid-svg-icons';
import {firmwareUpdateIcon} from '../components/icons/firmware-update';
import {ConfigurePane} from '../components/panes/configure';
import {Debug} from '../components/panes/debug';
import {DesignTab} from '../components/panes/design';
import {Settings} from '../components/panes/settings';
import {Test} from '../components/panes/test';
import {ErrorsPaneConfig} from '../components/panes/errors';
import {HIDConsole} from '../components/panes/hid-console';

import {FirmwareUpdate} from '../components/panes/firmware-update';

export default [
  {
    key: 'default',
    component: ConfigurePane,
    icon: faKeyboard,
    title: 'Configure',
    path: '/',
  },
  {
    key: 'test',
    component: Test,
    icon: faStethoscope,
    path: '/test',
    title: 'Key Tester',
  },
  {
    key: 'design',
    component: DesignTab,
    icon: faBrush,
    path: '/design',
    title: 'Design',
  },
  {
    key: 'console',
    component: HIDConsole,
    icon: faTerminal,
    path: '/console',
    title: 'HID Console',
  },
  {
    key: 'firmware',
    component: FirmwareUpdate,
    icon: firmwareUpdateIcon,
    path: '/firmware',
    title: 'Firmware Update',
  },
  {
    key: 'settings',
    component: Settings,
    icon: faGear,
    path: '/settings',
    title: 'Settings',
  },
  {
    key: 'debug',
    icon: faBug,
    component: Debug,
    path: '/debug',
    title: 'Debug',
  },
  ErrorsPaneConfig,
];
