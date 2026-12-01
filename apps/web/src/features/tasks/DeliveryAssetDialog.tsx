import { useState } from 'react';
import { CopyOutlined, DownloadOutlined, FullscreenExitOutlined, FullscreenOutlined } from '@ant-design/icons';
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
  const [zoom, setZoom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const position = task?.positions.find((entry) => entry.id === positionId);
  const product = (task ?? sourceTask)?.products.find((entry) => entry.id === asset.product_id);
  const current = asset.status === 'approved' && asset.previewable && adoption?.version_id === asset.version_id;
  const download = current && session.permissions.includes('download') ? adoption.download : '';
  const title = [product?.name ?? asset.sku, position ? positionLabel(position) : '交付素材'].filter(Boolean).join(' · ');
  const canZoom = asset.media === 'image' && asset.previewable && !!asset.file_version;

  async function copyName() {
    try {
      await navigator.clipboard.writeText(asset.label);
      setCopyStatus('已复制文件名');
    } catch {
      setCopyStatus('无法自动复制，请选中文件名复制。');
    }
  }

  return (
    <Modal title={title} className="delivery-dialog delivery-asset-dialog" busy={busy} onClose={onClose}>
      <div className="delivery-dialog-scroll delivery-asset-body" data-zoom={zoom}>
        <figure className="delivery-asset-figure">
          <figcaption>
            <strong>素材预览</strong>
            {canZoom && (
              <button type="button" className="delivery-icon-button"
                title={zoom ? '还原预览' : '放大预览'} aria-label={zoom ? '还原预览' : '放大预览'}
                aria-pressed={zoom} onClick={() => setZoom((value) => !value)}>
                {zoom ? <FullscreenExitOutlined aria-hidden="true" /> : <FullscreenOutlined aria-hidden="true" />}
              </button>
            )}
          </figcaption>
          <div className="delivery-asset-preview">
            <DeliveryMedia key={`${asset.version_id}:${zoom}`} item={asset}
              detailed={zoom} play={canPreviewVideo(session)} />
          </div>
        </figure>
        <div className="delivery-asset-info">
          <div className="delivery-asset-status">
            <strong>V{asset.version}</strong>
            <span className="delivery-badge" data-state={current || asset.status === 'approved' ? 'ready' : 'issue'}>
              {current ? '当前交付' : statusLabel[asset.status] ?? asset.status}
            </span>
          </div>
          <dl className="delivery-asset-facts">
            <div><dt>SKU</dt><dd>{asset.sku || '—'}</dd></div>
            <div><dt>来源任务</dt><dd>{sourceTask?.name ?? asset.task_name ?? (detailError ? '暂不可用' : '正在加载…')}</dd></div>
            {assetSpec(asset) && <div><dt>实际规格</dt><dd>{assetSpec(asset)}</dd></div>}
          </dl>
          {detailError && <div className="delivery-task-feedback">
            <p role="alert" className="work-error">{detailError}</p>
            <button type="button" onClick={onRetrySource}>重试</button>
          </div>}
          <details className="delivery-detail-section">
            <summary>文件信息</summary>
            <div className="delivery-filename">
              <span>{asset.label}</span>
              <button type="button" className="delivery-icon-button" aria-label="复制文件名" title="复制文件名"
                onClick={() => void copyName()}><CopyOutlined aria-hidden="true" /></button>
            </div>
            {copyStatus && <p role="status">{copyStatus}</p>}
          </details>
          {(task ?? sourceTask) && (
            <VersionActions id={asset.version_id} task={(task ?? sourceTask)!} positionId={positionId}
              session={session} readOnly={task?.status === 'archived'} refresh={onRefresh}
              disableAdoption={taskReview}
              onAssetChange={setAsset} deliveryActions={{ receipt: current ? adoption.download : '', setBusy }} />
          )}
        </div>
      </div>
      <footer className="delivery-dialog-footer">
        <div className="delivery-footer-actions">
          <button type="button" disabled={busy} onClick={onClose}>关闭详情</button>
          {download && !busy && (
            <a href={download} className="work-primary" download>
              <DownloadOutlined aria-hidden="true" /> 下载交付版本
            </a>
          )}
        </div>
      </footer>
    </Modal>
  );
}
