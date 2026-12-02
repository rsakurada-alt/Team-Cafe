"""
Contains the shared logic for comparing recipe ingredients
against the user's pantry inventory.

Handles exact measurement matches, compatible unit conversions,
special bread/package assumptions, and non-standard measurements
that require manual review for edge cases. 
"""

# Compare the required ingredient quantity against all matching
# pantry entries and determine whether enough usable stock exists.
def evaluate_ingredient(ingredient_name, required_quantity, required_unit,
                      required_dimension, required_base, required_factor,
                      pantry_items, match_empty_units=False):
    """Return consistent availability details for one ingredient."""
    required_unit = (required_unit or "").lower()
    # Bread can be stored using different counting units. A loaf or
    # package is treated as sufficient for the requested slices or pieces
    # because the application does not track the number of slices per loaf.
    is_bread = "bread" in (ingredient_name or "").lower()
    compatible_quantity = 0.0
    broad_package_quantity = 0.0
    incompatible_items = []

    for pantry in pantry_items:
        pantry_quantity = float(pantry.get("quantity") or 0)
        if pantry_quantity <= 0:
            continue

        pantry_unit = (pantry.get("unit") or "").lower()
        pantry_dimension = pantry.get("dimension")
        pantry_base = pantry.get("base")
        pantry_factor = pantry.get("factor")

        if (is_bread and required_unit in ("slice", "piece")
                and pantry_unit in ("slice", "piece")):
            compatible_quantity += pantry_quantity
            continue

        if (is_bread and required_unit in ("slice", "piece")
                and pantry_unit in ("package", "loaf")):
            broad_package_quantity += pantry_quantity
            continue

        if pantry_unit == required_unit and (required_unit or match_empty_units):
            compatible_quantity += pantry_quantity
            continue

        if (required_dimension and pantry_dimension == required_dimension
                and required_base and pantry_base == required_base
                and required_factor and pantry_factor):
            compatible_quantity += (
                pantry_quantity * float(pantry_factor) / float(required_factor)
            )
            continue

        incompatible_items.append({
            "quantity": pantry_quantity,
            "unit": pantry_unit or "unknown",
        })

    if broad_package_quantity > 0:
        status = "available"
        message = f"{broad_package_quantity:g} package/loaf assumed sufficient"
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
        missing_quantity = max(required_quantity - compatible_quantity, 0)
        message = (f"Missing {missing_quantity:g} {required_unit}" if required_unit
                  else "Not enough in pantry")
        pantry_quantity = compatible_quantity
        pantry_unit = required_unit

    return {
        "pantryQuantity": pantry_quantity,
        "pantryUnit": pantry_unit,
        "status": status,
        "message": message,
        "otherPantryItems": incompatible_items,
    }


def summarize_recipe(recipe_id, recipe_name, ingredient_results):
    """Build the shared API response summary for one recipe."""
    available_count = sum(item["status"] == "available" for item in ingredient_results)
    missing_count = sum(item["status"] == "missing" for item in ingredient_results)
    review_count = sum(item["status"] == "needs_review" for item in ingredient_results)

    if missing_count:
        overall_status = "missing"
    elif review_count:
        overall_status = "needs_review"
    else:
        overall_status = "available"

    return {
        "recipeId": recipe_id,
        "recipeName": recipe_name,
        "status": overall_status,
        "canMake": overall_status == "available",
        "availableCount": available_count,
        "missingCount": missing_count,
        "reviewCount": review_count,
        "ingredients": ingredient_results,
    }
