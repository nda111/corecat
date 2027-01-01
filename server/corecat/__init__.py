"""corecat's server core: accounts, sign-in, sync, shares, the admin page and backups, for the CSW Studio apps to
run on as plugins (see plugin.py). It runs nothing by itself: hubcat puts it together with the apps."""
__version__ = '1.13.0'

from .plugin import App  # noqa: E402
from .tools import File, Picture, Result, ToolError  # noqa: E402
from . import skills, steps, views  # noqa: E402

__all__ = ['App', 'File', 'Picture', 'Result', 'ToolError', 'skills', 'steps', 'views', '__version__']
