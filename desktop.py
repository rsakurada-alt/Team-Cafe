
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
    """Native desktop actions exposed to the WebView frontend."""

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


HOST = "0.0.0.0"
PORT = 5000
WINDOW_URL = f"http://127.0.0.1:{PORT}"


def start_server():
    app.run(
        host=HOST,
        port=PORT,
        debug=False,
        threaded=True,
        use_reloader=False
    )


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
