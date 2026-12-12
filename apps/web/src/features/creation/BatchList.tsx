import { useId, useRef, useState, type MouseEventHandler, type ReactNode } from 'react';
import {
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  EllipsisOutlined,
  ImportOutlined,
  InfoCircleOutlined,
  PictureOutlined,
  PlusOutlined,
  RightOutlined,
  SettingOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { Dropdown } from 'antd';
import type { Task } from '../tasks/api';
import { purposeLabel, taskProductName } from '../tasks/api';
import { photoPreviewUrl } from '../products/preview';
import { defaults, type Draft } from './api';
import { resultPreview, type TaskResult } from './results';
import type { BatchConfig, BatchExecution } from './useBatchProgress';
import type { BatchMedia } from './BatchTabs';
import { activeImageStatuses, archivedImageStatuses, canRetryExecution } from './useImageExecution';
import { batchPrompt } from './batch-labels';

export function BatchListHeader({
  media,
  count,
  config,
  canCreate,
  busy,
  canAdd,
  settingsOpen,
  onSettings,
  onAdd,
  promptImport,
  selectedCount = 0,
  selectableCount = 0,
  onToggleAll,
  onRemoveSelected,
  statusSummary = [],
}: {
  media: BatchMedia;
  count: number;
  config?: BatchConfig;
  canCreate: boolean;
  busy: boolean;
  canAdd: boolean;
  settingsOpen: boolean;
  onSettings: (trigger: HTMLButtonElement) => void;
  onAdd: (trigger: HTMLButtonElement) => void;
  promptImport: ReactNode;
  selectedCount?: number;
  selectableCount?: number;
  onToggleAll?: (checked: boolean) => void;
  onRemoveSelected?: () => void;
  statusSummary?: { label: string; count: number; tone?: 'ok' | 'running' | 'error' }[];
}) {
  const image = media === 'image';
  const summaryId = useId();
  const summary = (
    <small id={summaryId}>
      {image
        ? `${config?.ratio ?? defaults.ratio} · ${config?.resolution ?? defaults.resolution}`
        : `${config?.count ?? 1} 条/项`}
    </small>
  );
  return (
    <>
      <div className="batch-list-heading">
        <div className="batch-list-title">
          <h2>
            生成项清单 {count > 0 && statusSummary.length === 0 && <small>{count}</small>}
          </h2>
          {statusSummary.length > 0 && (
            <div className="batch-status-overview" aria-label="生成状态概览">
              {statusSummary.map((item) => (
                <span key={item.label} data-tone={item.tone}>
                  {item.label} {item.count}
                </span>
              ))}
            </div>
          )}
        </div>
        {canCreate ? (
          <button
            className="batch-common"
            type="button"
            disabled={busy}
            aria-label="公共设置"
            aria-describedby={summaryId}
            aria-expanded={settingsOpen}
            onClick={(event) => onSettings(event.currentTarget)}
          >
            <SettingOutlined aria-hidden="true" /> 公共设置 {summary}
          </button>
        ) : (
          <span className="batch-common">公共设置 {summary}</span>
        )}
        {canCreate && (
          <div className="batch-list-actions">
            {canCreate && (
              <>
                {promptImport}
                <button
                  className="batch-add"
                  type="button"
                  disabled={busy || !canAdd}
                  onClick={(event) => onAdd(event.currentTarget)}
                >
                  <PlusOutlined aria-hidden="true" /> 新增{image ? '图片' : '视频'}项
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {canCreate && selectableCount > 0 && (
        <div className="batch-selection-toolbar" role="toolbar" aria-label="生成项批量操作">
          <label className="batch-select-all">
            <input
              type="checkbox"
              checked={selectedCount === selectableCount}
              ref={(node) => {
                if (node) node.indeterminate = selectedCount > 0 && selectedCount < selectableCount;
              }}
              disabled={busy}
              onChange={(event) => onToggleAll?.(event.target.checked)}
            />
            <span>全选未提交项</span>
          </label>
          <span className="batch-selection-count">已选择 {selectedCount} 项</span>
          {selectedCount > 0 && (
            <>
              <button
                type="button"
                className="batch-plain"
                disabled={busy}
                onClick={() => onToggleAll?.(false)}
              >
                清除选择
              </button>
              <button
                type="button"
                className="batch-plain batch-danger-action"
                disabled={busy}
                onClick={onRemoveSelected}
              >
                删除选中
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}

export function BatchPhoto({ product }: { product?: Task['products'][number] }) {
  const photo = product?.photos[0];
  return (
    <span className="batch-product-thumb">
      {product && photo ? (
        <img src={photoPreviewUrl(product.id, photo.file_id)} alt="" loading="lazy" />
      ) : (
        <PictureOutlined aria-hidden="true" />
      )}
    </span>
  );
}

function BatchRowThumbnail({
  result,
  photo,
  number,
  card,
  disabled,
  onOpen,
}: {
  result?: string;
  photo?: string;
  number: string;
  card: boolean;
  disabled: boolean;
  onOpen: MouseEventHandler<HTMLButtonElement>;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const output = result && !failed.includes(result) ? result : undefined;
  const src = output ?? (photo && !failed.includes(photo) ? photo : undefined);
  const className = `batch-product-thumb${card ? ' batch-item-thumbnail' : ''}`;
  if (!src && !card) return null;
  const image = src ? (
    <img src={src} alt="" loading="lazy" onError={() => setFailed((urls) => [...urls, src])} />
  ) : <PictureOutlined aria-hidden="true" />;
  if (!output)
    return (
      <span className={className} title={src ? '商品实拍' : undefined}>
        {image}
      </span>
    );
  const label = `查看第 ${number} 项生成结果`;
  return (
    <button
      type="button"
      className={`${className} batch-result-thumb`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onOpen}
    >
      {image}
    </button>
  );
}

function BatchRowMenu({
  number,
  product,
  submitted,
  disabled,
  canCreate,
  onRecord,
  onCopy,
  onImport,
  onEditPrompt,
  onDeleteResults,
  onRemove,
}: {
  number: string;
  product: string;
  submitted: boolean;
  disabled: boolean;
  canCreate: boolean;
  onRecord: (trigger: HTMLButtonElement) => void;
  onCopy: (trigger: HTMLButtonElement) => void;
  onImport: (trigger: HTMLButtonElement) => void;
  onEditPrompt?: (trigger: HTMLButtonElement) => void;
  onDeleteResults?: () => void;
  onRemove: () => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const label = `第 ${number} 项更多操作`;
  return (
    <Dropdown
      trigger={['click']}
      placement="bottomRight"
      disabled={disabled}
      autoFocus
      open={open && !disabled}
      onOpenChange={setOpen}
      menu={{
        items: [
          ...(submitted
            ? [
                {
                  key: 'record',
                  label: '查看信息',
                  icon: <InfoCircleOutlined aria-hidden="true" />,
                },
              ]
            : []),
          ...(submitted && canCreate && onEditPrompt
            ? [
                {
                  key: 'edit-prompt',
                  label: '编辑',
                  icon: <EditOutlined aria-hidden="true" />,
                },
              ]
            : []),
          ...(submitted && canCreate && onDeleteResults
            ? [{
                key: 'delete-results',
                label: '删除',
                icon: <DeleteOutlined aria-hidden="true" />,
                danger: true,
              }]
            : []),
          ...(canCreate
            ? [{ key: 'copy', label: '复制', icon: <CopyOutlined aria-hidden="true" /> }]
            : []),
          ...(canCreate && !submitted
            ? [
                {
                  key: 'import',
                  label: '导入已有配置',
                  icon: <ImportOutlined aria-hidden="true" />,
                },
                {
                  key: 'remove',
                  label: '删除',
                  icon: <DeleteOutlined aria-hidden="true" />,
                  danger: true,
                },
              ]
            : []),
        ],
        onClick: ({ key }) => {
          setOpen(false);
          const button = trigger.current;
          if (!button) return;
          button.focus({ preventScroll: true });
          if (key === 'record') onRecord(button);
          else if (key === 'edit-prompt') onEditPrompt?.(button);
          else if (key === 'delete-results') {
            if (window.confirm(`删除第 ${number} 项的已完成结果？全部结果删除后，此项将从清单移除。`)) onDeleteResults?.();
          }
          else if (key === 'copy') onCopy(button);
          else if (key === 'import') onImport(button);
          else if (window.confirm(`删除第 ${number} 项「${product}」？`)) onRemove();
        },
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="batch-plain batch-icon"
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open && !disabled}
        disabled={disabled}
      >
        <EllipsisOutlined aria-hidden="true" />
      </button>
    </Dropdown>
  );
}

function BatchItemStatus({
  row,
  invalid,
  missing,
  compact,
}: {
  row?: BatchExecution;
  invalid: boolean;
  missing: boolean;
  compact: boolean;
}) {
  const allOutputs = row?.execution.outputs ?? [];
  const outputs = allOutputs.filter((output) => !output.deleted);
  const finished = outputs.filter((output) => archivedImageStatuses.has(output.status)).length;
  const running = outputs.some((output) => activeImageStatuses.has(output.status));
  const failed =
    row &&
    outputs.some(
      (output) =>
        canRetryExecution(row.execution.media, output) || output.status === 'generation_failed',
    );
  const generating = outputs.some(({ status }) => status === 'generating' || status === 'running');
  const saving = outputs.some(({ status }) => status === 'saving');
  const status = missing
    ? '缺参考图'
    : invalid
      ? '待完善'
      : !row
        ? '未提交'
        : allOutputs.length > 0 && outputs.length === 0
          ? '作品已删除'
          : running
            ? generating
              ? '生成中'
              : saving
                ? '保存中'
                : '排队中'
            : failed
              ? '有失败'
              : finished === outputs.length
                ? '已完成'
                : '已结束';
  return (
    <div className="batch-item-state">
      <span
        data-tone={
          invalid || failed || missing ? 'error' : running ? 'running' : finished ? 'ok' : undefined
        }
      >
        {status}
      </span>
      {outputs.length > 0 && (!compact || outputs.length > 1) && (
        <small>
          {finished}/{outputs.length} 份完成
        </small>
      )}
    </div>
  );
}

export function BatchList({
  media = 'image',
  task,
  items,
  rows,
  results,
  selection,
  invalid,
  busy,
  canCreate,
  onOpen,
  onRecord,
  onCopy,
  onImport,
  onEditPrompt,
  onDeleteResults,
  onRemove,
  selectedItems = [],
  resultItemIds,
  selectedResults,
  emptyHint,
  onToggleResult,
  onToggleItem,
}: {
  media?: BatchMedia;
  task: Task;
  items: Draft[];
  rows?: BatchExecution[];
  results?: TaskResult[];
  selection?: string;
  invalid?: string;
  busy: boolean;
  canCreate: boolean;
  onOpen: (item: Draft, trigger: HTMLButtonElement, row?: BatchExecution) => void;
  onRecord: (
    row: BatchExecution,
    trigger: HTMLButtonElement,
    product?: Task['products'][number],
  ) => void;
  onCopy: (item: Draft, trigger: HTMLButtonElement) => void;
  onImport: (item: Draft, trigger: HTMLButtonElement) => void;
  onEditPrompt?: (item: Draft, trigger: HTMLButtonElement) => void;
  onDeleteResults?: (item: Draft, row: BatchExecution) => void;
  onRemove: (item: Draft) => void;
  selectedItems?: string[];
  resultItemIds?: ReadonlySet<string>;
  selectedResults?: ReadonlySet<string>;
  emptyHint?: string;
  onToggleResult?: (item: Draft, checked: boolean) => void;
  onToggleItem?: (item: Draft, checked: boolean) => void;
}) {
  const executions = new Map(rows?.map((row) => [row.item_id, row]));
  const assets = new Map(results?.map((asset) => [asset.version_id, asset]));
  const imageCards = media === 'image';
  return (
    <ul className={`batch-items${imageCards ? ' batch-image-cards' : ''}`} aria-label="生成项清单" tabIndex={0}>
      {items.map((item, index) => {
        const row = executions.get(item.id);
        const product = task.products.find((product) => product.id === item.product_id);
        const photo = product?.photos[0];
        const result = row?.execution.outputs.filter(({ deleted }) => !deleted)
          .map(({ id }) => assets.get(id))
          .find(
            (asset) =>
              asset?.execution_id === row.execution.id &&
              asset?.creation_id === item.id &&
              asset.media === 'image' &&
              asset.previewable &&
              asset.file_version != null,
          );
        const src = result?.file_version
          ? resultPreview(result.task_id, result.version_id, result.file_version, result.version)
          : undefined;
        const number = String(index + 1).padStart(2, '0');
        const slot = task.positions.find((position) => position.id === item.batch_position_id);
        const parameters = item.video_parameters ?? item.parameters ?? defaults;
        const outputCount = row?.execution.outputs.filter(({ deleted }) => !deleted).length ?? 1;
        const specs = [parameters.ratio, parameters.resolution, item.video_parameters
          ? `${item.video_parameters.duration}s · ${parameters.count} 条`
          : outputCount > 1 ? `${outputCount} 张` : undefined].filter(Boolean).join(' · ');
        const productName = taskProductName(task, product);
        const purpose = slot?.module || purposeLabel[item.purpose];
        const prompt = batchPrompt(item);
        const context = (imageCards ? [product?.name, product?.sku] : [productName, product?.sku, purpose])
          .filter(Boolean).join(' · ');
        const selected = selection === item.id;
        const hasRemovableResults = Boolean(row && results?.some((asset) =>
          asset.creation_id === item.id && asset.execution_id === row.execution.id && asset.removal === 'allowed',
        ));
        const checked = row ? selectedResults?.has(item.id) ?? false : selectedItems.includes(item.id);
        const selectable = rows && (row ? resultItemIds?.has(item.id) : canCreate);
        const canOpen = Boolean((row || canCreate) && rows && !busy);
        const thumbnail = (
          <BatchRowThumbnail
            number={number}
            result={src}
            photo={product && photo ? photoPreviewUrl(product.id, photo.file_id) : undefined}
            card={imageCards}
            disabled={!canOpen}
            onOpen={(event) => onOpen(item, event.currentTarget, row)}
          />
        );
        return (
          <li
            key={item.id}
            id={`batch-${item.id}`}
            data-openable={canOpen || undefined}
            className={[selected && 'batch-selected', invalid === item.id && 'batch-invalid']
              .filter(Boolean)
              .join(' ')}
            onClick={(event) => {
              if (
                !canOpen ||
                !(event.target instanceof Element) ||
                event.target.closest('button, a, input, [role="menu"], [role="menuitem"]')
              )
                return;
              const trigger = event.currentTarget.querySelector<HTMLButtonElement>(
                '.batch-item-actions > button',
              );
              if (trigger) onOpen(item, trigger, row);
            }}
          >
            <span className="batch-selection-cell">
              <input
                type="checkbox"
                aria-label={`选择第 ${number} 项${row ? '结果' : ''}`}
                checked={checked && Boolean(selectable)}
                disabled={busy || !selectable}
                onChange={(event) => (row ? onToggleResult : onToggleItem)?.(item, event.target.checked)}
              />
              <span className="batch-number">{number}</span>
            </span>
            {imageCards && thumbnail}
            <div className="batch-item-content">
              <strong className="batch-item-title" title={imageCards ? purpose : prompt}>
                {imageCards ? purpose : prompt}
              </strong>
              <div className="batch-item-context">
                {!imageCards && thumbnail}
                {context && <small title={context}>{context}</small>}
                {item.batch_import && (
                  <small className="batch-import-source" title={item.batch_import.filename}>
                    {item.batch_import.filename} · 第 {item.batch_import.number} 条
                  </small>
                )}
              </div>
              {imageCards && <small className="batch-item-prompt" title={prompt}>{prompt}</small>}
            </div>
            <small className="batch-item-specs">{specs}</small>
            <BatchItemStatus
              row={row}
              invalid={invalid === item.id}
              missing={!row && Boolean(item.batch_import?.missing_images?.length)}
              compact={imageCards}
            />
            <div className="batch-item-actions">
              {(row || canCreate) && (
                <button
                  id={`batch-open-${item.id}`}
                  className="batch-plain"
                  type="button"
                  aria-pressed={selected}
                  disabled={busy || !rows}
                  onClick={(event) => onOpen(item, event.currentTarget, row)}
                >
                {row ? '结果' : '编辑'} <RightOutlined aria-hidden="true" />
                </button>
              )}
              {(canCreate || row) && (
                <BatchRowMenu
                  number={number}
                  product={productName || item.product_id}
                  submitted={Boolean(row)}
                  disabled={busy || !rows}
                  canCreate={canCreate}
                  onRecord={(trigger) => {
                    if (row) onRecord(row, trigger, product);
                  }}
                  onEditPrompt={onEditPrompt ? (trigger) => onEditPrompt(item, trigger) : undefined}
                  onDeleteResults={hasRemovableResults && row && onDeleteResults
                    ? () => onDeleteResults(item, row) : undefined}
                  onCopy={(trigger) => onCopy(item, trigger)}
                  onImport={(trigger) => onImport(item, trigger)}
                  onRemove={() => onRemove(item)}
                />
              )}
            </div>
          </li>
        );
      })}
      {items.length === 0 && <li className="batch-empty">
        {media === 'video' ? <VideoCameraOutlined aria-hidden="true" /> : <PictureOutlined aria-hidden="true" />}
        <strong>暂无生成项</strong>
        {emptyHint && <small>{emptyHint}</small>}
      </li>}
    </ul>
  );
}
