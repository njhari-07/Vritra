"""Root entry point for launching the FastAPI app directly from a checkout."""
import os
from pathlib import Path
import sys

# Deployment tools can launch this file after installing only the dependencies.
sys.path.insert(0, str(Path(__file__).resolve().parent / 'backend'))
from maha.api import app

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8765))
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=True)
