
document.addEventListener("DOMContentLoaded", () => {
    const ingredientsList = document.getElementById("ingredients-list");
    const instructionsList = document.getElementById("instructions-list");
    const addIngBtn = document.getElementById("add-ingredient-btn");
    const addStepBtn = document.getElementById("add-step-btn");
    const recipeForm = document.getElementById("create-recipe-form");

    let measurementUnits = [];
    let searchTimer = null;
    let searchRequestNumber = 0;

    // --------------------------------------------------
    // API HELPER
    // --------------------------------------------------

   async function fetchJSON(url, options = {}) {
    const response = await fetch(url, options);

    if (!response.ok) {
        throw new Error(`HTTP error: ${response.status}`);
    }

    return await response.json();
}

    // --------------------------------------------------
    // MEASUREMENT UNITS
    // --------------------------------------------------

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

    const tagNames = {
        vegan: "Vegan",
        protein: "High Protein",
        quick: "Quick & Easy",
        "gluten-free": "Gluten-Free"
    };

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
    // --------------------------------------------------
// IMPORT RECIPE FROM JSON
// --------------------------------------------------

const importButton = document.getElementById("import-recipe-btn");
const importFileInput = document.getElementById("import-recipe-file");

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

    // --------------------------------------------------
    // HOME PAGE: RECOMMENDATIONS AND RECENT RECIPES
    // --------------------------------------------------

    const recommendedGrid =
        document.getElementById("recommended-grid");

    const recommendedEmpty =
        document.getElementById("recommended-empty");

    const recentlyUpdatedGrid =
        document.getElementById("recently-updated-grid");

    // Create a recipe card, including its pantry availability badge.
    function createRecipeCard(recipe, availability) {
        const card = document.createElement("div");
        card.className = "recipe-card";

        const image = document.createElement("div");
        image.className = "card-image";
        image.innerHTML = '<i class="fa-solid fa-utensils"></i>';

        const link = document.createElement("a");
        link.className = "recipe-link";

        const recipeID = recipe.id ?? recipe.RecipeID;

        link.href = `recipe.html?id=${recipeID}`;
        link.textContent = recipe.recipeName;

        const badge = document.createElement("span");

        const labels = {
            available: "Can Make",
            missing: "Missing Ingredients",
            needs_review: "Check Measurements"
        };

        const status = availability?.status || "unavailable";

        badge.className = `recipe-availability ${status}`;
        badge.textContent = labels[status] || "Unavailable";

        const footer = document.createElement("div");
        footer.className = "card-footer";

        const count = document.createElement("span");
        count.textContent =
            `${(recipe.ingredients || []).length} ingredients`;

        footer.appendChild(count);
        card.append(image, link, badge, footer);

        return card;
    }

    // Randomize a list of recipes.
    function shuffleRecipes(recipes) {
        const shuffled = [...recipes];

        for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));

            [shuffled[i], shuffled[j]] =
                [shuffled[j], shuffled[i]];
        }

        return shuffled;
    }

    // Load all homepage recipe sections.
    async function loadHomeRecipes() {
        if (!recommendedGrid || !recentlyUpdatedGrid) return;

        try {
            recommendedGrid.textContent = "Loading recommendations...";
            recentlyUpdatedGrid.textContent = "Loading recipes...";

            // Load all recipes.
            const recipes = await fetchJSON("/api/recipes");

            if (recipes.length === 0) {
                recommendedGrid.innerHTML = "";
                recentlyUpdatedGrid.textContent =
                    "No recipes have been added yet.";

                if (recommendedEmpty) {
                    recommendedEmpty.style.display = "block";
                }

                return;
            }

            // Request availability for every recipe in one request.
            const recipeIDs = recipes.map(recipe =>
                recipe.id ?? recipe.RecipeID
            );

            const availabilityResults = await fetchJSON(
                "/api/recipes/availability",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        recipeIds: recipeIDs
                    })
                }
            );

            // RECOMMENDED RECIPES
            const availableRecipes = recipes.filter(recipe => {
                const id = recipe.id ?? recipe.RecipeID;
                return availabilityResults[id]?.status === "available";
            });

            const recommendations =
                shuffleRecipes(availableRecipes).slice(0, 3);

            recommendedGrid.innerHTML = "";

            if (recommendedEmpty) {
                recommendedEmpty.style.display =
                    recommendations.length === 0 ? "block" : "none";
            }

            recommendations.forEach(recipe => {
                const id = recipe.id ?? recipe.RecipeID;

                recommendedGrid.appendChild(
                    createRecipeCard(recipe, availabilityResults[id])
                );
            });

            // NEW AND RECENTLY UPDATED
            const recentRecipes = [...recipes].sort((a, b) => {
                const dateA = new Date(
                    a.updatedAt || a.createdAt || 0
                ).getTime();

                const dateB = new Date(
                    b.updatedAt || b.createdAt || 0
                ).getTime();

                return dateB - dateA;
            });

            // Show the six most recently created or updated recipes.
            recentlyUpdatedGrid.innerHTML = "";

            recentRecipes.slice(0, 6).forEach(recipe => {
                const id = recipe.id ?? recipe.RecipeID;

                recentlyUpdatedGrid.appendChild(
                    createRecipeCard(recipe, availabilityResults[id])
                );
            });

        } catch (error) {
            console.error("Homepage recipe loading error:", error);

            recommendedGrid.textContent =
                "Unable to load recommendations.";

            recentlyUpdatedGrid.textContent =
                "Unable to load recent recipes.";
        }
    }

    // Initialize homepage sections.
    if (recommendedGrid && recentlyUpdatedGrid) {
        loadHomeRecipes();
    }
    // --------------------------------------------------
