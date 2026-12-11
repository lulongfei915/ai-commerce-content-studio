import { useEffect, useRef, useState } from 'react';
import { message, Tooltip } from 'antd';
import { ApiError } from '../../shared/api/client';
import {
  CloseOutlined,
  FileTextOutlined,
  MenuOutlined,
  PlusOutlined,
} from '@ant-design/icons';

import type { Session } from '../auth/session';
import { prefetchCanvas, type CanvasPrefetch } from '../canvas/canvasReads';
import { preloadCanvasPage } from '../canvas/canvasPageLoader';
import { ExpertIcon } from '../promptExpert/ExpertIcon';
import { PromptExpert } from '../promptExpert/PromptExpert';
import { CaseLibrary } from '../cases/CaseLibrary';
import { TemplateManager } from '../templates/TemplateManager';
import { ProductCatalog } from '../products/ProductCatalog';
import { ProductEditor } from '../products/ProductEditor';
import { productCategories } from '../products/api';
import type { Category, Product } from '../products/api';
import { getTask } from './api';
import type { Task } from './api';
import { TaskList } from './TaskList';
import { TaskEmpty } from './TaskEmpty';
import { TaskSetup } from './TaskSetup';
import { TaskStudio } from './TaskStudio';
import { prefetchQuick, type QuickPrefetch } from './quickReads';
import {
  forgetTask,
  readEntry,
  readTaskPreference,
  rememberEntry,
  rememberTask,
  type CreationEntry,
} from './entryPreference';
import { useSidebarLayout } from './useSidebarLayout';
import { SidebarAccount } from './SidebarAccount';
import studioMark from './studio-mark.svg';
import './workspace.css';
import { CompanyResults } from './CompanyResults';
import { creationEntries, creationModes, navigation, isCreationEntry } from './navigation';
import { canPreviewVideo, isSharedStudio } from '../auth/session';
import './home.css';
import './resources.css';

type View = CreationEntry | 'expert' | 'tasks' | 'products' | 'templates' | 'cases' | 'reviews' | 'assets';
type StudioPrefetch = CanvasPrefetch | QuickPrefetch;

function prefetchStudio(view: View, id: string, canCreate: boolean): StudioPrefetch | undefined {
  if (view === 'canvas') return prefetchCanvas(id);
  if (view === 'quick') return prefetchQuick(id, canCreate);
}

