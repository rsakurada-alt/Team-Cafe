BEGIN TRANSACTION;
CREATE TABLE IF NOT EXISTS "Ingredients" (
	"IngredientID"	INTEGER,
	"IngredientName"	TEXT,
	PRIMARY KEY("IngredientID")
);
CREATE TABLE IF NOT EXISTS "Measurement" (
	"MeasurementID"	INTEGER,
	"MeasurementDesc"	TEXT,
	PRIMARY KEY("MeasurementID")
);
CREATE TABLE IF NOT EXISTS "MeasurementQty" (
	"MeasurementQtyID"	INTEGER,
	"QtyAmount"	NUMERIC,
	PRIMARY KEY("MeasurementQtyID")
);
CREATE TABLE IF NOT EXISTS "Recipe_Ingredients" (
	"RecipeID"	INTEGER,
	"IngredientID"	INTEGER,
	"MeasurementID"	INTEGER,
	"MeasurementQtyID"	INTEGER
);
CREATE TABLE IF NOT EXISTS "Recipes" (
	"RecipeID"	INTEGER,
	"RecipeName"	TEXT,
	PRIMARY KEY("RecipeID")
);
INSERT INTO "Ingredients" VALUES (1,'Hot water');
INSERT INTO "Ingredients" VALUES (2,'Ground Coffee (fine)');
INSERT INTO "Measurement" VALUES (1,'cup');
INSERT INTO "MeasurementQty" VALUES (1,1);
INSERT INTO "Recipes" VALUES (1,'Coffee');
COMMIT;