// EXPLORE PAGE: SEARCH, FILTERS, AND SORTING
// --------------------------------------------------

const exploreGrid = document.getElementById("explore-recipe-grid");
const exploreSearch = document.getElementById("explore-search");
const exploreTagFilter = document.getElementById("explore-tag-filter");
const exploreAvailabilityFilter =
    document.getElementById("explore-availability-filter");
const exploreTimeFilter = document.getElementById("explore-time-filter");
const exploreSort = document.getElementById("explore-sort");
const exploreResultCount = document.getElementById("explore-result-count");
const exploreEmptyState = document.getElementById("explore-empty-state");
const clearExploreFilters =
    document.getElementById("clear-explore-filters");

let exploreRecipes = [];
let exploreAvailability = {};

// Normalize tag names so small differences in spacing or punctuation
// do not prevent a tag from matching.
function normalizeTag(tag) {
    return String(tag || "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

// Check whether a recipe has the selected tag.
function recipeHasTag(recipe, selectedTag) {
    if (!selectedTag) return true;

    const tags = (recipe.tags || []).map(normalizeTag);
    const selected = normalizeTag(selectedTag);

    // Support the tag names used by the recipe form.
    if (selected === "quick") {
        return tags.some(tag =>
            tag === "quick" ||
            tag === "quickandeasy"
        );
    }

    return tags.includes(selected);
}

// Get a recipe's total preparation and cooking time.
function getTotalRecipeTime(recipe) {
    return (Number(recipe.prepTime) || 0) +
           (Number(recipe.cookTime) || 0);
}

// Apply all selected filters and display the matching recipes.
function displayExploreRecipes() {
    if (!exploreGrid) return;

    const searchText = exploreSearch.value.trim().toLowerCase();
    const selectedTag = exploreTagFilter.value;
    const selectedAvailability = exploreAvailabilityFilter.value;
    const selectedTime = Number(exploreTimeFilter.value) || 0;
    const sortOption = exploreSort.value;

    let filteredRecipes = exploreRecipes.filter(recipe => {
        const recipeID = recipe.id ?? recipe.RecipeID;
        const availability = exploreAvailability[recipeID];

        // Search recipe name, description, ingredients, and tags.
        const searchableText = [
            recipe.recipeName,
            recipe.recipeDescription,
            ...(recipe.ingredients || []).map(item =>
                item.ingredientName
            ),
            ...(recipe.tags || [])
        ].join(" ").toLowerCase();

        if (searchText && !searchableText.includes(searchText)) {
            return false;
        }

        if (!recipeHasTag(recipe, selectedTag)) {
            return false;
        }

        if (
            selectedAvailability &&
            availability?.status !== selectedAvailability
        ) {
            return false;
        }

        if (
            selectedTime &&
            getTotalRecipeTime(recipe) > selectedTime
        ) {
            return false;
        }

        return true;
    });

    // Sort the filtered results.
    filteredRecipes.sort((a, b) => {
        if (sortOption === "name") {
            return (a.recipeName || "").localeCompare(
                b.recipeName || ""
            );
        }

        if (sortOption === "time") {
            return getTotalRecipeTime(a) - getTotalRecipeTime(b);
        }

        // Default: recently updated.
        const dateA = new Date(
            a.updatedAt || a.createdAt || 0
        ).getTime();

        const dateB = new Date(
            b.updatedAt || b.createdAt || 0
        ).getTime();

        return dateB - dateA;
    });

    // Update the result count.
    exploreResultCount.textContent =
        `Showing ${filteredRecipes.length} of ${exploreRecipes.length} recipes`;

    // Display the results.
    exploreGrid.innerHTML = "";

    if (filteredRecipes.length === 0) {
        exploreEmptyState.style.display = "block";
        return;
    }

    exploreEmptyState.style.display = "none";

    filteredRecipes.forEach(recipe => {
        const recipeID = recipe.id ?? recipe.RecipeID;

        exploreGrid.appendChild(
            createRecipeCard(recipe, exploreAvailability[recipeID])
        );
    });
}

// Load recipes and their pantry availability.
async function loadExploreRecipes() {
    if (!exploreGrid) return;

    try {
        exploreGrid.textContent = "Loading recipes...";
        exploreResultCount.textContent = "Loading recipes...";

        // Get every recipe.
        exploreRecipes = await fetchJSON("/api/recipes");

        // Get availability for all recipes in one request.
        if (exploreRecipes.length > 0) {
            const recipeIDs = exploreRecipes.map(recipe =>
                recipe.id ?? recipe.RecipeID
            );

            exploreAvailability = await fetchJSON(
                "/api/recipes/availability",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        recipeIds: recipeIDs
                    })
                }
            );
        } else {
            exploreAvailability = {};
        }

        displayExploreRecipes();

    } catch (error) {
        console.error("Explore page loading error:", error);
        exploreGrid.textContent = "Unable to load recipes.";
        exploreResultCount.textContent = "";
    }
}

