#[tauri::command]
pub(crate) async fn align_chat_list(window: tauri::Window, min_width: f64) -> Result<(), String> {
    if window.label() != "main" {
        return Err("无法对齐聊天列表".into());
    }
    #[cfg(windows)]
    return windows::align(window, min_width).await;
    #[cfg(not(windows))]
    {
        let _ = (window, min_width);
        Err("未找到可对齐的 Codex 聊天列表".into())
    }
}

#[cfg(windows)]
mod windows {
    use crate::desktop_logs::Source;
    use ::windows::{
        core::Result as WinResult,
        Win32::{
            Foundation::{E_ABORT, E_POINTER, HWND, LPARAM, LRESULT, RECT, SIZE, WPARAM},
            Graphics::Gdi::{
                GetMonitorInfoW, MonitorFromRect, MonitorFromWindow, MONITORINFO,
                MONITOR_DEFAULTTONULL,
            },
            System::Com::{
                CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
                COINIT_MULTITHREADED,
            },
            UI::{
                Accessibility::{
                    CUIAutomation8, IUIAutomation2, IUIAutomationCacheRequest,
                    IUIAutomationElement, IUIAutomationTreeWalker,
                    PropertyConditionFlags_MatchSubstring, TreeScope_Descendants,
                    UIA_BoundingRectanglePropertyId, UIA_ClassNamePropertyId,
                    UIA_IsOffscreenPropertyId, UIA_NativeWindowHandlePropertyId,
                    UIA_ScrollPatternId,
                },
                HiDpi::{
                    GetDpiForWindow, SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT,
                    DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
                },
                Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
                WindowsAndMessaging::{
                    GetAncestor, GetClientRect, GetWindow, GetWindowRect, GetWindowThreadProcessId,
                    IsIconic, IsWindowVisible, IsZoomed, SetWindowPos, GA_ROOT, GW_OWNER,
                    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER,
                    WINDOWPOS, WM_GETDPISCALEDSIZE, WM_WINDOWPOSCHANGING,
                },
            },
        },
    };
    use std::{
        cell::Cell,
        collections::VecDeque,
        mem::size_of,
        sync::mpsc,
        time::{Duration, Instant},
    };
    use tauri::Manager;

    const MISSING: &str = "未找到可对齐的 Codex 聊天列表";
    const TOO_SMALL: &str = "聊天列表无法容纳当前窗口尺寸";
    const MOVED: &str = "窗口已移动，请重新对齐";
    const FAILED: &str = "无法对齐聊天列表";

    struct Com;
    impl Drop for Com {
        fn drop(&mut self) {
            unsafe {
                CoUninitialize();
            }
        }
    }
    struct PhysicalDpi(DPI_AWARENESS_CONTEXT);
    impl PhysicalDpi {
        fn enter() -> Option<Self> {
            let previous =
                unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
            (!previous.0.is_null()).then_some(Self(previous))
        }
    }
    impl Drop for PhysicalDpi {
        fn drop(&mut self) {
            unsafe {
                SetThreadDpiAwarenessContext(self.0);
            }
        }
    }

