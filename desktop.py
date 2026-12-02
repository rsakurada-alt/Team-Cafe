"""
Desktop launcher for Nibble.

Starts the Flask backend in a background thread and opens
the application inside a native PyWebView window.

Also exposes desktop-specific functionality to JavaScript,
including saving exported recipe files through a native
file selection dialog.
"""
import sys
import time
import socket
import threading
import re
from pathlib import Path

import webview

# Make the backend folder available for imports.
BACKEND_DIR = Path(__file__).resolve().parent / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from app import app
from database import initialize_database


class NibbleApi:
    """
    Native desktop actions exposed to the WebView frontend.

    Opens the operating system's Save File dialog and writes
    the exported recipe contents to the user's selected location.
    """
    
    def save_export_file(self, contents, suggested_filename):
        # Restrict the suggested name to a safe filename; the user chooses the destination.
        filename = re.sub(r"[^a-zA-Z0-9._-]+", "_", str(suggested_filename or "recipe.cafe"))
        filename = filename.strip("._") or "recipe.cafe"
        if not filename.lower().endswith(".cafe"):
            filename += ".cafe"

        window = webview.windows[0]
        destination = window.create_file_dialog(
            webview.SAVE_DIALOG,
            save_filename=filename,
            file_types=("Nibble recipe files (*.cafe)",)
        )
        if not destination:
            return False

        # SAVE_DIALOG normally returns a path string; handle list-like returns defensively.
        if isinstance(destination, (list, tuple)):
            destination = destination[0] if destination else None
        if not destination:
            return False

        Path(destination).write_text(str(contents), encoding="utf-8")
        return True

# Local web server configuration used by the desktop application.
# The server listens for connections while the desktop window
# accesses it through the local loopback address.
HOST = "0.0.0.0"
PORT = 5000
WINDOW_URL = f"http://127.0.0.1:{PORT}"

# Run Flask in a background thread so the desktop interface
# can open while the backend continues handling requests.
def start_server():
    app.run(
        host=HOST,
        port=PORT,
        debug=False,
        threaded=True,
        use_reloader=False
    )

# Wait until Flask accepts connections before opening the
# desktop window. This prevents the interface from loading
# before the backend is ready.
def wait_for_server():
    for _ in range(100):
        try:
            with socket.create_connection(
                ("127.0.0.1", PORT),
                timeout=1
            ):
                return
        except OSError:
            time.sleep(0.1)

    raise RuntimeError("Nibble's server did not start.")

# Desktop application startup sequence:
# 1. Check that the server port is available.
# 2. Initialize the database.
# 3. Start the Flask server.
# 4. Wait for the server to become available.
# 5. Open the Nibble desktop window.
if __name__ == "__main__":
    # Check that the port is available before starting.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as check:
        check.bind((HOST, PORT))

    initialize_database()

    server_thread = threading.Thread(
        target=start_server,
        daemon=True
    )
    server_thread.start()

    wait_for_server()

    webview.create_window(
        "Nibble",
        WINDOW_URL,
        width=1280,
        height=850,
        min_size=(900, 650),
        js_api=NibbleApi()
    )

    webview.start()