// Connect the filters to the results.
if (exploreGrid) {
    exploreSearch.addEventListener("input", displayExploreRecipes);
    exploreTagFilter.addEventListener("change", displayExploreRecipes);
    exploreAvailabilityFilter.addEventListener(
        "change",
        displayExploreRecipes
    );
    exploreTimeFilter.addEventListener("change", displayExploreRecipes);
    exploreSort.addEventListener("change", displayExploreRecipes);

    clearExploreFilters.addEventListener("click", () => {
        exploreSearch.value = "";
        exploreTagFilter.value = "";
        exploreAvailabilityFilter.value = "";
        exploreTimeFilter.value = "";
        exploreSort.value = "recent";

        displayExploreRecipes();
    });

    loadExploreRecipes();
}

    // --------------------------------------------------
    // RECIPE DETAIL PAGE
    // --------------------------------------------------

    const recipeTitle = document.getElementById("recipe-title");

    if (recipeTitle) {
        const recipeID =
            new URLSearchParams(window.location.search).get("id");

        if (recipeID && /^\d+$/.test(recipeID)) {
            loadRecipe(recipeID);
        } else {
            recipeTitle.textContent = "Recipe not found";
        }
    }

    async function loadRecipe(recipeID) {
        try {
            const recipe = await fetchJSON(`/api/recipes/${recipeID}`);

            recipeTitle.textContent = recipe.recipeName;

            const ingredientContainer =
                document.getElementById("recipe-ingredients");

            if (ingredientContainer) {
                ingredientContainer.innerHTML = "";

                recipe.ingredients.forEach(item => {
                    const label = document.createElement("label");
                    label.className = "ingredient-item";

                    const checkbox = document.createElement("input");
                    checkbox.type = "checkbox";

                    const text = document.createElement("span");
                    text.className = "item-text";

                    text.textContent =
                        `${item.quantity} ${item.unit || ""} ${item.ingredientName}` +
                        `${item.preparationNotes ? `, ${item.preparationNotes}` : ""}`;

                    label.append(checkbox, text);
                    ingredientContainer.appendChild(label);
                });
            }

// PANTRY AVAILABILITY CHECK
const availabilitySummary = document.getElementById(
    "recipe-availability-summary"
);

const availabilityList = document.getElementById(
    "recipe-availability-list"
);

if (availabilitySummary && availabilityList) {
    try {
        const availability = await fetchJSON(
            `/api/recipes/${recipeID}/availability`
        );

        availabilityList.innerHTML = "";

        // Overall recipe status
        const statusLabels = {
            available: "You have everything needed!",
            missing: "Some ingredients are missing.",
            needs_review: "Some measurements need to be checked."
        };

        availabilitySummary.textContent =
            `${statusLabels[availability.status]} ` +
            `(${availability.availableCount}/${availability.ingredients.length} ingredients available)`;

        // Individual ingredient statuses
        availability.ingredients.forEach(item => {
            const row = document.createElement("div");
            row.className = `availability-item status-${item.status}`;

            const name = document.createElement("strong");
            name.textContent = item.ingredientName;

            const quantity = document.createElement("span");
            quantity.textContent =
                `Needed: ${item.requiredQuantity} ${item.requiredUnit || ""}`;

            const message = document.createElement("p");
            message.textContent = item.message;

            row.append(name, quantity, message);

            availabilityList.appendChild(row);
        });

    } catch (error) {
        console.error("Pantry availability error:", error);

        availabilitySummary.textContent =
            "Unable to check pantry availability.";

        availabilityList.innerHTML = "";
    }
}

            const instructionContainer =
                document.getElementById("recipe-instructions");

            if (instructionContainer) {
                instructionContainer.innerHTML = "";

                recipe.instructions.forEach(step => {
                    const card = document.createElement("div");
                    card.className = "step-card";

                    const badge = document.createElement("span");
                    badge.className = "step-badge";
                    badge.textContent = `Step ${step.stepNumber}`;

                    const description = document.createElement("p");
                    description.textContent = step.instructionText;

                    card.append(badge, description);
                    instructionContainer.appendChild(card);
                });
            }

            // DELETE RECIPE
            const deleteButton =
                document.getElementById("delete-recipe-btn");

            if (deleteButton) {
                deleteButton.addEventListener("click", async () => {
                    if (!confirm(
                        `Are you sure you want to delete "${recipe.recipeName}"?`
                    )) return;

                    try {
                        await fetchJSON(`/api/recipes/${recipeID}`, {
                            method: "DELETE"
                        });

                        alert("Recipe deleted successfully!");
                        window.location.href = "index.html";

                    } catch (error) {
                        alert(error.message);
                    }
                });
            }
            // EXPORT RECIPE
                const exportButton =
                 document.getElementById("export-recipe-btn");

                if (exportButton) {
                    exportButton.addEventListener("click", () => {
                        window.location.href =
                            `/api/recipes/${recipeID}/export`;
                    });
                }
            // EDIT RECIPE
            const editButton =
                document.getElementById("edit-recipe-btn");

            if (editButton) {
                editButton.addEventListener("click", () => {
                    window.location.href =
                        `add-recipe.html?edit=${recipeID}`;
                });
            }

        } catch (error) {
            console.error("Recipe loading error:", error);
            recipeTitle.textContent = "Recipe not found";
        }
    }
});

