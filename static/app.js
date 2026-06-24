const form = document.querySelector("#vehicle-form");
const batchForm = document.querySelector("#batch-form");
const submitButton = document.querySelector("#submit-button");
const batchButton = document.querySelector("#batch-button");
const modeInputs = document.querySelectorAll("input[name='analysis_mode']");
const emptyState = document.querySelector("#empty-state");
const loadingState = document.querySelector("#loading-state");
const errorState = document.querySelector("#error-state");
const resultState = document.querySelector("#result-state");
const batchResultState = document.querySelector("#batch-result-state");
const metricsEl = document.querySelector("#metrics");
const batchMetricsEl = document.querySelector("#batch-metrics");
const recommendationText = document.querySelector("#recommendation-text");
const batchResultText = document.querySelector("#batch-result-text");
const batchDownload = document.querySelector("#batch-download");
const vehicleList = document.querySelector("#vehicle-list");
const loadingMessage = loadingState.querySelector("p");
const defaultLoadingText = loadingMessage.textContent;
let batchDownloadUrl = "";

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});

const number = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 0,
});

function setState(state) {
  emptyState.classList.toggle("hidden", state !== "empty");
  loadingState.classList.toggle("hidden", state !== "loading");
  errorState.classList.toggle("hidden", state !== "error");
  resultState.classList.toggle("hidden", state !== "result");
  batchResultState.classList.toggle("hidden", state !== "batch");
}

function setMode(mode) {
  form.classList.toggle("hidden", mode !== "single");
  batchForm.classList.toggle("hidden", mode !== "batch");
  setState("empty");
}

function readNumber(formData, key) {
  const value = String(formData.get(key) || "").trim();
  return value ? Number(value) : null;
}

function buildPayload(formData) {
  return {
    marca: String(formData.get("marca") || "").trim(),
    modelo: String(formData.get("modelo") || "").trim(),
    localidade: String(formData.get("localidade") || "").trim(),
    cor: String(formData.get("cor") || "").trim(),
    ano_de: readNumber(formData, "ano_de"),
    ano_ate: readNumber(formData, "ano_ate"),
    pages: readNumber(formData, "pages") || 1,
    per_page: readNumber(formData, "per_page") || 24,
  };
}

function formatMoney(value) {
  return value ? money.format(value) : "-";
}

function formatKm(value) {
  return value ? `${number.format(value)} km` : "-";
}

function renderMetrics(metricas) {
  metricsEl.innerHTML = [
    ["Anuncios", metricas.total_anuncios ?? 0],
    ["Preco medio", formatMoney(metricas.media_preco)],
    ["Km medio", formatKm(metricas.media_km)],
  ]
    .map(
      ([label, value]) => `
        <div class="metric">
          <span>${label}</span>
          <strong>${value}</strong>
        </div>
      `,
    )
    .join("");
}

function renderBatchMetrics(count) {
  batchMetricsEl.innerHTML = `
    <div class="metric">
      <span>Carros processados</span>
      <strong>${count || "-"}</strong>
    </div>
    <div class="metric">
      <span>Arquivo</span>
      <strong>XLSX</strong>
    </div>
    <div class="metric">
      <span>Status</span>
      <strong>Pronto</strong>
    </div>
  `;
}

function renderVehicles(vehicles) {
  vehicleList.innerHTML = vehicles
    .map((vehicle) => {
      const title = vehicle.titulo || [vehicle.marca, vehicle.modelo, vehicle.versao].filter(Boolean).join(" ");
      const location = [vehicle.cidade, vehicle.estado].filter(Boolean).join(" - ");
      const link = vehicle.url
        ? `<a class="vehicle-link" href="${vehicle.url}" target="_blank" rel="noreferrer">Abrir anuncio</a>`
        : "";
      return `
        <article class="vehicle-card">
          <h3>${title || "Anuncio sem titulo"}</h3>
          <div class="vehicle-meta">
            <span>${formatMoney(vehicle.preco)}</span>
            <span>${formatKm(vehicle.km)}</span>
            <span>${vehicle.ano_modelo || "-"}</span>
            <span>${vehicle.cor || "-"}</span>
            <span>${location || "-"}</span>
          </div>
          ${link}
        </article>
      `;
    })
    .join("");
}

async function readResponse(response) {
  const contentType = response.headers.get("Content-Type") || "";
  if (contentType.includes("application/json")) {
    return response.json();
  }
  const text = await response.text();
  return { detail: text || response.statusText };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function setLoadingMessage(text) {
  loadingMessage.textContent = text || defaultLoadingText;
}

function isRetryableSearchError(response, data, error) {
  const message = String(data?.detail || error?.message || "").toLowerCase();
  return (
    [500, 502, 503, 504].includes(response?.status) ||
    message.includes("webmotors") ||
    message.includes("internal server error") ||
    message.includes("403") ||
    message.includes("401") ||
    message.includes("bloqueou") ||
    message.includes("recusou")
  );
}

async function requestRecommendation(payload) {
  const response = await fetch("/recommendation", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const data = await readResponse(response);
  return { response, data };
}

async function submitSearch(event) {
  event.preventDefault();
  setState("loading");
  submitButton.disabled = true;
  setLoadingMessage(defaultLoadingText);

  try {
    const payload = buildPayload(new FormData(form));
    let data = null;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const result = await requestRecommendation(payload);
      data = result.data;
      if (result.response.ok) {
        break;
      }
      if (attempt < 2 && isRetryableSearchError(result.response, data)) {
        setLoadingMessage("A Webmotors recusou a primeira tentativa. Reiniciando a busca automaticamente...");
        await sleep(2500);
        continue;
      }
      throw new Error(data.detail || "Nao foi possivel gerar a recomendacao.");
    }

    renderMetrics(data.metricas);
    recommendationText.textContent = data.recomendacao;
    renderVehicles(data.anuncios_analisados || []);
    setState("result");
  } catch (error) {
    errorState.textContent = error.message;
    setState("error");
  } finally {
    submitButton.disabled = false;
    setLoadingMessage(defaultLoadingText);
  }
}

async function submitBatch(event) {
  event.preventDefault();
  setState("loading");
  batchButton.disabled = true;

  try {
    const formData = new FormData(batchForm);
    const response = await fetch("/recommendation/batch", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      const data = await readResponse(response).catch(() => ({}));
      throw new Error(data.detail || "Nao foi possivel processar a planilha.");
    }

    const blob = await response.blob();
    if (batchDownloadUrl) {
      URL.revokeObjectURL(batchDownloadUrl);
    }
    batchDownloadUrl = URL.createObjectURL(blob);
    batchDownload.href = batchDownloadUrl;
    const count = response.headers.get("X-Batch-Items");
    renderBatchMetrics(count);
    batchResultText.textContent = "O Excel com o melhor anuncio encontrado para cada carro esta disponivel para download.";
    setState("batch");
  } catch (error) {
    errorState.textContent = error.message;
    setState("error");
  } finally {
    batchButton.disabled = false;
  }
}

form.addEventListener("submit", submitSearch);
batchForm.addEventListener("submit", submitBatch);
modeInputs.forEach((input) => {
  input.addEventListener("change", () => setMode(input.value));
});
