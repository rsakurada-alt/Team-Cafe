"""
Unit tests for Nibble's recipe and pantry availability calculations.

Tests measurement matching, quantity addition, unit conversion,
special bread handling, incompatible measurements, missing quantities,
and overall recipe availability summaries.
"""
import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from availability import evaluate_ingredient, summarize_recipe


class AvailabilityTests(unittest.TestCase):
    def evaluate(self, ingredient, qty, unit, dimension=None, base=None, factor=None, pantry=None):
        return evaluate_ingredient(ingredient, qty, unit, dimension, base, factor, pantry or [])

    def test_exact_units_are_added(self):
        result = self.evaluate("salt", 2, "tsp", pantry=[
            {"quantity": 1, "unit": "tsp"},
            {"quantity": 1, "unit": "tsp"},
        ])
        self.assertEqual(result["status"], "available")
        self.assertEqual(result["pantryQuantity"], 2)

    def test_convert_matching_dimensions_and_base(self):
        result = self.evaluate("flour", 2, "cup", "volume", "ml", 240,
                             [{"quantity": 480, "unit": "ml", "dimension": "volume", "base": "ml", "factor": 1}])
        self.assertEqual(result["status"], "available")
        self.assertAlmostEqual(result["pantryQuantity"], 2)

    def test_bread_package_assumed_sufficient(self):
        result = self.evaluate("bread", 4, "slice", pantry=[
            {"quantity": 1, "unit": "loaf"}
        ])
        self.assertEqual(result["status"], "available")
        self.assertEqual(result["pantryUnit"], "package/loaf")

    def test_incompatible_measurement_requires_review(self):
        result = self.evaluate("oil", 1, "cup", "volume", "ml", 240,
                             [{"quantity": 1, "unit": "g", "dimension": "mass", "base": "g", "factor": 1}])
        self.assertEqual(result["status"], "needs_review")

    def test_missing_amount_is_reported(self):
        result = self.evaluate("sugar", 3, "tbsp", pantry=[
            {"quantity": 1, "unit": "tbsp"}
        ])
        self.assertEqual(result["status"], "missing")
        self.assertIn("Missing 2 tbsp", result["message"])

    def test_empty_unit_match_can_be_preserved_for_single_recipe_route(self):
        result = self.evaluate("ingredient", 1, "", pantry=[
            {"quantity": 1, "unit": ""}
        ])
        self.assertEqual(result["status"], "needs_review")
        preserved = evaluate_ingredient("ingredient", 1, "", None, None, None,
                                     [{"quantity": 1, "unit": ""}],
                                     match_empty_units=True)
        self.assertEqual(preserved["status"], "available")

    def test_recipe_summary_counts_and_status(self):
        ingredients = [
            {"status": "available"},
            {"status": "missing"},
            {"status": "needs_review"},
        ]
        summary = summarize_recipe(5, "Test", ingredients)
        self.assertEqual(summary["availableCount"], 1)
        self.assertEqual(summary["missingCount"], 1)
        self.assertEqual(summary["reviewCount"], 1)
        self.assertEqual(summary["status"], "missing")
        self.assertFalse(summary["canMake"])



if __name__ == "__main__":
    unittest.main()
