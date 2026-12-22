//! The pet window follows the rendered canvas bounds. Transparent space
//! above and beside the canvas passes clicks to the desktop.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, Runtime, State};

use crate::sys;

pub const PET_LABEL: &str = "pet";

/// How often the cursor is sampled. 60 Hz of `GetCursorPos` is a few
/// microseconds of work per tick and keeps click-through feeling instant.
const CURSOR_POLL: Duration = Duration::from_millis(16);

/// Cursor updates are forwarded to the webview far more slowly than they are
/// sampled: the frontend only needs them to make Bozo glance at the pointer.
const CURSOR_EVENT_INTERVAL: Duration = Duration::from_millis(100);

/// Canvas edges relative to the webview, independent of OS DPI and webview zoom.
#[derive(Default, serde::Deserialize)]
pub struct PetBounds {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

impl PetBounds {
    fn hit(&self, x: f64, y: f64) -> bool {
        x >= self.left && x < self.right && y >= self.top && y < self.bottom
    }
}

pub struct PetState {
    pub bounds: Mutex<PetBounds>,
    /// While dragging, the window must keep receiving the mouse even when the
    /// cursor slips off Bozo's pixels, or the drag would break mid-gesture.
    pub drag_lock: AtomicBool,
    /// Last value pushed to `set_ignore_cursor_events`, so we only call on change.
    pub ignoring: AtomicBool,
    pub hidden: AtomicBool,
}

impl Default for PetState {
    fn default() -> Self {
        Self {
            bounds: Mutex::new(PetBounds::default()),
            drag_lock: AtomicBool::new(false),
            ignoring: AtomicBool::new(false),
            hidden: AtomicBool::new(false),
        }
    }
}

#[derive(Clone, Serialize)]
pub struct CursorEvent {
    /// Cursor position relative to the window, in CSS pixels.
    pub x: f64,
    pub y: f64,
    /// True when the cursor is inside Bozo's canvas.
    pub over: bool,
    /// True when the cursor is anywhere inside the window rectangle.
    pub inside: bool,
}

/* ------------------------------------------------------------------ commands */

#[tauri::command]
pub fn set_pet_bounds(state: State<'_, PetState>, bounds: PetBounds) -> Result<(), String> {
    *state.bounds.lock().map_err(|e| e.to_string())? = bounds;
    Ok(())
}

/// Hold the window interactive for the duration of a drag.
#[tauri::command]
pub fn set_drag_lock<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, PetState>,
    locked: bool,
) -> Result<(), String> {
    state.drag_lock.store(locked, Ordering::Relaxed);
    if locked {
        if let Some(window) = app.get_webview_window(PET_LABEL) {
            let _ = window.set_ignore_cursor_events(false);
            state.ignoring.store(false, Ordering::Relaxed);
        }
    }
    Ok(())
}

/// Move the window by a delta in physical pixels, clamped to the work area.
#[tauri::command]
pub fn move_pet_by<R: Runtime>(app: AppHandle<R>, dx: i32, dy: i32) -> Result<(), String> {
    let window = app
        .get_webview_window(PET_LABEL)
        .ok_or("pet window is gone")?;
    let position = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;

    let next_x = position.x + dx;
    let next_y = position.y + dy;

    // Keep Bozo reachable: clamp to the work area of whatever monitor he is
    // nearest, so he can never be dragged fully off-screen.
    let (x, y) = match sys::work_area_at(
        next_x + size.width as i32 / 2,
        next_y + size.height as i32 / 2,
    ) {
        Some(area) => (
            next_x.clamp(area.x, (area.right() - size.width as i32).max(area.x)),
            next_y.clamp(area.y, (area.bottom() - size.height as i32).max(area.y)),
        ),
        None => (next_x, next_y),
    };

    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())
}

/// Current window position in physical pixels.
#[tauri::command]
pub fn pet_position<R: Runtime>(app: AppHandle<R>) -> Result<(i32, i32), String> {
    let window = app
        .get_webview_window(PET_LABEL)
        .ok_or("pet window is gone")?;
    let p = window.outer_position().map_err(|e| e.to_string())?;
    Ok((p.x, p.y))
}

/// Place Bozo standing on the taskbar, bottom-right of the work area.
#[tauri::command]
pub fn place_on_taskbar<R: Runtime>(app: AppHandle<R>, margin: Option<i32>) -> Result<(), String> {
    let window = app
        .get_webview_window(PET_LABEL)
        .ok_or("pet window is gone")?;
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let origin = window
        .outer_position()
        .unwrap_or(PhysicalPosition::new(0, 0));

    let area = sys::work_area_at(origin.x, origin.y)
        .or_else(|| sys::work_area_at(0, 0))
        .ok_or("could not read the monitor work area")?;

    let margin = margin.unwrap_or(24);
    let x = area.right() - size.width as i32 - margin;
    // Bottom edge flush with the work area: Bozo stands on the taskbar.
    let y = area.bottom() - size.height as i32;

    window
        .set_position(PhysicalPosition::new(x.max(area.x), y.max(area.y)))
        .map_err(|e| e.to_string())
}

