
import sqlite3
from pathlib import Path
from contextlib import contextmanager

# Determine project directories
PROJECT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_DIR / "data"
DATABASE_PATH = DATA_DIR / "recipes.db"


@contextmanager
def get_db():
    """
    Open a database connection.
    Automatically commits successful operations,
    rolls back failed operations, and closes the connection.
    """

    DATA_DIR.mkdir(parents=True, exist_ok=True)

    connection = sqlite3.connect(DATABASE_PATH)
    connection.row_factory = sqlite3.Row

    # Enable foreign key relationships
    connection.execute("PRAGMA foreign_keys = ON")

    try:
        yield connection
        connection.commit()

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()


def initialize_database():
    """
    Create the database tables if they do not already exist.
    """

    with get_db() as db:

        db.executescript("""
            CREATE TABLE "Recipes" (
	            "RecipeID"	INTEGER,
	            "RecipeName"	TEXT,
	            "RecipeDescription"	TEXT,
	            PRIMARY KEY("RecipeID")
            );

            CREATE TABLE "Ingredients" (
	            "IngredientID"	INTEGER,
	            "IngredientName"	TEXT,
	            "IngredientDescription"	TEXT,
	            PRIMARY KEY("IngredientID")
            );

            CREATE TABLE "Measurement" (
	            "MeasurementID"	INTEGER,
                "MeasurementDesc"	TEXT,
                PRIMARY KEY("MeasurementID")
            );

            CREATE TABLE "MeasurementQty" (
                "MeasurementQtyID"	TEXT,
                "QtyAmount"	NUMERIC,
                PRIMARY KEY("MeasurementQtyID")
            );

            CREATE TABLE "Recipe_Ingredients" (
                "RecipeID"	INTEGER,
                "IngredientID"	INTEGER,
                "MeasurementID"	INTEGER,
                "MeasurementQtyID"	INTEGER, 
                "TagID"	INTEGER
            );

            CREATE TABLE "Tags" (
                "TagID"	INTEGER,
                "TagName"	TEXT,
                PRIMARY KEY("TagID")
            );
        """)

    print("Database initialized successfully.")
