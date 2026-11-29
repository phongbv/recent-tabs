//! Embeds the app icon, version information and an application manifest into the exe.
//!
//! Writes the resources as a COFF object with a .rsrc section (what cvtres/windres
//! produce), so no resource compiler is needed and both MSVC's link.exe and the GNU
//! linker can link it.

use std::env;
use std::fs;
use std::path::PathBuf;

const RT_ICON: u16 = 3;
const RT_GROUP_ICON: u16 = 14;
const RT_VERSION: u16 = 16;
const RT_MANIFEST: u16 = 24;
const LANG_EN_US: u16 = 0x0409;

const ICONS: &[(&str, u8)] = &[
    ("../extension/icons/icon16.png", 16),
    ("../extension/icons/icon24.png", 24),
    ("../extension/icons/icon32.png", 32),
    ("../extension/icons/icon48.png", 48),
    ("../extension/icons/icon128.png", 128),
    ("res/icon256.png", 0), // 0 means 256 in icon directories
];

const MANIFEST: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security>
  </trustInfo>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
      <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
    </windowsSettings>
  </application>
  <dependency><dependentAssembly>
    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/>
  </dependentAssembly></dependency>
</assembly>
"#;

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    for (path, _) in ICONS {
        println!("cargo:rerun-if-changed={path}");
    }
    println!("cargo:rerun-if-changed=build.rs");

    let mut res: Vec<(u16, u16, Vec<u8>)> = Vec::new();

    let mut group = Vec::new();
    group.extend(0u16.to_le_bytes()); // reserved
    group.extend(1u16.to_le_bytes()); // type: icon
    group.extend((ICONS.len() as u16).to_le_bytes());
    for (i, (path, size)) in ICONS.iter().enumerate() {
        let png = fs::read(path).unwrap_or_else(|e| panic!("{path}: {e}"));
        let id = (i + 1) as u16;
        assert_png(&png);
        res.push((RT_ICON, id, png.clone()));
        group.extend([*size, *size, 0, 0]); // width, height, colors, reserved
        group.extend(1u16.to_le_bytes()); // planes
        group.extend(32u16.to_le_bytes()); // bits per pixel
        group.extend((png.len() as u32).to_le_bytes());
        group.extend(id.to_le_bytes());
    }
    res.push((RT_GROUP_ICON, 1, group));
    res.push((RT_VERSION, 1, version_info()));
    res.push((RT_MANIFEST, 1, MANIFEST.as_bytes().to_vec()));

    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join("app_resources.obj");
    fs::write(&out, coff_object(&res)).unwrap();
    println!("cargo:rustc-link-arg-bins={}", out.display());
}

fn pad4(v: &mut Vec<u8>) {
    while v.len() % 4 != 0 {
        v.push(0);
    }
}

fn assert_png(png: &[u8]) {
    assert!(png.starts_with(&[0x89, b'P', b'N', b'G']), "icons must be PNG files");
}

fn u16le(v: &mut Vec<u8>, x: u16) { v.extend(x.to_le_bytes()); }
fn u32le(v: &mut Vec<u8>, x: u32) { v.extend(x.to_le_bytes()); }

