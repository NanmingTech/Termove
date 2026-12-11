"""Policy adapter for bundled pip 26.3-1. Termove, GPL-3.0-only.

Only pure Python wheels are supported. Resolve before installing, never invoke
source build backends, and keep user packages outside APK-managed Python data.
This is a compatibility guard, not a sandbox for untrusted Python programs.
"""
import os
import sys
from importlib.metadata import distributions
from pathlib import Path

NOTICE = ("Termove pip 仅支持纯 Python wheel（例如 requests、openpyxl）。"
          "不支持源码编译或原生扩展；pandas/Pillow 尚未适配。")


def package_site():
    prefix = os.environ.get("TERMOVE_PACKAGE_PREFIX")
    return Path(prefix) / "lib/python3.14/site-packages" if prefix else None


def notice():
    site = package_site()
    if site and (site / "numpy/__init__.py").is_file():
        for dist in distributions(path=[str(site)]):
            if dist.metadata.get("Name", "").lower() == "numpy":
                return NOTICE + f" numpy {dist.version} 已由 pkg 安装，可直接 import numpy；版本由 pkg 管理。"
    return NOTICE + " numpy 尚未由 pkg 安装，请运行 pkg install numpy。"


def configure():
    from pip._vendor.packaging.requirements import InvalidRequirement, Requirement
    from pip._internal.exceptions import InstallationError
    from pip._internal.commands.install import InstallCommand
    from pip._internal.req.req_uninstall import UninstallPathSet
    from pip._internal.models.target_python import TargetPython
    from pip._internal.operations.prepare import RequirementPreparer

    original_tags = TargetPython.get_sorted_tags

    def pure_tags(self):
        return [tag for tag in original_tags(self) if tag.abi == "none" and tag.platform == "any"]

    TargetPython.get_sorted_tags = pure_tags
    original_install = InstallCommand.run

    def install(self, options, args):
        names = set()
        for arg in args:
            try:
                names.add(Requirement(arg).name.lower())
            except InvalidRequirement:
                continue  # File paths and wheel URLs are checked by the preparer.
        if "numpy" in names:
            print(notice(), file=sys.stderr)
        elif names.intersection({"pandas", "pillow"}):
            print(NOTICE, file=sys.stderr)
        if options.target_dir or options.prefix_path or options.root_path:
            raise InstallationError("Termove pip 将库保存在持久的用户目录；不支持 --target、--prefix 或 --root。")
        options.use_user_site = True
        options.format_control.no_binary = set()
        options.format_control.only_binary = {":all:"}
        options.timeout = min(options.timeout or 15, 15)
        options.retries = min(options.retries, 1)
        options.resume_retries = 1
        options.disable_pip_version_check = True
        return original_install(self, options, args)

    InstallCommand.run = install
    original_prepare = RequirementPreparer.prepare_linked_requirement

    def prepare(self, req, *args, **kwargs):
        # --only-binary does not reject explicit source URLs/local directories.
        # Refuse them before any build backend or setup.py can execute.
        if req.link is None or not req.link.is_wheel:
            raise InstallationError(notice())
        if req.name and req.name.lower().replace("_", "-") == "pip":
            raise InstallationError("pip 由 Termove 随 APK 更新，请通过更新 App 升级 pip。")
        return original_prepare(self, req, *args, **kwargs)

    RequirementPreparer.prepare_linked_requirement = prepare

    def editable(self, *args, **kwargs):
        raise InstallationError(notice())

    RequirementPreparer.prepare_editable_requirement = editable
    original_uninstall = UninstallPathSet.from_dist

    def uninstall(cls, dist):
        site = package_site()
        if dist.location and site and Path(dist.location).resolve().is_relative_to(site.resolve()):
            raise InstallationError("此库由 pkg 管理，请使用 pkg uninstall numpy；pip 不会更改下载的软件包。")
        if dist.location and Path(dist.location).resolve().is_relative_to(Path(sys.base_prefix).resolve()):
            raise InstallationError("此库由 Termove 随 APK 管理，不能卸载；请更新 App。")
        return original_uninstall(dist)

    UninstallPathSet.from_dist = classmethod(uninstall)


def main():
    configure()
    from pip._internal.cli.main import cli
    return cli()
