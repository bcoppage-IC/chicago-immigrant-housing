// Reuses the real dashboard math. Only the look is different.
import { PortfolioRepository } from "../js/models.js";

const HISTORIC_HUBS = ["AVONDALE", "LOGAN SQUARE", "LOWER WEST SIDE"];
const NEW_DESTINATIONS = ["HUMBOLDT PARK", "WEST ENGLEWOOD", "OHARE", "CLEARING"];

const PRESETS = {
  investor: {
    label: "Rental investor",
    g: 50, r: 30, b: 20,
    dir: "lower",
    rule: "Share of renters paying 30%+ of income on rent (B25070). Lower share scores higher.",
    assumption: "Scores compare only the areas shown. They assume lower rent growth and lower cost burden leave room for rent increases.",
    title: "Top 10: rental investor",
  },
  lender: {
    label: "Community lender",
    g: 50, r: 30, b: 20,
    dir: "higher",
    rule: "Share of renters paying 30%+ of income on rent (B25070). Higher share scores higher.",
    assumption: "Scores compare only the areas shown. They assume renters with high cost burden are likely first-time buyers who need affordable credit.",
    title: "Top 10: community lender",
  },
};

const state = {
  view: "investor", dir: "lower", g: 50, r: 30, b: 20,
  excludeFlagged: true, segment: "ALL",
  pinned: null, pinSource: null,
};

let repo, map, layer, chart;

const $ = (id) => document.getElementById(id);
const sign = (v) => (v > 0 ? "+" : v < 0 ? "-" : "");
const pct = (v, d = 1) => `${sign(v)}${Math.abs(v).toFixed(d)}%`;
const int = (v) => `${sign(v)}${Math.abs(v).toLocaleString("en-US")}`;
const hundreds = (v) => int(Math.round(v / 100) * 100);

const weights = () => ({
  growthWeight: state.g, rentHeadroomWeight: state.r,
  affordabilityWeight: state.b, burdenDirection: state.dir,
});
const filters = () => ({ excludeFlagged: state.excludeFlagged, segment: state.segment });

function pin(caNum, source) {
  state.pinned = caNum;
  state.pinSource = source;
  $("home").value = String(caNum);
  render();
}

function unpin() {
  state.pinned = null;
  state.pinSource = null;
  $("home").value = "";
}

function bind() {
  [...repo.areas].sort((a, b) => a.name.localeCompare(b.name)).forEach((a) => {
    const o = document.createElement("option");
    o.value = String(a.caNum);
    o.textContent = a.name;
    $("home").appendChild(o);
  });
  $("home").addEventListener("change", (e) => {
    if (e.target.value) pin(Number(e.target.value), "home");
  });

  const showWeights = () => {
    $("vg").textContent = state.g;
    $("vr").textContent = state.r;
    $("vb").textContent = state.b;
  };

  const onSlide = () => {
    state.g = Number($("wg").value);
    state.r = Number($("wr").value);
    state.b = Number($("wb").value);
    unpin();
    showWeights();
    render();
  };
  ["wg", "wr", "wb"].forEach((id) => $(id).addEventListener("input", onSlide));

  $("view").addEventListener("change", (e) => {
    const p = PRESETS[e.target.value];
    state.view = e.target.value;
    state.dir = p.dir;
    state.g = p.g; state.r = p.r; state.b = p.b;
    $("wg").value = p.g; $("wr").value = p.r; $("wb").value = p.b;
    $("burden-rule").textContent = p.rule;
    $("assumption").textContent = p.assumption;
    $("top-title").textContent = p.title;
    unpin();
    showWeights();
    render();
  });

  $("flagged").addEventListener("change", (e) => {
    state.excludeFlagged = e.target.checked;
    unpin();
    render();
  });

  $("segment").addEventListener("change", (e) => {
    state.segment = e.target.value;
    unpin();
    render();
  });
}

