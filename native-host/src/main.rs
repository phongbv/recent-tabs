//! Recent Tabs Switcher - native messaging host (Windows).
//!
//! Chrome reserves Ctrl+Tab / Ctrl+Shift+Tab, so an extension cannot bind them.
//! This helper installs a low-level keyboard hook and, only while the browser that
//! launched it is the foreground window, swallows Ctrl+Tab / Ctrl+Shift+Tab and
//! reports them to the extension over native messaging:
//!
//! ```text
//! host -> extension   {"t":"hello","version":"..","browser":".."}
//!                     {"t":"tab","shift":false}   Ctrl+Tab (shift:true for Ctrl+Shift+Tab)
//!                     {"t":"ctrlup"}              Ctrl released after a Ctrl+Tab
//!                     {"t":"cancel"}              Esc pressed while Ctrl is held
//!                     {"t":"pong","version":".."}
//! extension -> host   {"t":"config","enabled":true|false}
//!                     {"t":"ping"}
//! ```
//!
//! The process exits when the browser closes the connection (stdin EOF).
//!
//! Started any other way (double-clicked, or with `--uninstall`), it installs or
//! removes itself instead; see installer.rs.

#![cfg(windows)]
// No console window: the browser talks to us over redirected stdin/stdout, and a
// double-click shows the installer's message boxes only.
#![windows_subsystem = "windows"]

mod installer;

use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, OnceLock};
use std::thread;

const VERSION: &str = env!("CARGO_PKG_VERSION");

// ---- Win32 FFI -----------------------------------------------------------

#[allow(clippy::upper_case_acronyms)]
mod win {
    pub type HANDLE = isize;
    pub type HWND = isize;
    pub type HHOOK = isize;
    pub type HINSTANCE = isize;
    pub type LRESULT = isize;
    pub type WPARAM = usize;
    pub type LPARAM = isize;
    pub type BOOL = i32;
    pub type HookProc = unsafe extern "system" fn(i32, WPARAM, LPARAM) -> LRESULT;

    #[repr(C)]
    pub struct KBDLLHOOKSTRUCT {
        pub vk_code: u32,
        pub scan_code: u32,
        pub flags: u32,
        pub time: u32,
        pub extra_info: usize,
    }

    #[repr(C)]
    pub struct MSG {
        pub hwnd: HWND,
        pub message: u32,
        pub wparam: WPARAM,
        pub lparam: LPARAM,
        pub time: u32,
        pub pt_x: i32,
        pub pt_y: i32,
        pub private: u32,
    }

    #[repr(C)]
    pub struct PROCESSENTRY32W {
        pub size: u32,
        pub usage: u32,
        pub process_id: u32,
        pub default_heap_id: usize,
        pub module_id: u32,
        pub threads: u32,
        pub parent_process_id: u32,
        pub pri_class_base: i32,
        pub flags: u32,
        pub exe_file: [u16; 260],
    }

    pub const WH_KEYBOARD_LL: i32 = 13;
    pub const WM_KEYDOWN: usize = 0x100;
    pub const WM_KEYUP: usize = 0x101;
    pub const WM_SYSKEYDOWN: usize = 0x104;
    pub const WM_SYSKEYUP: usize = 0x105;
    pub const WM_QUIT: u32 = 0x12;
    pub const VK_TAB: u32 = 0x09;
    pub const VK_SHIFT: i32 = 0x10;
    pub const VK_CONTROL: u32 = 0x11;
    pub const VK_MENU: i32 = 0x12;
    pub const VK_ESCAPE: u32 = 0x1B;
    pub const VK_LWIN: i32 = 0x5B;
    pub const VK_RWIN: i32 = 0x5C;
    pub const VK_LCONTROL: u32 = 0xA2;
    pub const VK_RCONTROL: u32 = 0xA3;
    pub const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    pub const TH32CS_SNAPPROCESS: u32 = 0x2;
    pub const INVALID_HANDLE_VALUE: HANDLE = -1;

    #[link(name = "user32")]
    unsafe extern "system" {
        pub fn SetWindowsHookExW(id: i32, f: HookProc, hmod: HINSTANCE, thread: u32) -> HHOOK;
        pub fn UnhookWindowsHookEx(h: HHOOK) -> BOOL;
        pub fn CallNextHookEx(h: HHOOK, code: i32, w: WPARAM, l: LPARAM) -> LRESULT;
        pub fn GetAsyncKeyState(vk: i32) -> i16;
        pub fn GetForegroundWindow() -> HWND;
        pub fn GetWindowThreadProcessId(h: HWND, pid: *mut u32) -> u32;
        pub fn GetMessageW(msg: *mut MSG, h: HWND, min: u32, max: u32) -> BOOL;
        pub fn PostThreadMessageW(thread: u32, msg: u32, w: WPARAM, l: LPARAM) -> BOOL;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        pub fn GetCurrentThreadId() -> u32;
        pub fn GetModuleHandleW(name: *const u16) -> HINSTANCE;
        pub fn GetLastError() -> u32;
        pub fn OpenProcess(access: u32, inherit: BOOL, pid: u32) -> HANDLE;
        pub fn CloseHandle(h: HANDLE) -> BOOL;
        pub fn QueryFullProcessImageNameW(h: HANDLE, flags: u32, name: *mut u16, size: *mut u32) -> BOOL;
        pub fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> HANDLE;
        pub fn Process32FirstW(snap: HANDLE, entry: *mut PROCESSENTRY32W) -> BOOL;
        pub fn Process32NextW(snap: HANDLE, entry: *mut PROCESSENTRY32W) -> BOOL;
    }
}

