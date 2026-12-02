// Handles the Nibble homepage.
// Retrieves recipes and pantry availability, displays recipes
// the user can currently make, and shows recently updated recipes.

document.addEventListener("DOMContentLoaded", () => {
    // --------------------------------------------------
    // HOME PAGE: RECOMMENDATIONS AND RECENT RECIPES
    // --------------------------------------------------

    const recommendedGrid =
        document.getElementById("recommended-grid");

    const recommendedEmpty =
        document.getElementById("recommended-empty");

    const recentlyUpdatedGrid =
        document.getElementById("recently-updated-grid");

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
});
