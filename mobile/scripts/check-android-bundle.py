import argparse
import struct
from pathlib import PurePosixPath
from zipfile import ZipFile

parser = argparse.ArgumentParser(description="Check 64-bit ELF segment alignment in an Android App Bundle.")
parser.add_argument("bundle")
args = parser.parse_args()

with ZipFile(args.bundle) as bundle:
    native = [name for name in bundle.namelist()
              if "lib" in PurePosixPath(name).parts and name.endswith(".so")]
    arm64 = False
    checked = 0
    for name in native:
        abi = PurePosixPath(name).parent.name
        if abi not in {"arm64-v8a", "x86_64"}:
            continue
        arm64 |= abi == "arm64-v8a"
        with bundle.open(name) as library:
            header = library.read(64)
            if header[:6] != b"\x7fELF\x02\x01":
                raise SystemExit(f"{name}: expected little-endian ELF64")
            offset = struct.unpack_from("<Q", header, 32)[0]
            size, count = struct.unpack_from("<HH", header, 54)
            library.seek(offset)
            for _ in range(count):
                p_type, _, p_offset, vaddr, _, _, _, alignment = struct.unpack_from("<II6Q", library.read(size))
                if p_type == 1 and (alignment < 16384 or (vaddr - p_offset) % 16384):
                    raise SystemExit(f"{name}: a load segment is incompatible with 16 KiB pages")
        checked += 1
    if not arm64:
        raise SystemExit("No arm64-v8a libraries were found")
    print(f"Checked 16 KiB ELF load alignment in {checked} 64-bit libraries")