function kpis() {
  const { top10MedianRentChange, cityMedianRentChange } =
    repo.getTopGrowthRentComparison({ excludeFlagged: state.excludeFlagged });
  const city = pct(cityMedianRentChange);
  $("k1").textContent = pct(top10MedianRentChange);
  $("k1s").textContent = `Median rent change after inflation, 2015 to 2024, in the 10 areas where immigrant share grew most. City median: ${city}.`;

  const old = repo.getHubSummary(HISTORIC_HUBS);
  $("k2").textContent = hundreds(old.totalFbCountChange);

  const rents = old.rentChanges.map((r) => r.rentRealPctChange);
  const lo = Math.min(...rents);
  const hi = Math.max(...rents);
  $("k3").textContent = `${pct(lo, 0)} to ${pct(hi, 0)}`;
  const mLo = Math.round(lo / cityMedianRentChange);
  const mHi = Math.round(hi / cityMedianRentChange);
  const mult = mLo === mHi ? `${mLo}` : `${mLo} to ${mHi}`;
  $("k3s").textContent = `Rent growth after inflation, 2015 to 2024. About ${mult} times the city median of ${city}.`;

  $("k4").textContent = hundreds(repo.getHubSummary(NEW_DESTINATIONS).totalFbCountChange);
}

function initMap() {
  map = L.map("map", { center: [41.835, -87.68], zoom: 10, scrollWheelZoom: false });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap",
    maxZoom: 16,
  }).addTo(map);
}

function drawMap(ranked, selected) {
  if (layer) map.removeLayer(layer);
  const scores = new Map(ranked.map((i) => [i.area.caNum, i.score]));
  const all = new Map(repo.areas.map((a) => [a.caNum, a]));
  const color = (s) => (s === undefined ? "gray" : s >= 70 ? "green" : s >= 55 ? "lime" : s >= 40 ? "blue" : "red");

  layer = L.geoJson(repo.geoJson, {
    style: (f) => {
      const n = Number(f.properties.area_numbe);
      const pick = n === selected;
      return {
        fillColor: pick ? "yellow" : color(scores.get(n)),
        color: "black",
        weight: pick ? 4 : 1,
        fillOpacity: 0.6,
      };
    },
    onEachFeature: (f, l) => {
      const n = Number(f.properties.area_numbe);
      const a = all.get(n);
      if (!a) return;
      const s = scores.get(n);
      l.bindTooltip(`${a.name}<br>Score: ${s === undefined ? "filtered out" : s}<br>Immigrant share: ${sign(a.fbShareChangePts)}${Math.abs(a.fbShareChangePts).toFixed(2)} pts<br>Rent: ${pct(a.rentRealPctChange)}`);
      l.on("click", () => pin(n, "map"));
    },
  }).addTo(map);
}

function initChart() {
  chart = new Chart($("chart"), {
    type: "bubble",
    data: { datasets: [] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        tooltip: {
          callbacks: {
            label: (c) => {
              const d = c.raw;
              return [
                `${d.area.name} (score ${d.score})`,
                `Immigrant share: ${sign(d.x)}${Math.abs(d.x).toFixed(2)} pts`,
                `Rent: ${pct(d.y)}`,
                `Foreign-born count: ${int(d.area.fbCountChange)}`,
              ];
            },
          },
        },
      },
      scales: {
        x: { title: { display: true, text: "Foreign-born share change (points, 2015 to 2024)" } },
        y: { title: { display: true, text: "Median rent change after inflation (%)" } },
      },
      onClick: (e, els) => {
        if (!els.length) return;
        const d = chart.data.datasets[els[0].datasetIndex].data[els[0].index];
        pin(d.area.caNum, "bubble");
      },
    },
  });
}

function drawChart(ranked) {
  const colors = {
    "Displacement Gateway": "red",
    "Direct-Arrival Hub": "green",
    "Domestic-Migration Corridor": "blue",
    "Stable / Other": "gray",
  };
  const groups = {};
  ranked.forEach(({ area, score }) => {
    const seg = area.getSegment();
    (groups[seg] ||= []).push({
      x: area.fbShareChangePts,
      y: area.rentRealPctChange,
      r: Math.max(5, Math.min(20, Math.sqrt(Math.abs(area.fbCountChange)) / 4.5)),
      area,
      score,
    });
  });
  chart.data.datasets = Object.keys(groups).map((seg) => ({
    label: seg,
    data: groups[seg],
    backgroundColor: colors[seg],
  }));
  chart.update();
}

