import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { StudioResults } from '../src/features/tasks/StudioResults';

afterEach(cleanup);

test('uses selection order for A and B and returns to the same selection after closing', () => {
  render(<StudioResults results={[]} />);
  const gallery = screen.getByRole('region', { name: '创作结果' });
  const header = within(gallery.querySelector('header')!);
  const choices = () => within(gallery).queryAllByRole('button', { name: /^选择 / });
  const compare = header.getByRole('button', { name: '并排对比' });

  expect(choices()).toHaveLength(0);
  fireEvent.click(compare);

  expect(choices()).toHaveLength(4);
  expect(header.getByRole('button', { name: '并排对比' })).toBe(compare);
  expect(compare).toHaveAttribute('aria-haspopup', 'dialog');
  expect(compare).toBeDisabled();
  fireEvent.click(choices()[2]);
  expect(choices()[2]).toHaveTextContent('A');
  expect(compare).toBeDisabled();
  fireEvent.click(choices()[0]);
  expect(choices()[0]).toHaveTextContent('B');
  expect(choices()[1]).toBeDisabled();
  expect(compare).toBeEnabled();

  fireEvent.click(compare);
  const dialog = within(screen.getByRole('dialog', { name: '并排对比' }));
  const figures = dialog.getAllByRole('figure');
  expect(figures[0]).toHaveTextContent('细节之美');
  expect(figures[1]).toHaveTextContent('轻行系列 · 氛围主图');
  const previewButton = within(figures[1]).getByRole('button', { name: '预览 B：轻行系列 · 氛围主图' });
  fireEvent.click(previewButton);
  const lightbox = within(screen.getByRole('dialog', { name: '轻行系列 · 氛围主图预览' }));
  expect(lightbox.getByRole('img')).toHaveAttribute('src', within(figures[1]).getByRole('img').getAttribute('src'));
  fireEvent.click(lightbox.getByRole('button', { name: '关闭' }));
  expect(previewButton).toHaveFocus();
  expect(dialog.getAllByRole('figure')).toEqual(figures);
  fireEvent.click(dialog.getByRole('button', { name: '关闭' }));
  expect(compare).toHaveFocus();
  expect(compare).toBeEnabled();
  fireEvent.click(header.getByRole('button', { name: '取消对比' }));
  expect(choices()).toHaveLength(0);
  expect(compare).toHaveFocus();

  fireEvent.click(compare);
  expect(choices().every((choice) => choice.getAttribute('aria-pressed') === 'false')).toBe(true);
  fireEvent.click(choices()[0]);
  fireEvent.click(header.getByRole('button', { name: '视频' }));
  expect(compare).toBeDisabled();
  expect(compare).not.toHaveAttribute('aria-haspopup');
});
