"""
Handles The programs SQLite database configuration and initialization.

Creates the database file and required tables when necessary,
provides database connections, and inserts the default measurement
units and recipe tags.

The database is created as nibble.db

If a database already exists and has all needed tables, a new one does not overide
"""
import sqlite3
from pathlib import Path
from contextlib import contextmanager

# --------------------------------------------------
# DATABASE CONFIGURATION
# --------------------------------------------------


import os
import sys

PROJECT_DIR = Path(__file__).resolve().parent.parent

if getattr(sys, "frozen", False):
    # Packaged desktop application.
    DATA_DIR = (
        Path(os.environ.get("LOCALAPPDATA", Path.home()))
        / "Nibble"
        / "data"
    )

    # Location of the database bundled with the application.
    BUNDLED_DATABASE = (
        Path(sys._MEIPASS) / "data" / "nibble.db"
    )

    DATABASE_PATH = DATA_DIR / "nibble.db"

    # Copy the starting database on the first launch.
    if not DATABASE_PATH.exists() and BUNDLED_DATABASE.exists():
        DATA_DIR.mkdir(parents=True, exist_ok=True)

        import shutil
        shutil.copy2(BUNDLED_DATABASE, DATABASE_PATH)

else:
    # Normal development mode.
    DATA_DIR = PROJECT_DIR / "data"
    DATABASE_PATH = DATA_DIR / "nibble.db"



# --------------------------------------------------
# DATABASE CONNECTION
# --------------------------------------------------

