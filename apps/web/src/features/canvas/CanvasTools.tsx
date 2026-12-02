import {
  AimOutlined,
  CameraOutlined,
  CloseOutlined,
  CompressOutlined,
  DownOutlined,
  FileImageOutlined,
  HistoryOutlined,
  UnorderedListOutlined,
  PlusOutlined,
  PictureOutlined,
  SendOutlined,
  UploadOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { useViewport } from '@xyflow/react';
import type { XYPosition } from '@xyflow/react';
import { Tooltip } from 'antd';

import { useEffect, useId, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import type { SaveState } from './useVersionedSave';

export type AddKind = 'photos' | 'image' | 'video' | 'cases' | 'upload' | 'results' | 'restore';

const Icon = {
  photos: CameraOutlined,
  image: FileImageOutlined,
  video: VideoCameraOutlined,
  cases: PictureOutlined,
  upload: UploadOutlined,
  restore: HistoryOutlined,
};
const labels = {
  photos: '选择商品实拍',
  image: '图片生成',
  video: '视频生成',
  cases: '从案例灵感选取',
  upload: '本地上传',
  restore: '恢复已移除节点',
};

export function AddChoices({
  start,
  point,
  onChoose,
  disabled,
  empty,
  hasRemoved,
  editable = true,
}: {
  start?: boolean;
  point?: XYPosition;
  onChoose: (kind: AddKind, trigger: HTMLElement) => void;
  disabled?: boolean;
  empty?: ReactNode;
  hasRemoved?: boolean;
  editable?: boolean;
}) {
  function option(kind: Exclude<AddKind, 'results'>) {
    const Symbol = Icon[kind];
    return (
      <button type="button" key={kind} disabled={disabled} onClick={(event) => onChoose(kind, event.currentTarget)}>
        <Symbol aria-hidden="true" />
        {labels[kind]}
      </button>
    );
  }
  if (start) {
    return (
      <div className="canvas-start" role="group" aria-label="开始创作">
        <div className="canvas-start-hint">
          {empty ?? <><AimOutlined aria-hidden="true" /><span>双击画布，添加节点</span></>}
        </div>
        <div className="canvas-start-choices">
          {(['photos', 'image', 'video'] as const).map(option)}
          {hasRemoved && option('restore')}
        </div>
      </div>
    );
  }
  return (
    <div
      className={`canvas-add-menu${point ? ' canvas-add-menu-at-point' : ''}${hasRemoved ? ' canvas-add-menu-expanded' : ''}`}
      role="group"
      aria-label="添加节点"
      style={point && ({ '--menu-x': `${point.x}px`, '--menu-y': `${point.y}px` } as CSSProperties)}
    >
      {editable && <div className="canvas-menu-group">
        <span>新建节点</span>
        {option('image')}
        {option('video')}
      </div>}
      {editable && <div className="canvas-menu-group">
        <span>添加素材</span>
        {(['photos', 'cases', 'upload'] as const).map(option)}
      </div>}
      {editable && hasRemoved && <div className="canvas-menu-group">{option('restore')}</div>}
    </div>
  );
}

export function ToolButton({
  label,
  children,
  onClick,
  disabled,
  pressed,
  tooltip,
}: {
  label: string;
  children: ReactNode;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  pressed?: boolean;
  tooltip?: boolean;
}) {
  return (
    <button
      type="button"
      title={tooltip ? undefined : label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className="canvas-tool-button"
    >
      {children}
    </button>
  );
}

function DockButton(props: ComponentProps<typeof ToolButton>) {
  return (
    <Tooltip
      title={props.label}
      placement="top"
      trigger={['hover', 'focus']}
      mouseEnterDelay={0.2}
      align={{ overflow: { shiftX: true, shiftY: true, adjustY: true } }}
      color="#303030"
    >
      <span className="canvas-tool-trigger">
        <ToolButton {...props} tooltip />
      </span>
    </Tooltip>
  );
}

export function CanvasTools({
  editable,
  moving,
  selected,
  opened,
  listOpen,
  onList,
  onAdd,
  onMove,
  onSelect,
  onArrange,
  onCamera,
}: {
  editable: boolean;
  moving: boolean;
  selected: boolean;
  opened: boolean;
  listOpen: boolean;
  onList: (origin: HTMLButtonElement) => void;
  onAdd: () => void;
  onMove: () => void;
  onSelect: () => void;
  onArrange: () => void;
  onCamera: (action: CameraAction) => void;
}) {
  return (
    <div className="canvas-tools">
      <div className="canvas-tool-group" aria-label="画布工具">
          {editable && <DockButton label="添加节点" pressed={opened} onClick={onAdd}>
            {opened ? <CloseOutlined /> : <PlusOutlined />}
          </DockButton>}
        <DockButton label="选择工具" pressed={!moving} onClick={onSelect}>
          <SendOutlined className="canvas-select-icon" aria-hidden="true" />
        </DockButton>
        <DockButton label="抓手工具" pressed={moving} onClick={onMove}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7h-1c-2.5 0-4-1-5.5-3l-3-4a1.6 1.6 0 0 1 2.4-2Z" />
          </svg>
        </DockButton>
        {editable && (
          <DockButton label="整理节点" onClick={onArrange}>
            <CompressOutlined />
          </DockButton>
        )}
        <DockButton label="节点列表" pressed={listOpen} onClick={(event) => onList(event.currentTarget)}>
          <UnorderedListOutlined aria-hidden="true" />
        </DockButton>
      </div>
      <div className="canvas-tool-group" aria-label="视口工具">
        <ZoomControl onCamera={onCamera} />
        <DockButton label="定位选中节点" disabled={!selected} onClick={() => onCamera('focus')}>
          <AimOutlined />
        </DockButton>
      </div>
    </div>
  );
}

export type CameraAction = 'in' | 'out' | 'fit' | 'focus' | number;

function ZoomControl({ onCamera }: { onCamera: (action: CameraAction) => void }) {
  const { zoom } = useViewport();
  const percent = Math.round(zoom * 100);
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return;
    input.current?.select();
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  const options = [
    ['放大', 'in'], ['缩小', 'out'], ['适合屏幕', 'fit'], ['缩放至 50%', 0.5], ['缩放至 100%', 1],
  ] as const;
  function apply(action: CameraAction) {
    onCamera(action);
    close();
  }
  return (
    <div className="canvas-zoom-control" ref={root} onKeyDown={(event) => {
      if (open && event.key === 'Escape') {
        event.stopPropagation();
        close();
      }
    }}>
      <button type="button" ref={trigger} className="canvas-zoom" aria-label="缩放"
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => {
          setCustom(String(percent));
          setOpen(!open);
        }}>
        {percent}% <DownOutlined aria-hidden="true" />
      </button>
      {open && <div className="canvas-zoom-popover" id={panelId} role="group" aria-label="画布缩放">
        <form onSubmit={(event) => {
          event.preventDefault();
          const value = Number(custom);
          if (Number.isFinite(value) && value >= 10 && value <= 200) apply(value / 100);
        }}>
          <input ref={input} aria-label="缩放倍率" type="number" inputMode="numeric"
            min={10} max={200} required value={custom}
            onChange={(event) => setCustom(event.currentTarget.value)} />
          <span aria-hidden="true">%</span>
        </form>
        {options.map(([label, action]) => (
          <button type="button" key={label} onClick={() => apply(action)}>{label}</button>
        ))}
      </div>}
    </div>
  );
}

export function SaveNotice({
  title,
  state,
  retry,
  reload,
}: {
  title: string;
  state: SaveState;
  retry: () => void;
  reload: () => void;
}) {
  return (
    <span className={`canvas-save canvas-save-${state}`} role="status">
      {title}
      {state === 'saved'
        ? '已保存'
        : state === 'saving'
          ? '保存中'
          : state === 'conflict'
            ? '版本冲突'
            : '未保存'}
      {state === 'error' && (
        <button type="button" onClick={retry}>
          重试
        </button>
      )}
      {state === 'conflict' && (
        <button type="button" onClick={reload}>
          载入服务器版本
        </button>
      )}
    </span>
  );
}
