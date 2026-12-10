import { useState } from 'react';
import { DownloadOutlined } from '@ant-design/icons';
import { Modal } from '../../shared/ui/Modal';
import { canPreviewVideo, type Session } from '../auth/session';
import { statusLabel } from '../canvas/status';
import type { TaskResult } from '../creation/results';
import type { Task } from './api';
import type { Adoption } from './DeliveryChecklist';
import { DeliveryMedia } from './DeliveryMedia';
import { assetSpec, positionLabel } from './delivery-labels';
import { VersionActions } from './VersionActions';
import './delivery-dialogs.css';

export function DeliveryAssetDialog({
  item, task, sourceTask, positionId, adoption, session, detailError, onRetrySource, onClose, onRefresh,
  taskReview,
}: {
  item: TaskResult;
  task?: Task;
  sourceTask?: Task;
  positionId?: string;
  adoption?: Adoption | null;
  session: Session;
  detailError: string;
  onRetrySource: () => void;
  onClose: () => void;
  onRefresh: () => void;
  taskReview?: boolean;
}) {
  const [asset, setAsset] = useState(item);
  const [busy, setBusy] = useState(false);
  const actionTask = task ?? sourceTask;
  const position = task?.positions.find((entry) => entry.id === positionId);
  const product = actionTask?.products.find((entry) => entry.id === asset.product_id);
  const current = asset.status === 'approved' && asset.previewable && adoption?.version_id === asset.version_id;
  const download = current && session.permissions.includes('download') ? adoption.download : '';
  const title = [product?.name || asset.product_name || asset.sku, position ? positionLabel(position) : '交付素材']
    .filter(Boolean).join(' · ');
  const spec = assetSpec(asset);
  const selectedForReview = taskReview && asset.status === 'candidate';

  return (
    <Modal title={title} className="delivery-dialog delivery-asset-dialog" busy={busy} onClose={onClose}>
      <div className="delivery-dialog-scroll delivery-asset-body">
        <div className="delivery-asset-preview">
          <DeliveryMedia key={`${asset.version_id}:${asset.version}`} item={asset}
            detailed alt="素材预览" play={canPreviewVideo(session)} />
        </div>
        <div className="delivery-asset-meta">
          <div className="delivery-asset-status">
            <strong>V{asset.version}</strong>
            <span className="delivery-badge"
              data-state={asset.status === 'approved' ? 'ready' : asset.status === 'candidate' ? 'waiting' : 'issue'}>
              {current ? '当前交付' : selectedForReview ? '已选待送审' : statusLabel[asset.status] ?? asset.status}
            </span>
            {spec && <span className="delivery-asset-spec">{spec}</span>}
          </div>
          {download && !busy && (
            <a href={download} className="work-primary" download>
              <DownloadOutlined aria-hidden="true" /> 下载交付版本
            </a>
          )}
        </div>
        {!actionTask && detailError && <div className="delivery-task-feedback">
          <p role="alert" className="work-error">{detailError}</p>
          <button type="button" onClick={onRetrySource}>重试</button>
        </div>}
        {actionTask && (
          <VersionActions id={asset.version_id} task={actionTask} positionId={positionId}
            session={session} readOnly={actionTask.status === 'archived'} refresh={onRefresh}
            disableAdoption={taskReview}
            onAssetChange={setAsset} deliveryActions={{ receipt: current ? adoption.download : '', setBusy }} />
        )}
      </div>
    </Modal>
  );
}
