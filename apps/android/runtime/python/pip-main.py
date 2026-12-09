"""Termove's entry point for the pinned pip distribution (GPL-3.0-only)."""
import os
import sys

if sys.path[0] in ("", os.getcwd()):
    sys.path.pop(0)

from _termove_pip import main

if __name__ == "__main__":
    sys.exit(main())
