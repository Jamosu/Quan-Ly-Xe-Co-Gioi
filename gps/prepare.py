"""Prepare a separate Fleet checkout with the public GPS updates."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

BASE = "13f50820d690c78eb13ebbd0ec9df9d527294a0b"
SOURCE = "https://github.com/Jamosu/Quan-Ly-Xe-Co-Gioi.git"


def prepare(target):
    if target.exists():
        raise SystemExit("Thư mục đích đã tồn tại. Hãy chọn thư mục mới.")
    if subprocess.run(["git", "cat-file", "-e", BASE + "^{commit}"],
                      stderr=subprocess.DEVNULL).returncode:
        subprocess.run(["git", "fetch", "--no-tags", SOURCE, BASE], check=True)
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        archive = Path(temp) / "fleet.zip"
        stage = Path(temp) / "fleet"
        subprocess.run(["git", "archive", "--format=zip", "-o", str(archive),
                        BASE, "backend", "frontend"], check=True)
        with zipfile.ZipFile(archive) as package:
            package.extractall(stage)
        overlay = Path(__file__).resolve().parent / "overlay"
        for name in ("frontend", "backend"):
            shutil.copytree(overlay / name, stage / name, dirs_exist_ok=True)
        # Apply the login changes only to the pinned base, even inside another worktree.
        patch = Path(__file__).resolve().with_name("login.patch")
        subprocess.run(["git", "apply", "--no-index", "--ignore-space-change", "-"],
                       input=patch.read_text(encoding="utf-8").encode("utf-8"),
                       cwd=stage, check=True,
                       env={**os.environ, "GIT_CEILING_DIRECTORIES": str(stage.parent)})
        stage.rename(target)
    print(target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", type=Path)
    prepare(parser.parse_args().target.resolve())
