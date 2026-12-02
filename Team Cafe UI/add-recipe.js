// Handles the Add Recipe page.
// Dynamically manages ingredient and instruction fields,
// loads measurement units, supports editing existing recipes,
// validates form information through the backend, and imports
// recipes from exported Nibble files.


document.addEventListener("DOMContentLoaded", () => {
    const ingredientsList = document.getElementById("ingredients-list");
    const instructionsList = document.getElementById("instructions-list");
    const addIngBtn = document.getElementById("add-ingredient-btn");
    const addStepBtn = document.getElementById("add-step-btn");
    const recipeForm = document.getElementById("create-recipe-form");
    const imageInput = document.getElementById("recipe-image-input");
    const imagePreview = document.getElementById("recipe-image-preview");
    const imagePlaceholder = document.getElementById("image-upload-placeholder");

    let selectedImage = null;
    let previewImageUrl = null;
    let measurementUnits = [];
    let searchTimer = null;
    let searchRequestNumber = 0;

    // --------------------------------------------------
    // MEASUREMENT UNITS
    // --------------------------------------------------

    // Fills a measurement dropdown with the available units and preserves a selected value.
    function populateUnitSelect(select, selectedValue = "") {
        select.innerHTML = "";

        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Unit";
        select.appendChild(placeholder);

        measurementUnits.forEach(unit => {
            const option = document.createElement("option");
            option.value = unit.unitName;
            option.textContent = unit.unitName;

            if (unit.unitName === selectedValue) {
                option.selected = true;
            }

            select.appendChild(option);
        });
    }
    // Retrieves measurement units from the backend and updates all ingredient dropdowns.
    async function loadMeasurementUnits() {
        measurementUnits = await fetchJSON("/api/measurements");

        document.querySelectorAll(".ingredient-unit").forEach(select => {
            const selected = select.value;
            populateUnitSelect(select, selected);
        });
    }

    const unitsReady = ingredientsList
        ? loadMeasurementUnits()
        : Promise.resolve();

    // --------------------------------------------------
    // INGREDIENT ROWS
    // --------------------------------------------------

    // Creates a new ingredient entry containing its name, quantity, unit, and preparation notes.
    function createIngredientRow(ingredient = {}) {
        const row = document.createElement("div");
        row.className = "list-row ingredient-row";

        const quantity = document.createElement("input");
        quantity.type = "number";
        quantity.name = "ingredient-quantity[]";
        quantity.className = "ingredient-quantity";
        quantity.min = "0.01";
        quantity.step = "any";
        quantity.placeholder = "Qty";
        quantity.required = true;
        quantity.value = ingredient.quantity ?? "";

        const unit = document.createElement("select");
        unit.name = "ingredient-unit[]";
        unit.className = "ingredient-unit";
        unit.required = true;
        populateUnitSelect(unit, ingredient.unit || "");

        const name = document.createElement("input");
        name.type = "text";
        name.name = "ingredient-name[]";
        name.className = "ingredient-name";
        name.placeholder = "Ingredient (e.g. garlic)";
        name.required = true;
        name.value = ingredient.ingredientName || "";

        const notes = document.createElement("input");
        notes.type = "text";
        notes.name = "ingredient-notes[]";
        notes.className = "ingredient-notes";
        notes.placeholder = "Preparation (optional)";
        notes.value = ingredient.preparationNotes || "";

        const remove = createRemoveButton("Remove ingredient");

        row.append(quantity, unit, name, notes, remove);
        return row;
    }
    // Creates a button that removes its associated form row.
    function createRemoveButton(label) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn-icon-danger remove-row";
        button.setAttribute("aria-label", label);
        button.innerHTML = '<i class="fa-solid fa-trash"></i>';
        return button;
    }

    if (addIngBtn && ingredientsList) {
        addIngBtn.addEventListener("click", () => {
            ingredientsList.appendChild(createIngredientRow());
        });
    }

    // --------------------------------------------------
    // INSTRUCTION ROWS
    // --------------------------------------------------

    // Creates a new instruction field for a recipe preparation step.
    function createInstructionRow(instruction = "") {
        const row = document.createElement("div");
        row.className = "list-row step-row";

        const number = document.createElement("span");
        number.className = "step-num";

        const textarea = document.createElement("textarea");
        textarea.name = "instructions[]";
        textarea.rows = 2;
        textarea.placeholder = "Describe this step...";
        textarea.required = true;
        textarea.value = instruction;

        row.append(number, textarea, createRemoveButton("Remove step"));

        return row;
    }

    // Renumbers instructions after rows are added or removed.
    function updateStepNumbers() {
        if (!instructionsList) return;

        Array.from(instructionsList.children).forEach((row, index) => {
            const number = row.querySelector(".step-num");

            if (number) {
                number.textContent = index + 1;
            }
        });
    }

    if (addStepBtn && instructionsList) {
        addStepBtn.addEventListener("click", () => {
            instructionsList.appendChild(createInstructionRow());
            updateStepNumbers();
        });
    }

    // --------------------------------------------------
    // REMOVE INGREDIENTS / INSTRUCTIONS
    // Handles deleting ingredient and instruction rows.
    // --------------------------------------------------

    document.addEventListener("click", event => {
        const button = event.target.closest(".remove-row");

        if (!button) return;

        const row = button.closest(".list-row");
        const parent = row?.parentElement;

        if (!row || !parent) return;

        if (parent.children.length === 1) {
            row.querySelectorAll("input, textarea").forEach(input => {
                input.value = "";
            });

            const select = row.querySelector("select");
            if (select) select.value = "";
        } else {
            row.remove();
        }

        if (parent.id === "instructions-list") {
            updateStepNumbers();
        }
    });

    // --------------------------------------------------
    // TAG HELPERS
    // --------------------------------------------------

    // Maps frontend tag values to their display names or backend equivalents.
    const tagNames = {
        vegan: "Vegan",
        protein: "High Protein",
        quick: "Quick & Easy",
        "gluten-free": "Gluten-Free"
    };

    // 	Normalizes tag names so existing tags can be selected when editing.
    function getTagValue(tagName) {
        const normalized = tagName.toLowerCase();

        if (normalized === "vegan") return "vegan";
        if (normalized === "high protein" || normalized === "protein") return "protein";
        if (normalized === "quick & easy" || normalized === "quick") return "quick";
        if (normalized === "gluten-free") return "gluten-free";

        return normalized;
    }

    // --------------------------------------------------
    // EDIT RECIPE: LOAD EXISTING DATA INTO FORM
    // --------------------------------------------------

    async function loadRecipeIntoForm(recipeID) {
        await unitsReady;

        const recipe = await fetchJSON(`/api/recipes/${recipeID}`);

        document.getElementById("title").value = recipe.recipeName;
        document.getElementById("prep-time").value = recipe.prepTime ?? "";
        document.getElementById("cook-time").value = recipe.cookTime ?? "";
        document.getElementById("servings").value = recipe.servings ?? "";

        const description = document.getElementById("recipe-description");
        if (description) {
            description.value = recipe.recipeDescription || "";
        }

        // Replace the default ingredient row with saved ingredients.
        ingredientsList.innerHTML = "";

        recipe.ingredients.forEach(ingredient => {
            ingredientsList.appendChild(createIngredientRow(ingredient));
        });

        // Replace the default instruction row.
        instructionsList.innerHTML = "";

        recipe.instructions.forEach(step => {
            instructionsList.appendChild(
                createInstructionRow(step.instructionText)
            );
        });

        updateStepNumbers();

        // Restore selected tags.
        const selectedTags = recipe.tags.map(getTagValue);

        document.querySelectorAll('[name="tags"]').forEach(checkbox => {
            checkbox.checked = selectedTags.includes(checkbox.value);
        });

        document.querySelector("h2").textContent = "Edit Recipe";

        const submitButton = document.getElementById("publish-recipe");
        submitButton.textContent = "Save Changes";
    }

    // --------------------------------------------------
    // CREATE OR UPDATE RECIPE
    // --------------------------------------------------

    if (recipeForm) {
        const editID = new URLSearchParams(window.location.search).get("edit");

        if (editID && /^\d+$/.test(editID)) {
            loadRecipeIntoForm(editID).catch(error => {
                console.error("Could not load recipe for editing:", error);
                alert(error.message);
            });
        }

        recipeForm.addEventListener("submit", async event => {
            event.preventDefault();

            const ingredients = Array.from(
                recipeForm.querySelectorAll(".ingredient-row")
            ).map(row => ({
                quantity: row.querySelector(".ingredient-quantity").value,
                unit: row.querySelector(".ingredient-unit").value,
                ingredientName: row.querySelector(".ingredient-name").value.trim(),
                preparationNotes: row.querySelector(".ingredient-notes").value.trim()
            }));

            const instructions = Array.from(
                recipeForm.querySelectorAll('[name="instructions[]"]')
            ).map(input => input.value.trim()).filter(Boolean);

            const tags = Array.from(
                recipeForm.querySelectorAll('[name="tags"]:checked')
            ).map(input => tagNames[input.value] || input.value);

            const recipeData = {
                recipeName: document.getElementById("title").value.trim(),
                recipeDescription: document.getElementById("recipe-description")?.value.trim() || "",
                prepTime: document.getElementById("prep-time").value || null,
                cookTime: document.getElementById("cook-time").value || null,
                servings: document.getElementById("servings").value || null,
                ingredients,
                instructions,
                tags
            };

            const submitButton = document.getElementById("publish-recipe");
            submitButton.disabled = true;

            try {
                // Use POST when creating a recipe and PUT when modifying
                // an existing recipe.
                const isEditing = Boolean(editID);
                const url = isEditing
                    ? `/api/recipes/${editID}`
                    : "/api/recipes";

                const recipe = await fetchJSON(url, {
                    method: isEditing ? "PUT" : "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(recipeData)
                });
                // Upload the selected image after the recipe has been saved.
                if (selectedImage) {

                    const formData = new FormData();

                    formData.append("image", selectedImage);

                    await fetchJSON(
                        `/api/recipes/${recipe.id}/image`,
                        {
                            method: "POST",
                            body: formData
                        }
                    );
                }
                alert(isEditing
                    ? "Recipe updated successfully!"
                    : "Recipe created successfully!");

                window.location.href =
                    `recipe.html?id=${recipe.id || recipe.RecipeID}`;

            } catch (error) {
                console.error("Recipe save error:", error);
                alert(error.message);
            } finally {
                submitButton.disabled = false;
            }
        });
    }


// Display a preview whenever the user selects an image.
if (imageInput) {
    imageInput.addEventListener("change", () => {

        const file = imageInput.files[0];

        if (!file) return;

        if (previewImageUrl) {
            URL.revokeObjectURL(previewImageUrl);
        }

        selectedImage = file;

        previewImageUrl = URL.createObjectURL(file);

        imagePreview.src = previewImageUrl;
        imagePreview.hidden = false;

        imagePlaceholder.hidden = true;
    });
}

// --------------------------------------------------
// IMPORT RECIPE FROM JSON
// --------------------------------------------------

const importButton = document.getElementById("import-recipe-btn");
const importFileInput = document.getElementById("import-recipe-file");
// If the imported recipe conflicts with an existing recipe,
// allow the user to rename it before attempting the import again.
const duplicateDialog =
    document.getElementById("import-duplicate-dialog");

const duplicateMessage =
    document.getElementById("import-duplicate-message");

const importNewName =
    document.getElementById("import-new-name");

const confirmImportButton =
    document.getElementById("confirm-import-btn");

const cancelImportButton =
    document.getElementById("cancel-import-btn");

// Open the file picker.
if (importButton && importFileInput) {
    importButton.addEventListener("click", () => {
        importFileInput.click();
    });
}

// Show the duplicate-name dialog and wait for the user's choice.
function askForNewRecipeName(existingName) {
    return new Promise(resolve => {
        duplicateMessage.textContent =
            `A recipe named "${existingName}" already exists. ` +
            "Enter a different name for the incoming recipe, or cancel.";

        importNewName.value = `${existingName} (Imported)`;

        function finishImportChoice(choice) {
            duplicateDialog.close();
            resolve({
                choice,
                newName: importNewName.value.trim()
            });
        }

        confirmImportButton.onclick = () => {
            if (!importNewName.value.trim()) {
                alert("Please enter a recipe name.");
                return;
            }

            finishImportChoice("rename");
        };

        cancelImportButton.onclick = () => {
            finishImportChoice("cancel");
        };

        duplicateDialog.showModal();
    });
}

// Send the recipe data to the backend.
async function sendImportedRecipe(recipeData) {
    const response = await fetch("/api/recipes/import", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            format: "nibble-recipe",
            version: 1,
            recipe: recipeData
        })
    });

    const result = await response.json();

    return {
        response,
        result
    };
}