/// Restore a remembered position, but only if it still lands on a monitor.
#[tauri::command]
pub fn restore_position<R: Runtime>(app: AppHandle<R>, x: i32, y: i32) -> Result<bool, String> {
    let window = app
        .get_webview_window(PET_LABEL)
        .ok_or("pet window is gone")?;
    let size = window.outer_size().map_err(|e| e.to_string())?;

    // A monitor that has since been unplugged would strand Bozo off-screen.
    let centre = (x + size.width as i32 / 2, y + size.height as i32 / 2);
    let Some(area) = sys::work_area_at(centre.0, centre.1) else {
        return Ok(false);
    };
    if !area.contains(centre.0, centre.1) {
        return Ok(false);
    }

    // A larger window must still fit above the taskbar when restoring an
    // older saved position, while preserving positions that already fit.
    let bottom_limit = (area.bottom() - size.height as i32).max(area.y);
    window
        .set_position(PhysicalPosition::new(x, y.min(bottom_limit)))
        .map_err(|e| e.to_string())?;
    Ok(true)
}

/// The work area of the monitor Bozo is currently on.
#[tauri::command]
pub fn work_area<R: Runtime>(app: AppHandle<R>) -> Result<sys::Rect, String> {
    let window = app
        .get_webview_window(PET_LABEL)
        .ok_or("pet window is gone")?;
    let p = window
        .outer_position()
        .unwrap_or(PhysicalPosition::new(0, 0));
    sys::work_area_at(p.x, p.y).ok_or_else(|| "no monitor found".to_string())
}

/// Milliseconds since the user last touched the keyboard or mouse.
#[tauri::command]
pub fn idle_millis() -> u64 {
    sys::idle_millis()
}

/// Drop Bozo to the floor of the work area with a little gravity, then tell the
/// frontend to play `fall_land`.
#[tauri::command]
pub fn drop_pet<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let window = app
        .get_webview_window(PET_LABEL)
        .ok_or("pet window is gone")?;
    let start = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;

    let Some(area) = sys::work_area_at(start.x + size.width as i32 / 2, start.y) else {
        return Ok(());
    };
    let floor = area.bottom() - size.height as i32;
    if start.y >= floor {
        let _ = app.emit("bozo://landed", ());
        return Ok(());
    }

    std::thread::spawn(move || {
        let mut y = start.y as f64;
        let mut velocity = 0.0_f64;
        // Pixels per second squared; tuned to feel like a short, snappy drop
        // rather than a realistic fall.
        let gravity = 2600.0_f64;
        let mut last = Instant::now();

        loop {
            std::thread::sleep(Duration::from_millis(12));
            let now = Instant::now();
            let dt = (now - last).as_secs_f64();
            last = now;

            velocity += gravity * dt;
            y += velocity * dt;

            if y >= floor as f64 {
                let _ = window.set_position(PhysicalPosition::new(start.x, floor));
                break;
            }
            if window
                .set_position(PhysicalPosition::new(start.x, y.round() as i32))
                .is_err()
            {
                return;
            }
        }
        let _ = window.emit("bozo://landed", ());
    });

    Ok(())
}

/// Hide or show Bozo. Hiding also stops the frontend's render loop.
#[tauri::command]
pub fn set_pet_visible<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, PetState>,
    visible: bool,
) -> Result<(), String> {
    let window = app
        .get_webview_window(PET_LABEL)
        .ok_or("pet window is gone")?;
    state.hidden.store(!visible, Ordering::Relaxed);
    if visible {
        window.show().map_err(|e| e.to_string())?;
    } else {
        window.hide().map_err(|e| e.to_string())?;
    }
    let _ = app.emit("bozo://visibility", visible);
    Ok(())
}

/* ---------------------------------------------------------- full-screen duck */

/// What the full-screen watch should do this tick.
#[derive(Debug, PartialEq)]
enum Duck {
    Hide,
    Show,
    Stay,
}

/// Hide for full-screen games and video (§5.1), and come back after.
///
/// `ducked` is whether this watch hid him. The user's own Hide always wins: a
/// Bozo they hid is never brought back, and one they show again mid-game stays.
fn duck_step(fullscreen: bool, user_hidden: bool, ducked: &mut bool) -> Duck {
    match (fullscreen, *ducked) {
        (true, false) if !user_hidden => {
            *ducked = true;
            Duck::Hide
        }
        (false, true) => {
            *ducked = false;
            if user_hidden {
                Duck::Stay
            } else {
                Duck::Show
            }
        }
        _ => Duck::Stay,
    }
}