use win::*;

// ---- State (the hook callback is a plain fn, so state lives in statics) ----

static HOOK: AtomicIsize = AtomicIsize::new(0);
static MAIN_THREAD: AtomicU32 = AtomicU32::new(0);
static ENABLED: AtomicBool = AtomicBool::new(true);
static SESSION: AtomicBool = AtomicBool::new(false); // a Ctrl+Tab sequence is in progress
static OUTBOX: OnceLock<Sender<String>> = OnceLock::new();
static BROWSER_PATH: OnceLock<Option<String>> = OnceLock::new(); // lowercase full path
static PID_CACHE: Mutex<Option<HashMap<u32, bool>>> = Mutex::new(None);

const FALLBACK_BROWSERS: &[&str] =
    &["chrome.exe", "msedge.exe", "brave.exe", "chromium.exe", "vivaldi.exe", "opera.exe"];

fn send(json: String) {
    if let Some(tx) = OUTBOX.get() {
        let _ = tx.send(json);
    }
}

fn quit() {
    unsafe { PostThreadMessageW(MAIN_THREAD.load(Ordering::SeqCst), WM_QUIT, 0, 0) };
}

// ---- Entry point -----------------------------------------------------------

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    // The browser passes the calling extension's origin as the first argument.
    let from_browser = args.iter().any(|a| a.starts_with("chrome-extension://"));
    if !from_browser {
        let quiet = args.iter().any(|a| a == "--quiet");
        let code = if args.iter().any(|a| a == "--uninstall") { installer::uninstall(quiet) } else { installer::install(quiet) };
        std::process::exit(code);
    }
    run_host();
}

fn run_host() {
    MAIN_THREAD.store(unsafe { GetCurrentThreadId() }, Ordering::SeqCst);
    let browser = find_browser_path();
    let _ = BROWSER_PATH.set(browser.as_ref().map(|p| p.to_lowercase()));

    let (tx, rx) = mpsc::channel::<String>();
    let _ = OUTBOX.set(tx);
    thread::spawn(move || writer_loop(rx));
    thread::spawn(reader_loop);

    let hook = unsafe { SetWindowsHookExW(WH_KEYBOARD_LL, hook_proc, GetModuleHandleW(std::ptr::null()), 0) };
    if hook == 0 {
        let err = unsafe { GetLastError() };
        send(format!(r#"{{"t":"error","message":"SetWindowsHookEx failed: {err}"}}"#));
        thread::sleep(std::time::Duration::from_millis(200));
        std::process::exit(1);
    }
    HOOK.store(hook, Ordering::SeqCst);

    send(format!(
        r#"{{"t":"hello","version":"{VERSION}","browser":"{}"}}"#,
        json_escape(browser.as_deref().unwrap_or(""))
    ));

    let mut msg: MSG = unsafe { std::mem::zeroed() };
    while unsafe { GetMessageW(&mut msg, 0, 0, 0) } > 0 {}

    unsafe { UnhookWindowsHookEx(hook) };
}

// ---- Keyboard hook -----------------------------------------------------------

fn pressed(vk: i32) -> bool {
    (unsafe { GetAsyncKeyState(vk) } as u16 & 0x8000) != 0
}

unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 && ENABLED.load(Ordering::Relaxed) && handle_key(wparam, lparam) {
        return 1; // swallow: the browser never sees this key
    }
    unsafe { CallNextHookEx(HOOK.load(Ordering::Relaxed), code, wparam, lparam) }
}

/// Returns true if the key event should be swallowed.
fn handle_key(wparam: WPARAM, lparam: LPARAM) -> bool {
    let k = unsafe { &*(lparam as *const KBDLLHOOKSTRUCT) };
    let down = wparam == WM_KEYDOWN || wparam == WM_SYSKEYDOWN;
    let up = wparam == WM_KEYUP || wparam == WM_SYSKEYUP;
    let session = SESSION.load(Ordering::Relaxed);

    match k.vk_code {
        VK_TAB if down => {
            let ctrl = pressed(VK_CONTROL as i32);
            if !ctrl {
                SESSION.store(false, Ordering::Relaxed); // missed a Ctrl release; resync
                return false;
            }
            if pressed(VK_MENU) || pressed(VK_LWIN) || pressed(VK_RWIN) {
                return false;
            }
            if session || browser_in_foreground() {
                SESSION.store(true, Ordering::Relaxed);
                send(format!(r#"{{"t":"tab","shift":{}}}"#, pressed(VK_SHIFT)));
                return true;
            }
            false
        }
        VK_TAB if up => session,
        VK_ESCAPE if down && session => {
            SESSION.store(false, Ordering::Relaxed);
            send(r#"{"t":"cancel"}"#.into());
            true
        }
        VK_LCONTROL | VK_RCONTROL | VK_CONTROL if up && session => {
            let other = if k.vk_code == VK_LCONTROL { VK_RCONTROL } else { VK_LCONTROL };
            if k.vk_code == VK_CONTROL || !pressed(other as i32) {
                SESSION.store(false, Ordering::Relaxed);
                send(r#"{"t":"ctrlup"}"#.into());
            }
            false
        }
        _ => false,
    }
}

// ---- Browser detection -------------------------------------------------------

fn browser_in_foreground() -> bool {
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), &mut pid) };
    if pid == 0 {
        return false;
    }
    let Ok(mut guard) = PID_CACHE.lock() else { return false };
    let cache = guard.get_or_insert_with(HashMap::new);
    if let Some(&hit) = cache.get(&pid) {
        return hit;
    }
    if cache.len() > 64 {
        cache.clear();
    }
    let result = match (process_path(pid), BROWSER_PATH.get().cloned().flatten()) {
        (None, _) => false,
        (Some(path), Some(browser)) => path.to_lowercase() == browser,
        (Some(path), None) => {
            let name = Path::new(&path).file_name().map(|n| n.to_string_lossy().to_lowercase());
            name.is_some_and(|n| FALLBACK_BROWSERS.contains(&n.as_str()))
        }
    };
    cache.insert(pid, result);
    result
}

fn process_path(pid: u32) -> Option<String> {
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h == 0 {
            return None;
        }
        let mut buf = [0u16; 1024];
        let mut size = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut size);
        CloseHandle(h);
        (ok != 0).then(|| String::from_utf16_lossy(&buf[..size as usize]))
    }
}