/// Builds an x64 COFF object whose .rsrc$01 section holds a resource directory tree
/// (type -> name -> language -> data entry). Data entries hold RVAs, so each gets an
/// IMAGE_REL_AMD64_ADDR32NB relocation against the section symbol.
fn coff_object(resources: &[(u16, u16, Vec<u8>)]) -> Vec<u8> {
    let mut items: Vec<&(u16, u16, Vec<u8>)> = resources.iter().collect();
    items.sort_by_key(|r| (r.0, r.1));
    let mut types: Vec<u16> = items.iter().map(|r| r.0).collect();
    types.dedup();

    let dir_size = |entries: usize| 16 + 8 * entries as u32;
    // Layout: root dir, type dirs, name (language) dirs, data entries, then data.
    let root_off = 0u32;
    let mut off = dir_size(types.len());
    let mut type_off = Vec::new();
    for t in &types {
        type_off.push(off);
        off += dir_size(items.iter().filter(|r| r.0 == *t).count());
    }
    let mut lang_off = Vec::new();
    for _ in &items {
        lang_off.push(off);
        off += dir_size(1);
    }
    let mut entry_off = Vec::new();
    for _ in &items {
        entry_off.push(off);
        off += 16;
    }
    let mut data_off = Vec::new();
    for r in &items {
        off = (off + 7) & !7;
        data_off.push(off);
        off += r.2.len() as u32;
    }
    let section_len = (off + 3) & !3;

    let dir_header = |v: &mut Vec<u8>, ids: u16| {
        u32le(v, 0); u32le(v, 0); u16le(v, 0); u16le(v, 0); u16le(v, 0); u16le(v, ids);
    };
    let mut sec = Vec::with_capacity(section_len as usize);
    assert_eq!(sec.len() as u32, root_off);
    dir_header(&mut sec, types.len() as u16);
    for (i, t) in types.iter().enumerate() {
        u32le(&mut sec, *t as u32);
        u32le(&mut sec, 0x8000_0000 | type_off[i]);
    }
    for t in &types {
        let ofs: Vec<usize> = (0..items.len()).filter(|&i| items[i].0 == *t).collect();
        dir_header(&mut sec, ofs.len() as u16);
        for i in ofs {
            u32le(&mut sec, items[i].1 as u32);
            u32le(&mut sec, 0x8000_0000 | lang_off[i]);
        }
    }
    for i in 0..items.len() {
        dir_header(&mut sec, 1);
        u32le(&mut sec, LANG_EN_US as u32);
        u32le(&mut sec, entry_off[i]);
    }
    let mut relocs = Vec::new();
    for (i, r) in items.iter().enumerate() {
        relocs.push(sec.len() as u32); // this field becomes the data's RVA
        u32le(&mut sec, data_off[i]);
        u32le(&mut sec, r.2.len() as u32);
        u32le(&mut sec, 0); // code page
        u32le(&mut sec, 0);
    }
    for (i, r) in items.iter().enumerate() {
        sec.resize(data_off[i] as usize, 0);
        sec.extend(&r.2);
    }
    sec.resize(section_len as usize, 0);

    const SECTION_NAME: &[u8; 8] = b".rsrc$01";
    let header_len = 20 + 40;
    let reloc_off = header_len + sec.len() as u32;
    let symtab_off = reloc_off + 10 * relocs.len() as u32;

    let mut o = Vec::new();
    // IMAGE_FILE_HEADER
    u16le(&mut o, 0x8664); // AMD64
    u16le(&mut o, 1); // sections
    u32le(&mut o, 0); // timestamp
    u32le(&mut o, symtab_off);
    u32le(&mut o, 2); // symbols: section symbol + its aux record
    u16le(&mut o, 0); // optional header size
    u16le(&mut o, 0); // characteristics
    // IMAGE_SECTION_HEADER
    o.extend(SECTION_NAME);
    u32le(&mut o, 0); // virtual size
    u32le(&mut o, 0); // virtual address
    u32le(&mut o, sec.len() as u32);
    u32le(&mut o, header_len);
    u32le(&mut o, reloc_off);
    u32le(&mut o, 0); // line numbers
    u16le(&mut o, relocs.len() as u16);
    u16le(&mut o, 0);
    u32le(&mut o, 0x4000_0040); // initialized data, readable
    o.extend(&sec);
    for r in &relocs {
        u32le(&mut o, *r);
        u32le(&mut o, 0); // symbol index
        u16le(&mut o, 3); // IMAGE_REL_AMD64_ADDR32NB
    }
    // Section symbol + aux section definition
    o.extend(SECTION_NAME);
    u32le(&mut o, 0); // value
    u16le(&mut o, 1); // section number
    u16le(&mut o, 0); // type
    o.push(3); // storage class: static
    o.push(1); // aux symbols
    u32le(&mut o, sec.len() as u32);
    u16le(&mut o, relocs.len() as u16);
    u16le(&mut o, 0);
    u32le(&mut o, 0); // checksum
    u16le(&mut o, 0); // number
    o.push(0); // selection
    o.extend([0, 0, 0]);
    u32le(&mut o, 4); // empty string table
    o
}

fn utf16z(s: &str) -> Vec<u8> {
    s.encode_utf16().chain(std::iter::once(0)).flat_map(|c| c.to_le_bytes()).collect()
}

/// A VERSIONINFO block: wLength, wValueLength, wType, key, value, children.
fn block(key: &str, value: &[u8], text: bool, children: &[Vec<u8>]) -> Vec<u8> {
    let mut b = vec![0, 0];
    let value_len = if text { value.len() / 2 } else { value.len() };
    b.extend((value_len as u16).to_le_bytes());
    b.extend((text as u16).to_le_bytes());
    b.extend(utf16z(key));
    pad4(&mut b);
    b.extend(value);
    for child in children {
        pad4(&mut b);
        b.extend(child);
    }
    let len = b.len() as u16;
    b[0..2].copy_from_slice(&len.to_le_bytes());
    b
}

fn version_info() -> Vec<u8> {
    let version = env::var("CARGO_PKG_VERSION").unwrap();
    let parts: Vec<u32> = version.split('.').map(|p| p.parse().unwrap_or(0)).chain([0, 0, 0]).take(3).collect();
    let (ms, ls) = ((parts[0] << 16) | parts[1], parts[2] << 16);

    let mut fixed = Vec::new();
    for dw in [0xFEEF04BD, 0x0001_0000, ms, ls, ms, ls, 0x3F, 0, 0x0004_0004, 1, 0, 0, 0u32] {
        fixed.extend(dw.to_le_bytes());
    }

    let strings: Vec<Vec<u8>> = [
        ("CompanyName", "Recent Tabs Switcher"),
        ("FileDescription", "Recent Tabs Switcher Ctrl+Tab helper"),
        ("FileVersion", version.as_str()),
        ("InternalName", "recent-tabs-host"),
        ("OriginalFilename", "recent-tabs-host.exe"),
        ("ProductName", "Recent Tabs Switcher"),
        ("ProductVersion", version.as_str()),
    ]
    .iter()
    .map(|(k, v)| block(k, &utf16z(v), true, &[]))
    .collect();

    let string_table = block("040904b0", &[], true, &strings);
    let string_file_info = block("StringFileInfo", &[], true, &[string_table]);
    let translation: Vec<u8> = [LANG_EN_US, 1200u16].iter().flat_map(|w| w.to_le_bytes()).collect();
    let var_file_info = block("VarFileInfo", &[], true, &[block("Translation", &translation, false, &[])]);
    block("VS_VERSION_INFO", &fixed, false, &[string_file_info, var_file_info])
}
