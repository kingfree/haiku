"""Build the arm64 release APK with size-optimized Rust and compressed native libraries."""

import argparse
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import tempfile
import zipfile


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / ".nsh/out/release"
SIGNATURE = re.compile(r"META-INF/(?:MANIFEST\.MF|[^/]+\.(?:SF|RSA|DSA|EC)|SIG-[^/]+)", re.I)


def enable_native_extraction(manifest):
    """Android extracts compressed libraries only when the manifest allows it."""
    data = bytearray(manifest)
    offset = struct.unpack_from("<H", data, 2)[0]
    extract_native_libs = None
    while offset < len(data):
        kind, header, length = struct.unpack_from("<HHI", data, offset)
        body = offset + header
        if length < header or header < 8 or offset + length > len(data):
            raise ValueError("Invalid AndroidManifest.xml chunk")
        if kind == 0x0180:  # The resource map identifies attributes by Android framework ID.
            ids = struct.iter_unpack("<I", data[body:offset + length])
            extract_native_libs = next((i for i, (res,) in enumerate(ids) if res == 0x010104EA), None)
        elif kind == 0x0102:  # Start-element attributes follow the namespace and name.
            start, stride, count = struct.unpack_from("<HHH", data, body + 8)
            for i in range(count):
                attr = body + start + i * stride
                if struct.unpack_from("<I", data, attr + 4)[0] == extract_native_libs:
                    if data[attr + 15] != 0x12:
                        raise ValueError("Expected boolean android:extractNativeLibs")
                    struct.pack_into("<I", data, attr + 8, 0xFFFFFFFF)  # No raw string.
                    struct.pack_into("<I", data, attr + 16, 0xFFFFFFFF)  # Typed true.
                    return data
        offset += length
    raise ValueError("Missing android:extractNativeLibs in the NSH manifest")


def compress_libraries(source, destination):
    with zipfile.ZipFile(source) as src, zipfile.ZipFile(destination, "w") as dst:
        for entry in src.infolist():
            if SIGNATURE.fullmatch(entry.filename):
                continue
            data = src.read(entry)
            method = entry.compress_type
            if entry.filename == "AndroidManifest.xml":
                data = enable_native_extraction(data)
            elif entry.filename.startswith("lib/") and entry.filename.endswith(".so"):
                method = zipfile.ZIP_DEFLATED
            entry.extra = b""  # zipalign recalculates padding for the new offsets.
            dst.writestr(entry, data, compress_type=method, compresslevel=9)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--keystore", type=Path, help="Release keystore (password from NSH_KEYSTORE_PASSWORD)")
    parser.add_argument("--key-alias")
    args = parser.parse_args()
    if bool(args.keystore) != bool(args.key_alias):
        parser.error("--keystore and --key-alias must be supplied together")
    sdk = Path(os.environ["ANDROID_HOME"])
    versions = [p for p in (sdk / "build-tools").iterdir() if re.fullmatch(r"\d+\.\d+\.\d+", p.name)]
    tools = max(versions, key=lambda p: tuple(map(int, p.name.split("."))))
    env = dict(os.environ, CARGO_PROFILE_RELEASE_LTO="fat", CARGO_PROFILE_RELEASE_OPT_LEVEL="z",
               CARGO_PROFILE_RELEASE_CODEGEN_UNITS="1", CARGO_PROFILE_RELEASE_STRIP="symbols",
               CARGO_PROFILE_RELEASE_DEBUG="0")
    keystore = args.keystore or Path.home() / ".android/debug.keystore"
    alias = args.key_alias or "androiddebugkey"
    password = "env:NSH_KEYSTORE_PASSWORD" if args.keystore else "pass:android"
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUT) as tmp:
        work = Path(tmp)
        signing = ["--keystore", keystore.resolve(), "--key-alias", alias] if args.keystore else []
        subprocess.run(["nsh", "package", "--target", "android", "--abi", "arm64-v8a",
                        "--out", work, *signing, "App.tsx"], cwd=ROOT, env=env, check=True)
        source, = work.glob("*.apk")
        unsigned, aligned, signed = (work / name for name in ("unsigned.apk", "aligned.apk", "signed.apk"))
        compress_libraries(source, unsigned)
        subprocess.run([tools / "zipalign", "-P", "16", "4", unsigned, aligned], check=True)
        subprocess.run([tools / "apksigner", "sign", "--ks", keystore, "--ks-key-alias", alias,
                        "--ks-pass", password, "--v4-signing-enabled", "false",
                        "--out", signed, aligned], check=True)
        subprocess.run([tools / "apksigner", "verify", signed], check=True)
        subprocess.run([tools / "zipalign", "-c", "-P", "16", "4", signed], check=True)
        app = json.loads((ROOT / "nsh.json").read_text())
        output = OUT / f"{app['name']}-{app['version']}-arm64-v8a-release-small.apk"
        signed.replace(output)
        print(output)


if __name__ == "__main__":
    main()
