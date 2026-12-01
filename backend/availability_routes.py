"""Pantry availability API routes."""
from flask import Blueprint, jsonify, request
from database import get_db
from availability import evaluate_ingredient, summarize_recipe

availability_bp = Blueprint("availability", __name__)

@availability_bp.route("/api/recipes/<int:recipe_id>/availability", methods=["GET"])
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

            pantry_data = [
                {
                    "quantity": float(item["Quantity"] or 0),
                    "unit": (item["UnitName"] or "").lower(),
                    "dimension": item["Dimension"],
                    "base": item["BaseUnit"],
                    "factor": item["ConversionFactor"],
                }
                for item in pantry_items
            ]
            calculated = evaluate_ingredient(
                ingredient_name,
                required_quantity,
                required_unit,
                required_dimension,
                required_base,
                required_factor,
                pantry_data,
                match_empty_units=True,
            )
            results.append({
                "ingredientId": ingredient_id,
                "ingredientName": ingredient_name,
                "requiredQuantity": required_quantity,
                "requiredUnit": required_unit,
                **calculated,
            })

        return jsonify(summarize_recipe(
            recipe_id, recipe["RecipeName"], results
        ))

@availability_bp.route("/api/recipes/availability", methods=["POST"])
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

                calculated = evaluate_ingredient(
                    ingredient["ingredientName"],
                    required_quantity,
                    required_unit,
                    required_dimension,
                    required_base,
                    required_factor,
                    ingredient["pantryItems"],
                )
                ingredient_results.append({
                    "ingredientId": ingredient["ingredientId"],
                    "ingredientName": ingredient["ingredientName"],
                    "requiredQuantity": required_quantity,
                    "requiredUnit": required_unit,
                    **calculated,
                })

            response[str(recipe_id)] = summarize_recipe(
                recipe_id, recipe["recipeName"], ingredient_results
            )

        return jsonify(response)
