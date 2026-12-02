"""
Main application for Nibble using Flask

Serves frontend pages for viewing, provides API endpoints for recipe and ingredient management, and manages WebRTC signaling sessions for recipe sharing
"""
from pathlib import Path
import re
import secrets
import socket
import threading
import time
import sys

from flask import Flask, jsonify, request, send_from_directory, Response, render_template

from database import DATABASE_PATH, get_db, initialize_database
from recipe_service import get_recipe_data, validate_recipe, save_recipe_details, get_optional_integer
from availability_routes import availability_bp
from database import DATA_DIR

RECIPE_IMAGE_DIR = DATA_DIR / "recipe_images"
RECIPE_IMAGE_DIR.mkdir(parents=True, exist_ok=True)

import uuid
from werkzeug.utils import secure_filename

# --------------------------------------------------
# Application setup
# --------------------------------------------------

if getattr(sys, "frozen", False):
    # Packaged application: frontend is inside PyInstaller's bundle.
    PROJECT_DIR = Path(sys._MEIPASS)
else:
    # Development application: frontend is in the project folder.
    PROJECT_DIR = Path(__file__).resolve().parent.parent

UI_DIR = PROJECT_DIR / "Team Cafe UI"
app = Flask(
    __name__,
    static_folder=str(UI_DIR),
    static_url_path="",
    template_folder=str(UI_DIR / "templates")
)
app.register_blueprint(availability_bp)



# --------------------------------------------------
# TEMPORARY WEBRTC SHARE SESSIONS (LAN SIGNALING ONLY)
# --------------------------------------------------
"""
Sender refers to the user giving away the recipe. 
- The Sender makes a code which will be entered by the other device to create the connection

Reciever is who will take the recipe and add it to their database
- They must enter a code from the Sender first which will create a connection to send the data

The code is a obscured base-64 encoded IP address with the session token. 
It is obscured to make it not openly appear to be the IP address, though even if used by a 3rd party it is only giving access to the sharing session with the singular recipe
"""
SHARE_SESSIONS = {}
SHARE_SESSION_LOCK = threading.Lock()
SHARE_SESSION_LIFETIME = 60


def get_lan_ip(): 
    #Finds LAN IP address for connection with other devices
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        return sock.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        sock.close()


def get_share_session(token):
    #Retrieves a unique share session using a unique token. Token expires after 60 seconds
    with SHARE_SESSION_LOCK:
        session = SHARE_SESSIONS.get(token)
        if not session:
            return None
        if session["expires_at"] < time.time():
            SHARE_SESSIONS.pop(token, None)
            return None
        return session


@app.after_request
def add_share_cors_headers(response):
    # Sharing requests come from the other Nibble instance on the LAN.
    if request.path.startswith("/api/share-sessions/"):
        response.headers["Access-Control-Allow-Origin"] = "*"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
        response.headers["Access-Control-Max-Age"] = "600"
    return response


@app.route("/api/share-sessions", methods=["POST"])
#Share token is created with the session
def create_share_session():
    token = secrets.token_urlsafe(12)
    with SHARE_SESSION_LOCK:
        SHARE_SESSIONS[token] = {
            "offer": None,
            "answer": None,
            "expires_at": time.time() + SHARE_SESSION_LIFETIME
        }

    return jsonify({
        "token": token,
        "host": get_lan_ip(),
        "port": request.environ.get("SERVER_PORT", "5000"),
        "expiresIn": SHARE_SESSION_LIFETIME
    }), 201


@app.route("/api/share-sessions/<token>/offer", methods=["GET", "POST", "OPTIONS"])
# Senders WebRTC offer is stored so it can be made avalible to the reciever
def share_session_offer(token):
    session = get_share_session(token)
    if not session:
        return jsonify({"error": "This share code has expired or is invalid."}), 404

    if request.method == "OPTIONS":
        return "", 204
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        if not isinstance(data.get("sdp"), str):
            return jsonify({"error": "Invalid WebRTC offer."}), 400
        with SHARE_SESSION_LOCK:
            session["offer"] = data
        return jsonify({"message": "Offer saved."})
    if not session["offer"]:
        return jsonify({"error": "The sender is still preparing the share."}), 404
    return jsonify(session["offer"])


@app.route("/api/share-sessions/<token>/answer", methods=["GET", "POST", "OPTIONS"])
# The answer to the WebRTC offer retrieved by the recipe sender
def share_session_answer(token):
    session = get_share_session(token)
    if not session:
        return jsonify({"error": "This share code has expired or is invalid."}), 404

    if request.method == "OPTIONS":
        return "", 204
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        if not isinstance(data.get("sdp"), str):
            return jsonify({"error": "Invalid WebRTC answer."}), 400
        with SHARE_SESSION_LOCK:
            session["answer"] = data
        return jsonify({"message": "Answer saved."})
    if not session["answer"]:
        return jsonify({"waiting": True}), 200
    return jsonify(session["answer"])


