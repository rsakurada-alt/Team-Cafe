// Handles the individual recipe details page.
// Loads recipe information, displays ingredients and instructions,
// checks pantry availability, and provides recipe editing,
// deletion, and export functionality.

document.addEventListener("DOMContentLoaded", () => {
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
const heroImage = document.getElementById("recipe-hero-image");

if (heroImage && recipe.imageUrl) {

    const img = document.createElement("img");

    img.src = recipe.imageUrl;
    img.alt = recipe.recipeName;

    heroImage.innerHTML = "";
    heroImage.appendChild(img);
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
                    exportButton.addEventListener("click", async () => {
                        exportButton.disabled = true;
                        try {
                            const response = await fetch(
                                `/api/recipes/${recipeID}/export`
                            );
                            if (!response.ok) {
                                throw new Error(`Export failed (${response.status})`);
                            }

                            const contents = await response.text();
                            const disposition = response.headers.get("Content-Disposition") || "";
                            const match = disposition.match(/filename="?([^";]+)"?/i);
                            const filename = match?.[1] || `${recipe.recipeName || "recipe"}.cafe`;

                            // In the desktop EXE, use the native Save dialog so the
                            // WebView doesn't silently ignore a browser download.
                            if (window.pywebview?.api?.save_export_file) {
                                const saved = await window.pywebview.api.save_export_file(
                                    contents,
                                    filename
                                );
                                if (saved) alert("Recipe exported successfully!");
                                return;
                            }

                            // Normal browser fallback.
                            const blob = new Blob([contents], {
                                type: "application/json;charset=utf-8"
                            });
                            const url = URL.createObjectURL(blob);
                            const link = document.createElement("a");
                            link.href = url;
                            link.download = filename;
                            document.body.appendChild(link);
                            link.click();
                            link.remove();
                            // Let the browser begin reading the blob before revoking it.
                            setTimeout(() => URL.revokeObjectURL(url), 1000);
                        } catch (error) {
                            alert(`Export failed: ${error.message}`);
                        } finally {
                            exportButton.disabled = false;
                        }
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
