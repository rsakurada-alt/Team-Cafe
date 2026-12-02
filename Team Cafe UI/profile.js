// Handles the user's profile page.
// Stores profile information and dietary preferences in
// localStorage and retrieves recipe and pantry statistics
// from the backend.

document.addEventListener("DOMContentLoaded", () => {
  const DEFAULT_PROFILE = {
    name: "Coffee",
    bio: "Home cook exploring quick, high-protein meals using pantry staples."
  };
  const safeRead = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
  };
  const storedProfile = safeRead("nibble_profile", DEFAULT_PROFILE);
  const profile = storedProfile && typeof storedProfile === "object" ? storedProfile : DEFAULT_PROFILE;
  const nameEl = document.getElementById("profile-display-name");
  const bioEl = document.getElementById("profile-bio");
  const monogramEl = document.getElementById("profile-monogram");
  const nameInput = document.getElementById("profile-name-input");
  const bioInput = document.getElementById("profile-bio-input");
  const editForm = document.getElementById("profile-edit-form");

  function applyProfile(value) {
    const rawName = typeof value.name === "string" ? value.name : DEFAULT_PROFILE.name;
    const name = rawName.trim() || DEFAULT_PROFILE.name;
    const bio = typeof value.bio === "string" ? value.bio : DEFAULT_PROFILE.bio;
    if (nameEl) nameEl.textContent = name;
    if (bioEl) bioEl.textContent = bio;
    if (monogramEl) monogramEl.textContent = name.charAt(0).toUpperCase();
    if (nameInput) nameInput.value = name;
    if (bioInput) bioInput.value = bio;
    const greeting = document.querySelector(".top-header h2 span");
    if (greeting) greeting.textContent = name;
  }
  applyProfile(profile);

  const preferences = document.querySelectorAll('#profile-preferences input[type="checkbox"]');
  const savedPrefs = safeRead("nibble_dietary_prefs", ["protein", "quick"]);
  preferences.forEach(input => {
    input.checked = Array.isArray(savedPrefs) && savedPrefs.includes(input.value);
    input.addEventListener("change", () => {
      const selected = Array.from(preferences).filter(item => item.checked).map(item => item.value);
      localStorage.setItem("nibble_dietary_prefs", JSON.stringify(selected));
    });
  });

  document.getElementById("edit-profile-btn")?.addEventListener("click", () => {
    if (!editForm) return;
    editForm.hidden = false;
    nameInput?.focus();
  });
  document.getElementById("cancel-profile-edit")?.addEventListener("click", () => {
    applyProfile(safeRead("nibble_profile", DEFAULT_PROFILE));
    if (editForm) editForm.hidden = true;
  });
  editForm?.addEventListener("submit", event => {
    event.preventDefault();
    const updated = {
      name: nameInput?.value.trim() || DEFAULT_PROFILE.name,
      bio: bioInput?.value.trim() || ""
    };
    localStorage.setItem("nibble_profile", JSON.stringify(updated));
    applyProfile(updated);
    editForm.hidden = true;
  });

  async function loadProfileStatsAndRecipes() {
    const grid = document.getElementById("profile-recipes-grid");
    try {
      const [recipes, pantry] = await Promise.all([
        fetchJSON("/api/recipes"), fetchJSON("/api/pantry").catch(() => [])
      ]);
      document.getElementById("profile-recipe-count").textContent = recipes.length;
      document.getElementById("profile-pantry-count").textContent = pantry.length;
      document.getElementById("profile-saved-count").textContent = (window.NibbleBookmarks?.getSavedIds() || []).length;
      if (!grid) return;
      if (!recipes.length) { grid.textContent = "You haven't created any recipes yet."; return; }
      grid.textContent = "Loading your recipes...";
      const ids = recipes.map(recipe => recipe.id ?? recipe.RecipeID);
      let availability = {};
      try {
        availability = await fetchJSON("/api/recipes/availability", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recipeIds: ids })
        });
      } catch (error) { console.warn("Profile availability check failed", error); }
      grid.replaceChildren();
      recipes.forEach(recipe => {
        const id = recipe.id ?? recipe.RecipeID;
        grid.appendChild(createRecipeCard(recipe, availability[id]));
      });
    } catch (error) {
      console.error("Profile data loading error", error);
      if (grid) grid.textContent = "Unable to load your recipes.";
    }
  }
  loadProfileStatsAndRecipes();
});
