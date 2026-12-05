import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../src/app/App';
import { darkTheme, type ThemeDefinition } from '../src/styles/theme';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('accepts a replacement theme without remounting the login dialog', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })));
  const { rerender } = render(<App />);
  const dialog = await screen.findByRole('dialog', { name: '造物 Studio' });
  const replacement: ThemeDefinition = {
    mode: 'light',
    colors: { ...darkTheme.colors, bg: '#FAFAFA', brand: '#6356B5' },
  };
  rerender(<App themeDefinition={replacement} />);
  expect(document.documentElement.dataset.theme).toBe('light');
  expect(document.documentElement.style.colorScheme).toBe('light');
  expect(document.documentElement.style.getPropertyValue('--color-bg')).toBe('#FAFAFA');
  expect(document.documentElement.style.getPropertyValue('--color-brand')).toBe('#6356B5');
  expect(screen.getByRole('dialog', { name: '造物 Studio' })).toBe(dialog);
  rerender(<App />);
  expect(document.documentElement.dataset.theme).toBe('dark');
});

test('applies the shared dark theme to the document including login portals', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })));
  render(<App />);
  await screen.findByRole('dialog', { name: '造物 Studio' });
  const root = document.documentElement;
  expect(root.dataset.theme).toBe('dark');
  expect(root.style.getPropertyValue('--color-bg')).toBe('#121212');
  expect(root.style.getPropertyValue('--color-action-primary')).toBe('#FFFFFF');
  expect(root.style.getPropertyValue('--color-brand')).toBe('#A99BFF');
  expect(root.style.getPropertyValue('--color-accent-subtle')).toBe('#1E1E1E');
  expect(root.style.getPropertyValue('--color-accent-selected')).toBe('#242424');
  expect(root.style.getPropertyValue('--color-accent-hover')).toBe('#FFFFFF');
  expect(root.style.getPropertyValue('--color-focus')).toBe('#FFFFFF');
  expect(root.style.colorScheme).toBe('dark');
});
