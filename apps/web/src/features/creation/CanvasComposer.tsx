import { useRef, useState, type ReactNode } from 'react';
import {
  AppstoreOutlined,
  CameraOutlined,
  CloseCircleOutlined,
  DownOutlined,
  EditOutlined,
  FolderOpenOutlined,
  PictureOutlined,
  PlusOutlined,
  ThunderboltFilled,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { Dropdown } from 'antd';
import { Modal } from '../../shared/ui/Modal';
import { apiWrite } from '../../shared/api/client';
import type { Product } from '../products/api';
import { photoPreviewUrl } from '../products/preview';
import type { Draft, DraftEdits } from './api';
import { CompanyAssetDialog } from './CompanyAssetPicker';
import { ImageExecutionStatus } from './ImageExecutionStatus';
import { PromptPresetLibrary, type PromptPreset } from './PromptPresetLibrary';
import { QuickParameters } from './QuickParameters';
import type { ImageExecution } from './useImageExecution';
import './canvas-composer.css';

type Props = {
  draft: Draft;
  product: Product;
  token: string;
  execution: ImageExecution;
  values: DraftEdits;
  busy: boolean;
  dangling: boolean;
  promptField: ReactNode;
  references: ReactNode;
  canvasReference?: ReactNode;
  settings: ReactNode;
  storyboard?: ReactNode;
  feedback: ReactNode;
  onSaved: (draft: Draft) => void;
  onInsertPreset: (prompt: string) => boolean;
  onRememberCaret: () => void;
  onChangeParameters: (values: DraftEdits) => void;
  onTemplate: () => void;
  onClearTemplate: () => void;
  onCase: () => void;
  onUpload: (file?: File) => void;
  onPickPhoto: (photo: Product['photos'][number]) => void;
  onResetParameters: () => void;
  onGenerate: (submit: (draft: Draft) => Promise<void>) => Promise<void>;
};

export function CanvasComposer(props: Props) {
  const { draft, product, token, values, busy, execution } = props;
  const [section, setSection] = useState<'photos' | 'specs' | 'presets' | 'assets'>();
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [failedHistory, setFailedHistory] = useState<PromptPreset>();
  const [recording, setRecording] = useState(false);
  const historyAttempt = useRef(0);
  const [historyRevision, setHistoryRevision] = useState(0);
  const upload = useRef<HTMLInputElement>(null);
  const isVideo = draft.purpose === 'video';
  const parameters = values.parameters;
  const video = values.video;
  const photo = product.photos[0];
  const generating = execution.inProgress;
  const templateLabel = draft.template_version
    ? `切换模板 · V${draft.template_version}`
    : '应用模板';

  async function record(item: PromptPreset) {
    const attempt = ++historyAttempt.current;
    setRecording(true);
    try {
      await apiWrite<void>('/prompt-presets/recent', token, { id: item.id, source: item.source });
      setHistoryRevision((value) => value + 1);
      if (historyAttempt.current === attempt) setFailedHistory(undefined);
    } catch {
      if (historyAttempt.current === attempt) setFailedHistory(item);
    } finally {
      if (historyAttempt.current === attempt) setRecording(false);
    }
  }

  return (
    <div className="canvas-composer" data-media={isVideo ? 'video' : 'image'}>
      <div className="composer-writing-surface">
        <div className="composer-prompt-actions" role="group" aria-label="编辑工具">
          <button type="button" disabled={busy} aria-label={isVideo ? '上传参考素材' : '上传参考图'}
            onClick={() => upload.current?.click()}>
            <PlusOutlined aria-hidden="true" /> 上传
          </button>
          <input
            type="file"
            hidden
            ref={upload}
            aria-label={isVideo ? '上传参考素材' : '上传参考图'}
            accept={`image/jpeg,image/png,image/webp${isVideo ? ',video/mp4' : ''}`}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              props.onUpload(file);
            }}
          />
          {props.canvasReference}
          <button type="button" disabled={busy} onPointerDown={props.onRememberCaret} onClick={() => setSection('presets')}>
            <EditOutlined aria-hidden="true" /> 预设提示词
          </button>
          <Dropdown disabled={busy} trigger={['click']} placement="bottomRight"
            open={materialsOpen} onOpenChange={setMaterialsOpen}
            overlayClassName="composer-material-menu"
            menu={{ onClick: () => setMaterialsOpen(false), items: [
              { key: 'photos', label: '商品实拍', icon: <CameraOutlined aria-hidden="true" />, onClick: () => setSection('photos') },
              { key: 'case', label: '添加案例', icon: <PictureOutlined aria-hidden="true" />, onClick: props.onCase },
              { key: 'assets', label: '公司资产', icon: <FolderOpenOutlined aria-hidden="true" />, onClick: () => setSection('assets') },
              { type: 'divider' },
              { key: 'template', label: templateLabel, icon: <AppstoreOutlined aria-hidden="true" />, onClick: props.onTemplate },
              ...(draft.template_id ? [{
                key: 'clear', label: '取消应用模板', icon: <CloseCircleOutlined aria-hidden="true" />, onClick: props.onClearTemplate,
              }] : []),
            ] }} autoFocus>
            <button type="button" aria-label="更多素材" title="更多素材" aria-haspopup="menu"
              aria-expanded={materialsOpen} data-material-open={materialsOpen || undefined}
              className="composer-material-trigger" disabled={busy}>
              <FolderOpenOutlined aria-hidden="true" />
            </button>
          </Dropdown>
        </div>
        {props.references}
        {props.promptField}
        <div className="composer-feedback" aria-live="polite">
          {props.feedback}
          {failedHistory && (
            <div className="preset-history-feedback">
              <span role="status">最近使用记录未保存</span>
              <button type="button" disabled={recording} onClick={() => void record(failedHistory)}>重试</button>
            </div>
          )}
          {isVideo && <ImageExecutionStatus execution={execution} disabled={busy} />}
        </div>
        <footer className="composer-bar" role="group" aria-label="生成设置">
          {isVideo ? (
            <button
              className="composer-spec-trigger"
              type="button"
              disabled={busy}
              aria-label="视频参数"
              title="选择模型与画面规格"
              onClick={() => setSection('specs')}
            >
              <span><VideoCameraOutlined aria-hidden="true" /> Seedance 2.0</span>
              {video && <span className="composer-spec-size">
                {`${video.ratio} · ${video.resolution} · ${video.duration}s · ${video.count} 条`}
              </span>}
              <DownOutlined aria-hidden="true" />
            </button>
          ) : (
            <div className="canvas-image-parameters">
              <QuickParameters value={values} onChange={props.onChangeParameters} disabled={busy}
                canvas={{ onReset: props.onResetParameters }} />
            </div>
          )}
          <div className="composer-submit-actions">
            {props.storyboard}
            <button
              type="button"
              className="image-generate"
              disabled={busy || generating || props.dangling || !values.prompt.trim()}
              onClick={() => void props.onGenerate(execution.submit)}
            >
              <ThunderboltFilled aria-hidden="true" />{' '}
              {isVideo ? (generating ? '生成中' : '生成视频') : `生成 ${parameters.count} 张`}
            </button>
          </div>
        </footer>
      </div>
      {section === 'photos' && (
        <Modal title="商品实拍" onClose={() => setSection(undefined)}>
          <p>
            {product.name} · {product.sku}
          </p>
          <div className="composer-bound-photos">
            {product.photos.map((item, index) => {
              const added = draft.references.some((ref) => ref.file_id === item.file_id);
              return (
                <figure key={item.file_id}>
                  <img
                    src={photoPreviewUrl(product.id, item.file_id)}
                    alt={`${product.name}实拍 ${index + 1}`}
                  />
                  <figcaption>
                    实拍 {index + 1} · V{item.version}
                  </figcaption>
                  <button
                    type="button"
                    disabled={busy || added}
                    onClick={() => {
                      setSection(undefined);
                      props.onPickPhoto(item);
                    }}
                  >
                    {added ? `已添加实拍 ${index + 1}` : `添加实拍 ${index + 1}`}
                  </button>
                </figure>
              );
            })}
          </div>
          {!photo && <p>此商品暂无实拍。</p>}
        </Modal>
      )}
      {section === 'specs' && (
        <Modal title="视频参数" onClose={() => setSection(undefined)}>
          {props.settings}
          <div className="work-actions">
            <button type="button" disabled={busy} onClick={props.onResetParameters}>
              恢复默认参数
            </button>
          </div>
        </Modal>
      )}
      {section === 'assets' && <CompanyAssetDialog draft={draft} token={token} onSaved={props.onSaved}
        onClose={() => setSection(undefined)} />}
      {section === 'presets' && (
        <PromptPresetLibrary token={token} medium={isVideo ? 'video' : 'image'} historyRevision={historyRevision}
          onClose={() => setSection(undefined)} onApply={(item) => {
            if (!props.onInsertPreset(item.prompt)) return false;
            void record(item);
            return true;
          }} />
      )}
    </div>
  );
}
