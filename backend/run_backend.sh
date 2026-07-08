#!/bin/bash
# Persistent runner for BizMind Python backend
exec /home/z/.venv/bin/python3 -u -c "
import uvicorn, sys
sys.stdout.reconfigure(line_buffering=True)
sys.stderr.reconfigure(line_buffering=True)
from main import app
uvicorn.run(app, host='0.0.0.0', port=8000, log_level='info')
"