@app.route("/api/share-sessions/<token>", methods=["DELETE", "OPTIONS"])
def delete_share_session(token):
    if request.method == "OPTIONS":
        return "", 204
    with SHARE_SESSION_LOCK:
        SHARE_SESSIONS.pop(token, None)
    return jsonify({"message": "Share session closed."})


# --------------------------------------------------
# Frontend pages
# Serve the HTML templates used by the Nibble interface.
# --------------------------------------------------

@app.route("/")
@app.route("/index.html")
def home():
    return render_template("index.html", active_page="home")

@app.route("/explore.html")
def explore_page():
    return render_template("explore.html", active_page="explore")

@app.route("/saved.html")
def saved_page():
    return render_template("saved.html", active_page="saved")

@app.route("/pantry.html")
def pantry_page():
    return render_template("pantry.html", active_page="pantry")

@app.route("/profile.html")
def profile_page():
    return render_template("profile.html", active_page="profile")

@app.route("/recipe.html")
def recipe_page():
    return render_template("recipe.html", active_page="")

@app.route("/add-recipe.html")
def add_recipe_page():
    return render_template("add-recipe.html", active_page="add")


# --------------------------------------------------
# Measurement API
# Returns the available measurement units for recipe
# ingredients and pantry inventory.
# --------------------------------------------------

@app.route("/api/measurements", methods=["GET"])
def get_measurements():
    """Return all available measurement units."""

    with get_db() as db:
        measurements = db.execute("""
            SELECT MeasurementID, UnitName, Dimension
            FROM Measurements
            ORDER BY Dimension, UnitName
        """).fetchall()

        return jsonify([
            {
                "id": row["MeasurementID"],
                "unitName": row["UnitName"],
                "dimension": row["Dimension"]
            }
            for row in measurements
        ])


# --------------------------------------------------
# Pantry / Inventory API
# Handles retrieving, adding, updating, and deleting
# ingredients stored in the user's pantry.
# --------------------------------------------------

@app.route("/api/pantry", methods=["GET"])
def get_pantry():
    """Return all ingredients currently in the user's pantry."""

    with get_db() as db:
        pantry_items = db.execute("""
            SELECT
                Inventory.InventoryID,
                Inventory.IngredientID,
                Ingredients.IngredientName,
                Inventory.Quantity,
                Inventory.MeasurementID,
                Measurements.UnitName,
                Inventory.ExpirationDate,
                Inventory.UpdatedAt
            FROM Inventory
            JOIN Ingredients
                ON Inventory.IngredientID = Ingredients.IngredientID
            LEFT JOIN Measurements
                ON Inventory.MeasurementID = Measurements.MeasurementID
            ORDER BY Ingredients.IngredientName COLLATE NOCASE
        """).fetchall()

        return jsonify([
            {
                "inventoryId": row["InventoryID"],
                "ingredientId": row["IngredientID"],
                "ingredientName": row["IngredientName"],
                "quantity": row["Quantity"],
                "measurementId": row["MeasurementID"],
                "unit": row["UnitName"] or "",
                "expirationDate": row["ExpirationDate"],
                "updatedAt": row["UpdatedAt"]
            }
            for row in pantry_items
        ])


