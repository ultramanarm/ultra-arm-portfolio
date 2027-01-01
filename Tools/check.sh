#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 Tools/check_project.py
python3 Tools/demo.py --check
node --check Web/app.js
node --test Tests/*.test.js