export function Workspace({
  session,
  busy,
  error,
  onLogout,
}: {
  session: Session;
  busy: boolean;
  error: string | null;
  onLogout: () => void;
}) {
  const [entry, setEntry] = useState(() => readEntry(session));
  const [feedback, feedbackHolder] = message.useMessage();
  const [view, setView] = useState<View>('tasks');
  const [assetReturnEntry, setAssetReturnEntry] = useState<CreationEntry>();
  const workbench = isCreationEntry(view);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const { collapsed, mobile, toggle } = useSidebarLayout();
  const toggleLabel = collapsed ? '展开侧栏' : '收起侧栏';
  const [expertScope, setExpertScope] = useState<{ task?: Task; product?: string; revision: number }>();
  const [current, setCurrent] = useState<Task>();
  const [archivedScope, setArchivedScope] = useState(false);
  const [archivedDelivery, setArchivedDelivery] = useState<Task>();
  const [quickPosition, setQuickPosition] = useState<string>();
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryError, setCategoryError] = useState(false);
  const [categoryRetry, setCategoryRetry] = useState(0);
  const [setup, setSetup] = useState<{ initial?: Product; task?: Task; initialEntry?: CreationEntry }>();
  const [editor, setEditor] = useState<{ product?: Product }>();
  const [revision, setRevision] = useState(0);
  const [taskError, setTaskError] = useState<true | {
    id: string; destination: View; viewArchive: boolean;
  }>();
  const [loadingTask, setLoadingTask] = useState(false);
  const taskRequest = useRef<AbortController>();
  const pendingStudioEntry = useRef<StudioPrefetch>();
  const [studioEntry, setStudioEntry] = useState<StudioPrefetch>();
  const navigationTrigger = useRef<HTMLButtonElement>(null);
  const navigationClose = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const [creativeDirty, setCreativeDirty] = useState(false);
  const [homeRetry, setHomeRetry] = useState(0);
  const canManage = session.permissions.includes('manage');
  const canCreate = session.permissions.includes('create');
  const canReview = session.permissions.includes('review');
  const resumeAction = `用${creationModes[entry].label}${canCreate ? '继续' : '查看'}`;

  useEffect(() => {
    const request = new AbortController();
    void productCategories(request.signal)
      .then((items) => {
        if (!request.signal.aborted) setCategories(items);
      })
      .catch(() => {
        if (!request.signal.aborted) setCategoryError(true);
      });
    return () => request.abort();
  }, [categoryRetry]);
  useEffect(() => () => {
    taskRequest.current?.abort();
    pendingStudioEntry.current?.cancel();
  }, []);
  useEffect(() => () => studioEntry?.cancel(), [studioEntry]);
  useEffect(() => {
    if (current) rememberTask(session, current);
  }, [current, session]);
  useEffect(() => {
    if (current || archivedDelivery ||
      (!isCreationEntry(view) && !['cases', 'reviews', 'assets'].includes(view))) return;
    const request = new AbortController();
    let prefetched: StudioPrefetch | undefined;
    let opened = false;
    taskRequest.current = request;
    setLoadingTask(true);
    setTaskError(undefined);
    async function loadInitialTask() {
      const stored = readTaskPreference(session);
      if (stored) {
        prefetched = prefetchStudio(view, stored, canCreate);
        pendingStudioEntry.current = prefetched;
        try {
          const task = await getTask(stored, request.signal);
          if (task.status !== 'archived') return task;
        } catch (cause) {
          if (!(cause instanceof ApiError) || ![403, 404].includes(cause.status)) throw cause;
        }
        if (!request.signal.aborted) forgetTask(session, stored);
      }
    }
    void loadInitialTask()
      .then((task) => {
        if (request.signal.aborted || !task) return;
        opened = true;
        setStudioEntry(prefetched);
        setCurrent(task);
      })
      .catch(() => {
        if (!request.signal.aborted) setTaskError(true);
      })
      .finally(() => {
        if (!request.signal.aborted) setLoadingTask(false);
        if (!opened) prefetched?.cancel();
        if (pendingStudioEntry.current === prefetched) pendingStudioEntry.current = undefined;
      });
    return () => {
      request.abort();
      if (!opened) prefetched?.cancel();
    };
  }, [view, current, archivedDelivery, homeRetry, session, canCreate]);
  useEffect(() => {
    if (!navigationOpen) return;
    if (!mobile) {
      setNavigationOpen(false);
      return;
    }
    navigationClose.current?.focus();
    const content = main.current;
    const trigger = navigationTrigger.current;
    const bar = trigger?.parentElement;
    const priorOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (content) content.inert = true;
    if (bar) bar.inert = true;
    return () => {
      document.body.style.overflow = priorOverflow;
      if (content) content.inert = false;
      if (bar) bar.inert = false;
      trigger?.focus();
    };
  }, [navigationOpen, mobile]);

  function closeNavigation() {
    setNavigationOpen(false);
  }

  function canLeave() {
    return !creativeDirty || window.confirm('当前创作草稿有未保存的编辑或正在处理。确定离开？');
  }

  const [referenceDraft, setReferenceDraft] = useState<string>();
  function navigate(next: View, position?: string, draftId?: string) {
    if (next === 'reviews' && !canReview) return;
    if (view === next && !archivedDelivery) {
      setNavigationOpen(false);
      return;
    }
    if (view !== next && !canLeave()) return false;
    setAssetReturnEntry(next === 'assets' && isCreationEntry(view) && current ? view : undefined);
    pendingStudioEntry.current?.cancel();
    pendingStudioEntry.current = undefined;
    setStudioEntry(undefined);
    if (next === 'expert') setExpertScope((previous) => previous ?? { revision: 0 });
    const nextEntry = isCreationEntry(next);
    if (!workbench || !nextEntry || current) {
      taskRequest.current?.abort();
      setLoadingTask(false);
      setTaskError(undefined);
    }
    if (nextEntry) {
      if (next === 'canvas') preloadCanvasPage();
      setEntry(next);
      rememberEntry(session, next);
    }
    setQuickPosition(next === 'quick' ? position : undefined);
    setReferenceDraft(draftId);
    setArchivedDelivery(undefined);
    setView(next);
    setNavigationOpen(false);
  }
  function openTask(id: string, destination: View = entry, viewArchive = false) {
    if (!canLeave()) return;
    if (destination === 'canvas') preloadCanvasPage();
    taskRequest.current?.abort();
    pendingStudioEntry.current?.cancel();
    const request = new AbortController();
    taskRequest.current = request;
    const prefetched = !viewArchive && !(view === destination && current?.id === id)
      ? prefetchStudio(destination, id, canCreate) : undefined;
    pendingStudioEntry.current = prefetched;
    let opened = false;
    setLoadingTask(true);
    setTaskError(undefined);
    void getTask(id, request.signal)
      .then((task) => {
        if (!request.signal.aborted) {
          setAssetReturnEntry(undefined);
          if (task.status === 'archived') {
            forgetTask(session, id);
            if (current?.id === id) setCurrent(undefined);
            setStudioEntry(undefined);
            setArchivedDelivery(viewArchive ? task : undefined);
            setView(viewArchive ? 'assets' : 'tasks');
            setNavigationOpen(false);
            return;
          }
          setArchivedDelivery(undefined);
          opened = true;
          if (view !== destination || current?.id !== id) setStudioEntry(prefetched);
          if (destination === 'expert') {
            setExpertScope((previous) => ({ task, revision: (previous?.revision ?? 0) + 1 }));
          } else {
            setCurrent(task);
          }
          setQuickPosition(undefined);
          setReferenceDraft(undefined);
          setView(destination);
          setNavigationOpen(false);
        }
      })
      .catch(() => {
        if (!request.signal.aborted) setTaskError({ id, destination, viewArchive });
      })
      .finally(() => {
        if (!request.signal.aborted) setLoadingTask(false);
        if (!opened) prefetched?.cancel();
        if (pendingStudioEntry.current === prefetched) pendingStudioEntry.current = undefined;
      });
  }

  const initialReads = studioEntry?.taskId === current?.id ? studioEntry : undefined;

  return (
    <section className="workspace" data-sidebar-collapsed={collapsed}>
      {feedbackHolder}
      <header className="work-mobile-bar">
        <button
          ref={navigationTrigger}
          type="button"
          aria-label={navigationOpen ? '关闭工作区导航' : '打开工作区导航'}
          aria-expanded={navigationOpen}
          aria-controls="work-sidebar"
          onClick={() => setNavigationOpen(!navigationOpen)}
        >
          {navigationOpen ? <CloseOutlined /> : <MenuOutlined />}
        </button>
        <strong>造物 Studio</strong>
      </header>
      <aside
        id="work-sidebar"
        className="work-sidebar"
        data-open={navigationOpen}
        role={mobile && navigationOpen ? 'dialog' : undefined}
        aria-modal={mobile && navigationOpen ? true : undefined}
        aria-label={mobile && navigationOpen ? '工作区导航' : undefined}
        onKeyDown={(event) => {
          if (navigationOpen && event.key === 'Escape') closeNavigation();
        }}
      >
        <div className="work-brand">
          <img className="work-brand-mark" src={studioMark} alt="" width="32" height="32" />
          <div className="work-brand-name">
            <strong>造物</strong>
            <small>STUDIO</small>
          </div>
          <button
            type="button"
            className="work-sidebar-toggle"
            title={toggleLabel}
            aria-label={toggleLabel}
            aria-expanded={!collapsed}
            aria-controls="work-sidebar"
            onClick={toggle}
          >
            <span className="work-sidebar-glyph" aria-hidden="true" />
          </button>
          <button
            ref={navigationClose}
            type="button"
            className="work-sidebar-close"
            aria-label="收起工作区导航"
            onClick={closeNavigation}
          >
            <CloseOutlined />
          </button>
        </div>
        <nav className="work-sidebar-nav" aria-label="工作区">
          <div className="work-creation-nav" role="group" aria-label="创作工作台">
            <Tooltip title={collapsed ? '全部任务' : null} placement="right" trigger={['hover', 'focus']}>
              <button
                type="button"
                aria-label="全部任务"
                aria-current={view === 'tasks' ? 'page' : undefined}
                onClick={() => navigate('tasks')}
              >
                <FileTextOutlined aria-hidden="true" />
                <span className="work-nav-label">全部任务</span>
              </button>
            </Tooltip>
            {creationEntries.flatMap((id) => {
              if (id === 'canvas' && !session.permissions.includes('view')) return [];
              const { label, Icon } = creationModes[id];
              const disabled = id === 'batch' && !canCreate;
              const control = (
                <Tooltip key={id} title={disabled ? '需要创作权限' : collapsed ? label : null}
                  placement="right" trigger={['hover', 'focus']}>
                  <button type="button" aria-label={label} disabled={disabled}
                    aria-current={view === id ? 'page' : undefined} onClick={() => navigate(id)}>
                    <Icon aria-hidden="true" />
                    <span className="work-nav-label">{label}</span>
                  </button>
                </Tooltip>
              );
              return id === 'quick' && canCreate ? [control, (
                <Tooltip key="expert" title={collapsed ? '提示词专家' : null} placement="right">
                  <button type="button" aria-label="提示词专家"
                    aria-current={view === 'expert' ? 'page' : undefined} onClick={() => navigate('expert')}>
                    <ExpertIcon /><span className="work-nav-label">提示词专家</span>
                  </button>
                </Tooltip>
              )] : [control];
            })}
          </div>
          {navigation
            .filter((item) => item.view !== 'templates' || canManage)
            .filter((item) => item.view !== 'reviews' || canReview)
            .map(({ view: destination, label, Icon }) => (
              <Tooltip
                key={destination}
                title={collapsed ? label : null}
                placement="right"
                trigger={['hover', 'focus']}
              >
                <button
                  type="button"
                  aria-label={label}
                  aria-current={view === destination ? 'page' : undefined}
                  onClick={() => navigate(destination)}
                >
                  <Icon aria-hidden="true" />
                  <span className="work-nav-label">{label}</span>
                </button>
              </Tooltip>
            ))}
        </nav>
        <SidebarAccount
          session={session}
          busy={busy}
          onLogout={() => {
            if (canLeave()) onLogout();
          }}
        />
      </aside>
      {navigationOpen && (
        <button
          type="button"
          className="work-sidebar-scrim"
          tabIndex={-1}
          aria-label="关闭侧栏"
          onClick={closeNavigation}
        />
      )}
      <div ref={main} className="work-main">
        {(view === 'tasks' || (workbench && !current)) && (
          <div className="work-row work-title">
            <h2>{view === 'tasks' ? '全部任务' : creationModes[view].label}</h2>
            {canCreate && view === 'tasks' && (
              <button type="button" className="work-primary" onClick={() => setSetup({})}>
                <PlusOutlined aria-hidden="true" /> 新建制作
              </button>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="work-error">
            {error}
          </p>
        )}
        {categoryError && (
          <p role="alert" className="work-error">
            品类字段未加载。{' '}
            <button
              type="button"
              onClick={() => {
                setCategoryError(false);
                setCategoryRetry((value) => value + 1);
              }}
            >
              重试
            </button>
          </p>
        )}
        {loadingTask && <p role="status">正在加载任务…</p>}
        {taskError && (
          <p role="alert" className="work-error">
            任务未加载，请重试。
            <button type="button" onClick={() => taskError === true
              ? setHomeRetry((n) => n + 1)
              : openTask(taskError.id, taskError.destination, taskError.viewArchive)}>
              重新加载任务
            </button>
          </p>
        )}
        {workbench && !current && !loadingTask && !taskError && (
          <TaskEmpty
            onCreate={canCreate ? () => setSetup({ initialEntry: view }) : undefined}
            onBrowse={() => navigate('tasks')}
          />
        )}
        {view === 'tasks' && (
          <TaskList action={canCreate ? '继续制作' : '查看任务'} actionHint={resumeAction} onOpen={openTask}
            onOpenExpert={canCreate ? (id) => openTask(id, 'expert') : undefined} showProgressTable
            lifecycle={{
              token: session.csrf_token,
              archived: archivedScope,
              onScopeChange: setArchivedScope,
              onViewArchived: (id) => openTask(id, 'assets', true),
              onChanged: (id, action) => {
                if (action === 'restore') return;
                forgetTask(session, id);
                if (current?.id === id) {
                  setCurrent(undefined);
                  setStudioEntry(undefined);
                  setQuickPosition(undefined);
                  setReferenceDraft(undefined);
                }
              },
            }} />
        )}
        {expertScope && canCreate && <div className="expert-view" hidden={view !== 'expert'}>
          <PromptExpert key={expertScope.revision} initialTask={expertScope.task}
            initialProduct={expertScope.product} token={session.csrf_token}
            onImported={(task, draft, destination, position) => {
              setCurrent(task);
              setStudioEntry(undefined);
              navigate(destination, position, draft.id);
              void feedback.success('提示词已写入制作草稿');
            }} />
        </div>}
        {((view === 'reviews' && canReview) || view === 'assets') && (
          <CompanyResults
            key={archivedDelivery?.id ?? view}
            review={view === 'reviews'}
            session={session}
            current={archivedDelivery ?? current}
            showLibraryReturn={!!assetReturnEntry}
            onReturn={() => navigate(assetReturnEntry ?? entry)}
            onTasks={() => navigate('tasks')}
            onSelectTask={archivedDelivery ? undefined : (id) => openTask(id, 'assets')}
            onCreatePosition={(position) => navigate('quick', position)}
            onTaskChange={setCurrent}
            onReferenced={(draft) => {
              void feedback.success('已引用至草稿');
              navigate(draft.entry ?? 'quick', undefined, draft.id);
            }}
          />
        )}
        {view === 'cases' && (
          <CaseLibrary
            categories={categories}
            token={session.csrf_token}
            canManage={canManage}
            current={current}
            canCreate={canCreate}
            canPlayVideo={canPreviewVideo(session)}
          />
        )}
        {view === 'templates' && canManage && (
          <TemplateManager categories={categories} session={session} />
        )}
        {workbench && current && (
          <TaskStudio
            key={`${current.id}:${view}`}
            entry={view}
            task={current}
            categories={categories}
            session={session}
            initialPosition={quickPosition}
            initialDraft={referenceDraft}
            initialCanvas={initialReads && 'result' in initialReads ? initialReads : undefined}
            initialQuick={initialReads && 'results' in initialReads ? initialReads : undefined}
            onDirty={setCreativeDirty}
            onProductSaved={(product) => {
              setCurrent((task) =>
                task?.id === current.id
                  ? {
                      ...task,
                      products: task.products.map((item) =>
                        item.id === product.id ? product : item,
                      ),
                    }
                  : task,
              );
              setRevision((value) => value + 1);
            }}
            onBack={() => { navigate('tasks'); }}
            onSelectTask={(id) => openTask(id, view)}
            onOpenExpert={canCreate ? (product) => {
              if (navigate('expert') === false) return;
              setExpertScope((previous) => ({ task: current, product, revision: (previous?.revision ?? 0) + 1 }));
            } : undefined}
            onReview={canReview ? () => navigate('reviews') : undefined}
            onDelivery={isSharedStudio(session) ? () => navigate('assets') : undefined}
            onOpenCases={canManage ? () => navigate('cases') : undefined}
            onTaskChange={setCurrent}
            onAddProducts={() => setSetup({ task: current })}
          />
        )}
        {view === 'products' && (
          <ProductCatalog
            categories={categories}
            canCreate={canCreate}
            revision={revision}
            token={session.csrf_token}
            onCreate={() => setEditor({})}
            onEdit={(product) => setEditor({ product })}
            onStart={(initial) => setSetup({ initial })}
          />
        )}
        {editor && (
          <ProductEditor
            categories={categories}
            product={editor.product}
            token={session.csrf_token}
            onClose={() => setEditor(undefined)}
            onSave={(product, start) => {
              setRevision((value) => value + 1);
              setEditor(undefined);
              if (start) setSetup({ initial: product });
            }}
          />
        )}
        {setup && (
          <TaskSetup
            {...setup}
            categories={categories}
            token={session.csrf_token}
            onClose={() => setSetup(undefined)}
            onSave={(task, destination) => {
              taskRequest.current?.abort();
              pendingStudioEntry.current?.cancel();
              pendingStudioEntry.current = undefined;
              if (!setup.task) setStudioEntry(undefined);
              setLoadingTask(false);
              setTaskError(undefined);
              setCurrent(task);
              if (!setup.task) {
                setEntry(destination);
                rememberEntry(session, destination);
                setQuickPosition(undefined);
                setReferenceDraft(undefined);
                setView(destination);
              }
              setSetup(undefined);
            }}
          />
        )}
      </div>
    </section>
  );
}