pub fn spawn_fullscreen_watch<R: Runtime>(app: AppHandle<R>) {
    std::thread::spawn(move || {
        let mut ducked = false;
        loop {
            std::thread::sleep(Duration::from_secs(1));
            let (Some(state), Some(window)) = (
                app.try_state::<PetState>(),
                app.get_webview_window(PET_LABEL),
            ) else {
                continue;
            };
            let user_hidden = state.hidden.load(Ordering::Relaxed);
            let visible = match duck_step(sys::fullscreen_active(), user_hidden, &mut ducked) {
                Duck::Hide => {
                    let _ = window.hide();
                    false
                }
                Duck::Show => {
                    let _ = window.show();
                    true
                }
                Duck::Stay => continue,
            };
            // Pauses or resumes the frontend's render loop, as the tray's Hide does.
            let _ = app.emit("bozo://visibility", visible);
        }
    });
}

/* -------------------------------------------------------------- cursor watch */

/// Start the background thread that drives click-through.
pub fn spawn_cursor_watch<R: Runtime>(app: AppHandle<R>) {
    std::thread::spawn(move || {
        let mut last_event = Instant::now() - CURSOR_EVENT_INTERVAL;
        let mut last_sent: Option<(i32, i32)> = None;

        loop {
            std::thread::sleep(CURSOR_POLL);

            let Some(state) = app.try_state::<PetState>() else {
                continue;
            };
            let Some(window) = app.get_webview_window(PET_LABEL) else {
                continue;
            };
            if state.hidden.load(Ordering::Relaxed) {
                continue;
            }

            let Some((cx, cy)) = sys::cursor_position() else {
                continue;
            };
            let (Ok(position), Ok(size), Ok(dpi)) = (
                window.inner_position(),
                window.inner_size(),
                window.scale_factor(),
            ) else {
                continue;
            };

            let inside = cx >= position.x
                && cy >= position.y
                && cx < position.x + size.width as i32
                && cy < position.y + size.height as i32;

            // Physical pixels to the CSS pixels the webview lays out in.
            let css_x = f64::from(cx - position.x) / dpi;
            let css_y = f64::from(cy - position.y) / dpi;

            let over = if state.drag_lock.load(Ordering::Relaxed) {
                true
            } else if !inside {
                false
            } else {
                state
                    .bounds
                    .lock()
                    .map(|bounds| {
                        bounds.hit(
                            f64::from(cx - position.x) / f64::from(size.width),
                            f64::from(cy - position.y) / f64::from(size.height),
                        )
                    })
                    .unwrap_or(false)
            };

            // Ignore the cursor everywhere except on Bozo himself.
            let should_ignore = !over;
            if state.ignoring.load(Ordering::Relaxed) != should_ignore
                && window.set_ignore_cursor_events(should_ignore).is_ok()
            {
                state.ignoring.store(should_ignore, Ordering::Relaxed);
            }

            // Throttled position updates, so Bozo can look toward the pointer.
            let now = Instant::now();
            let moved = last_sent != Some((cx, cy));
            if moved && now.duration_since(last_event) >= CURSOR_EVENT_INTERVAL {
                last_event = now;
                last_sent = Some((cx, cy));
                let _ = window.emit(
                    "bozo://cursor",
                    CursorEvent {
                        x: css_x,
                        y: css_y,
                        over,
                        inside,
                    },
                );
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{duck_step, Duck, PetBounds};

    #[test]
    fn full_body_including_feet_at_every_sprite_size_and_dpi() {
        for scale in [2.0, 3.0, 4.0] {
            let side = 48.0 * scale;
            let bounds = PetBounds {
                left: (240.0 - side) / 480.0,
                top: (320.0 - side) / 320.0,
                right: (240.0 + side) / 480.0,
                bottom: 1.0,
            };
            for dpi in [1.0, 1.25, 1.5, 2.0] {
                let height = 320.0 * dpi;
                for row in 0..(side * dpi) as usize {
                    assert!(bounds.hit(0.5, (height - 1.0 - row as f64) / height));
                }
                assert!(!bounds.hit(0.5, (height - side * dpi - 1.0) / height));
                assert!(!bounds.hit(0.5, 1.0));
                assert!(!bounds.hit(0.0, 0.99));
                assert!(!bounds.hit(1.0, 0.99));
            }
        }
    }

    #[test]
    fn full_screen_hides_bozo_and_the_users_own_hide_always_wins() {
        let mut ducked = false;
        // A game goes full screen, then ends: hidden, then back.
        assert_eq!(duck_step(true, false, &mut ducked), Duck::Hide);
        assert_eq!(duck_step(true, false, &mut ducked), Duck::Stay);
        assert_eq!(duck_step(false, false, &mut ducked), Duck::Show);
        assert_eq!(duck_step(false, false, &mut ducked), Duck::Stay);
        // Hidden from the tray: a game never brings him back afterwards.
        assert_eq!(duck_step(true, true, &mut ducked), Duck::Stay);
        assert_eq!(duck_step(false, true, &mut ducked), Duck::Stay);
        // Hidden by the watch, then by the user mid-game: stays hidden.
        assert_eq!(duck_step(true, false, &mut ducked), Duck::Hide);
        assert_eq!(duck_step(false, true, &mut ducked), Duck::Stay);
        assert!(!ducked);
    }

    #[test]
    fn no_clicks_before_the_canvas_is_measured() {
        assert!(!PetBounds::default().hit(0.0, 0.0));
    }
}
