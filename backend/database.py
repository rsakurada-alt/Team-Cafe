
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
            CREATE TABLE IF NOT EXISTS Recipes (
                RecipeID INTEGER PRIMARY KEY AUTOINCREMENT,
                RecipeName TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS Ingredients (
                IngredientID INTEGER PRIMARY KEY AUTOINCREMENT,
                RecipeID INTEGER NOT NULL,
                IngredientName TEXT NOT NULL,

                FOREIGN KEY (RecipeID)
                    REFERENCES Recipes(RecipeID)
                    ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS Instructions (
                InstructionID INTEGER PRIMARY KEY AUTOINCREMENT,
                RecipeID INTEGER NOT NULL,
                StepNumber INTEGER NOT NULL,
                InstructionText TEXT NOT NULL,

                FOREIGN KEY (RecipeID)
                    REFERENCES Recipes(RecipeID)
                    ON DELETE CASCADE
            );
        """)

    print("Database initialized successfully.")
