#!/bin/bash
# /code is read-only and holds its own Node.js, Chromium and libraries. Only /tmp can be written.
export HOME=/tmp TMPDIR=/tmp NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/code/browsers
export FONTCONFIG_PATH=/code/fonts LD_LIBRARY_PATH="/code/lib:$LD_LIBRARY_PATH"
cd /code/app
exec /code/bin/node server.cjs
