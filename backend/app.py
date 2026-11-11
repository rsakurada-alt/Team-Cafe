
from flask import Flask, request, jsonify, send_from_directory
from pathlib import Path

from database import get_db, initialize_database


# Project directories
PROJECT_DIR = Path(__file__).resolve().parent.parent
UI_DIR = PROJECT_DIR / "Team Cafe UI"


# Initialize Flask
app = Flask(__name__)


# --------------------------------------------------
# FRONTEND ROUTES
# --------------------------------------------------

@app.route("/")
def home():
    return send_from_directory(UI_DIR, "index.html")


@app.route("/<path:filename>")
def frontend_files(filename):
    return send_from_directory(UI_DIR, filename)


# --------------------------------------------------
# HELPER FUNCTIONS
# --------------------------------------------------

def validate_recipe(data):
    """
    Check that recipe information is valid.
    """

    if not isinstance(data, dict):
        return None, "Invalid recipe data."

    recipe_name = data.get("recipeName", "")

    if not isinstance(recipe_name, str) or not recipe_name.strip():
        return None, "Recipe name is required."

    ingredients = data.get("ingredients", [])
    instructions = data.get("instructions", [])

    if not isinstance(ingredients, list):
        return None, "Ingredients must be a list."

    if not isinstance(instructions, list):
        return None, "Instructions must be a list."

    ingredients = [
        item.strip() for item in ingredients
        if isinstance(item, str) and item.strip()
    ]

    instructions = [
        item.strip() for item in instructions
        if isinstance(item, str) and item.strip()
    ]

    if not ingredients:
        return None, "At least one ingredient is required."

    if not instructions:
        return None, "At least one instruction is required."

    return {
        "recipeName": recipe_name.strip(),
        "ingredients": ingredients,
        "instructions": instructions
    }, None


def get_recipe_data(db, recipe_id):
    """
    Retrieve a recipe and all its ingredients and instructions.
    """

    recipe = db.execute(
        "SELECT * FROM Recipes WHERE RecipeID = ?",
        (recipe_id,)
    ).fetchone()

    if recipe is None:
        return None

    ingredients = db.execute(
        """
        SELECT IngredientName
        FROM Ingredients
        WHERE RecipeID = ?
        ORDER BY IngredientID
        """,
        (recipe_id,)
    ).fetchall()

    instructions = db.execute(
        """
        SELECT StepNumber, InstructionText
        FROM Instructions
        WHERE RecipeID = ?
        ORDER BY StepNumber
        """,
        (recipe_id,)
    ).fetchall()

    return {
        "recipeID": recipe["RecipeID"],
        "recipeName": recipe["RecipeName"],
        "ingredients": [
            row["IngredientName"] for row in ingredients
        ],
        "instructions": [
            {
                "stepNumber": row["StepNumber"],
                "instructionText": row["InstructionText"]
            }
            for row in instructions
        ]
    }


# --------------------------------------------------
# GET ALL RECIPES
# --------------------------------------------------

@app.route("/api/recipes", methods=["GET"])
def get_recipes():

    with get_db() as db:

        recipes = db.execute(
            "SELECT RecipeID FROM Recipes ORDER BY RecipeID DESC"
        ).fetchall()

        results = [
            get_recipe_data(db, recipe["RecipeID"])
            for recipe in recipes
        ]

    return jsonify(results)


# --------------------------------------------------
# GET ONE RECIPE
# --------------------------------------------------

@app.route("/api/recipes/<int:recipe_id>", methods=["GET"])
def get_recipe(recipe_id):

    with get_db() as db:
        recipe = get_recipe_data(db, recipe_id)

    if recipe is None:
        return jsonify({"error": "Recipe not found."}), 404

    return jsonify(recipe)


# --------------------------------------------------
# CREATE RECIPE
# --------------------------------------------------

@app.route("/api/recipes", methods=["POST"])
def create_recipe():

    data = request.get_json(silent=True) or {}

    recipe, error = validate_recipe(data)

    if error:
        return jsonify({"error": error}), 400

    with get_db() as db:

        cursor = db.execute(
            "INSERT INTO Recipes (RecipeName) VALUES (?)",
            (recipe["recipeName"],)
        )

        recipe_id = cursor.lastrowid

        # Insert ingredients
        for ingredient in recipe["ingredients"]:

            db.execute(
                """
                INSERT INTO Ingredients (RecipeID, IngredientName)
                VALUES (?, ?)
                """,
                (recipe_id, ingredient)
            )

        # Insert instructions
        for index, instruction in enumerate(
            recipe["instructions"], start=1
        ):

            db.execute(
                """
                INSERT INTO Instructions
                (RecipeID, StepNumber, InstructionText)
                VALUES (?, ?, ?)
                """,
                (recipe_id, index, instruction)
            )

    return jsonify({
        "message": "Recipe created successfully.",
        "recipeID": recipe_id
    }), 201


# --------------------------------------------------
# UPDATE RECIPE
# --------------------------------------------------

@app.route("/api/recipes/<int:recipe_id>", methods=["PUT"])
def update_recipe(recipe_id):

    data = request.get_json(silent=True) or {}

    recipe, error = validate_recipe(data)

    if error:
        return jsonify({"error": error}), 400

    with get_db() as db:

        existing = db.execute(
            "SELECT RecipeID FROM Recipes WHERE RecipeID = ?",
            (recipe_id,)
        ).fetchone()

        if existing is None:
            return jsonify({"error": "Recipe not found."}), 404

        db.execute(
            """
            UPDATE Recipes
            SET RecipeName = ?
            WHERE RecipeID = ?
            """,
            (recipe["recipeName"], recipe_id)
        )

        # Replace the old ingredients
        db.execute(
            "DELETE FROM Ingredients WHERE RecipeID = ?",
            (recipe_id,)
        )

        # Replace the old instructions
        db.execute(
            "DELETE FROM Instructions WHERE RecipeID = ?",
            (recipe_id,)
        )

        for ingredient in recipe["ingredients"]:

            db.execute(
                """
                INSERT INTO Ingredients (RecipeID, IngredientName)
                VALUES (?, ?)
                """,
                (recipe_id, ingredient)
            )

        for index, instruction in enumerate(
            recipe["instructions"], start=1
        ):

            db.execute(
                """
                INSERT INTO Instructions
                (RecipeID, StepNumber, InstructionText)
                VALUES (?, ?, ?)
                """,
                (recipe_id, index, instruction)
            )

    return jsonify({
        "message": "Recipe updated successfully."
    })


# --------------------------------------------------
# DELETE RECIPE
# --------------------------------------------------

@app.route("/api/recipes/<int:recipe_id>", methods=["DELETE"])
def delete_recipe(recipe_id):

    with get_db() as db:

        cursor = db.execute(
            "DELETE FROM Recipes WHERE RecipeID = ?",
            (recipe_id,)
        )

        if cursor.rowcount == 0:
            return jsonify({"error": "Recipe not found."}), 404

    return jsonify({
        "message": "Recipe deleted successfully."
    })


# --------------------------------------------------
# START APPLICATION
# --------------------------------------------------

if __name__ == "__main__":

    initialize_database()

    print("Starting Nibble...")
    print("Open http://127.0.0.1:5000")

    app.run(debug=True)
