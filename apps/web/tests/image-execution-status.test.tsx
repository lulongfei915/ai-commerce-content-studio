import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { StudioImagePlaceholder } from '../src/features/tasks/StudioImagePlaceholder';

test('shows that a timed-out image needs confirmation and offers no blind retry', () => {
  const output = {
    id: 'timed-out',
    status: 'unknown',
    error: 'provider_timeout',
    provider_id: null,
    fee_state: 'unverified',
    reserved_cents: 10,
    actual_cents: null,
  };
  render(
    <StudioImagePlaceholder
      disabled={false}
      slot={{
        id: output.id,
        index: 0,
        media: 'image',
        work: { owner: 'draft', job: { id: 'job', media: 'image', submitted_by: 'operator', outputs: [output] }, output },
      }}
    />,
  );
  expect(screen.getByRole('status')).toHaveTextContent('图片服务响应超时，结果待核实');
  expect(screen.queryByRole('button', { name: '重试该步骤' })).not.toBeInTheDocument();
});
