// Handles the Explore Recipes page.
// Loads recipes and pantry availability information, then
// filters and sorts the results based on the user's selections.

document.addEventListener("DOMContentLoaded", () => {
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
});