@app.route("/api/pantry", methods=["POST"])
def add_pantry_item():
    """Add an ingredient to the user's pantry."""

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({"error": "Invalid request data."}), 400

    ingredient_name = data.get("ingredientName")

    if not isinstance(ingredient_name, str) or not ingredient_name.strip():
        return jsonify({"error": "Ingredient name is required."}), 400

    ingredient_name = ingredient_name.strip()

    try:
        quantity = float(data.get("quantity"))
    except (TypeError, ValueError):
        return jsonify({"error": "Please enter a valid quantity."}), 400

    if quantity <= 0:
        return jsonify({"error": "Quantity must be greater than zero."}), 400

    try:
        measurement_id = int(data.get("measurementId"))
    except (TypeError, ValueError):
        return jsonify({"error": "Please select a measurement unit."}), 400

    expiration_date = data.get("expirationDate") or None

    try:
        with get_db() as db:

            # Confirm that the selected measurement exists.
            measurement = db.execute("""
                SELECT MeasurementID
                FROM Measurements
                WHERE MeasurementID = ?
            """, (measurement_id,)).fetchone()

            if measurement is None:
                return jsonify({"error": "Invalid measurement unit."}), 400

            # Reuse an existing ingredient, or create a new one.
            ingredient = db.execute("""
                SELECT IngredientID
                FROM Ingredients
                WHERE IngredientName = ? COLLATE NOCASE
            """, (ingredient_name,)).fetchone()

            if ingredient:
                ingredient_id = ingredient["IngredientID"]
            else:
                cursor = db.execute("""
                    INSERT INTO Ingredients (IngredientName)
                    VALUES (?)
                """, (ingredient_name,))
                ingredient_id = cursor.lastrowid

            # Create a pantry inventory entry.
            cursor = db.execute("""
                INSERT INTO Inventory (
                    IngredientID,
                    Quantity,
                    MeasurementID,
                    ExpirationDate,
                    UpdatedAt
                )
                VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            """, (
                ingredient_id,
                quantity,
                measurement_id,
                expiration_date
            ))

            inventory_id = cursor.lastrowid

        return jsonify({
            "message": "Ingredient added to pantry.",
            "inventoryId": inventory_id
        }), 201

    except Exception as error:
        app.logger.exception("Failed to add pantry item")
        return jsonify({"error": "Could not save pantry item."}), 500



@app.route("/api/pantry/<int:inventory_id>", methods=["PUT"])
def update_pantry_item(inventory_id):
    """Update the quantity of an existing pantry entry."""

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({"error": "Invalid request data."}), 400

    try:
        quantity = float(data.get("quantity"))
    except (TypeError, ValueError):
        return jsonify({"error": "Please enter a valid quantity."}), 400

    if quantity <= 0:
        return jsonify({"error": "Quantity must be greater than zero."}), 400

    with get_db() as db:
        existing = db.execute("""
            SELECT InventoryID
            FROM Inventory
            WHERE InventoryID = ?
        """, (inventory_id,)).fetchone()

        if existing is None:
            return jsonify({"error": "Pantry entry not found."}), 404

        db.execute("""
            UPDATE Inventory
            SET Quantity = ?,
                UpdatedAt = CURRENT_TIMESTAMP
            WHERE InventoryID = ?
        """, (quantity, inventory_id))

    return jsonify({"message": "Pantry quantity updated."})


@app.route("/api/pantry/<int:inventory_id>", methods=["DELETE"])
def delete_pantry_item(inventory_id):
    """Delete an entry from the user's pantry."""

    with get_db() as db:
        existing = db.execute("""
            SELECT InventoryID
            FROM Inventory
            WHERE InventoryID = ?
        """, (inventory_id,)).fetchone()

        if existing is None:
            return jsonify({"error": "Pantry entry not found."}), 404

        db.execute("""
            DELETE FROM Inventory
            WHERE InventoryID = ?
        """, (inventory_id,))

    return jsonify({"message": "Pantry entry deleted."})


# --------------------------------------------------
# Recipe API
# Handles retrieving, creating, updating, and deleting
# recipes stored in the database.
# --------------------------------------------------

@app.route("/api/recipes", methods=["GET"])
def get_recipes():
    """Return all recipes, optionally filtered by search text."""

    search = request.args.get("search", "").strip()

    with get_db() as db:
        if search:
            recipe_rows = db.execute("""
        SELECT
            R.RecipeID,
            CASE
                WHEN R.RecipeName LIKE ? THEN 0
                ELSE 1
            END AS MatchPriority
        FROM Recipes R
        LEFT JOIN Recipe_Ingredients RI
            ON R.RecipeID = RI.RecipeID
        LEFT JOIN Ingredients I
            ON RI.IngredientID = I.IngredientID
        WHERE R.RecipeName LIKE ?
           OR I.IngredientName LIKE ?
        GROUP BY R.RecipeID
        ORDER BY
            MatchPriority ASC,
            R.RecipeName COLLATE NOCASE ASC
            """, (f"%{search}%", f"%{search}%", f"%{search}%")).fetchall()
        else:
            recipe_rows = db.execute("""
                SELECT RecipeID
                FROM Recipes
                ORDER BY CreatedAt DESC
            """).fetchall()

        recipes = [
            get_recipe_data(db, row["RecipeID"])
            for row in recipe_rows
        ]

        return jsonify(recipes)


@app.route("/api/recipes/<int:recipe_id>", methods=["GET"])
def get_recipe(recipe_id):
    """Return one recipe."""

    with get_db() as db:
        recipe = get_recipe_data(db, recipe_id)

        if recipe is None:
            return jsonify({"error": "Recipe not found."}), 404

        return jsonify(recipe)