async function loadPantryMeasurementUnits() {
    const unitSelect = document.getElementById("pantry-unit");

    // Only run this on the Pantry page.
    if (!unitSelect) return;

    try {
        const response = await fetch("/api/measurements");

        if (!response.ok) {
            throw new Error("Could not load measurement units.");
        }

        const measurements = await response.json();

        unitSelect.innerHTML = '<option value="">Select a unit</option>';

        // Group units by measurement type.
        const groups = {};

        measurements.forEach(unit => {
            const dimension = unit.dimension || "Other";

            if (!groups[dimension]) {
                groups[dimension] = document.createElement("optgroup");
                groups[dimension].label =
                    dimension.charAt(0).toUpperCase() + dimension.slice(1);

                unitSelect.appendChild(groups[dimension]);
            }

            const option = document.createElement("option");
            option.value = unit.id;
            option.textContent = unit.unitName;

            groups[dimension].appendChild(option);
        });

    } catch (error) {
        console.error("Pantry measurement error:", error);
        unitSelect.innerHTML =
            '<option value="">Unable to load units</option>';
    }
}

document.addEventListener("DOMContentLoaded", loadPantryMeasurementUnits);

// --------------------------------------------------
// Pantry / Inventory
// --------------------------------------------------

async function loadPantry() {
    const pantryList = document.getElementById("pantry-list");
    const emptyState = document.getElementById("pantry-empty-state");
    const itemCount = document.getElementById("pantry-item-count");

    if (!pantryList) return;

    try {
        const response = await fetch("/api/pantry");

        if (!response.ok) {
            throw new Error("Could not load pantry items.");
        }

        const items = await response.json();

        // Remember the items so the search can filter them.
        pantryList.dataset.items = JSON.stringify(items);

        displayPantryItems(items);

        if (itemCount) {
            itemCount.textContent = items.length;
        }

        if (emptyState) {
            emptyState.style.display =
                items.length === 0 ? "block" : "none";
        }

    } catch (error) {
        console.error("Pantry loading error:", error);

        pantryList.textContent = "Unable to load pantry items.";

        if (emptyState) {
            emptyState.style.display = "none";
        }
    }
}


