import { useRef, useState, type ReactNode } from 'react';
import {
  AppstoreOutlined,
  CloseCircleOutlined,
  EditOutlined,
  FolderOpenOutlined,
  ThunderboltFilled,
} from '@ant-design/icons';
import { Dropdown } from 'antd';
import { apiWrite } from '../../shared/api/client';
import type { Draft, DraftEdits } from './api';
import { CompanyAssetDialog } from './CompanyAssetPicker';
import { ImageExecutionStatus } from './ImageExecutionStatus';
import { PromptPresetLibrary, type PromptPreset } from './PromptPresetLibrary';
import { QuickMaterialMenu } from './QuickMaterials';
import { QuickParameters } from './QuickParameters';
import { imageReferenceCount } from './imageOptions';
import type { ImageExecution } from './useImageExecution';
import { activeImageStatuses, archivedImageStatuses } from './useImageExecution';
import './canvas-composer.css';

type Props = {
  draft: Draft;
  token: string;
  sku: string;
  execution: ImageExecution;
  values: DraftEdits;
  busy: boolean;
  dangling: boolean;
  promptField: ReactNode;
  references: ReactNode;
  canvasReference?: ReactNode;
  feedback: ReactNode;
  onSaved: (draft: Draft) => void;
  onInsertPreset: (prompt: string) => boolean;
  onRememberCaret: () => void;
  onChangeParameters: (values: DraftEdits) => void;
  onTemplate: () => void;
  onClearTemplate: () => void;
  onCase: () => void;
  onUpload: () => void;
  onPhotos: () => void;
  onLibrary: () => void;
  onResetParameters: () => void;
  onGenerate: (submit: (draft: Draft) => Promise<void>) => Promise<void>;
};

export function CanvasComposer(props: Props) {
  const { draft, token, values, busy, execution } = props;
  const [section, setSection] = useState<'presets' | 'assets'>();
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const materialsTrigger = useRef<HTMLButtonElement>(null);
  const [failedHistory, setFailedHistory] = useState<PromptPreset>();
  const [recording, setRecording] = useState(false);
  const historyAttempt = useRef(0);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [cancelSlot, setCancelSlot] = useState<HTMLSpanElement | null>(null);
  const isVideo = draft.purpose === 'video';
  const parameters = values.parameters;
  const generating = execution.inProgress;
  const outputs = execution.job?.outputs ?? [];
  const active = outputs.filter(({ status }) => activeImageStatuses.has(status));
  const completed = outputs.filter(({ status }) => archivedImageStatuses.has(status)).length;
  let videoLabel = '生成视频';
  if (generating) {
    if (outputs.length > 1 && completed) videoLabel = `${completed}/${outputs.length} 已完成`;
    else if (active.some(({ status, provider_status }) =>
      status === 'running' || (status === 'generating' && provider_status !== 'queued'))) videoLabel = '生成中';
    else if (active.some(({ status }) => status === 'saving')) videoLabel = '保存中';
    else videoLabel = '排队中';
  }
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
          <QuickMaterialMenu canvas={isVideo ? 'video' : 'image'} disabled={busy}
            onPhotos={props.onPhotos} onCases={props.onCase} onUpload={props.onUpload}
            onLibrary={props.onLibrary} />
          {props.canvasReference}
          <button type="button" disabled={busy} onPointerDown={props.onRememberCaret} onClick={() => setSection('presets')}>
            <EditOutlined aria-hidden="true" /> 预设提示词
          </button>
          <Dropdown disabled={busy} trigger={['click']} placement="bottomRight"
            open={materialsOpen} onOpenChange={setMaterialsOpen}
            overlayClassName="composer-material-menu"
            menu={{ onClick: () => setMaterialsOpen(false), items: [
              { key: 'assets', label: '公司素材', icon: <FolderOpenOutlined aria-hidden="true" />, onClick: () => setSection('assets') },
              { type: 'divider' },
              { key: 'template', label: templateLabel, icon: <AppstoreOutlined aria-hidden="true" />, onClick: props.onTemplate },
              ...(draft.template_id ? [{
                key: 'clear', label: '取消应用模板', icon: <CloseCircleOutlined aria-hidden="true" />, onClick: props.onClearTemplate,
              }] : []),
            ] }} autoFocus>
            <button ref={materialsTrigger} type="button" aria-label="更多素材" title="更多素材" aria-haspopup="menu"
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
          {isVideo && <ImageExecutionStatus execution={execution} disabled={busy} compact={{ actions: cancelSlot }} hideOutputStatus
            syncIssue={execution.syncIssues?.[draft.id]} />}
        </div>
      </div>
      <footer className="composer-bar" role="group" aria-label="生成设置">
          <div className="canvas-composer-parameters">
            <QuickParameters value={values} onChange={props.onChangeParameters} disabled={busy}
              imageReferenceCount={imageReferenceCount(draft.references)}
              hasFirstFrame={draft.references.some((ref) => ref.usage === 'first_frame')}
              canvas={{ onReset: props.onResetParameters }} />
          </div>
          <div className="composer-submit-actions">
            {isVideo && <span ref={setCancelSlot} className="composer-cancel-slot" />}
            <button
              type="button"
              className="image-generate"
              disabled={busy || generating || execution.loadingHistory ||
                execution.syncIssues?.[draft.id] || props.dangling || !values.prompt.trim()}
              onClick={() => {
                if (isVideo && outputs.some(({ status }) =>
                  ['result_unavailable', 'save_failed', 'unknown'].includes(status)) &&
                  !window.confirm('重新生成会提交新的模型任务，可能再次计费。确定继续？')) return;
                void props.onGenerate(execution.submit);
              }}
            >
              <ThunderboltFilled aria-hidden="true" />{' '}
              {isVideo ? videoLabel : `生成 ${parameters.count} 张`}
            </button>
          </div>
      </footer>
      {section === 'assets' && <CompanyAssetDialog draft={draft} sku={props.sku} token={token} onSaved={props.onSaved}
        onClose={() => {
          setSection(undefined);
          requestAnimationFrame(() => materialsTrigger.current?.focus());
        }} />}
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
