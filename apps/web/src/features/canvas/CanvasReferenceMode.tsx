import { AimOutlined, ArrowLeftOutlined, CloseOutlined } from '@ant-design/icons';
import { useLayoutEffect, useRef } from 'react';

export function CanvasReferenceMode({
  busy, error, hasCandidates, onReturn,
}: {
  busy: boolean;
  error: string;
  hasCandidates: boolean;
  onReturn: () => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    back.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="canvas-reference-mode" role="group" aria-label="画布参考">
      <div className="canvas-reference-mode-bar">
        <div className="canvas-reference-mode-label" role="status">
          <AimOutlined aria-hidden="true" />
          {busy ? '正在添加参考…' : hasCandidates ? '从画布选择参考素材' : '没有可新增的画布素材'}
        </div>
        <div className="canvas-reference-mode-actions">
          <button ref={back} type="button" onClick={onReturn} disabled={busy}>
            <ArrowLeftOutlined aria-hidden="true" /> 返回节点
          </button>
          <button type="button" onClick={onReturn} disabled={busy} aria-label="退出画布参考" title="退出画布参考">
            <CloseOutlined aria-hidden="true" />
          </button>
        </div>
      </div>
      {error && <p role="alert" className="canvas-reference-error">{error}</p>}
    </div>
  );
}
