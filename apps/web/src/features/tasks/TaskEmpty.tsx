import { FileTextOutlined, PlusOutlined } from '@ant-design/icons';

export function TaskEmpty({ search = false, archived = false, onCreate, onBrowse }: {
  search?: boolean;
  archived?: boolean;
  onCreate?: () => void;
  onBrowse?: () => void;
}) {
  return (
    <div className="task-empty">
      <span className="task-empty-icon"><FileTextOutlined aria-hidden="true" /></span>
      <h3>{onBrowse ? '请选择制作任务' : search ? '未找到匹配的任务' : archived ? '暂无归档任务' : '暂无任务'}</h3>
      {search && <p className="work-muted">可用任务名称、商品名称或 SKU 搜索。</p>}
      {(onCreate || onBrowse) && (
        <div className="task-empty-actions">
          {onCreate && (
            <button type="button" className="work-primary" onClick={onCreate}>
              <PlusOutlined aria-hidden="true" /> 新建制作
            </button>
          )}
          {onBrowse && <button type="button" onClick={onBrowse}>查看全部任务</button>}
        </div>
      )}
    </div>
  );
}
