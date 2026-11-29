"""Build, verify and publish the exact CI-tested HACS integration package."""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import os
import re
import stat
import subprocess
import sys
import tempfile
from pathlib import Path, PurePosixPath
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
INTEGRATION = "custom_components/petkit_ble"
BUNDLE = "www/petkit-ble-card.js"
PACKAGE = "petkit_ble.zip"
METADATA = "petkit-build.json"
SCHEMA = "petkit-ble-build/v1"
FIELDS = {"schema", "source_commit", "version", "bundle_sha256", "package_sha256", "run_id"}
_LOGGER = logging.getLogger(__name__)


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def git(*args: str) -> bytes:
    return subprocess.check_output(["git", "-C", str(ROOT), *args])


def safe_name(name: str) -> None:
    path = PurePosixPath(name)
    if not name or path.is_absolute() or "\\" in name or any(part in {"", ".", ".."} for part in name.split("/")):
        raise ValueError(f"Unsafe package member: {name}")


def source_entry(record: bytes) -> tuple[str, bytes]:
    description, raw_path = record.split(b"\t", 1)
    mode, kind, object_id = description.decode().split()
    if mode not in {"100644", "100755"} or kind != "blob":
        raise ValueError("Only regular tracked integration files can be packaged")
    path = raw_path.decode()
    name = str(PurePosixPath(path).relative_to(INTEGRATION))
    safe_name(name)
    data = git("cat-file", "blob", object_id)
    working_file = ROOT / path
    if working_file.is_symlink() or working_file.read_bytes() != data:
        raise ValueError(f"Working integration differs from pinned Git bytes: {name}")
    return name, data


def source_files(commit: str) -> dict[str, bytes]:
    if not re.fullmatch(r"[0-9a-f]{40}", commit) or git("rev-parse", "HEAD").decode().strip() != commit:
        raise ValueError("Build source must be the exact checked-out commit")
    records = git("ls-tree", "-r", "-z", commit, "--", INTEGRATION).split(b"\0")
    files = dict(source_entry(record) for record in records if record)
    if BUNDLE in files:
        raise ValueError("The card bundle must be built from source, not tracked")
    if not {"manifest.json", "LICENSE"} <= files.keys():
        raise ValueError("Integration manifest and license must be tracked")
    return files


def version_from(files: dict[str, bytes]) -> str:
    manifest = json.loads(files["manifest.json"])
    version = manifest["version"]
    if manifest.get("domain") != "petkit_ble" or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+[A-Za-z0-9.+-]*", version):
        raise ValueError("Invalid package domain or version")
    return version


def write_archive(path: Path, files: dict[str, bytes]) -> None:
    with ZipFile(path, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in sorted(files.items()):
            safe_name(name)
            info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)


def build(directory: Path, commit: str, run_id: int) -> None:
    files = source_files(commit)
    git("diff", "--exit-code", commit)
    version = version_from(files)
    bundle = (ROOT / INTEGRATION / BUNDLE).read_bytes()
    files[BUNDLE] = bundle
    directory.mkdir(parents=True, exist_ok=True)
    package = directory / PACKAGE
    write_archive(package, files)
    metadata = {
        "schema": SCHEMA,
        "source_commit": commit,
        "version": version,
        "bundle_sha256": digest(bundle),
        "package_sha256": digest(package.read_bytes()),
        "run_id": run_id,
    }
    (directory / METADATA).write_text(json.dumps(metadata, indent=2, sort_keys=True) + "\n")
    _LOGGER.info("Built %s from %s; package SHA256 %s", package, commit, metadata["package_sha256"])


def read_metadata(directory: Path, commit: str, run_id: int) -> dict:
    metadata = json.loads((directory / METADATA).read_text())
    if not isinstance(metadata, dict) or set(metadata) != FIELDS or metadata["schema"] != SCHEMA:
        raise ValueError("Unexpected package metadata schema")
    if metadata["source_commit"] != commit or type(metadata["run_id"]) is not int or metadata["run_id"] != run_id:
        raise ValueError("Package source commit or CI run does not match this workflow")
    for field in ("bundle_sha256", "package_sha256"):
        if not isinstance(metadata[field], str) or not re.fullmatch(r"[0-9a-f]{64}", metadata[field]):
            raise ValueError(f"Invalid {field}")
    return metadata


