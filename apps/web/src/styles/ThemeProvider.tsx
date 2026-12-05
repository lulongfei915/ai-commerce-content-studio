import { ConfigProvider } from 'antd';
import { useLayoutEffect, useMemo, type ReactNode } from 'react';
import { antdTheme, darkTheme, ThemeContext, type ThemeDefinition } from './theme';

export function ThemeProvider({ children, definition = darkTheme }: {
  children: ReactNode;
  definition?: ThemeDefinition;
}) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = definition.mode;
    root.style.colorScheme = definition.mode;
    for (const [name, value] of Object.entries(definition.colors)) {
      root.style.setProperty(`--color-${name}`, value);
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', definition.colors.bg);
  }, [definition]);
  const config = useMemo(() => antdTheme(definition), [definition]);
  return <ThemeContext.Provider value={definition}>
    <ConfigProvider theme={config}>{children}</ConfigProvider>
  </ThemeContext.Provider>;
}
