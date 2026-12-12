import { formatTemperature } from "/src/unit-conversion.js";

const $ = (selector) => document.querySelector(selector);
const state = { city: "seattle", unit: "C", cities: [], weather: null };
const icon = (name) =>
  ({ sun: "☀", cloud: "☁", rain: "☂", snow: "❄", moon: "☾" })[name] || "☁";

function temperature(value) {
  return formatTemperature(value, state.unit);
}

function renderPlaces() {
  $("#cities").innerHTML = state.cities
    .map(
      (city) => `
    <button class="place ${city.id === state.city ? "active" : ""}" data-city="${city.id}" aria-current="${city.id === state.city}">
      <span class="place-icon">${icon(city.icon)}</span><span>${city.name}<small>${city.condition}</small></span><b>${temperature(city.temp)}</b>
    </button>`,
    )
    .join("");
}

function renderWeather(weather) {
  state.weather = weather;
  $("#region").textContent = `${weather.region.toUpperCase()} · ${weather.lat}° N`;
  $("#place").textContent = weather.name;
  $("#date").textContent = weather.country + " · Sample forecast";
  $("#condition").textContent = weather.condition;
  $("#temp").textContent = temperature(weather.temp);
  $("#feels").textContent = temperature(weather.feels);
  $("#high").textContent = temperature(weather.high);
  $("#low").textContent = temperature(weather.low);
  $("#updated").textContent = weather.updatedAt.replace("Today, ", "");
  $("#humidity").textContent = `${weather.humidity}%`;
  $("#wind").textContent = `${weather.wind} km/h`;
  $("#uv").textContent =
    `${weather.uv} · ${weather.uv <= 2 ? "Low" : weather.uv <= 5 ? "Moderate" : "High"}`;
  $("#light").textContent = `${weather.sunset} sunset`;
  $("#sky-note").textContent = weather.condition;
  $("#hours").innerHTML = weather.hourly
    .map(
      ([time, value, iconName]) =>
        `<div class="hour"><span>${time}</span><b>${icon(iconName)}</b><strong>${temperature(value)}</strong></div>`,
    )
    .join("");
  $("#days").innerHTML = weather.daily
    .map(
      ([day, iconName, high, low]) =>
        `<div class="day"><span>${day}</span><b>${icon(iconName)}</b><strong>${temperature(high)} <small>${temperature(low)}</small></strong></div>`,
    )
    .join("");
  renderPlaces();
}

// A slower response for a previous selection must not replace the latest city.
let selection = 0;
async function loadCity(city = state.city) {
  const request = ++selection;
  $("#error").hidden = true;
  try {
    const response = await fetch(`/api/weather?city=${encodeURIComponent(city)}`);
    if (!response.ok) throw new Error(`Weather request failed (${response.status})`);
    const forecast = await response.json();
    if (request !== selection) return;
    state.city = city;
    renderWeather(forecast);
  } catch (error) {
    if (request !== selection) return;
    $("#error").textContent = `${error.message}. Check that the local weather API is running.`;
    $("#error").hidden = false;
  }
}

async function init() {
  try {
    const response = await fetch("/api/cities");
    if (!response.ok) throw new Error("Could not load sample cities");
    state.cities = await response.json();
    await loadCity();
  } catch (error) {
    $("#error").textContent = `${error.message}. Start the weather API and refresh.`;
    $("#error").hidden = false;
  }
}

$("#cities").addEventListener("click", (event) => {
  const button = event.target.closest("[data-city]");
  if (button) void loadCity(button.dataset.city);
});
document.querySelectorAll("[data-unit]").forEach((button) =>
  button.addEventListener("click", () => {
    state.unit = button.dataset.unit;
    document.querySelectorAll("[data-unit]").forEach((item) => {
      item.classList.toggle("selected", item === button);
      item.setAttribute("aria-pressed", String(item === button));
    });
    if (state.weather) renderWeather(state.weather);
  }),
);
$("#refresh").addEventListener("click", () =>
  state.cities.length ? void loadCity() : void init(),
);
void init();