# --------------------------------------------------
# RECIPE IMPORT AND EXPORT
# Converts recipes into transferable files and imports
# recipes received from another Nibble installation.
# --------------------------------------------------

# --------------------------------------------------
# RECIPE EXPORT
# --------------------------------------------------

@app.route("/api/recipes/<int:recipe_id>/export", methods=["GET"])
def export_recipe(recipe_id):
    """Export one recipe as a portable Nibble JSON file."""

    with get_db() as db:
        recipe = get_recipe_data(db, recipe_id)

        if recipe is None:
            return jsonify({"error": "Recipe not found."}), 404

    # Only include portable recipe information.
    # Database IDs and timestamps belong to the original database.
    export_data = {
        "format": "nibble-recipe",
        "version": 1,
        "recipe": {
            "recipeName": recipe["recipeName"],
            "recipeDescription": recipe["recipeDescription"],
            "prepTime": recipe["prepTime"],
            "cookTime": recipe["cookTime"],
            "servings": recipe["servings"],
            "ingredients": recipe["ingredients"],
            "instructions": recipe["instructions"],
            "tags": recipe["tags"],
            "image": {
                "filename": "example.jpg",
                "data": "BASE64_IMAGE_DATA"
            }
        }
    }

    # Create a safe filename from the recipe name.
    filename = re.sub(
        r"[^a-zA-Z0-9_-]+",
        "_",
        recipe["recipeName"]
    ).strip("_")

    if not filename:
        filename = "recipe"

    filename = f"{filename}.cafe"

    return Response(
        __import__("json").dumps(
            export_data,
            indent=4,
            ensure_ascii=False
        ),
        mimetype="application/json",
        headers={
            "Content-Disposition":
                f'attachment; filename="{filename}"'
        }
    )

@app.route("/api/recipes/<int:recipe_id>/image", methods=["POST"])
def upload_recipe_image(recipe_id):
    """Upload or replace the image associated with a recipe."""

    if "image" not in request.files:
        return jsonify({"error": "No image was provided."}), 400

    image = request.files["image"]

    if not image.filename:
        return jsonify({"error": "No image selected."}), 400

    # Only accept supported image formats.
    allowed_extensions = {"png", "jpg", "jpeg", "webp"}

    extension = image.filename.rsplit(".", 1)[-1].lower()

    if extension not in allowed_extensions:
        return jsonify({"error": "Unsupported image format."}), 400

    with get_db() as db:
        recipe = db.execute("""
            SELECT ImagePath
            FROM Recipes
            WHERE RecipeID = ?
        """, (recipe_id,)).fetchone()

        if recipe is None:
            return jsonify({"error": "Recipe not found."}), 404

        # Generate a unique filename to prevent collisions.
        filename = f"recipe_{recipe_id}_{uuid.uuid4().hex}.{extension}"

        image.save(RECIPE_IMAGE_DIR / filename)

        # Remove the previous image when replacing it.
        old_image = recipe["ImagePath"]

        db.execute("""
            UPDATE Recipes
            SET ImagePath = ?
            WHERE RecipeID = ?
        """, (filename, recipe_id))

        if old_image:
            old_path = RECIPE_IMAGE_DIR / old_image
            if old_path.exists():
                old_path.unlink()

    return jsonify({
        "message": "Image uploaded successfully.",
        "imageUrl": f"/api/recipe-images/{filename}"
    })

@app.route("/api/recipe-images/<filename>")
def get_recipe_image(filename):
    """Return a stored recipe image."""

    return send_from_directory(
        RECIPE_IMAGE_DIR,
        filename
    )

# --------------------------------------------------
# RECIPE IMPORT
# --------------------------------------------------

@app.route("/api/recipes/import", methods=["POST"])
def import_recipe():
    """Import a recipe from a Nibble JSON file."""

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON file."}), 400

    # Check the file format and version.
    if data.get("format") != "nibble-recipe":
        return jsonify({
            "error": "This is not a valid Nibble recipe file."
        }), 400

    if data.get("version") != 1:
        return jsonify({
            "error": "This recipe file uses an unsupported version."
        }), 400

    recipe_data = data.get("recipe")

    # Validate the actual recipe contents.
    error = validate_recipe(recipe_data)

    if error:
        return jsonify({"error": error}), 400

    try:
        with get_db() as db:

            recipe_name = recipe_data["recipeName"].strip()

            # Check for an existing recipe with the same name.
            duplicate = db.execute("""
                SELECT RecipeID
                FROM Recipes
                WHERE RecipeName = ? COLLATE NOCASE
            """, (recipe_name,)).fetchone()

            if duplicate:
                return jsonify({
                    "error": "A recipe with this name already exists.",
                    "duplicateName": recipe_name
                }), 409

            # Create the imported recipe.
            cursor = db.execute("""
                INSERT INTO Recipes (
                    RecipeName,
                    RecipeDescription,
                    PrepTime,
                    CookTime,
                    Servings
                )
                VALUES (?, ?, ?, ?, ?)
            """, (
                recipe_name,
                recipe_data.get("recipeDescription", ""),
                get_optional_integer(recipe_data, "prepTime"),
                get_optional_integer(recipe_data, "cookTime"),
                get_optional_integer(recipe_data, "servings")
            ))

            recipe_id = cursor.lastrowid

            # Save ingredients, instructions, and tags.
            save_recipe_details(db, recipe_id, recipe_data)

            imported_recipe = get_recipe_data(db, recipe_id)

        return jsonify(imported_recipe), 201

    except ValueError as error:
        return jsonify({"error": str(error)}), 400

