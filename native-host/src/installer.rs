//! Self-installer: double-click the downloaded exe to install, or run it with
//! `--uninstall` (Windows "Installed apps" does this). Everything is per-user, so
//! no administrator rights are needed.
//!
//! Install copies the exe to %LOCALAPPDATA%\RecentTabsSwitcher, writes the native
//! messaging manifest next to it, registers it for Chrome, Edge, Brave and
//! Chromium, and adds an entry to "Installed apps".

use std::env;
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::iter::once;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

const APP_NAME: &str = "Recent Tabs Switcher";
const HOST_NAME: &str = "com.recenttabs.switcher";
const EXTENSION_ID: &str = "mhcmmegbbdnhjlljkppijapjbeemdpal";
const EXE_NAME: &str = "recent-tabs-host.exe";
const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\RecentTabsSwitcher";
const BROWSER_KEYS: &[&str] = &[
    r"Software\Google\Chrome",
    r"Software\Microsoft\Edge",
    r"Software\BraveSoftware\Brave-Browser",
    r"Software\Chromium",
];

// ---- Win32 -----------------------------------------------------------------

const HKEY_CURRENT_USER: isize = 0x8000_0001u32 as i32 as isize;
const REG_SZ: u32 = 1;
const REG_DWORD: u32 = 4;
const MB_YESNO: u32 = 0x4;
const MB_ICONERROR: u32 = 0x10;
const MB_ICONQUESTION: u32 = 0x20;
const MB_ICONINFORMATION: u32 = 0x40;
const IDYES: i32 = 6;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[link(name = "advapi32")]
unsafe extern "system" {
    fn RegSetKeyValueW(key: isize, sub_key: *const u16, value: *const u16, kind: u32, data: *const u8, len: u32) -> i32;
    fn RegDeleteTreeW(key: isize, sub_key: *const u16) -> i32;
}

#[link(name = "user32")]
unsafe extern "system" {
    fn MessageBoxW(hwnd: isize, text: *const u16, caption: *const u16, flags: u32) -> i32;
}

fn wide(s: impl AsRef<OsStr>) -> Vec<u16> {
    s.as_ref().encode_wide().chain(once(0)).collect()
}

fn message_box(text: &str, flags: u32) -> i32 {
    unsafe { MessageBoxW(0, wide(text).as_ptr(), wide(APP_NAME).as_ptr(), flags) }
}

fn reg_check(status: i32, what: &str) -> io::Result<()> {
    if status == 0 {
        Ok(())
    } else {
        Err(io::Error::new(io::Error::from_raw_os_error(status).kind(), format!("{what}: {}", io::Error::from_raw_os_error(status))))
    }
}

/// Set a string value under HKCU (creating the key). `name: None` sets the default value.
fn reg_set_str(key: &str, name: Option<&str>, value: &str) -> io::Result<()> {
    let data = wide(value);
    let name_w = name.map(wide);
    let status = unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            wide(key).as_ptr(),
            name_w.as_ref().map_or(std::ptr::null(), |n| n.as_ptr()),
            REG_SZ,
            data.as_ptr() as *const u8,
            (data.len() * 2) as u32,
        )
    };
    reg_check(status, key)
}

fn reg_set_dword(key: &str, name: &str, value: u32) -> io::Result<()> {
    let status = unsafe {
        RegSetKeyValueW(HKEY_CURRENT_USER, wide(key).as_ptr(), wide(name).as_ptr(), REG_DWORD, &value as *const u32 as *const u8, 4)
    };
    reg_check(status, key)
}

fn reg_delete_tree(key: &str) {
    unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, wide(key).as_ptr()) };
}

// ---- Install / uninstall ---------------------------------------------------------

fn install_dir() -> io::Result<PathBuf> {
    env::var_os("LOCALAPPDATA")
        .map(|d| PathBuf::from(d).join("RecentTabsSwitcher"))
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "LOCALAPPDATA is not set"))
}

fn same_path(a: &Path, b: &Path) -> bool {
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

fn host_manifest(exe: &Path) -> String {
    let path = exe.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\"");
    format!(
        "{{\n  \"name\": \"{HOST_NAME}\",\n  \"description\": \"{APP_NAME} - Ctrl+Tab helper\",\n  \"path\": \"{path}\",\n  \"type\": \"stdio\",\n  \"allowed_origins\": [\"chrome-extension://{EXTENSION_ID}/\"]\n}}\n"
    )
}

