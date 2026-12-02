// Manages bookmarked recipes using browser localStorage.
// Saved recipe IDs are shared across Nibble pages and used
// to determine which recipe cards display a saved status.

(() => {
  // Identifies the localStorage entry used to store saved recipe IDs.
  const STORAGE_KEY = "nibble_saved_ids";
  // Reads saved IDs and safely handles missing or invalid stored data.
  const parseSaved = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(raw) ? raw.map(String) : [];
    } catch { return []; }
  };
  const savedIds = () => parseSaved();
  const isSaved = id => parseSaved().includes(String(id));
  // Adds or removes a recipe ID from the saved list.
  function setSaved(id, save) {
    const key = String(id);
    const current = parseSaved();
    const next = save ? Array.from(new Set([...current, key])) : current.filter(x => x !== key);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    document.dispatchEvent(new CustomEvent("nibble:saved-change", { detail: { ids: next, id: key, saved: save } }));
    return save;
  }
  // Switches a recipe between saved and unsaved states.
  function toggleSaved(id) { return setSaved(id, !isSaved(id)); }
  // Retrieves the recipe ID from a recipe card's link.
  function cardRecipeId(card) {
    const link = card.querySelector("a.recipe-link");
    if (!link) return null;
    try { return new URL(link.href, window.location.href).searchParams.get("id"); }
    catch { return null; }
  }
  // Updates the bookmark button's appearance based on its saved state.
  function updateCardButton(button, saved) {
    button.classList.toggle("active", saved);
    button.title = saved ? "Remove from Saved" : "Save Recipe";
    button.setAttribute("aria-label", button.title);
    const icon = button.querySelector("i");
    if (icon) icon.className = `${saved ? "fa-solid" : "fa-regular"} fa-bookmark`;
  }
  // Adds a bookmark button to a recipe card and connects its click event.
  function attachCardButton(card) {
    if (card.querySelector(".save-btn")) return;
    const id = cardRecipeId(card);
    if (!id) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "save-btn";
    button.innerHTML = '<i class="fa-regular fa-bookmark"></i>';
    updateCardButton(button, isSaved(id));
    button.addEventListener("click", event => {
      event.preventDefault(); event.stopPropagation();
      const nowSaved = toggleSaved(id);
      updateCardButton(button, nowSaved);
      const savedGrid = document.getElementById("saved-grid");
      if (savedGrid && !nowSaved) {
        card.remove();
        if (!savedGrid.querySelector(".recipe-card")) showSavedEmpty(savedGrid);
      }
    });
    card.prepend(button);
  }

  function scanCards() { document.querySelectorAll(".recipe-card").forEach(attachCardButton); }

  function showSavedEmpty(grid) {
    grid.innerHTML = "";
    const empty = document.createElement("div");
    empty.className = "saved-empty-state";
    empty.innerHTML = '<i class="fa-regular fa-bookmark" aria-hidden="true"></i><p><strong>No saved recipes yet.</strong></p><p>Browse recipes and tap the bookmark icon to save them here.</p><a href="explore.html">Explore recipes</a>';
    grid.appendChild(empty);
  }
  // Loads saved recipes and rebuilds the saved recipe grid.
  async function renderSavedPage() {
    const grid = document.getElementById("saved-grid");
    if (!grid) return;
    const ids = savedIds();
    if (!ids.length) { showSavedEmpty(grid); return; }
    grid.textContent = "Loading saved recipes...";
    try {
      const recipes = await fetchJSON("/api/recipes");
      const byId = new Map(recipes.map(recipe => [String(recipe.id ?? recipe.RecipeID), recipe]));
      const ordered = ids.map(id => byId.get(id)).filter(Boolean);
      if (!ordered.length) { showSavedEmpty(grid); return; }
      let availability = {};
      const recipeIDs = ordered.map(r => r.id ?? r.RecipeID);
      try {
        availability = await fetchJSON("/api/recipes/availability", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recipeIds: recipeIDs })
        });
      } catch (error) { console.warn("Saved recipes availability unavailable", error); }
      grid.replaceChildren();
      ordered.forEach(recipe => {
        const id = recipe.id ?? recipe.RecipeID;
        grid.appendChild(createRecipeCard(recipe, availability[id]));
      });
      scanCards();
    } catch (error) {
      console.error("Saved recipes loading failed", error);
      grid.textContent = "Unable to load saved recipes.";
    }
  }

  // Adds bookmark functionality to the individual recipe details page.
  function initDetailBookmark() {
    const detail = document.querySelector("#recipe-detail");
    const actions = document.querySelector(".top-header .header-actions");
    const id = new URLSearchParams(window.location.search).get("id");
    if (!detail || !actions || !id || document.getElementById("detail-save-btn")) return;
    const button = document.createElement("button");
    button.type = "button"; button.id = "detail-save-btn"; button.className = "btn-action-icon";
    button.innerHTML = '<i class="fa-regular fa-bookmark"></i>';
    button.title = "Save Recipe"; button.setAttribute("aria-label", "Save Recipe");
    const sync = () => {
      const state = isSaved(id); const icon = button.querySelector("i");
      icon.className = `${state ? "fa-solid" : "fa-regular"} fa-bookmark`;
      icon.style.color = state ? "#e03131" : "";
      button.title = state ? "Remove from Saved" : "Save Recipe";
      button.setAttribute("aria-label", button.title);
    };
    button.addEventListener("click", () => { toggleSaved(id); sync(); });
    document.addEventListener("nibble:saved-change", sync);
    sync();
    const editBtn = actions.querySelector("#edit-recipe-btn");
    actions.insertBefore(button, editBtn || actions.lastElementChild);
  }

  // Updates the saved recipe count displayed on the profile.
  function refreshProfileSavedCount() {
    const count = document.getElementById("profile-saved-count");
    if (count) count.textContent = savedIds().length;
  }

  // Keep duplicate cards for the same recipe in sync when toggled.
  function syncCardBookmarks(event) {
    const changedId = String(event.detail?.id ?? "");
    if (!changedId) return;
    document.querySelectorAll(".recipe-card").forEach(card => {
      if (String(cardRecipeId(card)) !== changedId) return;
      const button = card.querySelector(".save-btn");
      if (button) updateCardButton(button, isSaved(changedId));
    });
  }

  function init() {
    scanCards();
    // Watch for dynamically created recipe cards so bookmark buttons
    // are also attached to cards loaded after the initial page render.
    const observer = new MutationObserver(scanCards);
    observer.observe(document.body, { childList: true, subtree: true });
    initDetailBookmark();
    renderSavedPage();
    refreshProfileSavedCount();
    document.addEventListener("nibble:saved-change", refreshProfileSavedCount);
    document.addEventListener("nibble:saved-change", syncCardBookmarks);
  }

  window.NibbleBookmarks = { getSavedIds: savedIds, isSaved, setSaved, toggleSaved, renderSavedPage };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
