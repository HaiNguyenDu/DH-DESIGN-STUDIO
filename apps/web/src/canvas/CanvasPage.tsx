import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectSummary, ServerEvent } from '@studio/contract';
import { createAnchor } from '@studio/contract/anchor';
import { api, snapshotUrl } from '../api/client.js';
import { useConnection, useServerEvents } from '../api/connection.js';
import type { Draft } from '../comments/CommentOverlay.js';
import { CommentsPanel } from '../comments/CommentsPanel.js';
import { DEFAULT_FILTER, type ThreadFilter } from '../comments/threads.js';
import { useComments, useCommentsState } from '../comments/useComments.js';
import { vi } from '../i18n/vi.js';
import { InspectPanel, type ContrastSource } from '../inspect/InspectPanel.js';
import { InspectStore } from '../inspect/inspect-store.js';
import { useInspectKeys } from '../inspect/useInspect.js';
import type { PaletteItem } from '../palette/filter.js';
import { usePaletteItems } from '../palette/PaletteProvider.js';
import { useWorkspaces } from '../pages/useHomeData.js';
import { PrototypeOverlay } from '../prototype/PrototypeOverlay.js';
import { resolveStart } from '../prototype/navigation.js';
import { usePrototype } from '../prototype/usePrototype.js';
import { homePath, navigate, projectPath } from '../router.js';
import { ConnectionBar } from '../shell/ConnectionBar.js';
import { Icon } from '../shell/Icon.js';
import { CopyButton } from '../pages/CopyButton.js';
import { useStudioTheme } from '../theme/StudioThemeProvider.js';
import { fitBounds, type Camera, type Size } from './camera.js';
import { CanvasTopbar, type ZoomAction } from './CanvasTopbar.js';
import { CanvasView, type CanvasHandle } from './CanvasView.js';
import { cameraFromView, parseDeepLink, serializeDeepLink, viewOf } from './deep-link.js';
import { describeFrames } from './frame-info.js';
import { frameOrigin } from './frame-origin.js';
import { InfoPanel, type RightTab } from './InfoPanel.js';
import { LayerPanel } from './LayerPanel.js';
import { escapeAction, modeForKey, type CanvasMode } from './modes.js';
import type { FlashEntry } from './OverlayLayer.js';
import type { AnchorHit } from './FrameLayer.js';
import { useCanvasData } from './useCanvasData.js';

const FLASH_MS = 450;
/** Zoom tối thiểu khi bay tới một ghim: đủ lớn để frame thành iframe (từ 35%). */
const PIN_FOCUS_ZOOM = 0.75;
/** Đợi canvas của page khác dựng xong (camera khởi tạo) trước khi bay. */
const PAGE_SWITCH_MS = 150;
const RELOAD_DEBOUNCE_MS = 150;

