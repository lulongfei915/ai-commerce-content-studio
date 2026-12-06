import { useId, useState } from 'react';
import {
  ClockCircleOutlined, CopyOutlined, DownloadOutlined, FullscreenOutlined, PictureOutlined, RightOutlined,
} from '@ant-design/icons';

import { Modal } from '../../shared/ui/Modal';
import { canPreviewVideo, type Session } from '../auth/session';
import { statusLabel } from '../canvas/status';
import { photoPreviewUrl } from '../products/preview';
import { canReviewResult, resultPreview, type TaskResult } from '../creation/results';
import { purposeLabel, type Task } from './api';
import { VersionActions } from './VersionActions';
import './review-dialog.css';
import './asset-detail-drawer.css';

type DetailImage = { src: string; alt: string; label: string };

function PreviewableImage({ image, onPreview }: {
  image: DetailImage;
  onPreview: (image: DetailImage) => void;
}) {
  return (
    <>
      <img src={image.src} alt={image.alt} />
      <button type="button" className="asset-detail-expand" aria-label={`预览${image.label}`}
        aria-haspopup="dialog" title={`预览${image.label}`} onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          onPreview(image);
        }}>
        <FullscreenOutlined aria-hidden="true" />
      </button>
    </>
  );
}

export function AssetDetailDrawer({ item, task, session, refresh, onClose, showVersionTools, showOriginalName,
  positionId, resultInfo }: {
  item: TaskResult;
  task: Task;
  session: Session;
  refresh: () => void;
  onClose: () => void;
  showVersionTools?: boolean;
  showOriginalName?: boolean;
  positionId?: string;
  resultInfo?: { download?: string; submitter?: string | null; protection?: string };
}) {
  const [asset, setAsset] = useState(item);
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const [source, setSource] = useState<string>();
  const [comparison, setComparison] = useState(false);
  const [enlarged, setEnlarged] = useState<DetailImage>();
  const [copyStatus, setCopyStatus] = useState('');
  const groupId = useId();
  const product = task.products.find((entry) => entry.id === asset.product_id);
  const photo = product?.photos.find((entry) => entry.file_id === source) ?? product?.photos[0];
  const purpose = asset.purpose === 'main' || asset.purpose === 'detail' || asset.purpose === 'video'
    ? purposeLabel[asset.purpose] : '制作素材';
  const preview = asset.previewable && asset.file_version
    ? resultPreview(asset.task_id, asset.version_id, asset.file_version, asset.version, asset.media === 'image')
    : undefined;
  const canReview = canReviewResult(asset, session);

  async function copyName() {
    try {
      await navigator.clipboard.writeText(asset.label);
      setCopyStatus('已复制文件名');
    } catch {
      setCopyStatus('无法自动复制，请选中文件名复制。');
    }
  }

  return (
    <Modal title="素材详情" onClose={onClose} className="asset-detail-drawer" dismissOnBackdrop
      header={(
        <>
          <div className="asset-detail-heading">
            <div className="asset-detail-title">
              <h2>{product?.name || asset.sku || purpose}</h2>
              <span className="review-dialog-status" data-status={asset.status}>
                {asset.status === 'pending_review' && <ClockCircleOutlined aria-hidden="true" />}
                {statusLabel[asset.status] ?? asset.status}
              </span>
            </div>
            <p className="work-muted">
              {[product?.sku || asset.sku, purpose, `V${asset.version}`, resultInfo?.submitter, resultInfo?.protection]
                .filter(Boolean).join(' · ')}
            </p>
          </div>
          {resultInfo?.download && (
            <a className="studio-media-download" href={resultInfo.download} download
              aria-label="下载原图" title="下载原图">
              <DownloadOutlined aria-hidden="true" /> <span>下载原图</span>
            </a>
          )}
        </>
      )}>
      <div className="asset-detail-body">
        <div className="asset-detail-switch" role="group" aria-label="预览内容">
          <button type="button" aria-pressed={!comparison} aria-controls={`${groupId}-result`}
            onClick={() => setComparison(false)}>成果</button>
          <button type="button" aria-pressed={comparison} aria-controls={`${groupId}-photo`}
            onClick={() => setComparison(true)}>实拍</button>
        </div>
        <div className="asset-detail-compare" data-comparison={comparison}>
          <div id={`${groupId}-result`} role="group" aria-label="生成成果" className="asset-detail-result">
            <h3>生成成果</h3>
            <div className="asset-detail-preview">
              {preview && asset.media === 'image' ? (
                <PreviewableImage image={{ src: preview, alt: asset.label, label: '生成成果' }}
                  onPreview={setEnlarged} />
              )
                : preview && canPreviewVideo(session) ? <video controls preload="metadata" src={preview} />
                  : <span><PictureOutlined aria-hidden="true" /> 暂无预览</span>}
            </div>
          </div>
          <div id={`${groupId}-photo`} role="group" aria-label="商品实拍" className="asset-detail-source">
            <h3>商品实拍</h3>
            <div className="asset-detail-preview">
              {product && photo ? (
                <PreviewableImage image={{
                  src: photoPreviewUrl(product.id, photo.file_id, true),
                  alt: `${product.name} · 商品实拍`, label: '商品实拍',
                }} onPreview={setEnlarged} />
              ) : <span>暂无商品实拍</span>}
            </div>
            {product && product.photos.length > 1 && (
              <div className="asset-detail-photos">
                {product.photos.map((entry, index) => (
                  <button key={entry.file_id} type="button" aria-label={`查看实拍 ${index + 1}`}
                    aria-pressed={photo?.file_id === entry.file_id} onClick={() => setSource(entry.file_id)}>
                    <img src={photoPreviewUrl(product.id, entry.file_id)} alt="" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {showOriginalName && (
          <details className="asset-detail-file">
            <summary><RightOutlined aria-hidden="true" />文件信息</summary>
            <div className="asset-detail-filename">
              <p className="work-muted">原文件名：{asset.label}</p>
              <button type="button" aria-label="复制文件名" title="复制文件名" onClick={() => void copyName()}>
                <CopyOutlined aria-hidden="true" />
              </button>
            </div>
            <p className="asset-detail-copy-status work-muted" role="status">{copyStatus}</p>
          </details>
        )}
        <VersionActions id={asset.version_id} task={task} session={session}
          refresh={refresh} reviewFooter={footer} onAssetChange={setAsset} focusRejectionReason
          showVersionTools={showVersionTools} positionId={positionId} />
      </div>
      {canReview && <footer className="review-dialog-footer" ref={setFooter} />}
      {enlarged && (
        <Modal title={`${enlarged.label}预览`} className="asset-image-lightbox"
          viewport header={null} dismissOnBackdrop onClose={() => setEnlarged(undefined)}>
          <img src={enlarged.src} alt={enlarged.alt} />
        </Modal>
      )}
    </Modal>
  );
}
