import { createContext, useContext } from 'react';
import type { ThemeConfig } from 'antd';
import { theme } from 'antd';

const darkColors = {
  bg: '#121212',
  'bg-canvas': '#1A1A1A',
  surface: '#1E1E1E',
  'surface-raised': '#242424',
  'surface-overlay': '#1F1F1F',
  'surface-selected': '#272727',
  'surface-hover': '#2D2D2D',
  'surface-pressed': '#363636',
  'bg-input': '#222323',
  'bg-disabled': '#303131',
  'text-primary': '#F7F7F7',
  'text-secondary': '#C4C4C4',
  'text-muted': '#A0A0A0',
  'text-placeholder': '#929292',
  'text-disabled': '#707070',
  'icon-subtle': '#777777',
  'text-inverse': '#121212',
  'border-subtle': '#272727',
  border: '#313131',
  'border-strong': '#414141',
  'border-control': '#777777',
  grid: '#414141',
  focus: '#FFFFFF',
  'action-primary': '#FFFFFF',
  'action-primary-hover': '#E5E5E5',
  'action-primary-pressed': '#CCCCCC',
  brand: '#A99BFF',
  'accent-hover': '#FFFFFF',
  'accent-pressed': '#C4C4C4',
  'accent-subtle': '#1E1E1E',
  'accent-selected': '#242424',
  info: '#79B8F3',
  'info-bg': '#1B2C3C',
  success: '#67D49B',
  'success-bg': '#18342A',
  warning: '#F3C36B',
  'warning-bg': '#3A3020',
  danger: '#FF6B60',
  'danger-bg': '#3A2424',
  overlay: 'rgba(0, 0, 0, 0.65)',
  shadow: 'rgba(0, 0, 0, 0.35)',
  'media-bg': '#121212',
  'media-text': '#FFFFFF',
  'media-overlay': 'rgba(18, 18, 18, 0.88)',
  'media-border': 'rgba(255, 255, 255, 0.35)',
  'media-hover': '#363636',
};

export type ThemeDefinition = {
  mode: 'dark' | 'light';
  colors: Record<keyof typeof darkColors, string>;
};

export const darkTheme: ThemeDefinition = { mode: 'dark', colors: darkColors };
export const ThemeContext = createContext<ThemeDefinition>(darkTheme);
export const useStudioTheme = () => useContext(ThemeContext);

export function antdTheme({ mode, colors: c }: ThemeDefinition): ThemeConfig {
  return {
    algorithm: mode === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: c.focus, colorPrimaryBg: c['accent-subtle'],
      colorInfo: c.info, colorSuccess: c.success, colorWarning: c.warning, colorError: c.danger,
      colorText: c['text-primary'], colorTextSecondary: c['text-secondary'],
      colorTextTertiary: c['text-muted'], colorTextPlaceholder: c['text-placeholder'],
      colorTextDisabled: c['text-disabled'], colorTextLightSolid: c['text-inverse'],
      colorBgBase: c.bg, colorBgLayout: c.bg,
      colorBgContainer: c.surface, colorBgElevated: c['surface-overlay'],
      colorBorder: c.border, colorBorderSecondary: c['border-subtle'],
      colorFillSecondary: c['surface-hover'], colorFillTertiary: c['surface-selected'],
      colorBgMask: c.overlay, controlItemBgActive: c['accent-selected'],
      controlItemBgHover: c['surface-hover'],
      borderRadius: 6, fontSize: 13,
    },
    components: {
      Button: { primaryColor: c['text-inverse'], colorPrimary: c['action-primary'],
        colorPrimaryHover: c['action-primary-hover'], colorPrimaryActive: c['action-primary-pressed'] },
      Menu: { itemSelectedBg: c['accent-selected'], itemSelectedColor: c['text-primary'] },
      Tooltip: { colorBgSpotlight: c['surface-selected'], colorTextLightSolid: c['text-primary'] },
    },
  };
}