@contextmanager
def get_db():

    DATA_DIR.mkdir(parents=True, exist_ok=True)

    connection = sqlite3.connect(DATABASE_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")

    try:
        yield connection
        connection.commit()

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()


# --------------------------------------------------
# DATABASE INITIALIZATION
# --------------------------------------------------
"""Create the Nibble database and initialize its default data.

Creates all required tables if they do not already exist,
Then inserts the standard measurement units and recipe tags.
"""
def initialize_database():

    with get_db() as db:
        # Makes each tables for each needed data component as needed.
        db.executescript("""

            -- ======================================
            -- RECIPES
            -- ======================================

            CREATE TABLE IF NOT EXISTS Recipes (
                RecipeID INTEGER PRIMARY KEY AUTOINCREMENT,
                RecipeName TEXT NOT NULL,
                RecipeDescription TEXT DEFAULT '',
                PrepTime INTEGER,
                CookTime INTEGER,
                Servings INTEGER,
                ImagePath TEXT DEFAULT NULL,
                CreatedAt TEXT DEFAULT CURRENT_TIMESTAMP,
                UpdatedAt TEXT DEFAULT CURRENT_TIMESTAMP
            );


            -- ======================================
            -- INGREDIENT CATALOG
            -- ======================================

            CREATE TABLE IF NOT EXISTS Ingredients (
                IngredientID INTEGER PRIMARY KEY AUTOINCREMENT,
                IngredientName TEXT NOT NULL COLLATE NOCASE UNIQUE,
                Category TEXT
            );


            -- ======================================
            -- MEASUREMENTS
            -- ======================================

            CREATE TABLE IF NOT EXISTS Measurements (
                MeasurementID INTEGER PRIMARY KEY AUTOINCREMENT,
                UnitName TEXT NOT NULL UNIQUE,
                Dimension TEXT NOT NULL,
                BaseUnit TEXT NOT NULL,
                ConversionFactor REAL NOT NULL DEFAULT 1
            );


            -- ======================================
            -- RECIPE INGREDIENTS
            -- ======================================

            CREATE TABLE IF NOT EXISTS Recipe_Ingredients (
                RecipeIngredientID INTEGER PRIMARY KEY AUTOINCREMENT,
                RecipeID INTEGER NOT NULL,
                IngredientID INTEGER NOT NULL,
                Quantity REAL NOT NULL,
                MeasurementID INTEGER,
                PreparationNotes TEXT DEFAULT '',

                FOREIGN KEY (RecipeID)
                    REFERENCES Recipes(RecipeID)
                    ON DELETE CASCADE,

                FOREIGN KEY (IngredientID)
                    REFERENCES Ingredients(IngredientID),

                FOREIGN KEY (MeasurementID)
                    REFERENCES Measurements(MeasurementID),

                UNIQUE (RecipeID, IngredientID)
            );


            -- ======================================
            -- INSTRUCTIONS
            -- ======================================

            CREATE TABLE IF NOT EXISTS Instructions (
                InstructionID INTEGER PRIMARY KEY AUTOINCREMENT,
                RecipeID INTEGER NOT NULL,
                StepNumber INTEGER NOT NULL,
                InstructionText TEXT NOT NULL,

                FOREIGN KEY (RecipeID)
                    REFERENCES Recipes(RecipeID)
                    ON DELETE CASCADE,

                UNIQUE (RecipeID, StepNumber)
            );


            -- ======================================
            -- TAGS
            -- ======================================

            CREATE TABLE IF NOT EXISTS Tags (
                TagID INTEGER PRIMARY KEY AUTOINCREMENT,
                TagName TEXT NOT NULL UNIQUE
            );


            CREATE TABLE IF NOT EXISTS Recipe_Tags (
                RecipeID INTEGER NOT NULL,
                TagID INTEGER NOT NULL,

                PRIMARY KEY (RecipeID, TagID),

                FOREIGN KEY (RecipeID)
                    REFERENCES Recipes(RecipeID)
                    ON DELETE CASCADE,

                FOREIGN KEY (TagID)
                    REFERENCES Tags(TagID)
                    ON DELETE CASCADE
            );


            -- ======================================
            -- INVENTORY
            -- ======================================

            CREATE TABLE IF NOT EXISTS Inventory (
                InventoryID INTEGER PRIMARY KEY AUTOINCREMENT,
                IngredientID INTEGER NOT NULL,
                Quantity REAL NOT NULL,
                MeasurementID INTEGER,
                ExpirationDate TEXT,
                UpdatedAt TEXT DEFAULT CURRENT_TIMESTAMP,

                FOREIGN KEY (IngredientID)
                    REFERENCES Ingredients(IngredientID),

                FOREIGN KEY (MeasurementID)
                    REFERENCES Measurements(MeasurementID)
            );


            -- ======================================
            -- SAVED RECIPES
            -- ======================================

            CREATE TABLE IF NOT EXISTS Saved_Recipes (
                RecipeID INTEGER PRIMARY KEY,
                SavedDate TEXT DEFAULT CURRENT_TIMESTAMP,

                FOREIGN KEY (RecipeID)
                    REFERENCES Recipes(RecipeID)
                    ON DELETE CASCADE
            );

        """)
        # Add the image column to existing databases if it is missing.
        columns = [
            row["name"]
            for row in db.execute("PRAGMA table_info(Recipes)").fetchall()
        ]

        if "ImagePath" not in columns:
            db.execute("""
                ALTER TABLE Recipes
                ADD COLUMN ImagePath TEXT DEFAULT NULL
            """)

        # ======================================
        # DEFAULT MEASUREMENT UNITS
        # Establishes the units and conversions availible throughout the program.
        # ======================================

        measurements = [
            ("teaspoon", "volume", "milliliter", 4.92892),
            ("tablespoon", "volume", "milliliter", 14.7868),
            ("cup", "volume", "milliliter", 236.588),
            ("fluid ounce", "volume", "milliliter", 29.5735),
            ("milliliter", "volume", "milliliter", 1),
            ("liter", "volume", "milliliter", 1000),

            ("gram", "mass", "gram", 1),
            ("kilogram", "mass", "gram", 1000),
            ("ounce", "mass", "gram", 28.3495),
            ("pound", "mass", "gram", 453.592),

            ("piece", "count", "piece", 1),
            ("clove", "count", "clove", 1),
            ("slice", "count", "slice", 1),
            ("can", "count", "can", 1),
            ("package", "count", "package", 1),
            ("loaf", "count", "loaf", 1)
        ]

        db.executemany("""
            INSERT OR IGNORE INTO Measurements
            (UnitName, Dimension, BaseUnit, ConversionFactor)
            VALUES (?, ?, ?, ?)
        """, measurements)


        # Default recipe tags
        tags = [
            "Vegan",
            "Vegetarian",
            "High Protein",
            "Quick & Easy",
            "Gluten-Free"
        ]

        db.executemany("""
            INSERT OR IGNORE INTO Tags (TagName)
            VALUES (?)
        """, [(tag,) for tag in tags])


    print("Nibble database initialized successfully.")
    print(f"Database location: {DATABASE_PATH}")
