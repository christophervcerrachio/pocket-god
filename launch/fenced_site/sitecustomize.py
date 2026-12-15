"""Loaded by every Python program started inside PocketGod's fence (fence.py puts this folder on PYTHONPATH there), so
that its private folders work there.

Python 3.13 and newer, on Windows, give a folder made with mode 0o700 (as tempfile.mkdtemp makes every one) an access
list of its own: SYSTEM, Administrators and its owner, nothing inherited. Inside an AppContainer that leaves the
container itself out, so a program can make such a folder and then can't write in it ("Permission denied"). Inside
the fence such a folder is made as any other instead: it takes the work folder's permissions, which only you and the
fence have.
"""
import os


def keep_private_folders_usable(osmod=os):
    mkdir = osmod.mkdir

    def fenced_mkdir(path, mode=0o777, *, dir_fd=None):
        return mkdir(path, 0o777 if mode == 0o700 else mode, dir_fd=dir_fd)

    fenced_mkdir.pocket_god = True
    if not getattr(osmod.mkdir, 'pocket_god', False):
        osmod.mkdir = fenced_mkdir


if os.name == 'nt' and os.environ.get('POCKET_GOD_FENCED') == '1':
    keep_private_folders_usable()