/// Walk up the parent chain (Chrome launches hosts through cmd.exe) to the browser.
fn find_browser_path() -> Option<String> {
    let mut procs: HashMap<u32, (u32, String)> = HashMap::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == 0 || snap == INVALID_HANDLE_VALUE {
            return None;
        }
        let mut e: PROCESSENTRY32W = std::mem::zeroed();
        e.size = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut ok = Process32FirstW(snap, &mut e);
        while ok != 0 {
            let len = e.exe_file.iter().position(|&c| c == 0).unwrap_or(e.exe_file.len());
            let name = String::from_utf16_lossy(&e.exe_file[..len]).to_lowercase();
            procs.insert(e.process_id, (e.parent_process_id, name));
            ok = Process32NextW(snap, &mut e);
        }
        CloseHandle(snap);
    }

    let mut pid = std::process::id();
    for _ in 0..8 {
        let (parent, _) = procs.get(&pid)?;
        pid = *parent;
        let (_, name) = procs.get(&pid)?;
        if name == "cmd.exe" || name == "conhost.exe" {
            continue;
        }
        return process_path(pid);
    }
    None
}

// ---- Native messaging I/O ------------------------------------------------------

fn writer_loop(rx: mpsc::Receiver<String>) {
    let mut out = io::stdout().lock();
    for json in rx {
        let body = json.as_bytes();
        let ok = out
            .write_all(&(body.len() as u32).to_le_bytes())
            .and_then(|_| out.write_all(body))
            .and_then(|_| out.flush());
        if ok.is_err() {
            quit();
            return;
        }
    }
}

fn reader_loop() {
    let mut input = io::stdin().lock();
    let mut len = [0u8; 4];
    while input.read_exact(&mut len).is_ok() {
        let n = u32::from_le_bytes(len) as usize;
        if n > 1024 * 1024 {
            break;
        }
        let mut body = vec![0u8; n];
        if input.read_exact(&mut body).is_err() {
            break;
        }
        handle_message(&String::from_utf8_lossy(&body));
    }
    quit();
}

fn handle_message(json: &str) {
    let compact: String = json.chars().filter(|c| !c.is_whitespace()).collect();
    if compact.contains(r#""t":"config""#) {
        if compact.contains(r#""enabled":false"#) {
            ENABLED.store(false, Ordering::Relaxed);
            SESSION.store(false, Ordering::Relaxed);
        } else if compact.contains(r#""enabled":true"#) {
            ENABLED.store(true, Ordering::Relaxed);
        }
    } else if compact.contains(r#""t":"ping""#) {
        send(format!(r#"{{"t":"pong","version":"{VERSION}"}}"#));
    }
}

fn json_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}
