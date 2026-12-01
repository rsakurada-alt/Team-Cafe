
import sys
import time
import socket
import threading
from pathlib import Path

import webview

# Make the backend folder available for imports.
BACKEND_DIR = Path(__file__).resolve().parent / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from app import app
from database import initialize_database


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
        min_size=(900, 650)
    )

    webview.start()