// Handle the selected JSON file.
if (importFileInput) {
    importFileInput.addEventListener("change", async () => {
        const file = importFileInput.files[0];

        if (!file) return;

        importButton.disabled = true;
        importButton.textContent = "Importing...";

        try {
            // Read the selected file.
            const fileText = await file.text();
            const importedData = JSON.parse(fileText);

            // Check the Nibble file format.
            if (
                importedData.format !== "nibble-recipe" ||
                importedData.version !== 1 ||
                !importedData.recipe
            ) {
                throw new Error(
                    "This is not a supported Nibble recipe file."
                );
            }

            const recipeData = importedData.recipe;

            // Try importing. If a duplicate is found, ask the user
            // to rename it and try again.
            while (true) {
                const { response, result } =
                    await sendImportedRecipe(recipeData);

                if (response.ok) {
                    alert("Recipe imported successfully!");

                    const newRecipeID =
                        result.id ?? result.RecipeID;

                    window.location.href =
                        `recipe.html?id=${newRecipeID}`;

                    return;
                }

                // Handle duplicate names.
                if (response.status === 409) {
                    const choice = await askForNewRecipeName(
                        result.duplicateName || recipeData.recipeName
                    );

                    if (choice.choice === "cancel") {
                        return;
                    }

                    recipeData.recipeName = choice.newName;

                    // Try importing again with the new name.
                    continue;
                }

                throw new Error(
                    result.error || "Unable to import recipe."
                );
            }

        } catch (error) {
            console.error("Recipe import error:", error);
            alert(error.message);

        } finally {
            importButton.disabled = false;
            importButton.innerHTML =
                '<i class="fa-solid fa-file-import"></i> Import file';

            // Allow selecting the same file again.
            importFileInput.value = "";
        }
    });
}
});
