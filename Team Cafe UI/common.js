// Shared frontend utilities used throughout Nibble like the Sidebar
// Handles API requests, recipe card creation, recipe shuffling,
// and updating the user's greeting.


// Send a request to the Flask backend and return the parsed JSON.
// Converts unsuccessful HTTP responses into readable errors.
async function fetchJSON(url, options = {}) {
    const response = await fetch(url, options);

    if (!response.ok) {
        let message = `HTTP error: ${response.status}`;
        try {
            const details = await response.json();
            if (details.error) message = details.error;
        } catch (_) {}
        throw new Error(message);
    }

    return response.json();
}


// Create a recipe card, including its pantry availability badge.
function createRecipeCard(recipe, availability) {
    const card = document.createElement("div");
    card.className = "recipe-card";

    const image = document.createElement("div");
    image.className = "card-image";

    if (recipe.imageUrl) {

        const img = document.createElement("img");

        img.src = recipe.imageUrl;
        img.alt = recipe.recipeName;
        img.loading = "lazy";

        // Fall back to the placeholder if the image cannot load.
        img.onerror = () => {
            image.innerHTML = '<i class="fa-solid fa-utensils"></i>';
        };

        image.appendChild(img);

    } else {

        image.innerHTML = '<i class="fa-solid fa-utensils"></i>';

    }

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

// Apply the locally stored profile name to greetings on pages that show one.
(function applyStoredProfileGreeting() {
    let stored;
    try { stored = JSON.parse(localStorage.getItem("nibble_profile") || "null"); }
    catch (_) { stored = null; }
    const name = stored && typeof stored.name === "string" && stored.name.trim()
        ? stored.name.trim() : "Coffee";
    const greeting = document.querySelector(".top-header h2 span");
    if (greeting) greeting.textContent = name;
})();