/** Màn project: thanh trên, panel Page/Layer, canvas, panel Thông tin; live reload qua WS. */
export function CanvasPage({ workspace, project, search }: { workspace: string; project: string; search: URLSearchParams }) {
  const ref = `${workspace}/${project}`;
  const link = useMemo(() => parseDeepLink(search), []); // chỉ đọc URL lúc mở trang
  const [appThemeChoice, setAppThemeChoice] = useState<string | undefined>(link.theme);
  const { load, reload } = useCanvasData(workspace, project, appThemeChoice);
  const canvas = load.state === 'ready' ? load.canvas : null;
  const appTheme = appThemeChoice ?? canvas?.theme ?? 'light';

  const [pageId, setPageId] = useState<'design' | 'system'>('design');
  const [selectedId, setSelectedId] = useState<string | null>(link.frame ?? null);
  const [panelsHidden, setPanelsHidden] = useState(false);
  const [minimapVisible, setMinimapVisible] = useState(true);
  const [mode, setMode] = useState<CanvasMode>('view');
  const [tab, setTab] = useState<RightTab>('info');
  const inspect = useMemo(() => new InspectStore(), []);
  const [commentFilter, setCommentFilter] = useState<ThreadFilter>(DEFAULT_FILTER);
  /** Thread đang mở popover, và ghim tạm đang soạn (không đồng thời). */
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftKey = useRef(0);
  const [filter, setFilter] = useState('');
  const [zoomPercent, setZoomPercent] = useState(100);
  const [imageVersions, setImageVersions] = useState<Record<string, string>>({});
  const [snapshotTicks, setSnapshotTicks] = useState<Record<string, number>>({});
  const [liveVersions, setLiveVersions] = useState<Record<string, string>>({});
  const [flashes, setFlashes] = useState<FlashEntry[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const handle = useRef<CanvasHandle>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { socket } = useConnection();
  const studioTheme = useStudioTheme();
  const { load: workspaces } = useWorkspaces();
  const origin = useMemo(frameOrigin, []);

  const comments = useComments(workspace, project, appTheme);
  const commentsState = useCommentsState(comments);
  const openComments = commentsState.comments.filter((comment) => comment.status === 'open').length;

  const page = canvas?.pages.find((candidate) => candidate.id === pageId) ?? canvas?.pages[0];
  const frames = useMemo(() => describeFrames(page?.frames ?? []), [page]);
  const sections = page?.sections ?? [];
  const selected = frames.find((frame) => frame.id === selectedId) ?? null;
  const loading = load.state === 'loading';
  const totalFrames = canvas?.pages.reduce((sum, candidate) => sum + candidate.frames.length, 0) ?? 0;
  const workspaceName = (workspaces.state === 'ready' ? workspaces.data.find((item) => item.slug === workspace)?.name : undefined) ?? workspace;

  // Frame tải mới thì bỏ phiên bản cũ đã ghi đè (theo canvas mới nhất, trừ khi server đã báo phiên bản mới hơn).
  const scheduleReload = useCallback(() => {
    clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(reload, RELOAD_DEBOUNCE_MS);
  }, [reload]);
  useEffect(() => () => clearTimeout(reloadTimer.current), []);

  const flash = useCallback((id: string) => {
    const entry = { id, key: Date.now() };
    setFlashes((list) => [...list.filter((item) => item.id !== id), entry]);
    setTimeout(() => setFlashes((list) => list.filter((item) => item !== entry)), FLASH_MS);
  }, []);

  const onEvent = useCallback(
    (event: ServerEvent) => {
      if (!('project' in event.data) || event.data.project !== ref) return;
      if (event.event === 'frame.changed') {
        // Cập nhật tại chỗ: iframe nạp lại, viền nhấp nháy một lần, camera không nhảy.
        setLiveVersions((versions) => ({ ...versions, [event.data.id]: event.data.version }));
        flash(event.data.id);
        scheduleReload();
      } else if (event.event === 'frame.snapshot') {
        if (event.data.theme === appTheme) {
          setImageVersions((versions) => ({ ...versions, [event.data.id]: event.data.version }));
          setSnapshotTicks((ticks) => ({ ...ticks, [event.data.id]: (ticks[event.data.id] ?? 0) + 1 }));
        }
      } else if (event.event === 'frame.error' || event.event === 'project.updated' || event.event === 'project.error') {
        scheduleReload();
      }
    },
    [ref, appTheme, flash, scheduleReload],
  );
  useServerEvents(onEvent, reload);

  // Đổi theme app: ảnh và kết quả lỗi theo theme mới.
  useEffect(() => setImageVersions({}), [appTheme]);

  useEffect(() => {
    api.listProjects(workspace).then(setProjects, () => undefined);
  }, [workspace]);

  // Chọn trong URL không còn tồn tại thì bỏ.
  useEffect(() => {
    if (canvas && selectedId && !canvas.pages.some((candidate) => candidate.frames.some((frame) => frame.id === selectedId))) setSelectedId(null);
  }, [canvas, selectedId]);

  const writeUrl = useCallback(
    (camera: Camera, viewport: Size, frame: string | null, theme: string | undefined) => {
      const query = serializeDeepLink({ ...(frame && { frame }), ...(viewport.width > 0 && { view: viewOf(camera, viewport) }), ...(theme && { theme }) });
      history.replaceState(null, '', projectPath(workspace, project, query));
    },
    [workspace, project],
  );
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const themeRef = useRef(appThemeChoice);
  themeRef.current = appThemeChoice;

  // Đổi theme app thì URL cập nhật ngay (không đợi camera đứng yên).
  useEffect(() => {
    const view = handle.current;
    if (view && appThemeChoice) writeUrl(view.camera(), view.viewport(), selectedRef.current, appThemeChoice);
  }, [appThemeChoice, writeUrl]);

  const onSettle = useCallback(
    (camera: Camera, viewport: Size, visible: string[]) => {
      setZoomPercent(Math.round(camera.z * 100));
      writeUrl(camera, viewport, selectedRef.current, themeRef.current);
      socket.send('viewport.visible', { project: ref, frames: visible, theme: appTheme === 'dark' ? 'dark' : 'light' });
    },
    [writeUrl, socket, ref, appTheme],
  );

  const select = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      const view = handle.current;
      if (view) writeUrl(view.camera(), view.viewport(), id, themeRef.current);
    },
    [writeUrl],
  );

  const selectAndFit = useCallback(
    (id: string) => {
      const target = canvas?.pages.find((candidate) => candidate.frames.some((frame) => frame.id === id));
      if (target && target.id !== pageId) setPageId(target.id);
      select(id);
      setTimeout(() => handle.current?.fitFrame(id), target && target.id !== pageId ? 50 : 0);
    },
    [canvas, pageId, select],
  );

  const initialCamera = useCallback(
    (viewport: Size, bounds: { x: number; y: number; width: number; height: number } | null): Camera => {
      if (link.view) return cameraFromView(link.view, viewport);
      const target = link.frame ? frames.find((frame) => frame.id === link.frame) : undefined;
      if (target) return fitBounds(target, viewport);
      return bounds ? fitBounds(bounds, viewport) : { x: 0, y: 0, z: 1 };
    },
    [link, frames],
  );

  const onZoom = useCallback((action: ZoomAction) => {
    const view = handle.current;
    if (!view) return;
    if (action === 'in') view.zoomStep(1);
    else if (action === 'out') view.zoomStep(-1);
    else if (action === 'all') view.fitAll();
    else if (action === 'selection') view.fitSelection();
    else view.zoomTo(Number(action) / 100);
  }, []);

  useInspectKeys(inspect, mode === 'inspect');
  // Vào chế độ Inspect hoặc Góp ý thì panel phải mở tab của chế độ đó; rời Góp ý thì bỏ ô soạn đang mở.
  useEffect(() => {
    if (mode === 'inspect') setTab('inspect');
    else if (mode === 'comment') setTab('comment');
    else setDraft(null);
  }, [mode]);

  const allFrames = useMemo(() => (canvas?.pages ?? []).flatMap((candidate) => describeFrames(candidate.frames)), [canvas]);
  const openRef = useRef(openId);
  openRef.current = openId;

  // Prototype toàn cửa sổ: màn bắt đầu là frame đang chọn, không có thì `start` của luồng đầu, không có nữa thì frame đầu.
  const proto = usePrototype(handle, selectedId, select);
  const frameIds = useMemo(() => allFrames.map((frame) => frame.id), [allFrames]);
  const openPrototype = useCallback(
    (opener: HTMLElement | null, flowStart?: string) => {
      const start = flowStart ?? resolveStart({ selected: selectedRef.current, frameIds, flows: canvas?.flows });
      if (start) proto.open(start, opener);
    },
    [frameIds, canvas, proto.open],
  );
  const openPrototypeKey = useRef(() => openPrototype(null));
  openPrototypeKey.current = () => openPrototype(null);
  const openOnCanvas = useCallback(
    (id: string) => {
      proto.dismiss();
      selectAndFit(id);
    },
    [proto.dismiss, selectAndFit],
  );

  // Ẩn popover thread: trả focus về ghim của thread (ghim đang ẩn thì về canvas).
  const hideThread = useCallback(() => {
    const id = openRef.current;
    setOpenId(null);
    requestAnimationFrame(() => {
      const pin = id ? document.querySelector<HTMLElement>(`[data-pin="${id}"]`) : null;
      if (pin) pin.focus();
      else handle.current?.focus();
    });
  }, []);
  const cancelDraft = useCallback(() => {
    setDraft(null);
    handle.current?.focus();
  }, []);

  // Bấm một phần tử trong iframe ở chế độ Góp ý: ghim tạm và ô soạn tại chỗ.
  const onAnchorHit = useCallback((frame: string, hit: AnchorHit) => {
    if (!hit.target) return;
    const anchor = createAnchor({ node: hit.target.node, rect: hit.target.rect, text: hit.target.text }, hit.point);
    draftKey.current += 1;
    setOpenId(null);
    setDraft({ key: draftKey.current, frame, anchor });
  }, []);

  const sendDraft = useCallback(
    async (target: Draft, body: string) => {
      comments.upsert(await api.createComment(workspace, project, { frame: target.frame, anchor: target.anchor, body }));
      setDraft(null);
      handle.current?.focus();
    },
    [comments, workspace, project],
  );

  // Bấm một ghim: mở popover tại chỗ. Bấm một hàng ở panel: camera bay tới ghim, rồi mới mở popover.
  const openThread = useCallback((id: string) => {
    setDraft(null);
    setOpenId(id);
  }, []);
  const flyToThread = useCallback(
    async (id: string) => {
      const comment = comments.state.comments.find((candidate) => candidate.id === id);
      const target = comment && canvas?.pages.find((candidate) => candidate.frames.some((frame) => frame.id === comment.frame));
      const frame = target && describeFrames(target.frames).find((candidate) => candidate.id === comment.frame);
      if (!comment || !target || !frame) {
        openThread(id);
        return;
      }
      setDraft(null);
      setOpenId(null);
      if (target.id !== pageId) {
        setPageId(target.id);
        await new Promise((resolve) => setTimeout(resolve, PAGE_SWITCH_MS));
      }
      select(frame.id);
      const point = comments.state.pins[id]?.point ?? comment.anchor.framePoint;
      await handle.current?.flyToPoint({ x: frame.x + point.x, y: frame.y + point.y }, PIN_FOCUS_ZOOM);
      setOpenId(id);
    },
    [comments, canvas, pageId, select, openThread],
  );

  // Esc: đóng ô soạn hoặc popover, rồi bỏ chọn phần tử, rồi về chế độ Xem, rồi bỏ chọn frame.
  const onEscape = useCallback(() => {
    const action = escapeAction({ mode, popover: draft !== null || openId !== null, node: inspect.state.selected !== null, frame: selectedId !== null });
    if (action === 'close-popover') {
      if (draft) cancelDraft();
      else hideThread();
    } else if (action === 'clear-node') inspect.clear();
    else if (action === 'to-view') setMode('view');
    else if (action === 'clear-frame') select(null);
  }, [mode, draft, openId, inspect, selectedId, select, cancelDraft, hideThread]);

  // Ảnh chụp 2x để tính tương phản: đúng phiên bản của iframe đang xem và đúng theme app (AC16).
  const contrastSource = useCallback(
    (id: string): ContrastSource | null => {
      const version = liveVersions[id] ?? frames.find((frame) => frame.id === id)?.version;
      return version ? { url: snapshotUrl(workspace, project, id, version, appTheme, '2x'), retry: snapshotTicks[id] ?? 0 } : null;
    },
    [liveVersions, frames, workspace, project, appTheme, snapshotTicks],
  );

  // Phím tắt của trang: ⌘\ ẩn/hiện panel, ⌘F lọc layer, M minimap, V/I/C chế độ, P chạy thử.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((event.target as HTMLElement).tagName);
      const nextMode = typing ? null : modeForKey(event);
      if (mod && event.code === 'Backslash') {
        event.preventDefault();
        setPanelsHidden((hidden) => !hidden);
      } else if (mod && event.code === 'KeyF') {
        event.preventDefault();
        setPanelsHidden(false);
        filterRef.current?.focus();
      } else if (!mod && !typing && event.code === 'KeyM') {
        setMinimapVisible((visible) => !visible);
      } else if (!mod && !typing && !event.altKey && !event.shiftKey && !event.repeat && event.code === 'KeyP') {
        openPrototypeKey.current();
      } else if (nextMode) {
        setMode(nextMode);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleAppTheme = useCallback(() => {
    const themes = canvas?.themes ?? [];
    if (themes.length > 1) setAppThemeChoice(themes.find((theme) => theme !== appTheme));
  }, [canvas, appTheme]);

  const paletteItems = useMemo<PaletteItem[]>(() => {
    const sectionName = new Map((canvas?.pages ?? []).flatMap((candidate) => candidate.sections).map((section) => [section.id, section.name]));
    const all = (canvas?.pages ?? []).flatMap((candidate) => describeFrames(candidate.frames));
    return [
      ...all.map((frame): PaletteItem => ({ id: `frame-${frame.id}`, group: 'screens', code: frame.code, name: frame.title, meta: frame.section ? sectionName.get(frame.section) : undefined, run: () => selectAndFit(frame.id) })),
      { id: 'cmd-fit-all', group: 'commands', name: vi.canvas.zoomFitAll, keys: '⇧1', run: () => onZoom('all') },
      { id: 'cmd-fit-selection', group: 'commands', name: vi.canvas.zoomFitSelection, keys: '⇧2', run: () => onZoom('selection') },
      { id: 'cmd-zoom-100', group: 'commands', name: vi.canvas.zoomReset, keys: '⇧0', run: () => onZoom('100') },
      ...(frameIds.length === 0
        ? []
        : [
            { id: 'cmd-prototype', group: 'commands', name: vi.prototype.run, keys: 'P', run: () => openPrototype(null) } satisfies PaletteItem,
            ...(canvas?.flows ?? [])
              .filter((flow) => frameIds.includes(flow.start))
              .map((flow): PaletteItem => ({ id: `cmd-prototype-${flow.id}`, group: 'commands', name: vi.prototype.runFlow(flow.name), run: () => openPrototype(null, flow.start) })),
          ]),
      { id: 'cmd-app-theme', group: 'commands', name: vi.palette.toggleAppTheme, run: toggleAppTheme },
      { id: 'cmd-studio-theme', group: 'commands', name: vi.palette.toggleStudioTheme, run: studioTheme.toggle },
      { id: 'cmd-panels', group: 'commands', name: vi.palette.togglePanels, keys: '⌘\\', run: () => setPanelsHidden((hidden) => !hidden) },
      { id: 'cmd-home', group: 'commands', name: vi.palette.goHome, run: () => navigate(homePath(workspace)) },
      ...projects.filter((item) => !item.unreadable && item.slug !== project).map((item): PaletteItem => ({ id: `project-${item.slug}`, group: 'projects', name: item.name, meta: workspaceName, run: () => navigate(projectPath(workspace, item.slug)) })),
    ];
  }, [canvas, projects, selectAndFit, onZoom, toggleAppTheme, studioTheme.toggle, workspace, project, workspaceName, frameIds, openPrototype]);
  usePaletteItems(paletteItems);

  if (load.state === 'error' && load.status === 404) {
    return (
      <div className="shell-home">
        <div className="page" style={{ gridColumn: '1 / -1', gridRow: '1 / -1' }}>
          <div className="empty-wrap">
            <div className="empty empty--card" role="alert">
              <span className="empty__icon"><Icon name="file-warning" size={20} /></span>
              <h2 className="empty__title">{vi.errors.projectMissing}</h2>
              <a className="btn btn--secondary" href={homePath(workspace)} onClick={(event) => { event.preventDefault(); navigate(homePath(workspace)); }}>{vi.errors.backHome}</a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const command = vi.canvas.onboardCommand(canvas?.name ?? project);
  return (
    <div className={`shell-canvas${panelsHidden ? ' hide-panels' : ''}`} data-testid="canvas-shell">
      <CanvasTopbar
        workspace={workspace}
        project={project}
        workspaceName={workspaceName}
        projectName={canvas?.name ?? project}
        pages={canvas?.pages ?? [{ id: 'design' }]}
        pageId={page?.id ?? pageId}
        onPage={setPageId}
        mode={mode}
        onMode={setMode}
        zoomPercent={zoomPercent}
        onZoom={onZoom}
        themes={canvas?.themes ?? []}
        appTheme={appTheme}
        onAppTheme={setAppThemeChoice}
        onPrototype={openPrototype}
        prototypeDisabled={frameIds.length === 0}
      />
      <ConnectionBar />
      <LayerPanel
        pages={canvas?.pages ?? [{ id: 'design' }]}
        pageId={page?.id ?? pageId}
        onPage={setPageId}
        loading={loading}
        sections={sections}
        frames={frames}
        selectedId={selectedId}
        errors={canvas?.errors ?? []}
        onSelect={selectAndFit}
        filter={filter}
        onFilter={setFilter}
        filterRef={filterRef}
        hidden={panelsHidden}
      />
      <CanvasView
        key={page?.id ?? 'loading'}
        ref={handle}
        workspace={workspace}
        project={project}
        sections={sections}
        frames={frames}
        selectedId={selectedId}
        appTheme={appTheme}
        origin={origin}
        imageVersions={imageVersions}
        snapshotTicks={snapshotTicks}
        liveVersions={liveVersions}
        flashes={flashes}
        minimapVisible={minimapVisible}
        mode={mode}
        inspect={inspect}
        comments={comments}
        commentLayer={{ workspace, project, statusFilter: commentFilter.status, openId, draft, onOpen: openThread, onHide: hideThread, onCancelDraft: cancelDraft, onSend: sendDraft }}
        onAnchorHit={onAnchorHit}
        initialCamera={initialCamera}
        onSelect={select}
        onSettle={onSettle}
        onEscape={onEscape}
      >
        {loading && (
          <div className="canvas__world" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <div key={index} className="frame-slot frame-slot--loading" style={{ left: 64 + index * 532, top: 120, width: 412, height: 915 }}>
                <span className="skeleton" style={{ position: 'absolute', inset: 0 }} />
              </div>
            ))}
          </div>
        )}
        {canvas && totalFrames === 0 && (
          <div className="canvas-onboard">
            <div className="empty empty--card">
              <span className="empty__icon"><Icon name="frame" size={20} /></span>
              <h2 className="empty__title">{vi.canvas.onboardTitle}</h2>
              <ol className="empty__steps">{vi.canvas.onboardSteps.map((step) => <li key={step}>{step}</li>)}</ol>
              <div className="command">
                <span className="command__text">{command}</span>
                <CopyButton text={command} label={vi.canvas.copy} doneLabel={vi.canvas.copied} withText />
              </div>
            </div>
          </div>
        )}
      </CanvasView>
      <InfoPanel
        tab={tab}
        onTab={setTab}
        inspect={<InspectPanel store={inspect} appTheme={appTheme} contrastSource={contrastSource} />}
        comment={<CommentsPanel state={commentsState} frames={allFrames} filter={commentFilter} onFilter={setCommentFilter} openId={openId} onOpen={(id) => void flyToThread(id)} />}
        openComments={openComments}
        frame={selected} sectionName={sections.find((section) => section.id === selected?.section)?.name} errors={canvas?.errors ?? []} hidden={panelsHidden} />
      {proto.start !== null && (
        <PrototypeOverlay workspace={workspace} project={project} origin={origin} appTheme={appTheme} frames={allFrames} liveVersions={liveVersions} start={proto.start} onClose={proto.close} onOpenOnCanvas={openOnCanvas} />
      )}
    </div>
  );
}
