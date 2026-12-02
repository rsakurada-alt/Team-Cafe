// Handles the Nibble homepage.
// Retrieves recipes and pantry availability, displays recipes
// the user can currently make, and shows recently updated recipes.

async function loadPantryMeasurementUnits() {
    const unitSelect = document.getElementById("pantry-unit");

    // Only run this on the Pantry page.
    if (!unitSelect) return;

    try {
        const measurements = await fetchJSON("/api/measurements");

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
        const items = await fetchJSON("/api/pantry");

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
        await fetchJSON(`/api/pantry/${inventoryId}`, {
            method: "PUT",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ quantity })
        });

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
        await fetchJSON(`/api/pantry/${inventoryId}`, {
            method: "DELETE"
        });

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

        await fetchJSON("/api/pantry", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(pantryItem)
        });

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
