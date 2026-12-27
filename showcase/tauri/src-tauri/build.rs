// On macOS, compiles the Swift helpers into the sidecar paths Tauri bundles (externalBin):
// roamies-voice (talk chord + speech) and roamies-hands (window capture, reading and controlling apps).
fn main() {
    #[cfg(target_os = "macos")]
    {
        build_swift_helper("voice");
        build_swift_helper("hands");
        build_live_helper();
        build_recall_helper();
        build_pointer_helper();
        build_ear_helper();
    }
    tauri_build::build()
}

#[cfg(target_os = "macos")]
fn build_swift_helper(name: &str) {
    use std::path::PathBuf;
    use std::process::Command;
    println!("cargo:rerun-if-changed={name}");
    println!("cargo:rerun-if-changed=shared");
    let target = std::env::var("TARGET").expect("cargo sets TARGET");
    let arch = if target.starts_with("aarch64") { "arm64" } else { "x86_64" };
    let dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("cargo sets this")).join("binaries");
    std::fs::create_dir_all(&dir).expect("create binaries dir");
    let out = dir.join(format!("roamies-{name}-{target}"));
    let status = Command::new("swiftc")
        .args(["-O", "-swift-version", "5", "-target", &format!("{arch}-apple-macos13.5")]) // the same oldest macOS as tauri.conf.json (minimumSystemVersion)
        // Loaded only where it exists (its newer calls are used behind #available).
        .args(["-Xlinker", "-weak_framework", "-Xlinker", "ScreenCaptureKit", "-o"])
        .arg(&out)
        .args(sources(name))
        .status()
        .expect("swiftc not found (install the Xcode Command Line Tools)");
    assert!(status.success(), "compiling the {name} helper failed");
}

/// roamies-live (the phone app's live view of the screen), put beside the app. An extra: if it can't be built the app is still built,
/// and the phone shows pictures instead of video.
#[cfg(target_os = "macos")]
fn build_live_helper() {
    use std::path::PathBuf;
    println!("cargo:rerun-if-changed=live");
    let (Ok(target), Ok(out)) = (std::env::var("TARGET"), std::env::var("OUT_DIR")) else { return };
    let arch = if target.starts_with("aarch64") { "arm64" } else { "x86_64" };
    // OUT_DIR is somewhere inside target/<profile>/build (how deep depends on the Cargo version); the app itself is in target/<profile>.
    let out = PathBuf::from(out);
    let Some(dir) = out.ancestors().find(|p| p.file_name().is_some_and(|n| n == "build")).and_then(|p| p.parent()) else { return };
    let bin = dir.join("roamies-live");
    let _ = std::fs::remove_file(&bin);
    let built = std::process::Command::new("swiftc")
        .args(["-O", "-swift-version", "5", "-target", &format!("{arch}-apple-macos13.5"), "-o"])
        .arg(&bin)
        .arg("live/main.swift")
        .output();
    match built {
        Ok(o) if o.status.success() => println!("cargo:warning=live view helper: built"),
        Ok(o) => {
            for line in String::from_utf8_lossy(&o.stderr).lines().filter(|l| l.contains("error:")).take(12) {
                println!("cargo:warning=live view helper: {line}");
            }
        }
        Err(e) => println!("cargo:warning=live view helper: {e}"),
    }
}

/// roamies-recall (screen memory and "watch me"), put beside the app. An extra like roamies-live: if it can't be built (or swiftc is
/// missing) the app is still built, and Jarvis says those two features are off.
#[cfg(target_os = "macos")]
fn build_recall_helper() {
    use std::path::PathBuf;
    println!("cargo:rerun-if-changed=recall");
    let (Ok(target), Ok(out)) = (std::env::var("TARGET"), std::env::var("OUT_DIR")) else { return };
    let arch = if target.starts_with("aarch64") { "arm64" } else { "x86_64" };
    let out = PathBuf::from(out);
    let Some(dir) = out.ancestors().find(|p| p.file_name().is_some_and(|n| n == "build")).and_then(|p| p.parent()) else { return };
    let bin = dir.join("roamies-recall");
    let _ = std::fs::remove_file(&bin);
    let built = std::process::Command::new("swiftc")
        .args(["-O", "-swift-version", "5", "-target", &format!("{arch}-apple-macos13.5"), "-o"])
        .arg(&bin)
        .arg("recall/main.swift")
        .output();
    match built {
        Ok(o) if o.status.success() => println!("cargo:warning=screen memory helper: built"),
        Ok(o) => {
            for line in String::from_utf8_lossy(&o.stderr).lines().filter(|l| l.contains("error:")).take(12) {
                println!("cargo:warning=screen memory helper: {line}");
            }
        }
        Err(e) => println!("cargo:warning=screen memory helper: {e}"),
    }
}

