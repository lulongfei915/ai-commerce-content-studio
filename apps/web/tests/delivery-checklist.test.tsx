import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

import { DeliveryChecklist } from '../src/features/tasks/DeliveryChecklist';
import { taskProductName, type Task } from '../src/features/tasks/api';

const task: Task = {
  id: 'task', name: '吸管杯', status: 'draft', version: 1,
  products: [{
    id: 'cup', name: '咖啡杯', sku: '001', version: 1, category: 'home',
    facts: {}, photos: [], fact_version: 1, readiness: {},
  }],
  positions: [{ id: 'main', product_id: 'cup', purpose: 'main', status: 'unfilled' }],
};

test('shows the task name as the single product name on the delivery page', () => {
  render(<DeliveryChecklist task={task} items={[]} adoptions={{}} canAdopt canDownload={false}
    token="test" refreshing={false} onOpen={vi.fn()} onRefresh={vi.fn()} onAdopted={vi.fn()} />);

  expect(screen.getByRole('region', { name: '001' })).toHaveTextContent('吸管杯');
  expect(screen.getByRole('region', { name: '001' })).not.toHaveTextContent('咖啡杯');
});

test('keeps individual product names when a task contains multiple products', () => {
  const multiProductTask = {
    ...task,
    products: [...task.products, { ...task.products[0], id: 'cup-2', name: '咖啡杯二号' }],
  };

  expect(taskProductName(multiProductTask, multiProductTask.products[0])).toBe('咖啡杯');
});
