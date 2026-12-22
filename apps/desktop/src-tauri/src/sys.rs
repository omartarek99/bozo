//! Thin wrappers over the OS calls the pet window needs.
//!
//! Windows is the only supported target for v1, but every function here has a
//! portable fallback so the crate still builds and tests elsewhere.

/// A rectangle in physical (device) pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Rect {
    pub fn right(&self) -> i32 {
        self.x + self.width
    }
    pub fn bottom(&self) -> i32 {
        self.y + self.height
    }
    pub fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.x && y >= self.y && x < self.right() && y < self.bottom()
    }
}

#[cfg(windows)]
mod imp {
    use super::Rect;
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

    pub fn cursor_position() -> Option<(i32, i32)> {
        let mut point = POINT::default();
        // SAFETY: `point` is a valid, writable POINT for the duration of the call.
        unsafe { GetCursorPos(&mut point) }.ok()?;
        Some((point.x, point.y))
    }

    /// Work area of the monitor nearest a point: the desktop minus the taskbar.
    ///
    /// Using the work area rather than the full monitor is what makes Bozo sit
    /// on top of the taskbar, and it handles a taskbar docked to any edge,
    /// on any monitor, without special cases.
    pub fn work_area_at(x: i32, y: i32) -> Option<Rect> {
        let point = POINT { x, y };
        // SAFETY: MonitorFromPoint takes the POINT by value and always returns
        // a monitor handle with MONITOR_DEFAULTTONEAREST.
        let monitor: HMONITOR = unsafe { MonitorFromPoint(point, MONITOR_DEFAULTTONEAREST) };

        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        // SAFETY: `info.cbSize` is set as the API requires and `info` is writable.
        let ok = unsafe { GetMonitorInfoW(monitor, &mut info) };
        if !ok.as_bool() {
            return None;
        }

        let work = info.rcWork;
        Some(Rect {
            x: work.left,
            y: work.top,
            width: work.right - work.left,
            height: work.bottom - work.top,
        })
    }

    /// Milliseconds since the user last touched the keyboard or mouse.
    ///
    /// This is system-wide idle time, which is what the spec's sleep timeout
    /// needs: Bozo must doze off when the user stops using the computer, not
    /// when they stop using Bozo.
    pub fn idle_millis() -> u64 {
        let mut info = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        // SAFETY: `info.cbSize` is set as the API requires and `info` is writable.
        if unsafe { GetLastInputInfo(&mut info) }.as_bool() {
            // SAFETY: GetTickCount has no preconditions.
            let now = unsafe { GetTickCount() };
            // Both are 32-bit millisecond tick counts that wrap about every 49
            // days; wrapping_sub gives the right delta across the wrap.
            u64::from(now.wrapping_sub(info.dwTime))
        } else {
            0
        }
    }

    /// True while a full-screen game, video or presentation has the screen.
    ///
    /// The same signal Windows uses to hold back its own notifications.
    /// ponytail: system-wide, so a full-screen window on one monitor hides
    /// Bozo on the other too; compare monitors if anyone minds.
    pub fn fullscreen_active() -> bool {
        use windows::Win32::UI::Shell::{
            SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE,
            QUNS_RUNNING_D3D_FULL_SCREEN,
        };
        // SAFETY: no arguments and no preconditions.
        unsafe { SHQueryUserNotificationState() }.is_ok_and(|state| {
            state == QUNS_BUSY
                || state == QUNS_RUNNING_D3D_FULL_SCREEN
                || state == QUNS_PRESENTATION_MODE
        })
    }
}

#[cfg(not(windows))]
mod imp {
    use super::Rect;

    pub fn cursor_position() -> Option<(i32, i32)> {
        None
    }

    pub fn work_area_at(_x: i32, _y: i32) -> Option<Rect> {
        None
    }

    pub fn idle_millis() -> u64 {
        0
    }

    pub fn fullscreen_active() -> bool {
        false
    }
}

pub use imp::{cursor_position, fullscreen_active, idle_millis, work_area_at};

#[cfg(test)]
mod tests {
    use super::Rect;

    #[test]
    fn rect_edges_and_containment() {
        let r = Rect {
            x: 10,
            y: 20,
            width: 100,
            height: 50,
        };
        assert_eq!(r.right(), 110);
        assert_eq!(r.bottom(), 70);

        assert!(r.contains(10, 20));
        assert!(r.contains(109, 69));
        // Right and bottom edges are exclusive, so a window placed flush
        // against the work area edge is not counted as outside it.
        assert!(!r.contains(110, 69));
        assert!(!r.contains(109, 70));
        assert!(!r.contains(9, 20));
    }
}