/// roamies-pointer (the real mouse for hand mode), put beside the app. An extra like roamies-live: if it can't be built (or swiftc is
/// missing) the app is still built, and hand mode works on Jarvis's own screens only.
#[cfg(target_os = "macos")]
fn build_pointer_helper() {
    use std::path::PathBuf;
    println!("cargo:rerun-if-changed=pointer");
    let (Ok(target), Ok(out)) = (std::env::var("TARGET"), std::env::var("OUT_DIR")) else { return };
    let arch = if target.starts_with("aarch64") { "arm64" } else { "x86_64" };
    let out = PathBuf::from(out);
    let Some(dir) = out.ancestors().find(|p| p.file_name().is_some_and(|n| n == "build")).and_then(|p| p.parent()) else { return };
    let bin = dir.join("roamies-pointer");
    let _ = std::fs::remove_file(&bin);
    let built = std::process::Command::new("swiftc")
        .args(["-O", "-swift-version", "5", "-target", &format!("{arch}-apple-macos13.5"), "-o"])
        .arg(&bin)
        .arg("pointer/main.swift")
        .output();
    match built {
        Ok(o) if o.status.success() => println!("cargo:warning=hand mode helper: built"),
        Ok(o) => {
            for line in String::from_utf8_lossy(&o.stderr).lines().filter(|l| l.contains("error:")).take(12) {
                println!("cargo:warning=hand mode helper: {line}");
            }
        }
        Err(e) => println!("cargo:warning=hand mode helper: {e}"),
    }
}

/// Every .swift file in the helper's folder, main.swift first (it holds the top-level code), then the shared ones.
#[cfg(target_os = "macos")]
fn sources(name: &str) -> Vec<std::path::PathBuf> {
    let mut files: Vec<_> = std::fs::read_dir(name)
        .expect("helper folder")
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "swift"))
        .collect();
    files.sort_by_key(|p| (p.file_name() != Some(std::ffi::OsStr::new("main.swift")), p.clone()));
    let mut shared: Vec<_> = std::fs::read_dir("shared")
        .expect("shared helper folder")
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "swift"))
        .collect();
    shared.sort();
    files.extend(shared);
    files
}

/// roamies-ear (hears a double clap in standby), put beside the app. An extra like roamies-live: if it can't be built (or swiftc is
/// missing) the app is still built, and standby says that it is missing.
#[cfg(target_os = "macos")]
fn build_ear_helper() {
    use std::path::PathBuf;
    println!("cargo:rerun-if-changed=ear");
    let (Ok(target), Ok(out)) = (std::env::var("TARGET"), std::env::var("OUT_DIR")) else { return };
    let arch = if target.starts_with("aarch64") { "arm64" } else { "x86_64" };
    let out = PathBuf::from(out);
    let Some(dir) = out.ancestors().find(|p| p.file_name().is_some_and(|n| n == "build")).and_then(|p| p.parent()) else { return };
    let bin = dir.join("roamies-ear");
    let _ = std::fs::remove_file(&bin);
    let built = std::process::Command::new("swiftc")
        .args(["-O", "-swift-version", "5", "-target", &format!("{arch}-apple-macos13.5"), "-o"])
        .arg(&bin)
        .arg("ear/main.swift")
        .output();
    match built {
        Ok(o) if o.status.success() => println!("cargo:warning=standby helper: built"),
        Ok(o) => {
            for line in String::from_utf8_lossy(&o.stderr).lines().filter(|l| l.contains("error:")).take(12) {
                println!("cargo:warning=standby helper: {line}");
            }
        }
        Err(e) => println!("cargo:warning=standby helper: {e}"),
    }
}
