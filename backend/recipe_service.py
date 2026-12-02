"""
Provides reusable recipe-related database operations.

Handles retrieving complete recipe information, validating
submitted recipe data, saving ingredients and instructions,
and converting optional numeric form values.
"""


def get_recipe_data(db, recipe_id):
    """Retrieve one complete recipe from the database."""

    recipe = db.execute("""
        SELECT *
        FROM Recipes
        WHERE RecipeID = ?
    """, (recipe_id,)).fetchone()

    if recipe is None:
        return None

    # Organize the recipe's main information.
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

        # Image information for displaying the recipe image.
        "imagePath": recipe["ImagePath"],
        "imageUrl": (
            f"/api/recipe-images/{recipe['ImagePath']}"
            if recipe["ImagePath"]
            else None
        ),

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
