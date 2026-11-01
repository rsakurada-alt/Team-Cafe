document.addEventListener('DOMContentLoaded', () => {

  // 1. Bookmark Toggle
  document.querySelectorAll('.save-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      btn.classList.toggle('active');
      const icon = btn.querySelector('i');
      if (btn.classList.contains('active')) {
        icon.className = 'fa-solid fa-bookmark';
      } else {
        icon.className = 'fa-regular fa-bookmark';
      }
    });
  });

  // 2. Add Recipe Dynamic Rows
  const addIngBtn = document.getElementById('add-ingredient-btn');
  const ingredientsList = document.getElementById('ingredients-list');

  if (addIngBtn && ingredientsList) {
    addIngBtn.addEventListener('click', () => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `
        <input type="text" placeholder="e.g. Ingredient description" />
        <button type="button" class="btn-icon-danger remove-row"><i class="fa-solid fa-trash"></i></button>
      `;
      ingredientsList.appendChild(row);
    });
  }

  const addStepBtn = document.getElementById('add-step-btn');
  const instructionsList = document.getElementById('instructions-list');

  if (addStepBtn && instructionsList) {
    addStepBtn.addEventListener('click', () => {
      const stepCount = instructionsList.children.length + 1;
      const row = document.createElement('div');
      row.className = 'list-row step-row';
      row.innerHTML = `
        <span class="step-num">${stepCount}</span>
        <textarea rows="2" placeholder="Describe this step..."></textarea>
        <button type="button" class="btn-icon-danger remove-row"><i class="fa-solid fa-trash"></i></button>
      `;
      instructionsList.appendChild(row);
    });
  }

  // Handle Remove Rows
  document.addEventListener('click', (e) => {
    if (e.target.closest('.remove-row')) {
      const row = e.target.closest('.list-row');
      const parent = row.parentElement;
      row.remove();
      
      // Update step numbers if in steps list
      if (parent && parent.id === 'instructions-list') {
        Array.from(parent.children).forEach((child, index) => {
          const numSpan = child.querySelector('.step-num');
          if (numSpan) numSpan.textContent = index + 1;
        });
      }
    }
  });

});