// Display pantry entries on the page.


function displayPantryItems(items) {
    const pantryList = document.getElementById("pantry-list");
    const emptyState = document.getElementById("pantry-empty-state");

    if (!pantryList) return;

    pantryList.innerHTML = "";

    if (emptyState) {
        emptyState.style.display =
            items.length === 0 ? "block" : "none";
    }

    items.forEach(item => {
        const itemCard = document.createElement("div");
        itemCard.className = "pantry-item";

        const name = document.createElement("h3");
        name.textContent = item.ingredientName;

        const quantityControls = document.createElement("div");
        quantityControls.className = "pantry-quantity-controls";

        const decreaseButton = document.createElement("button");
        decreaseButton.type = "button";
        decreaseButton.className = "pantry-quantity-btn";
        decreaseButton.textContent = "−";
        decreaseButton.setAttribute("aria-label", `Decrease ${item.ingredientName}`);

        const quantityInput = document.createElement("input");
        quantityInput.type = "number";
        quantityInput.className = "pantry-quantity-input";
        quantityInput.min = "0.01";
        quantityInput.step = "any";
        quantityInput.value = item.quantity;
        quantityInput.setAttribute("aria-label", `${item.ingredientName} quantity`);

        const unit = document.createElement("span");
        unit.className = "pantry-unit";
        unit.textContent = item.unit || "";

        const increaseButton = document.createElement("button");
        increaseButton.type = "button";
        increaseButton.className = "pantry-quantity-btn";
        increaseButton.textContent = "+";
        increaseButton.setAttribute("aria-label", `Increase ${item.ingredientName}`);

        const decimalPlaces = String(item.quantity).includes(".")
            ? String(item.quantity).split(".")[1].length
            : 0;

        const adjustment = Math.pow(10, -Math.min(decimalPlaces, 2));

        decreaseButton.addEventListener("click", async () => {
            const current = Number(quantityInput.value);
            const next = Math.max(0.01, current - adjustment);

            quantityInput.value = Number(next.toFixed(2));
            await savePantryQuantity(item.inventoryId, quantityInput);
        });

        increaseButton.addEventListener("click", async () => {
            const current = Number(quantityInput.value);
            const next = current + adjustment;

            quantityInput.value = Number(next.toFixed(2));
            await savePantryQuantity(item.inventoryId, quantityInput);
        });

        quantityInput.addEventListener("change", async () => {
            await savePantryQuantity(item.inventoryId, quantityInput);
        });

        quantityControls.append(
            decreaseButton,
            quantityInput,
            unit,
            increaseButton
        );

        itemCard.append(name, quantityControls);

        if (item.expirationDate) {
            const expiration = document.createElement("p");
            expiration.className = "pantry-expiration";
            expiration.textContent =
                `Expires: ${item.expirationDate.split("T")[0]}`;
            itemCard.appendChild(expiration);
        }

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "pantry-delete-btn";
        deleteButton.textContent = "Remove";

        deleteButton.addEventListener("click", async () => {
            await removePantryItem(item.inventoryId, itemCard);
        });

        itemCard.appendChild(deleteButton);
        pantryList.appendChild(itemCard);
    });
}



