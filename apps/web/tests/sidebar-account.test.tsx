import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Session } from '../src/features/auth/session';
import { SidebarAccount } from '../src/features/tasks/SidebarAccount';

beforeEach(() => {
  // jsdom cannot measure scrollbar pseudo-elements for the modal.
  const getComputedStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => getComputedStyle(element));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const operator: Session = {
  tenant: { id: 'studio', slug: 'studio', name: '造物' },
  user_id: 'operator',
  email: 'operator@example.test',
  role: 'designer',
  permissions: ['view', 'create', 'download'],
  csrf_token: 'test',
};

function openGuide(session: Session) {
  render(<SidebarAccount session={session} busy={false} onLogout={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '使用指南' }));
  return within(screen.getByRole('dialog', { name: '使用指南' }));
}

test('the operator guide shows how to submit and download approved delivery', () => {
  const steps = openGuide(operator).getAllByRole('listitem');
  expect(steps).toHaveLength(4);
  expect(steps[0]).toHaveTextContent('全部任务 → 新建制作');
  expect(steps[1]).toHaveTextContent(/快捷生成.*画布.*批量制作/);
  expect(steps[2]).toHaveTextContent(/本次交付.*选齐.*提交任务给运营主管审核/);
  expect(steps[3]).toHaveTextContent('交付清单全部通过后，可下载单件或导出交付包。');
  expect(steps[3]).toHaveTextContent(/公司素材仅收录已批准版本.*同 SKU.*来源和版本.*单独审核/);
});

test('the supervisor guide points to review and delivery actions', () => {
  const guide = openGuide({
    ...operator,
    role: 'admin',
    permissions: ['view', 'manage', 'create', 'review', 'adopt', 'download'],
  });
  const steps = guide.getAllByRole('listitem');
  expect(steps[2]).toHaveTextContent(/审核中心.*自动批准/);
  expect(steps[3]).toHaveTextContent('交付清单全部通过后，可下载单件或导出交付包。');
});
