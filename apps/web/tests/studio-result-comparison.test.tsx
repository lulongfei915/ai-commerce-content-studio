import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { StudioResults } from '../src/features/tasks/StudioResults';

afterEach(cleanup);

test('compares two results only after entering comparison mode from the gallery header', () => {
  render(<StudioResults results={[]} />);
  const gallery = screen.getByRole('region', { name: '创作结果' });
  const header = within(gallery.querySelector('header')!);
  const choices = () => within(gallery).queryAllByRole('button', { name: /^选择 / });

  expect(choices()).toHaveLength(0);
  fireEvent.click(header.getByRole('button', { name: '对比' }));

  expect(choices()).toHaveLength(4);
  const compare = header.getByRole('button', { name: '并排对比' });
  expect(compare).toBeDisabled();
  fireEvent.click(choices()[0]);
  expect(header.getByRole('status')).toHaveTextContent('已选 1/2');
  expect(compare).toBeDisabled();
  fireEvent.click(choices()[1]);
  expect(choices()[2]).toBeDisabled();
  expect(compare).toBeEnabled();

  fireEvent.click(compare);
  const dialog = within(screen.getByRole('dialog', { name: '并排对比' }));
  expect(dialog.getAllByRole('figure')).toHaveLength(2);
  fireEvent.click(dialog.getByRole('button', { name: '关闭' }));
  fireEvent.click(header.getByRole('button', { name: '取消对比' }));
  expect(choices()).toHaveLength(0);

  fireEvent.click(header.getByRole('button', { name: '对比' }));
  expect(header.getByRole('status')).toHaveTextContent('已选 0/2');
  expect(choices().every((choice) => choice.getAttribute('aria-pressed') === 'false')).toBe(true);
});