// Save a changed quantity to the database.
async function savePantryQuantity(inventoryId, quantityInput) {
    const quantity = Number(quantityInput.value);

    if (!Number.isFinite(quantity) || quantity <= 0) {
        alert("Quantity must be greater than zero.");
        await loadPantry();
        return;
    }

    quantityInput.disabled = true;

    try {
        const response = await fetch(`/api/pantry/${inventoryId}`, {
            method: "PUT",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ quantity })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Could not update quantity.");
        }

        await loadPantry();

    } catch (error) {
        console.error("Pantry update error:", error);
        alert(error.message);
        await loadPantry();

    } finally {
        quantityInput.disabled = false;
    }
}


// Remove a pantry entry.
async function removePantryItem(inventoryId, itemCard) {
    itemCard.querySelectorAll("button, input").forEach(control => {
        control.disabled = true;
    });

    try {
        const response = await fetch(`/api/pantry/${inventoryId}`, {
            method: "DELETE"
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Could not remove pantry item.");
        }

        await loadPantry();

    } catch (error) {
        console.error("Pantry deletion error:", error);
        alert(error.message);
        await loadPantry();
    }
}



// Submit the Add Ingredient form.
async function submitPantryItem(event) {
    event.preventDefault();

    const form = document.getElementById("pantry-item-form");
    const message = document.getElementById("pantry-form-message");
    const submitButton = document.getElementById("add-pantry-item-btn");

    if (!form) return;

    const pantryItem = {
        ingredientName: document
            .getElementById("pantry-ingredient-name").value.trim(),

        quantity: document
            .getElementById("pantry-quantity").value,

        measurementId: document
            .getElementById("pantry-unit").value,

        expirationDate: document
            .getElementById("pantry-expiration").value
    };

    try {
        submitButton.disabled = true;

        if (message) {
            message.textContent = "Adding ingredient...";
        }

        const response = await fetch("/api/pantry", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(pantryItem)
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Could not add ingredient.");
        }

        if (message) {
            message.textContent = "Ingredient added successfully!";
        }

        // Clear the form after a successful addition.
        form.reset();

        // Refresh the Current Stock list.
        await loadPantry();

    } catch (error) {
        console.error("Pantry submission error:", error);

        if (message) {
            message.textContent = error.message;
        }

    } finally {
        submitButton.disabled = false;
    }
}


// Search/filter pantry items.
function searchPantry() {
    const searchInput = document.getElementById("pantry-search");
    const pantryList = document.getElementById("pantry-list");

    if (!searchInput || !pantryList) return;

    const items = JSON.parse(pantryList.dataset.items || "[]");
    const searchTerm = searchInput.value.toLowerCase().trim();

    const filteredItems = items.filter(item =>
        item.ingredientName.toLowerCase().includes(searchTerm)
    );

    displayPantryItems(filteredItems);
}


// Initialize Pantry functionality when the page loads.
document.addEventListener("DOMContentLoaded", () => {
    const pantryForm = document.getElementById("pantry-item-form");
    const searchInput = document.getElementById("pantry-search");

    if (pantryForm) {
        pantryForm.addEventListener("submit", submitPantryItem);
        loadPantry();
    }

    if (searchInput) {
        searchInput.addEventListener("input", searchPantry);
    }
});
