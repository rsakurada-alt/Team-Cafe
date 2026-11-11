
document.addEventListener("DOMContentLoaded", () => {

    // --------------------------------------------------
    // ADD RECIPE PAGE
    // --------------------------------------------------

    const addIngBtn = document.getElementById("add-ingredient-btn");
    const ingredientsList = document.getElementById("ingredients-list");

    const addStepBtn = document.getElementById("add-step-btn");
    const instructionsList = document.getElementById("instructions-list");


    // Add ingredient row
    if (addIngBtn && ingredientsList) {

        addIngBtn.addEventListener("click", () => {

            const row = document.createElement("div");
            row.className = "list-row";

            const input = document.createElement("input");
            input.type = "text";
            input.name = "ingredients[]";
            input.placeholder = "e.g. Ingredient description";
            input.required = true;

            const removeButton = document.createElement("button");
            removeButton.type = "button";
            removeButton.className = "btn-icon-danger remove-row";
            removeButton.innerHTML = '<i class="fa-solid fa-trash"></i>';

            row.append(input, removeButton);
            ingredientsList.appendChild(row);
        });
    }


    // Add instruction row
    if (addStepBtn && instructionsList) {

        addStepBtn.addEventListener("click", () => {

            const row = document.createElement("div");
            row.className = "list-row step-row";

            const stepNumber = document.createElement("span");
            stepNumber.className = "step-num";

            const textarea = document.createElement("textarea");
            textarea.name = "instructions[]";
            textarea.rows = 2;
            textarea.placeholder = "Describe this step...";
            textarea.required = true;

            const removeButton = document.createElement("button");
            removeButton.type = "button";
            removeButton.className = "btn-icon-danger remove-row";
            removeButton.innerHTML = '<i class="fa-solid fa-trash"></i>';

            row.append(stepNumber, textarea, removeButton);
            instructionsList.appendChild(row);

            updateStepNumbers();
        });
    }


    // Update instruction numbering
    function updateStepNumbers() {

        if (!instructionsList) return;

        Array.from(instructionsList.children).forEach((row, index) => {

            const number = row.querySelector(".step-num");

            if (number) {
                number.textContent = index + 1;
            }
        });
    }


    // Remove ingredient or instruction rows
    document.addEventListener("click", (event) => {

        const button = event.target.closest(".remove-row");

        if (!button) return;

        const row = button.closest(".list-row");

        if (!row) return;

        row.remove();

        updateStepNumbers();
    });


    // --------------------------------------------------
    // CREATE RECIPE
    // --------------------------------------------------

    const recipeForm = document.getElementById("create-recipe-form");

    if (recipeForm) {

        recipeForm.addEventListener("submit", async (event) => {

            event.preventDefault();

            const recipeName = document.getElementById("title").value;

            const ingredients = Array.from(
                recipeForm.querySelectorAll('[name="ingredients[]"]')
            ).map(input => input.value.trim()).filter(Boolean);

            const instructions = Array.from(
                recipeForm.querySelectorAll('[name="instructions[]"]')
            ).map(input => input.value.trim()).filter(Boolean);


            const recipeData = {
                recipeName: recipeName,
                ingredients: ingredients,
                instructions: instructions
            };


            try {

                const response = await fetch("/api/recipes", {

                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify(recipeData)
                });


                const result = await response.json();

                if (!response.ok) {
                    throw new Error(result.error || "Could not create recipe.");
                }


                alert("Recipe created successfully!");

                // Open the newly created recipe
                window.location.href =
                    `recipe.html?id=${result.recipeID}`;

            } catch (error) {

                console.error("Recipe creation error:", error);

                alert(error.message);
            }

        });
    }


    // --------------------------------------------------
    // HOME PAGE - RETRIEVE ALL RECIPES
    // --------------------------------------------------

    const trendingGrid = document.getElementById("trending-grid");

    if (trendingGrid) {

        loadRecipes(trendingGrid);
    }


    async function loadRecipes(container) {

        try {

            const response = await fetch("/api/recipes");

            if (!response.ok) {
                throw new Error("Could not retrieve recipes.");
            }

            const recipes = await response.json();

            container.innerHTML = "";

            if (recipes.length === 0) {

                container.textContent = "No recipes yet. Create your first recipe!";

                return;
            }


            recipes.forEach(recipe => {

                const card = document.createElement("div");
                card.className = "recipe-card";

                // Recipe image placeholder
                const image = document.createElement("div");
                image.className = "card-image";
                image.innerHTML = '<i class="fa-solid fa-utensils"></i>';

                // Recipe title
                const link = document.createElement("a");
                link.className = "recipe-link";
                link.href = `recipe.html?id=${recipe.recipeID}`;
                link.textContent = recipe.recipeName;

                // Recipe information
                const footer = document.createElement("div");
                footer.className = "card-footer";

                const ingredientCount = document.createElement("span");
                ingredientCount.textContent =
                    `${recipe.ingredients.length} ingredients`;

                footer.appendChild(ingredientCount);

                card.append(image, link, footer);

                container.appendChild(card);
            });


            // Enable recipe searching
            const searchInput = document.getElementById("recipe-search");

            if (searchInput) {

                searchInput.addEventListener("input", () => {

                    const search = searchInput.value.toLowerCase();

                    Array.from(container.children).forEach(card => {

                        const matches = card.textContent
                            .toLowerCase()
                            .includes(search);

                        card.style.display = matches ? "" : "none";
                    });
                });
            }

        } catch (error) {

            console.error("Recipe loading error:", error);

            container.textContent = "Unable to load recipes.";
        }
    }


    // --------------------------------------------------
    // RECIPE DETAIL PAGE
    // --------------------------------------------------

    const recipeTitle = document.getElementById("recipe-title");

    if (recipeTitle) {

        const params = new URLSearchParams(window.location.search);
        const recipeID = params.get("id");

        if (recipeID && /^\d+$/.test(recipeID)) {

            loadRecipe(recipeID);

        } else {

            recipeTitle.textContent = "Recipe not found";
        }
    }


    async function loadRecipe(recipeID) {

        try {

            const response = await fetch(`/api/recipes/${recipeID}`);

            const recipe = await response.json();

            if (!response.ok) {
                throw new Error(recipe.error || "Recipe not found.");
            }


            // Set recipe title
            recipeTitle.textContent = recipe.recipeName;


            // Populate ingredients
            const ingredientContainer =
                document.getElementById("recipe-ingredients");

            if (ingredientContainer) {

                ingredientContainer.innerHTML = "";

                recipe.ingredients.forEach(ingredient => {

                    const label = document.createElement("label");
                    label.className = "ingredient-item";

                    const checkbox = document.createElement("input");
                    checkbox.type = "checkbox";

                    const text = document.createElement("span");
                    text.className = "item-text";
                    text.textContent = ingredient;

                    label.append(checkbox, text);

                    ingredientContainer.appendChild(label);
                });
            }


            // Populate instructions
            const instructionContainer =
                document.getElementById("recipe-instructions");

            if (instructionContainer) {

                instructionContainer.innerHTML = "";

                recipe.instructions.forEach(step => {

                    const stepCard = document.createElement("div");
                    stepCard.className = "step-card";

                    const badge = document.createElement("span");
                    badge.className = "step-badge";
                    badge.textContent = `Step ${step.stepNumber}`;

                    const description = document.createElement("p");
                    description.textContent = step.instructionText;

                    stepCard.append(badge, description);

                    instructionContainer.appendChild(stepCard);
                });
            }


            // Delete recipe
            const deleteButton =
                document.getElementById("delete-recipe-btn");

            if (deleteButton) {

                deleteButton.addEventListener("click", async () => {

                    const confirmed = confirm(
                        `Are you sure you want to delete "${recipe.recipeName}"?`
                    );

                    if (!confirmed) return;

                    try {

                        const deleteResponse = await fetch(
                            `/api/recipes/${recipeID}`,
                            { method: "DELETE" }
                        );

                        const result = await deleteResponse.json();

                        if (!deleteResponse.ok) {
                            throw new Error(result.error);
                        }

                        alert("Recipe deleted successfully!");

                        window.location.href = "index.html";

                    } catch (error) {

                        alert(error.message);
                    }
                });
            }


            // Edit button - implemented in the next stage
            const editButton =
                document.getElementById("edit-recipe-btn");

            if (editButton) {

                editButton.addEventListener("click", () => {
                    alert("Recipe editing will be implemented next.");
                });
            }


        } catch (error) {

            console.error("Recipe loading error:", error);

            recipeTitle.textContent = "Recipe not found";
        }
    }

});
