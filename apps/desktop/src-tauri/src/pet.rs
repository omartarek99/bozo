//! The pet window: placement, per-pixel click-through, dragging and falling.
//!
//! The window is transparent and always on top, so by default it would swallow
//! every click across its whole rectangle. Instead the frontend uploads the
//! silhouette of the frame currently on screen, a background thread watches the
//! cursor, and `set_ignore_cursor_events` is toggled as it crosses Bozo's
//! opaque pixels. Only Bozo himself catches the mouse; everything else clicks
//! through to whatever is underneath.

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

/// The silhouette of the sprite frame currently on screen.
#[derive(Default)]
pub struct HitMask {
    /// Sprite-space size, normally 48x48.
    pub width: u32,
    pub height: u32,
    /// Integer scale the sprite is drawn at (2, 3 or 4).
    pub scale: f64,
    /// Top-left of the sprite inside the webview, in CSS pixels.
    pub origin_x: f64,
    pub origin_y: f64,
    /// One byte per sprite pixel, row-major. Non-zero means opaque.
    pub bits: Vec<u8>,
}

impl HitMask {
    /// Is this point, in webview CSS pixels, on an opaque pixel of Bozo?
    fn hit(&self, css_x: f64, css_y: f64) -> bool {
        if self.bits.is_empty() || self.scale <= 0.0 {
            return false;
        }
        let sx = ((css_x - self.origin_x) / self.scale).floor();
        let sy = ((css_y - self.origin_y) / self.scale).floor();
        if sx < 0.0 || sy < 0.0 {
            return false;
        }
        let (sx, sy) = (sx as u32, sy as u32);
        if sx >= self.width || sy >= self.height {
            return false;
        }
        self.bits
            .get((sy * self.width + sx) as usize)
            .is_some_and(|b| *b != 0)
    }
}

pub struct PetState {
    pub mask: Mutex<HitMask>,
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
            mask: Mutex::new(HitMask::default()),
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
    /// True when the cursor is over Bozo's opaque pixels.
    pub over: bool,
    /// True when the cursor is anywhere inside the window rectangle.
    pub inside: bool,
}

/* ------------------------------------------------------------------ commands */

/// Upload the silhouette of the frame now on screen.
///
/// The frontend calls this whenever the animation frame changes — roughly ten
/// times a second — so the hit test always matches what the user can see.
#[tauri::command]
pub fn set_hit_mask(
    state: State<'_, PetState>,
    bits: Vec<u8>,
    width: u32,
    height: u32,
    scale: f64,
    origin_x: f64,
    origin_y: f64,
) -> Result<(), String> {
    if bits.len() != (width as usize) * (height as usize) {
        return Err(format!(
            "hit mask is {} bytes but {}x{} needs {}",
            bits.len(),
            width,
            height,
            width as usize * height as usize
        ));
    }
    let mut mask = state.mask.lock().map_err(|e| e.to_string())?;
    *mask = HitMask {
        width,
        height,
        scale,
        origin_x,
        origin_y,
        bits,
    };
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
                window.outer_position(),
                window.outer_size(),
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
                    .mask
                    .lock()
                    .map(|m| m.hit(css_x, css_y))
                    .unwrap_or(false)
            };

            // Ignore the cursor everywhere except on Bozo himself.
            let should_ignore = !over;
            if state.ignoring.swap(should_ignore, Ordering::Relaxed) != should_ignore {
                let _ = window.set_ignore_cursor_events(should_ignore);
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
    use super::HitMask;

    /// A 4x4 sprite with a 2x2 opaque block at (1,1)..(2,2).
    fn mask(scale: f64, origin: (f64, f64)) -> HitMask {
        let mut bits = vec![0u8; 16];
        for y in 1..3 {
            for x in 1..3 {
                bits[y * 4 + x] = 1;
            }
        }
        HitMask {
            width: 4,
            height: 4,
            scale,
            origin_x: origin.0,
            origin_y: origin.1,
            bits,
        }
    }

    #[test]
    fn hits_only_opaque_pixels() {
        let m = mask(1.0, (0.0, 0.0));
        assert!(m.hit(1.0, 1.0));
        assert!(m.hit(2.9, 2.9));
        assert!(!m.hit(0.0, 0.0));
        assert!(!m.hit(3.0, 3.0));
    }

    #[test]
    fn accounts_for_integer_scale() {
        let m = mask(3.0, (0.0, 0.0));
        // Sprite pixel (1,1) covers CSS 3..6.
        assert!(!m.hit(2.9, 2.9));
        assert!(m.hit(3.0, 3.0));
        assert!(m.hit(8.9, 8.9));
        assert!(!m.hit(9.0, 9.0));
    }

    #[test]
    fn accounts_for_sprite_origin() {
        let m = mask(2.0, (10.0, 20.0));
        assert!(m.hit(12.0, 22.0));
        assert!(!m.hit(10.0, 20.0));
        // Left of the origin must not wrap onto the far side of the sprite.
        assert!(!m.hit(9.0, 22.0));
        assert!(!m.hit(12.0, 19.0));
    }

    #[test]
    fn outside_the_sprite_never_hits() {
        let m = mask(1.0, (0.0, 0.0));
        assert!(!m.hit(-1.0, -1.0));
        assert!(!m.hit(100.0, 2.0));
        assert!(!m.hit(2.0, 100.0));
    }

    #[test]
    fn an_empty_mask_never_hits() {
        let m = HitMask::default();
        assert!(!m.hit(0.0, 0.0));
        assert!(!m.hit(5.0, 5.0));
    }
}