fn try_install() -> io::Result<PathBuf> {
    let dir = install_dir()?;
    fs::create_dir_all(&dir)?;
    let target = dir.join(EXE_NAME);
    let me = env::current_exe()?;

    if !same_path(&me, &target) {
        let old = dir.join("recent-tabs-host.old.exe");
        let _ = fs::remove_file(&old); // leftover from a previous update
        if fs::copy(&me, &target).is_err() {
            // The installed copy is running (connected to a browser). A running exe
            // can't be overwritten but can be renamed, so move it aside and retry.
            fs::rename(&target, &old)?;
            fs::copy(&me, &target)?;
        }
    }

    let manifest = dir.join(format!("{HOST_NAME}.json"));
    fs::write(&manifest, host_manifest(&target))?;
    let manifest_str = manifest.to_string_lossy();
    for browser in BROWSER_KEYS {
        reg_set_str(&format!(r"{browser}\NativeMessagingHosts\{HOST_NAME}"), None, &manifest_str)?;
    }

    // Entry in Settings > Apps > Installed apps.
    let exe = target.to_string_lossy();
    reg_set_str(UNINSTALL_KEY, Some("DisplayName"), &format!("{APP_NAME} (Ctrl+Tab helper)"))?;
    reg_set_str(UNINSTALL_KEY, Some("DisplayVersion"), crate::VERSION)?;
    reg_set_str(UNINSTALL_KEY, Some("Publisher"), APP_NAME)?;
    reg_set_str(UNINSTALL_KEY, Some("DisplayIcon"), &exe)?;
    reg_set_str(UNINSTALL_KEY, Some("InstallLocation"), &dir.to_string_lossy())?;
    reg_set_str(UNINSTALL_KEY, Some("UninstallString"), &format!("\"{exe}\" --uninstall"))?;
    reg_set_str(UNINSTALL_KEY, Some("QuietUninstallString"), &format!("\"{exe}\" --uninstall --quiet"))?;
    reg_set_dword(UNINSTALL_KEY, "NoModify", 1)?;
    reg_set_dword(UNINSTALL_KEY, "NoRepair", 1)?;
    reg_set_dword(UNINSTALL_KEY, "EstimatedSize", (fs::metadata(&target)?.len() / 1024) as u32)?;
    Ok(dir)
}

pub fn install(quiet: bool) -> i32 {
    if !quiet {
        let ask = "Install the Ctrl+Tab helper for Recent Tabs Switcher?\n\n\
                   It lets the extension use Ctrl+Tab and Ctrl+Shift+Tab in Chrome, Edge and Brave. \
                   It's installed for your Windows account only and can be removed from Installed apps.";
        if message_box(ask, MB_YESNO | MB_ICONQUESTION) != IDYES {
            return 1;
        }
    }
    match try_install() {
        Ok(dir) => {
            if !quiet {
                message_box(
                    &format!(
                        "The Ctrl+Tab helper is installed.\n\nGo back to your browser: Ctrl+Tab starts working within a few seconds. If it doesn't, restart the browser.\n\nInstalled to {}",
                        dir.display()
                    ),
                    MB_ICONINFORMATION,
                );
            }
            0
        }
        Err(e) => {
            if !quiet {
                message_box(&format!("The Ctrl+Tab helper couldn't be installed.\n\n{e}"), MB_ICONERROR);
            }
            2
        }
    }
}

pub fn uninstall(quiet: bool) -> i32 {
    for browser in BROWSER_KEYS {
        reg_delete_tree(&format!(r"{browser}\NativeMessagingHosts\{HOST_NAME}"));
    }
    reg_delete_tree(UNINSTALL_KEY);

    // Show the message first: the cleanup below stops every running helper,
    // including this process.
    if !quiet {
        message_box("The Ctrl+Tab helper has been removed. Ctrl+Tab goes back to the browser's normal behavior.", MB_ICONINFORMATION);
    }

    if let Ok(dir) = install_dir() {
        let _ = fs::remove_file(dir.join(format!("{HOST_NAME}.json")));
        // This exe (and copies a browser is still running) can't delete themselves, so a
        // hidden cmd waits for this process to exit, stops any running helpers, then
        // removes the folder.
        let script = format!(
            "ping -n 3 127.0.0.1 >nul & taskkill /f /im {EXE_NAME} >nul 2>&1 & ping -n 2 127.0.0.1 >nul & rmdir /s /q \"{}\"",
            dir.display()
        );
        let _ = Command::new("cmd").raw_arg(format!("/c {script}")).creation_flags(CREATE_NO_WINDOW).spawn();
    }
    0
}