"""Functions that actually manipulate the data in the database """
@app.route("/api/recipes", methods=["POST"])
def create_recipe():
    """Create a recipe and all its related information."""

    data = request.get_json(silent=True)
    error = validate_recipe(data)

    if error:
        return jsonify({"error": error}), 400

    try:
        with get_db() as db:
            cursor = db.execute("""
                INSERT INTO Recipes (
                    RecipeName,
                    RecipeDescription,
                    PrepTime,
                    CookTime,
                    Servings
                )
                VALUES (?, ?, ?, ?, ?)
            """, (
                data["recipeName"].strip(),
                data.get("recipeDescription", ""),
                get_optional_integer(data, "prepTime"),
                get_optional_integer(data, "cookTime"),
                get_optional_integer(data, "servings")
            ))

            recipe_id = cursor.lastrowid

            save_recipe_details(db, recipe_id, data)

            recipe = get_recipe_data(db, recipe_id)

        return jsonify(recipe), 201

    except ValueError as error:
        return jsonify({"error": str(error)}), 400


@app.route("/api/recipes/<int:recipe_id>", methods=["PUT"])
def update_recipe(recipe_id):
    """Update a recipe and replace its ingredients, instructions, and tags."""

    data = request.get_json(silent=True)
    error = validate_recipe(data)

    if error:
        return jsonify({"error": error}), 400

    try:
        with get_db() as db:
            existing = db.execute("""
                SELECT RecipeID
                FROM Recipes
                WHERE RecipeID = ?
            """, (recipe_id,)).fetchone()

            if existing is None:
                return jsonify({"error": "Recipe not found."}), 404

            db.execute("""
                UPDATE Recipes
                SET RecipeName = ?,
                    RecipeDescription = ?,
                    PrepTime = ?,
                    CookTime = ?,
                    Servings = ?,
                    UpdatedAt = CURRENT_TIMESTAMP
                WHERE RecipeID = ?
            """, (
                data["recipeName"].strip(),
                data.get("recipeDescription", ""),
                get_optional_integer(data, "prepTime"),
                get_optional_integer(data, "cookTime"),
                get_optional_integer(data, "servings"),
                recipe_id
            ))

            # Remove the old recipe-specific information.
            # Shared Ingredients records are deliberately retained.
            db.execute(
                "DELETE FROM Recipe_Ingredients WHERE RecipeID = ?",
                (recipe_id,)
            )

            db.execute(
                "DELETE FROM Instructions WHERE RecipeID = ?",
                (recipe_id,)
            )

            db.execute(
                "DELETE FROM Recipe_Tags WHERE RecipeID = ?",
                (recipe_id,)
            )

            # Save the replacement information.
            save_recipe_details(db, recipe_id, data)

            recipe = get_recipe_data(db, recipe_id)

        return jsonify(recipe)

    except ValueError as error:
        return jsonify({"error": str(error)}), 400


@app.route("/api/recipes/<int:recipe_id>", methods=["DELETE"])
def delete_recipe(recipe_id):
    """Delete a recipe."""

    with get_db() as db:
        cursor = db.execute("""
            DELETE FROM Recipes
            WHERE RecipeID = ?
        """, (recipe_id,))

        if cursor.rowcount == 0:
            return jsonify({"error": "Recipe not found."}), 404

    return jsonify({"message": "Recipe deleted successfully."})


# --------------------------------------------------
# Application startup
# --------------------------------------------------

if __name__ == "__main__":
    initialize_database()

    print("Nibble backend starting...")
    print(f"Database: {DATABASE_PATH}")
    print("Open http://127.0.0.1:5000 in your browser.")

    app.run(host="0.0.0.0", port=5000, debug=False, threaded=True)