    fn positive(rect: RECT) -> bool {
        rect.right > rect.left && rect.bottom > rect.top
    }
    fn contains(outer: RECT, inner: RECT) -> bool {
        positive(inner)
            && inner.left >= outer.left
            && inner.top >= outer.top
            && inner.right <= outer.right
            && inner.bottom <= outer.bottom
    }
    fn intersection(a: RECT, b: RECT) -> Option<RECT> {
        let rect = RECT {
            left: a.left.max(b.left),
            top: a.top.max(b.top),
            right: a.right.min(b.right),
            bottom: a.bottom.min(b.bottom),
        };
        positive(rect).then_some(rect)
    }
    fn bounds(hwnd: HWND) -> WinResult<RECT> {
        let mut rect = RECT::default();
        unsafe { GetWindowRect(hwnd, &mut rect)? };
        Ok(rect)
    }
    fn owner(hwnd: HWND) -> HWND {
        unsafe { GetWindow(hwnd, GW_OWNER) }.unwrap_or_default()
    }
    fn pid(hwnd: HWND) -> u32 {
        let mut pid = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
        }
        pid
    }

    fn target_window(pane: HWND, source: &Source) -> Result<HWND, String> {
        let owner = owner(pane);
        let hwnd = if pid(owner) == source.pid() {
            owner
        } else {
            HWND(source.renderer_window().ok_or(MISSING)? as *mut _)
        };
        if unsafe { IsWindowVisible(hwnd).as_bool() && !IsIconic(hwnd).as_bool() } {
            Ok(hwnd)
        } else {
            Err(MISSING.into())
        }
    }

    fn class(element: &IUIAutomationElement) -> String {
        unsafe { element.CachedClassName() }
            .map(|name| name.to_string())
            .unwrap_or_default()
    }
    fn visible_bounds(element: &IUIAutomationElement) -> Option<RECT> {
        unsafe {
            if element.CachedIsOffscreen().ok()?.as_bool() {
                return None;
            }
            element
                .CachedBoundingRectangle()
                .ok()
                .filter(|rect| positive(*rect))
        }
    }
    struct Tree {
        root: HWND,
        walker: IUIAutomationTreeWalker,
        cache: IUIAutomationCacheRequest,
        deadline: Instant,
    }
    impl Tree {
        fn owns(&self, node: &IUIAutomationElement) -> bool {
            let native = unsafe { node.CachedNativeWindowHandle() }.unwrap_or_default();
            native.0.is_null() || unsafe { GetAncestor(native, GA_ROOT) } == self.root
        }

        fn children(&self, node: &IUIAutomationElement) -> WinResult<Vec<IUIAutomationElement>> {
            let mut items = Vec::new();
            if Instant::now() >= self.deadline {
                return Err(E_ABORT.into());
            }
            let mut next = unsafe {
                self.walker
                    .GetFirstChildElementBuildCache(node, &self.cache)
            };
            let mut sibling = 0;
            loop {
                if Instant::now() >= self.deadline {
                    return Err(E_ABORT.into());
                }
                let child = match next {
                    Ok(child) if sibling < 40 => child,
                    Ok(_) => return Err(E_ABORT.into()),
                    // A null element at the end of the walk is mapped to an error by the bindings.
                    Err(error) if error.code().is_ok() || error.code() == E_POINTER => {
                        return Ok(items);
                    }
                    Err(error) => return Err(error),
                };
                sibling += 1;
                next = unsafe {
                    self.walker
                        .GetNextSiblingElementBuildCache(&child, &self.cache)
                };
                if self.owns(&child) {
                    items.push(child);
                }
            }
        }

        fn unique_viewport(
            &self,
            candidates: Vec<IUIAutomationElement>,
            frame: RECT,
        ) -> Option<RECT> {
            let mut found = None;
            for node in candidates {
                if !self.owns(&node)
                    || !class(&node)
                        .split_ascii_whitespace()
                        .any(|token| token == "sidebar-navigation")
                {
                    continue;
                }
                if let Some(side) = visible_bounds(&node).filter(|rect| left_sidebar(frame, *rect))
                {
                    self.collect_viewports(node, side, &mut found)?;
                }
            }
            (Instant::now() < self.deadline).then_some(found).flatten()
        }

        fn collect_viewports(
            &self,
            sidebar: IUIAutomationElement,
            side: RECT,
            found: &mut Option<RECT>,
        ) -> Option<()> {
            let mut queue = VecDeque::from([sidebar]);
            for _ in 0..40 {
                let Some(node) = queue.pop_front() else {
                    return Some(());
                };
                let children = self.children(&node).ok()?;
                for pair in children.windows(2) {
                    let (Some(header), Some(section)) =
                        (visible_bounds(&pair[0]), visible_bounds(&pair[1]))
                    else {
                        continue;
                    };
                    if !list_section(side, header, section) {
                        continue;
                    }
                    if is_scroll_view(&pair[1], section)
                        || self
                            .children(&pair[1])
                            .ok()?
                            .iter()
                            .any(|child| is_scroll_view(child, section))
                    {
                        if found.is_some_and(|other| other != section) {
                            return None;
                        }
                        *found = Some(section);
                    }
                }
                queue.extend(
                    children
                        .into_iter()
                        .filter(|child| visible_bounds(child) == Some(side)),
                );
            }
            queue.is_empty().then_some(())
        }
    }

    fn is_scroll_view(node: &IUIAutomationElement, section: RECT) -> bool {
        visible_bounds(node) == Some(section)
            && (class(node)
                .split_ascii_whitespace()
                .any(|token| token.starts_with("threadScroller-"))
                || unsafe { node.GetCachedPattern(UIA_ScrollPatternId) }.is_ok())
    }

    fn left_sidebar(frame: RECT, side: RECT) -> bool {
        contains(frame, side)
            && side.left - frame.left <= (frame.right - frame.left) / 5
            && side.right < frame.right
    }
    fn list_section(side: RECT, header: RECT, section: RECT) -> bool {
        contains(side, header)
            && contains(side, section)
            && header.top == side.top
            && header.left == side.left
            && header.right == side.right
            && section.left == side.left
            && section.right == side.right
            && header.bottom == section.top
    }
    fn read_viewport(hwnd: HWND, frame: RECT) -> Result<RECT, String> {
        let find = || -> WinResult<Option<RECT>> {
            unsafe {
                CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
                let _com = Com;
                let automation: IUIAutomation2 =
                    CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
                automation.SetConnectionTimeout(500)?;
                automation.SetTransactionTimeout(500)?;
                let cache = automation.CreateCacheRequest()?;
                cache.SetTreeFilter(&automation.RawViewCondition()?)?;
                for property in [
                    UIA_ClassNamePropertyId,
                    UIA_BoundingRectanglePropertyId,
                    UIA_IsOffscreenPropertyId,
                    UIA_NativeWindowHandlePropertyId,
                ] {
                    cache.AddProperty(property)?;
                }
                cache.AddPattern(UIA_ScrollPatternId)?;
                let tree = Tree {
                    root: hwnd,
                    walker: automation.RawViewWalker()?,
                    cache,
                    deadline: Instant::now() + Duration::from_secs(2),
                };
                let root = automation.ElementFromHandleBuildCache(hwnd, &tree.cache)?;
                let condition = automation.CreatePropertyConditionEx(
                    UIA_ClassNamePropertyId,
                    &"sidebar-navigation".into(),
                    PropertyConditionFlags_MatchSubstring,
                )?;
                let candidates =
                    root.FindAllBuildCache(TreeScope_Descendants, &condition, &tree.cache)?;
                let count = candidates.Length()?;
                if !(0..=40).contains(&count) || Instant::now() >= tree.deadline {
                    return Ok(None);
                }
                let candidates = (0..count)
                    .map(|index| candidates.GetElement(index))
                    .collect::<WinResult<_>>()?;
                Ok(tree.unique_viewport(candidates, frame))
            }
        };
        find().ok().flatten().ok_or_else(|| MISSING.into())
    }

    fn fit(
        view: RECT,
        screen: RECT,
        work: RECT,
        scale: f64,
        min_width: f64,
        frame_padding: (f64, f64),
    ) -> Option<RECT> {
        if !contains(screen, view) || !scale.is_finite() || scale <= 0.0 {
            return None;
        }
        let target = intersection(view, work)?;
        let w = f64::from(target.right - target.left) / scale - frame_padding.0;
        let h = f64::from(target.bottom - target.top) / scale - frame_padding.1;
        ((min_width.max(crate::WINDOW_WIDTH_MIN)..=crate::WINDOW_WIDTH_MAX).contains(&w)
            && (crate::WINDOW_HEIGHT_MIN..=crate::WINDOW_HEIGHT_MAX).contains(&h))
        .then_some(target)
    }

    fn position(pane: HWND, target: RECT) -> WinResult<()> {
        unsafe {
            SetWindowPos(
                pane,
                None,
                target.left,
                target.top,
                target.right - target.left,
                target.bottom - target.top,
                SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
            )
        }
    }
    thread_local! {
        static DPI_MOVE_RECT: Cell<Option<RECT>> = const { Cell::new(None) };
    }

    unsafe extern "system" fn keep_physical_rect(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _: usize,
        _: usize,
    ) -> LRESULT {
        let desired = DPI_MOVE_RECT.get();
        if message == WM_GETDPISCALEDSIZE {
            if let Some(rect) = desired {
                unsafe {
                    *(lparam.0 as *mut SIZE) = SIZE {
                        cx: rect.right - rect.left,
                        cy: rect.bottom - rect.top,
                    }
                };
                return LRESULT(1);
            }
        }
        let result = unsafe { DefSubclassProc(hwnd, message, wparam, lparam) };
        if message == WM_WINDOWPOSCHANGING {
            if let Some(rect) = desired {
                let pos = unsafe { &mut *(lparam.0 as *mut WINDOWPOS) };
                (pos.x, pos.y, pos.cx, pos.cy) = (
                    rect.left,
                    rect.top,
                    rect.right - rect.left,
                    rect.bottom - rect.top,
                );
                pos.flags &= !(SWP_NOMOVE | SWP_NOSIZE);
            }
        }
        result
    }

    // Preserve the requested physical size through the framework's nested DPI resize.
    fn position_at_dpi(pane: HWND, target: RECT, dpi: u32) -> WinResult<()> {
        if unsafe { GetDpiForWindow(pane) } == dpi {
            return position(pane, target);
        }
        const SUBCLASS: usize = 0x5043414C;
        if !unsafe { SetWindowSubclass(pane, Some(keep_physical_rect), SUBCLASS, 0) }.as_bool() {
            return Err(::windows::core::Error::from_win32());
        }
        DPI_MOVE_RECT.set(Some(target));
        let result = position(pane, target);
        DPI_MOVE_RECT.set(None);
        unsafe {
            let _ = RemoveWindowSubclass(pane, Some(keep_physical_rect), SUBCLASS);
        }
        result
    }

    fn apply(pane: HWND, before: RECT, target: RECT, dpi: u32) -> Result<(), String> {
        if bounds(pane).ok() != Some(before)
            || unsafe { IsZoomed(pane).as_bool() || IsIconic(pane).as_bool() }
        {
            return Err(MOVED.into());
        }
        if target == before {
            return Ok(());
        }
        let original_dpi = unsafe { GetDpiForWindow(pane) };
        if position_at_dpi(pane, target, dpi).is_ok() && bounds(pane).ok() == Some(target) {
            return Ok(());
        }
        if bounds(pane).ok() != Some(before) {
            let _ = position_at_dpi(pane, before, original_dpi);
        }
        Err(FAILED.into())
    }

    pub(super) async fn align(window: tauri::Window, min_width: f64) -> Result<(), String> {
        let mode = window
            .state::<crate::window_attach::State>()
            .inner()
            .clone();
        if !mode.follows_codex() {
            return Err(MOVED.into());
        }
        tauri::async_runtime::spawn_blocking(move || {
            let _physical = PhysicalDpi::enter().ok_or(FAILED)?;
            let pane = window.hwnd().map_err(|_| FAILED)?;
            if unsafe {
                !IsWindowVisible(pane).as_bool() || IsIconic(pane).as_bool() || IsZoomed(pane).as_bool()
            } {
                return Err(MOVED.into());
            }
            let before = bounds(pane).map_err(|_| FAILED)?;
            let previous_owner = owner(pane).0 as usize;
            let source = Source::current().map_err(|_| MISSING)?;
            let codex = target_window(pane, &source)?;
            let frame = bounds(codex).map_err(|_| MISSING)?;
            let view = read_viewport(codex, frame)?;
            let monitor = unsafe { MonitorFromRect(&view, MONITOR_DEFAULTTONULL) };
            if monitor.0.is_null()
                || monitor != unsafe { MonitorFromWindow(codex, MONITOR_DEFAULTTONULL) }
            {
                return Err(MISSING.into());
            }
            let mut info = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            let mut client = RECT::default();
            unsafe { GetClientRect(pane, &mut client) }.map_err(|_| FAILED)?;
            let old_scale = f64::from(unsafe { GetDpiForWindow(pane) }) / 96.0;
            let target_dpi = unsafe { GetDpiForWindow(codex) };
            let scale = f64::from(target_dpi) / 96.0;
            if !unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() || old_scale <= 0.0 {
                return Err(MISSING.into());
            }
            let padding = (
                f64::from(before.right - before.left - client.right) / old_scale,
                f64::from(before.bottom - before.top - client.bottom) / old_scale,
            );
            let target = fit(view, info.rcMonitor, info.rcWork, scale, min_width, padding)
                .ok_or(TOO_SMALL)?;
            let (pane, codex) = (pane.0 as usize, codex.0 as usize);
            let (sender, receiver) = mpsc::sync_channel(1);
            window
                .run_on_main_thread(move || {
                    let pane = HWND(pane as *mut _);
                    let codex = HWND(codex as *mut _);
                    let result = if mode.follows_codex()
                        && unsafe {
                            IsWindowVisible(pane).as_bool()
                                && IsWindowVisible(codex).as_bool()
                                && !IsIconic(codex).as_bool()
                        }
                        && bounds(codex).ok() == Some(frame)
                        && pid(codex) == source.pid()
                        && owner(pane).0 as usize == previous_owner
                        && unsafe { GetDpiForWindow(codex) } == target_dpi
                    {
                        apply(pane, before, target, target_dpi)
                    } else {
                        Err(MOVED.into())
                    };
                    let _ = sender.send(result);
                })
                .map_err(|_| FAILED)?;
            receiver.recv().map_err(|_| FAILED)?
        })
        .await
        .map_err(|_| FAILED)?
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn rect(left: i32, top: i32, right: i32, bottom: i32) -> RECT {
            RECT {
                left,
                top,
                right,
                bottom,
            }
        }

        #[test]
        fn sidebar_structure_excludes_body_and_requires_the_fixed_header_boundary() {
            let frame = rect(-1700, 60, -200, 1320);
            let side = rect(-1646, 106, -1104, 1310);
            let header = rect(-1646, 106, -1104, 263);
            let list = rect(-1646, 263, -1104, 1300);
            assert!(left_sidebar(frame, side) && list_section(side, header, list));
            assert!(!left_sidebar(frame, rect(-1104, 106, -200, 1310)));
            assert!(!list_section(side, header, rect(-1646, 106, -1104, 1300)));
            assert!(!list_section(side, header, rect(-1646, 263, -1646, 1310)));
        }

        #[test]
        fn negative_physical_coordinates_and_mixed_dpi_work_area_are_respected() {
            let screen = rect(-2560, -60, 0, 1380);
            let work = rect(-2560, -60, 0, 1330);
            let viewport = rect(-2400, 168, -1600, 1360);
            assert_eq!(
                fit(viewport, screen, work, 1.5, 400.0, (0.0, 0.0)),
                Some(rect(-2400, 168, -1600, 1330))
            );
            assert_eq!(fit(viewport, screen, work, 2.0, 410.0, (0.0, 0.0)), None);
            assert_eq!(
                fit(
                    rect(-700, 168, 100, 1360),
                    screen,
                    work,
                    1.0,
                    320.0,
                    (0.0, 0.0)
                ),
                None
            );
            assert_eq!(
                fit(
                    rect(-2400, 1100, -1600, 1360),
                    screen,
                    work,
                    1.0,
                    320.0,
                    (0.0, 0.0)
                ),
                None
            );
        }

        #[test]
        fn hidden_isolated_window_moves_once_and_keeps_manual_geometry_until_a_new_request() {
            use ::windows::{
                core::w,
                Win32::UI::WindowsAndMessaging::{
                    CreateWindowExW, DestroyWindow, WINDOW_EX_STYLE, WS_POPUP,
                },
            };
            let _dpi = PhysicalDpi::enter().unwrap();
            let window = unsafe {
                CreateWindowExW(
                    WINDOW_EX_STYLE::default(),
                    w!("STATIC"),
                    w!(""),
                    WS_POPUP,
                    140,
                    110,
                    620,
                    650,
                    None,
                    None,
                    None,
                    None,
                )
            }
            .unwrap();
            struct TestWindow(HWND);
            impl Drop for TestWindow {
                fn drop(&mut self) {
                    let _ = unsafe { DestroyWindow(self.0) };
                }
            }
            let window = TestWindow(window);
            let hwnd = window.0;
            let before = bounds(hwnd).unwrap();
            let first = rect(111, 176, 771, 974);
            let dpi = unsafe { GetDpiForWindow(hwnd) };
            apply(hwnd, before, first, dpi + 24).unwrap();
            assert_eq!(bounds(hwnd).unwrap(), first);
            let manual = rect(210, 250, 1005, 773);
            position(hwnd, manual).unwrap();
            let second = rect(112, 196, 738, 950);
            assert_eq!(apply(hwnd, first, second, dpi).unwrap_err(), MOVED);
            assert_eq!(bounds(hwnd).unwrap(), manual);
            apply(hwnd, manual, second, dpi).unwrap();
            assert_eq!(bounds(hwnd).unwrap(), second);
            assert!(!unsafe { IsWindowVisible(hwnd) }.as_bool());
        }

        #[test]
        #[ignore = "read-only Windows UI Automation probe of the current Codex window"]
        fn live_codex_chat_list_physical_viewport() {
            let _dpi = PhysicalDpi::enter().unwrap();
            let source = Source::current().unwrap();
            let hwnd = target_window(HWND::default(), &source).unwrap();
            let frame = bounds(hwnd).unwrap();
            let view = read_viewport(hwnd, frame).unwrap();
            println!(
                "Codex hwnd={hwnd:?}, dpi={}, frame={frame:?}, list={view:?}",
                unsafe { GetDpiForWindow(hwnd) }
            );
            assert!(left_sidebar(frame, view));
        }
    }
}
