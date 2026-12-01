
from pathlib import Path
import re
import secrets
import socket
import threading
import time
import sys

from flask import Flask, jsonify, request, send_from_directory, Response

from database import DATABASE_PATH, get_db, initialize_database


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
    static_url_path=""
)



# --------------------------------------------------
# TEMPORARY WEBRTC SHARE SESSIONS (LAN SIGNALING ONLY)
# --------------------------------------------------

SHARE_SESSIONS = {}
SHARE_SESSION_LOCK = threading.Lock()
SHARE_SESSION_LIFETIME = 60


def get_lan_ip():
    """Find the IPv4 address used for outbound LAN traffic."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        return sock.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        sock.close()


def get_share_session(token):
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
# --------------------------------------------------

@app.route("/")
def home():
    return send_from_directory(UI_DIR, "index.html")


# --------------------------------------------------
# Helper functions
# --------------------------------------------------

def get_recipe_data(db, recipe_id):
    """Retrieve one complete recipe from the database."""

    recipe = db.execute("""
        SELECT *
        FROM Recipes
        WHERE RecipeID = ?
    """, (recipe_id,)).fetchone()

    if recipe is None:
        return None

    result = {
        "id": recipe["RecipeID"],
        "RecipeID": recipe["RecipeID"],
        "recipeName": recipe["RecipeName"],
        "recipeDescription": recipe["RecipeDescription"],
        "prepTime": recipe["PrepTime"],
        "cookTime": recipe["CookTime"],
        "servings": recipe["Servings"],
        "createdAt": recipe["CreatedAt"],
        "updatedAt": recipe["UpdatedAt"],
        "ingredients": [],
        "instructions": [],
        "tags": []
    }

    # Retrieve ingredients and their quantities.
    ingredients = db.execute("""
        SELECT
            I.IngredientID,
            I.IngredientName,
            RI.Quantity,
            M.UnitName,
            RI.PreparationNotes
        FROM Recipe_Ingredients RI
        JOIN Ingredients I
            ON RI.IngredientID = I.IngredientID
        LEFT JOIN Measurements M
            ON RI.MeasurementID = M.MeasurementID
        WHERE RI.RecipeID = ?
        ORDER BY RI.RecipeIngredientID
    """, (recipe_id,)).fetchall()

    result["ingredients"] = [
        {
            "ingredientId": row["IngredientID"],
            "ingredientName": row["IngredientName"],
            "quantity": row["Quantity"],
            "unit": row["UnitName"],
            "preparationNotes": row["PreparationNotes"]
        }
        for row in ingredients
    ]

    # Retrieve instructions in their correct order.
    instructions = db.execute("""
        SELECT StepNumber, InstructionText
        FROM Instructions
        WHERE RecipeID = ?
        ORDER BY StepNumber
    """, (recipe_id,)).fetchall()

    result["instructions"] = [
        {
            "stepNumber": row["StepNumber"],
            "instructionText": row["InstructionText"]
        }
        for row in instructions
    ]

    # Retrieve recipe tags.
    tags = db.execute("""
        SELECT T.TagName
        FROM Recipe_Tags RT
        JOIN Tags T ON RT.TagID = T.TagID
        WHERE RT.RecipeID = ?
        ORDER BY T.TagName
    """, (recipe_id,)).fetchall()

    result["tags"] = [row["TagName"] for row in tags]

    return result


def validate_recipe(data):
    """Check recipe information before saving it."""

    if not isinstance(data, dict):
        return "Request must contain a JSON object."

    recipe_name = data.get("recipeName", "").strip()

    if not recipe_name:
        return "Recipe name is required."

    if len(recipe_name) > 150:
        return "Recipe name must be 150 characters or fewer."

    ingredients = data.get("ingredients")
    instructions = data.get("instructions", [])
    tags = data.get("tags", [])

    if not isinstance(ingredients, list) or not ingredients:
        return "At least one ingredient is required."

    if not isinstance(instructions, list):
        return "Instructions must be a list."

    if not isinstance(tags, list):
        return "Tags must be a list."

    seen_ingredients = set()

    for ingredient in ingredients:
        if not isinstance(ingredient, dict):
            return "Each ingredient must be an object."

        name = ingredient.get("ingredientName")

        if not isinstance(name, str) or not name.strip():
            return "Every ingredient needs a name."

        normalized_name = name.strip().casefold()

        if normalized_name in seen_ingredients:
            return f"Ingredient '{name.strip()}' appears more than once."

        seen_ingredients.add(normalized_name)

        try:
            quantity = float(ingredient.get("quantity"))
        except (TypeError, ValueError):
            return f"Invalid quantity for {name.strip()}."

        if quantity <= 0:
            return f"Quantity for {name.strip()} must be greater than zero."

        unit = ingredient.get("unit")

        if not isinstance(unit, str) or not unit.strip():
            return f"Please select a measurement unit for {name.strip()}."

    for instruction in instructions:
        if isinstance(instruction, dict):
            instruction_text = instruction.get("instructionText", "")
        else:
            instruction_text = instruction

        if not isinstance(instruction_text, str) or not instruction_text.strip():
            return "Instructions cannot be empty."

    for tag in tags:
        if not isinstance(tag, str) or not tag.strip():
            return "Invalid recipe tag."

    for field in ("prepTime", "cookTime", "servings"):
        value = data.get(field)

        if value is None or value == "":
            continue

        try:
            number = int(value)
        except (TypeError, ValueError):
            return f"{field} must be a whole number."

        if number < 0:
            return f"{field} cannot be negative."

        if field == "servings" and number < 1:
            return "Servings must be at least 1."

    return None


def save_recipe_details(db, recipe_id, data):
    """Save ingredients, instructions, and tags for a recipe."""

    # Add each ingredient to the shared Ingredients table,
    # reusing it if it already exists.
    for ingredient in data["ingredients"]:
        name = ingredient["ingredientName"].strip()
        quantity = float(ingredient["quantity"])
        unit_name = ingredient["unit"].strip()
        notes = ingredient.get("preparationNotes", "")

        existing = db.execute("""
            SELECT IngredientID
            FROM Ingredients
            WHERE IngredientName = ?
        """, (name,)).fetchone()

        if existing:
            ingredient_id = existing["IngredientID"]
        else:
            cursor = db.execute("""
                INSERT INTO Ingredients (IngredientName)
                VALUES (?)
            """, (name,))
            ingredient_id = cursor.lastrowid

        # Find the measurement unit.
        measurement = db.execute("""
            SELECT MeasurementID
            FROM Measurements
            WHERE UnitName = ?
        """, (unit_name,)).fetchone()

        if measurement is None:
            raise ValueError(f"Unknown measurement unit: {unit_name}")

        db.execute("""
            INSERT INTO Recipe_Ingredients (
                RecipeID,
                IngredientID,
                Quantity,
                MeasurementID,
                PreparationNotes
            )
            VALUES (?, ?, ?, ?, ?)
        """, (
            recipe_id,
            ingredient_id,
            quantity,
            measurement["MeasurementID"],
            notes.strip() if isinstance(notes, str) else ""
        ))

    # Save instructions.
    for step_number, instruction in enumerate(data["instructions"], start=1):
        if isinstance(instruction, dict):
            instruction = instruction.get("instructionText", "")

        db.execute("""
            INSERT INTO Instructions (
                RecipeID,
                StepNumber,
                InstructionText
            )
            VALUES (?, ?, ?)
        """, (recipe_id, step_number, instruction.strip()))

    # Save tags, creating new ones when necessary.
    for tag in data["tags"]:
        tag_name = tag.strip()

        db.execute("""
            INSERT OR IGNORE INTO Tags (TagName)
            VALUES (?)
        """, (tag_name,))

        tag_record = db.execute("""
            SELECT TagID
            FROM Tags
            WHERE TagName = ?
        """, (tag_name,)).fetchone()

        db.execute("""
            INSERT INTO Recipe_Tags (RecipeID, TagID)
            VALUES (?, ?)
        """, (recipe_id, tag_record["TagID"]))


def get_optional_integer(data, field):
    """Convert an optional form value into an integer or None."""

    value = data.get(field)

    if value is None or value == "":
        return None

    return int(value)


# --------------------------------------------------
# Measurement API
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
            "tags": recipe["tags"]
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
@app.route("/api/recipes/<int:recipe_id>/availability", methods=["GET"])
def get_recipe_availability(recipe_id):
    """Compare a recipe's ingredients with the user's pantry."""

    with get_db() as db:
        # Confirm the recipe exists.
        recipe = db.execute("""
            SELECT RecipeID, RecipeName
            FROM Recipes
            WHERE RecipeID = ?
        """, (recipe_id,)).fetchone()

        if not recipe:
            return jsonify({"error": "Recipe not found"}), 404

        # Get all ingredients required by this recipe.
        required_ingredients = db.execute("""
            SELECT
                I.IngredientID,
                I.IngredientName,
                RI.Quantity AS RequiredQuantity,
                M.UnitName AS RequiredUnit,
                M.Dimension AS RequiredDimension,
                M.BaseUnit AS RequiredBaseUnit,
                M.ConversionFactor AS RequiredFactor
            FROM Recipe_Ingredients RI
            JOIN Ingredients I
                ON RI.IngredientID = I.IngredientID
            LEFT JOIN Measurements M
                ON RI.MeasurementID = M.MeasurementID
            WHERE RI.RecipeID = ?
        """, (recipe_id,)).fetchall()

        results = []

        for required in required_ingredients:
            ingredient_id = required["IngredientID"]
            ingredient_name = required["IngredientName"]

            required_quantity = float(required["RequiredQuantity"] or 0)
            required_unit = (required["RequiredUnit"] or "").lower()
            required_dimension = required["RequiredDimension"]
            required_base = required["RequiredBaseUnit"]
            required_factor = required["RequiredFactor"]

            # Get all pantry entries for this ingredient.
            pantry_items = db.execute("""
                SELECT
                    Inventory.Quantity,
                    Measurements.UnitName,
                    Measurements.Dimension,
                    Measurements.BaseUnit,
                    Measurements.ConversionFactor
                FROM Inventory
                LEFT JOIN Measurements
                    ON Inventory.MeasurementID = Measurements.MeasurementID
                WHERE Inventory.IngredientID = ?
            """, (ingredient_id,)).fetchall()

            compatible_quantity = 0.0
            incompatible_items = []
            broad_package_quantity = 0.0

            is_bread = "bread" in ingredient_name.lower()

            for item in pantry_items:
                pantry_quantity = float(item["Quantity"] or 0)

                if pantry_quantity <= 0:
                    continue

                pantry_unit = (item["UnitName"] or "").lower()
                pantry_dimension = item["Dimension"]
                pantry_base = item["BaseUnit"]
                pantry_factor = item["ConversionFactor"]

                # Bread-specific matching:
                # Slices and pieces are treated as equivalent.
                # A package or loaf is assumed to contain enough
                # bread for the recipe's slice/piece requirement.
                if (
                    is_bread
                    and required_unit in ("slice", "piece")
                    and pantry_unit in ("slice", "piece")
                ):
                    compatible_quantity += pantry_quantity
                    continue

                if (
                    is_bread
                    and required_unit in ("slice", "piece")
                    and pantry_unit in ("package", "loaf")
                ):
                    broad_package_quantity += pantry_quantity
                    continue

                # Exact unit match.
                if pantry_unit == required_unit:
                    compatible_quantity += pantry_quantity
                    continue

                # Convert units only when they share the same
                # dimension and base unit.
                if (
                    required_dimension
                    and pantry_dimension == required_dimension
                    and required_base
                    and pantry_base == required_base
                    and required_factor
                    and pantry_factor
                ):
                    converted_quantity = (
                        pantry_quantity * float(pantry_factor)
                        / float(required_factor)
                    )

                    compatible_quantity += converted_quantity
                    continue

                # Keep track of stock that cannot safely be compared.
                incompatible_items.append({
                    "quantity": pantry_quantity,
                    "unit": pantry_unit or "unknown"
                })

            # Decide whether the ingredient is available.
            if broad_package_quantity > 0:
                status = "available"
                message = (
                    f"{broad_package_quantity:g} package/loaf "
                    "assumed sufficient"
                )
                pantry_quantity = broad_package_quantity
                pantry_unit = "package/loaf"

            elif compatible_quantity >= required_quantity:
                status = "available"
                message = "Enough in pantry"
                pantry_quantity = compatible_quantity
                pantry_unit = required_unit

            elif incompatible_items:
                status = "needs_review"
                message = "Pantry stock exists, but the measurements cannot be compared safely"
                pantry_quantity = compatible_quantity
                pantry_unit = required_unit

            else:
                status = "missing"
                missing_quantity = max(
                    required_quantity - compatible_quantity, 0
                )

                message = (
                    f"Missing {missing_quantity:g} {required_unit}"
                    if required_unit
                    else "Not enough in pantry"
                )

                pantry_quantity = compatible_quantity
                pantry_unit = required_unit

            results.append({
                "ingredientId": ingredient_id,
                "ingredientName": ingredient_name,
                "requiredQuantity": required_quantity,
                "requiredUnit": required_unit,
                "pantryQuantity": pantry_quantity,
                "pantryUnit": pantry_unit,
                "status": status,
                "message": message,
                "otherPantryItems": incompatible_items
            })

        available_count = sum(
            1 for item in results if item["status"] == "available"
        )
        missing_count = sum(
            1 for item in results if item["status"] == "missing"
        )
        review_count = sum(
            1 for item in results if item["status"] == "needs_review"
        )

        if missing_count:
            overall_status = "missing"
        elif review_count:
            overall_status = "needs_review"
        else:
            overall_status = "available"

        return jsonify({
            "recipeId": recipe_id,
            "recipeName": recipe["RecipeName"],
            "status": overall_status,
            "canMake": overall_status == "available",
            "availableCount": available_count,
            "missingCount": missing_count,
            "reviewCount": review_count,
            "ingredients": results
        })

@app.route("/api/recipes/availability", methods=["POST"])
def get_multiple_recipe_availability():
    """Check pantry availability for multiple recipes in one request."""

    data = request.get_json(silent=True) or {}
    recipe_ids = data.get("recipeIds", [])

    if not isinstance(recipe_ids, list):
        return jsonify({"error": "recipeIds must be a list"}), 400

    # Keep only positive integer IDs.
    recipe_ids = list(dict.fromkeys(
        recipe_id for recipe_id in recipe_ids
        if isinstance(recipe_id, int)
        and not isinstance(recipe_id, bool)
        and recipe_id > 0
    ))

    if not recipe_ids:
        return jsonify({})

    placeholders = ",".join("?" for _ in recipe_ids)

    with get_db() as db:
        rows = db.execute(f"""
            SELECT
                R.RecipeID,
                R.RecipeName,

                RI.IngredientID,
                I.IngredientName,
                RI.Quantity AS RequiredQuantity,

                RM.UnitName AS RequiredUnit,
                RM.Dimension AS RequiredDimension,
                RM.BaseUnit AS RequiredBaseUnit,
                RM.ConversionFactor AS RequiredFactor,

                Inv.Quantity AS PantryQuantity,
                PM.UnitName AS PantryUnit,
                PM.Dimension AS PantryDimension,
                PM.BaseUnit AS PantryBaseUnit,
                PM.ConversionFactor AS PantryFactor

            FROM Recipes R

            LEFT JOIN Recipe_Ingredients RI
                ON R.RecipeID = RI.RecipeID

            LEFT JOIN Ingredients I
                ON RI.IngredientID = I.IngredientID

            LEFT JOIN Measurements RM
                ON RI.MeasurementID = RM.MeasurementID

            LEFT JOIN Inventory Inv
                ON Inv.IngredientID = I.IngredientID

            LEFT JOIN Measurements PM
                ON Inv.MeasurementID = PM.MeasurementID

            WHERE R.RecipeID IN ({placeholders})

            ORDER BY R.RecipeID, I.IngredientName
        """, recipe_ids).fetchall()

        # Group the query results by recipe and ingredient.
        recipes = {}

        for row in rows:
            recipe_id = row["RecipeID"]

            if recipe_id not in recipes:
                recipes[recipe_id] = {
                    "recipeId": recipe_id,
                    "recipeName": row["RecipeName"],
                    "ingredients": {}
                }

            # Recipes without ingredients need no pantry checks.
            if row["IngredientID"] is None:
                continue

            ingredient_id = row["IngredientID"]

            if ingredient_id not in recipes[recipe_id]["ingredients"]:
                recipes[recipe_id]["ingredients"][ingredient_id] = {
                    "ingredientId": ingredient_id,
                    "ingredientName": row["IngredientName"],
                    "requiredQuantity": float(
                        row["RequiredQuantity"] or 0
                    ),
                    "requiredUnit": (
                        row["RequiredUnit"] or ""
                    ).lower(),
                    "requiredDimension": row["RequiredDimension"],
                    "requiredBase": row["RequiredBaseUnit"],
                    "requiredFactor": row["RequiredFactor"],
                    "pantryItems": []
                }

            # A LEFT JOIN produces NULL when no pantry entry exists.
            if row["PantryQuantity"] is not None:
                recipes[recipe_id]["ingredients"][ingredient_id][
                    "pantryItems"
                ].append({
                    "quantity": float(row["PantryQuantity"] or 0),
                    "unit": (row["PantryUnit"] or "").lower(),
                    "dimension": row["PantryDimension"],
                    "base": row["PantryBaseUnit"],
                    "factor": row["PantryFactor"]
                })

        # Calculate availability for every recipe.
        response = {}

        for recipe_id, recipe in recipes.items():
            ingredient_results = []

            for ingredient in recipe["ingredients"].values():
                required_quantity = ingredient["requiredQuantity"]
                required_unit = ingredient["requiredUnit"]
                required_dimension = ingredient["requiredDimension"]
                required_base = ingredient["requiredBase"]
                required_factor = ingredient["requiredFactor"]

                is_bread = (
                    "bread" in ingredient["ingredientName"].lower()
                )

                compatible_quantity = 0.0
                broad_package_quantity = 0.0
                incompatible_items = []

                for pantry in ingredient["pantryItems"]:
                    pantry_quantity = pantry["quantity"]

                    if pantry_quantity <= 0:
                        continue

                    pantry_unit = pantry["unit"]

                    # Bread-specific matching.
                    if (
                        is_bread
                        and required_unit in ("slice", "piece")
                        and pantry_unit in ("slice", "piece")
                    ):
                        compatible_quantity += pantry_quantity
                        continue

                    if (
                        is_bread
                        and required_unit in ("slice", "piece")
                        and pantry_unit in ("package", "loaf")
                    ):
                        broad_package_quantity += pantry_quantity
                        continue

                    # Exact unit match.
                    if pantry_unit == required_unit and required_unit:
                        compatible_quantity += pantry_quantity
                        continue

                    # Standard measurement conversion.
                    if (
                        required_dimension
                        and pantry["dimension"] == required_dimension
                        and required_base
                        and pantry["base"] == required_base
                        and required_factor
                        and pantry["factor"]
                    ):
                        converted = (
                            pantry_quantity * float(pantry["factor"])
                            / float(required_factor)
                        )
                        compatible_quantity += converted
                        continue

                    incompatible_items.append({
                        "quantity": pantry_quantity,
                        "unit": pantry_unit or "unknown"
                    })

                # Determine the ingredient status.
                if broad_package_quantity > 0:
                    status = "available"
                    message = (
                        f"{broad_package_quantity:g} package/loaf "
                        "assumed sufficient"
                    )
                    pantry_quantity = broad_package_quantity
                    pantry_unit = "package/loaf"

                elif compatible_quantity >= required_quantity:
                    status = "available"
                    message = "Enough in pantry"
                    pantry_quantity = compatible_quantity
                    pantry_unit = required_unit

                elif incompatible_items:
                    status = "needs_review"
                    message = (
                        "Pantry stock exists, but the measurements "
                        "cannot be compared safely"
                    )
                    pantry_quantity = compatible_quantity
                    pantry_unit = required_unit

                else:
                    status = "missing"
                    missing_quantity = max(
                        required_quantity - compatible_quantity, 0
                    )
                    message = (
                        f"Missing {missing_quantity:g} {required_unit}"
                        if required_unit
                        else "Not enough in pantry"
                    )
                    pantry_quantity = compatible_quantity
                    pantry_unit = required_unit

                ingredient_results.append({
                    "ingredientId": ingredient["ingredientId"],
                    "ingredientName": ingredient["ingredientName"],
                    "requiredQuantity": required_quantity,
                    "requiredUnit": required_unit,
                    "pantryQuantity": pantry_quantity,
                    "pantryUnit": pantry_unit,
                    "status": status,
                    "message": message,
                    "otherPantryItems": incompatible_items
                })

            available_count = sum(
                item["status"] == "available"
                for item in ingredient_results
            )
            missing_count = sum(
                item["status"] == "missing"
                for item in ingredient_results
            )
            review_count = sum(
                item["status"] == "needs_review"
                for item in ingredient_results
            )

            if missing_count:
                overall_status = "missing"
            elif review_count:
                overall_status = "needs_review"
            else:
                overall_status = "available"

            response[str(recipe_id)] = {
                "recipeId": recipe_id,
                "recipeName": recipe["recipeName"],
                "status": overall_status,
                "canMake": overall_status == "available",
                "availableCount": available_count,
                "missingCount": missing_count,
                "reviewCount": review_count,
                "ingredients": ingredient_results
            }

        return jsonify(response)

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
