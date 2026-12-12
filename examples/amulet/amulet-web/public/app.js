import { buildCraftRequest } from "/src/craft-request.js";

const form = document.querySelector("#craft-form");
const status = document.querySelector("#status");
const designs = document.querySelector("#designs");
const materials = document.querySelector("#materials");
const result = document.querySelector(".empty");
const card = document.querySelector("#amulet-card");

function option(value, group, label, checked = false) {
  const input = document.createElement("input");
  input.type = "radio";
  input.name = group;
  input.value = value.id;
  input.id = group + "-" + value.id;
  input.checked = checked;
  const wrap = document.createElement("label");
  wrap.className = group === "materialId" ? "stone" : "design";
  wrap.htmlFor = input.id;
  if (group === "materialId") {
    wrap.style.setProperty("--stone", value.color);
    wrap.innerHTML = `<span class="stone-mark">${value.symbol}</span><span class="stone-text"><strong>${value.name}</strong><small>${value.element}</small></span>`;
  } else {
    wrap.innerHTML = `<span class="design-mark">${value.id === "compass" ? "⌖" : value.id === "ward" ? "♧" : "✧"}</span><span><strong>${value.name}</strong><small>${value.power}</small></span>`;
  }
  wrap.prepend(input);
  return wrap;
}

function showAmulet(amulet) {
  document.querySelector("#amulet-symbol").textContent = amulet.symbol;
  document.querySelector("#amulet-symbol").style.setProperty("--stone", amulet.color);
  document.querySelector("#amulet-material").textContent = amulet.material + " · " + amulet.element;
  document.querySelector("#amulet-title").textContent = amulet.name;
  document.querySelector("#amulet-kind").textContent = amulet.kind + " / " + amulet.material;
  document.querySelector(".power").textContent = amulet.power;
  document.querySelector(".recommendation").textContent = amulet.recommendation;
  document.querySelector("#rarity").textContent = amulet.rarity + " · " + amulet.element;
  result.hidden = true;
  card.hidden = false;
}

async function loadCatalog() {
  try {
    const response = await fetch("/api/catalog");
    if (!response.ok) throw new Error("The workshop could not load its catalog.");
    const catalog = await response.json();
    catalog.designs.forEach((value, index) =>
      designs.append(option(value, "kind", value.name, index === 0)),
    );
    catalog.materials.forEach((value, index) =>
      materials.append(option(value, "materialId", value.name, index === 0)),
    );
  } catch (error) {
    status.textContent = error.message + " Is the API server running?";
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  status.textContent = "";
  const submit = document.querySelector("#craft");
  submit.disabled = true;
  submit.querySelector("span").textContent = "Making your amulet…";
  try {
    const values = Object.fromEntries(new FormData(form));
    const response = await fetch("/api/craft", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildCraftRequest(values)),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "The amulet could not be made.");
    showAmulet(payload);
  } catch (error) {
    status.textContent = error.message;
  } finally {
    submit.disabled = false;
    submit.querySelector("span").textContent = "Make this amulet";
  }
});

loadCatalog();