def verify_member(archive: ZipFile, info: ZipInfo, expected: bytes | None) -> bytes:
    safe_name(info.filename)
    if info.create_system != 3 or info.external_attr >> 16 != stat.S_IFREG | 0o644 or info.flag_bits & 1:
        raise ValueError(f"Unexpected package member type or permissions: {info.filename}")
    expected_size = len(expected) if expected is not None else 2 * 1024 * 1024
    if info.file_size > expected_size:
        raise ValueError(f"Unexpected package member size: {info.filename}")
    data = archive.read(info)
    if expected is not None and data != expected:
        raise ValueError(f"Package differs from pinned Git bytes: {info.filename}")
    return data


def verified_bundle(directory: Path, commit: str, run_id: int) -> tuple[dict, bytes]:
    metadata = read_metadata(directory, commit, run_id)
    files = source_files(commit)
    if metadata["version"] != version_from(files):
        raise ValueError("Package version differs from pinned manifest")
    package = directory / PACKAGE
    if digest(package.read_bytes()) != metadata["package_sha256"]:
        raise ValueError("Package SHA256 does not match metadata")
    with ZipFile(package) as archive:
        names = archive.namelist()
        if len(names) != len(set(names)) or set(names) != files.keys() | {BUNDLE}:
            raise ValueError("Package must contain exactly tracked integration files and the generated card")
        data = {info.filename: verify_member(archive, info, files.get(info.filename)) for info in archive.infolist()}
    if digest(data[BUNDLE]) != metadata["bundle_sha256"]:
        raise ValueError("Card SHA256 does not match metadata")
    _LOGGER.info("Verified exact package and all tracked integration bytes for %s", commit)
    return metadata, data[BUNDLE]


def install(directory: Path, commit: str, run_id: int) -> None:
    _, bundle = verified_bundle(directory, commit, run_id)
    destination = ROOT / INTEGRATION / BUNDLE
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(bundle)
    destination.chmod(0o644)
    _LOGGER.info("Installed verified generated card for packaged integration tests")


def assert_missing_tag(repository: str, tag: str) -> None:
    result = subprocess.run(
        ["gh", "api", f"repos/{repository}/git/ref/tags/{tag}", "--silent"], capture_output=True, text=True
    )
    if result.returncode == 0:
        raise ValueError(f"Tag {tag} already exists; refusing to overwrite any release or asset. Bump the version.")
    if "HTTP 404" not in result.stderr:
        raise RuntimeError("Could not safely check existing release tag: " + result.stderr)


def publish(directory: Path, commit: str, run_id: int, channel: str) -> None:
    metadata, _ = verified_bundle(directory, commit, run_id)
    if os.environ.get("GITHUB_EVENT_NAME") != "push" or os.environ.get("GITHUB_REF_NAME") != channel:
        raise ValueError("Publishing requires a trusted main/dev push workflow")
    if os.environ.get("GITHUB_SHA") != commit or channel not in {"main", "dev"}:
        raise ValueError("Publishing source does not match the workflow commit")
    repository = os.environ["GITHUB_REPOSITORY"]
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
        raise ValueError("Invalid repository identity")
    tag = "v" + metadata["version"]
    if channel == "dev":
        tag += "-beta." + str(int(os.environ["GITHUB_RUN_NUMBER"]))
    assert_missing_tag(repository, tag)
    command = [
        "gh",
        "release",
        "create",
        tag,
        str(directory / PACKAGE),
        str(directory / METADATA),
        "--repo",
        repository,
        "--target",
        commit,
        "--title",
        tag,
        "--generate-notes",
    ]
    command += ["--latest"] if channel == "main" else ["--prerelease", "--latest=false"]
    _LOGGER.info("Publishing tested HACS package %s at exact commit %s", tag, commit)
    subprocess.run(command, check=True)


def setup_logging() -> None:
    directory = Path(tempfile.mkdtemp(prefix="petkit-package-"))
    log = directory / "package.log"
    log.touch(mode=0o600)
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
        handlers=[logging.StreamHandler(sys.stdout), logging.FileHandler(log)],
    )
    _LOGGER.info("Package log: %s", log)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("build", "verify", "install", "publish"))
    parser.add_argument("--directory", required=True, type=Path)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--run-id", required=True, type=int)
    parser.add_argument("--channel", choices=("main", "dev"))
    args = parser.parse_args()
    setup_logging()
    if args.run_id <= 0:
        raise ValueError("A positive GitHub Actions run ID is required")
    if args.command == "publish":
        publish(args.directory, args.commit, args.run_id, args.channel)
        return
    commands = {"build": build, "verify": verified_bundle, "install": install}
    commands[args.command](args.directory, args.commit, args.run_id)
    _LOGGER.info("Package %s complete", args.command)


if __name__ == "__main__":
    main()