function sourceLine(mode) {
  if (mode === "selected") {
    return {
      home: "You live here",
      map: "Picked on the map",
      bubble: "Picked on the chart",
      table: "Picked in the top 10",
    }[state.pinSource];
  }
  const p = PRESETS[state.view];
  let line = `Number 1 for ${p.label}`;
  if (state.g !== p.g || state.r !== p.r || state.b !== p.b) line += ", your weights";
  if (state.segment !== "ALL") line += `, ${state.segment} only`;
  return line;
}

function spotlight(area, mode, ranked) {
  if (!area) {
    $("spot").innerHTML = "<p>Nothing matches these filters. Change the type or show the shaky areas.</p>";
    return;
  }
  const idx = ranked.findIndex((r) => r.area.caNum === area.caNum);
  const scoreLine = idx === -1
    ? "Not ranked with these filters."
    : `Score ${ranked[idx].score.toFixed(1)}. Rank ${idx + 1} of ${ranked.length}.`;
  const check = area.isFlagged()
    ? '<span class="flag">Shaky sample. Under 1,000 renters or rent capped by Census.</span>'
    : "Passed checks.";
  const arrivals = area.arrivals2024 < 25
    ? "Arrivals from abroad: too few to measure (2020-24)."
    : `About ${area.arrivals2024.toLocaleString("en-US")} a year arrived straight from another country (2020-24 average).`;

  $("spot").innerHTML = `
    <p><b>${sourceLine(mode)}</b>. Type: ${area.getSegment()}.</p>
    <h3>${area.name} (#${area.caNum})</h3>
    <p>${scoreLine} ${check}</p>
    <table border="1" cellpadding="4">
      <tr><th>Measure</th><th>Number</th><th>Detail</th></tr>
      <tr>
        <td>Foreign-born residents, net change 2015 to 2024</td>
        <td>${int(area.fbCountChange)}</td>
        <td>${area.fbCount2015.toLocaleString("en-US")} to ${area.fbCount2024.toLocaleString("en-US")} people. ${arrivals} Source: ACS B05002, B07007.</td>
      </tr>
      <tr>
        <td>Median rent, 2024</td>
        <td>$${area.medianRent2024.toLocaleString("en-US")}/mo</td>
        <td>${pct(area.rentRealPctChange)} since 2015, after inflation. Source: ACS B25063.</td>
      </tr>
      <tr>
        <td>Renters paying 30%+ of income, 2024</td>
        <td>${Math.round(area.burdenShare2024 * 100)}%</td>
        <td>${sign(area.burdenChangePts)}${Math.abs(area.burdenChangePts).toFixed(1)} points since 2015. Source: ACS B25070.</td>
      </tr>
    </table>`;
}

function top10(ranked) {
  $("top").innerHTML = ranked.slice(0, 10).map(({ area, score }, i) => `
    <tr data-ca="${area.caNum}">
      <td>${i + 1}</td>
      <td>${area.name}</td>
      <td>${area.getSegment()}</td>
      <td>${score.toFixed(1)}</td>
      <td>${sign(area.fbShareChangePts)}${Math.abs(area.fbShareChangePts).toFixed(2)} pts</td>
      <td>${pct(area.rentRealPctChange)}</td>
      <td>$${area.medianRent2024.toLocaleString("en-US")}</td>
      <td>${(area.burdenShare2024 * 100).toFixed(1)}%</td>
    </tr>`).join("");
  $("top").querySelectorAll("tr").forEach((row) =>
    row.addEventListener("click", () => pin(Number(row.dataset.ca), "table")));
}

function render() {
  const ranked = repo.getRankedAreas(weights(), filters());
  let area = null;
  let mode = "empty";
  if (state.pinned !== null) {
    area = repo.areas.find((a) => a.caNum === state.pinned) || null;
    mode = area ? "selected" : "empty";
  } else if (ranked.length) {
    area = ranked[0].area;
    mode = "top";
  }
  kpis();
  drawMap(ranked, area ? area.caNum : null);
  drawChart(ranked);
  top10(ranked);
  spotlight(area, mode, ranked);
}

async function start() {
  try {
    repo = await new PortfolioRepository().load(
      "../data/processed/ca_combined.csv",
      "../data/raw/community_areas.geojson"
    );
    bind();
    initMap();
    initChart();
    render();
  } catch (err) {
    console.error(err);
    $("spot").textContent = `Data did not load: ${err.message}. Start the local server from the project folder, then open http://127.0.0.1:8000/ugly/`;
  }
}

start();
